# How the benchmark measures

This page explains what a number in `results/` means, how the MySQL delay works, and which tuning was tried on each app. Read it before you change the setup or compare your numbers with the ones in the README.

## What one run is

- **Same hardware for each app.** Each app container is pinned to four CPU cores. MySQL, the load generator and the delay proxy have four cores each of their own, so none of them competes with the app.
- **Load.** [`oha`](https://github.com/hatoo/oha) runs inside the Docker network and keeps 64 connections busy for 15 seconds, after a 3-second warm-up. Each app is restarted and the database reloaded before its turn.
- **Rounds.** `bench/run.mjs` runs five rounds and rotates the order of the apps each round. The tables show the median round, with the slowest and the fastest next to it.
- **CPU** is the CPU time the kernel charged to the container during the run, read from its cgroup. For PHP that includes nginx.
- **Memory** is the proportional set size of the app's processes, sampled twice during each run. Memory shared between PHP-FPM workers is counted once.
- **Failed** counts responses with the wrong status and connection errors. It should be zero.

## The MySQL delay

`db-delay` is a small proxy in front of MySQL, in its own service in `docker-compose.yml`. It passes requests on at once and holds each reply for `DB_DELAY`. Through it, a `SELECT 1` takes 1.1 ms and opening a connection takes 3.3 ms. Straight to MySQL they take 0.05 ms and 0.15 ms.

It is a proxy because the usual tool, the kernel's `tc netem`, was not accurate here. Timers inside the Docker VM (OrbStack) only fire every 1 to 3 ms, so a 1 ms `netem` delay measured 3 ms. The proxy watches the clock instead of using a timer, which keeps up to three of its own CPU cores busy while requests are in flight.

The delay is fixed. There is no jitter and no packet loss.

## The run with more connections

`results/delay-1ms-128-connections.md` comes from a second setup with four times the connections everywhere, and the article page only:

```sh
FPM_WORKERS=128 DB_POOL_SIZE=128 docker compose up -d --wait
CONNECTIONS=256 SCENARIOS=show ROUNDS=3 OUT=delay-1ms-128-connections node bench/run.mjs
```

The apps keep their MySQL connections open after their turn, so MySQL holds up to 128 for each of the four at once. If you add an app or raise the numbers, raise `--max-connections` in `docker-compose.yml` too. When MySQL runs out, the app that opens a new connection for every request is the one that fails.

## Tuning that was tried

Each app was tuned the way a careful first deployment would be, and no further. These are the changes that were tested, with MySQL on the same host unless noted.

**Kept**

- **PHP: OPcache without timestamp checks, a fixed pool of 32 PHP-FPM workers.** Standard production settings.
- **PHP: persistent MySQL connections**, as the separate `php-persistent` app, because it is one setting and changes the result so much.
- **Rust: the mimalloc memory allocator**, as the separate `rust-mimalloc` app, for the same reason. With Rust's default, which is the system allocator from glibc, the four worker threads wait on each other's locks whenever memory is freed on a different thread from the one that allocated it, and the app uses only 2.3 to 2.7 of its four cores. The article list suffers most, because each response allocates about 400 strings. mimalloc serves 10% more article pages, 17% more forms and 42% more article lists, and holds about 10 MB more memory. With MySQL 1 ms away it makes no difference to requests per second. PHP never meets this lock: each PHP-FPM worker is a single-threaded process with PHP's own allocator.
- **Rust: no ping before a pooled connection is used.** sqlx pings twice by default: before each use, and when the connection returns to the pool. The app turns the first ping off. With it on, every request needs a fourth round trip, and the article page at 1 ms served about a quarter fewer requests per second.
- **Both: only the columns a page renders are selected.** sqlx 0.9.1 builds an error message for every `DATETIME` value it reads (`sqlx-mysql` `protocol/statement/row.rs`, the `ok_or(err_protocol!(…))` call). With `SELECT *` that made the Rust article list about half as fast as PHP's. No query here returns a `DATETIME`. sqlx 0.8.6 does not have the problem.

**Tried and left out**

- **PHP: keep-alive connections from nginx to PHP-FPM.** The form and the article page gained about 14%, tested on `php-persistent`. The 99th-percentile response time became three to four times longer, so it stays off.
- **PHP: more nginx workers, `mysqlnd.collect_statistics=Off`, OPcache preloading, the JIT.** No measurable difference.
- **Rust: jemalloc in place of mimalloc** (`tikv-jemallocator` 0.8). Requests per second were within 5% of mimalloc's on the form, the article page and the article list, and memory under load was similar. It needs `make` in the build image, so mimalloc stays.
- **Rust: a larger thread cache in glibc's allocator** (`GLIBC_TUNABLES=glibc.malloc.tcache_count=4000`), in place of another allocator. The article list came within 5% of mimalloc's, the article page did not change, and memory while serving the list rose from 13 MB to 111 MB.
- **Rust: `TCP_NODELAY` on accepted connections, a larger connection pool.** No measurable difference.

## What can skew a run

- **Other programs on the machine.** Docker on macOS runs in a VM whose CPUs are scheduled by macOS. On an idle laptop, rounds of the same test differ by up to 15%. A busy laptop does not slow the apps equally: with another program using two cores, Rust with its default allocator ran about 20% slower and the mimalloc build about 5% slower. Compare apps only on an idle machine.
- **Slow thread wake-ups in the VM.** Waking a sleeping thread took 50–85 µs in this VM. That probably costs the Rust app more than PHP, because its four threads hand work to each other and PHP's 32 processes do not, and it makes waiting on a lock more expensive, which is what the default allocator does. Neither app was measured on Linux without a VM.
- **Disk commits.** MySQL waits for the disk on every comment that is posted. The same app's result varies by up to a factor of four between rounds, so the comment numbers cannot rank the apps.
