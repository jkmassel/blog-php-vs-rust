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

## Tuning that was tried

Each app was tuned the way a careful first deployment would be, and no further. These are the changes that were tested, with MySQL on the same host unless noted.

**Kept**

- **PHP: OPcache without timestamp checks, a fixed pool of 32 PHP-FPM workers.** Standard production settings.
- **PHP: persistent MySQL connections**, as the separate `php-persistent` app, because it is one setting and changes the result so much.
- **Rust: the mimalloc allocator.** With glibc's allocator the four worker threads spend much of their time waiting on each other's memory locks, and the app cannot use more than about 2.5 of its four cores. The article list suffers most, because each response allocates about 400 strings and many are freed on a different thread from the one that allocated them. Requests per second are from 8-second runs that alternated between the two builds, median of three. Memory is from full benchmark runs of each build.

  | | glibc allocator | mimalloc |
  |---|---:|---:|
  | New article form | 392,000 requests/s | 487,000 requests/s |
  | Article page | 51,100 requests/s | 64,000 requests/s |
  | Article list | 22,100 requests/s | 33,500 requests/s |
  | Memory while serving article pages | 10 MB | 22 MB |
  | Memory with no traffic | 2 MB | 14 MB |

  With MySQL 1 ms away the allocator makes no difference to requests per second. To measure the glibc build, delete the two `ALLOCATOR` lines in `rust/src/main.rs`.
- **Rust: no ping before a pooled connection is used.** sqlx pings twice by default: before each use, and when the connection returns to the pool. The app turns the first ping off. With it on, a 6-second run of the article page at 1 ms served about 7,400 requests per second instead of 9,700.
- **Both: only the columns a page renders are selected.** sqlx 0.9.1 builds an error message for every `DATETIME` value it reads (`sqlx-mysql` `protocol/statement/row.rs`, the `ok_or(err_protocol!(…))` call). With `SELECT *` that made the Rust article list about half as fast as PHP's. No query here returns a `DATETIME`. sqlx 0.8.6 does not have the problem.

**Tried and left out**

- **PHP: keep-alive connections from nginx to PHP-FPM.** The form and the article page gained about 14% (82,000 to 94,000 and 29,000 to 33,000 requests per second, tested on `php-persistent`). The 99th-percentile response time became three to four times longer, so it stays off.
- **PHP: more nginx workers, `mysqlnd.collect_statistics=Off`, OPcache preloading, the JIT.** No measurable difference.
- **Rust: `TCP_NODELAY` on accepted connections, a larger connection pool.** No measurable difference.

## What can skew a run

- **Other programs on the machine.** Docker on macOS runs in a VM whose CPUs are scheduled by macOS. Rounds of the same test differ by up to 20% here. A round that overlapped with a busy program on the laptop ran up to 35% slow.
- **Slow thread wake-ups in the VM.** Waking a sleeping thread took 50–85 µs in this VM. That probably costs the Rust app more than PHP, because its four threads hand work to each other and PHP's 32 processes do not. Neither app was measured on Linux without a VM.
- **Disk commits.** MySQL waits for the disk on every comment that is posted. The same app's result varies by a factor of two or more between rounds, so the comment numbers cannot rank the apps.
