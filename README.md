# Blog benchmark: PHP vs Rust

The blog from the Rails "Getting Started" guide (articles with comments), written twice — once in plain PHP and once in Rust — and load-tested against the same MySQL database. It answers two questions. On a database-backed web app, how much do requests per second, CPU use and memory differ between the two languages? And how much of that difference is left once MySQL is a network hop away?

## Run it

You need Docker and Node 20 or newer.

```sh
docker compose up -d --build --wait   # build and start MySQL, the delay proxy, the apps and the load generator
node test/parity.mjs                  # check that the apps return the same pages
node bench/run.mjs                    # about 20 minutes; writes results/delay-1ms.md
node bench/chart.mjs                  # writes results/chart.html from the delay-off and delay-1ms runs
docker compose down -v                # stop everything and delete the database
```

By default every reply from MySQL is held back for 1 ms, as if MySQL were on another server. To change that, restart the stack and run the benchmark again. Each run writes a file named after its delay.

```sh
DB_HOST=db docker compose up -d --wait     # apps connect straight to MySQL; writes results/delay-off.md
DB_DELAY=5ms docker compose up -d --wait   # a 5 ms delay; writes results/delay-5ms.md
```

For a quick look, `ROUNDS=1 DURATION=5 node bench/run.mjs` takes about two minutes. `APPS=php,rust` and `SCENARIOS=show` limit what runs. `scripts/show-queries.sh` prints what each app sends to MySQL for one article page.

The apps are also on your machine while the stack is up: PHP at http://localhost:8301, PHP with persistent connections at http://localhost:8302 and Rust at http://localhost:8303. Editing needs HTTP Basic credentials, `dhh` / `secret`, as in the guide.

[docs/measurement.md](docs/measurement.md) explains what each number means, how the delay works, and which tuning was tried on each app.

## What is compared

| App | Stack | How it talks to MySQL |
|---|---|---|
| `php` | PHP 8.5, PHP-FPM with 32 workers, nginx, PDO, OPcache | Opens a new connection for every request. This is how WordPress and Laravel run by default. |
| `php-persistent` | The same code and stack | Each worker keeps its connection open between requests. |
| `rust` | Rust 1.100 release build with LTO, axum, sqlx, askama, mimalloc | A pool of up to 32 connections. |

Both apps have the same routes, validations, HTTP Basic check and CSRF check, and render the same HTML. `test/parity.mjs` runs 33 requests against each app from the same starting data and fails if a status, redirect or page differs.

The load test covers four requests:

| Scenario | Request | Database work |
|---|---|---|
| `form` | `GET /articles/new` | None |
| `show` | `GET /articles/:id`, a random article with its 10 comments | 2 queries |
| `index` | `GET /`, which lists all 100 articles | 2 queries, 100 rows |
| `comment` | `POST /articles/:id/comments` | 1 query and 1 insert, committed to disk |

The apps send the same SQL. They differ in how many round trips to MySQL a request needs, which is what matters once a round trip takes a millisecond. For an article page:

| App | Round trips | What they are |
|---|---:|---|
| `php` | 5 | Three to connect and log in, then the two queries |
| `php-persistent` | 3 | A ping that checks the connection, then the two queries |
| `rust` | 3 | The two queries, then a ping before the connection returns to the pool |

## Results

Medians of five 15-second runs on an Apple M4 Max laptop, on 2026-12-07. Each app had four CPU cores and at most 32 MySQL connections, and the load generator kept 64 connections busy. No request failed. The full tables, with latency, CPU use and the slowest and fastest round, are in `results/delay-off.md` and `results/delay-1ms.md`. `results/chart.html` shows the same numbers as charts.

**Requests per second**

| Request | MySQL is | PHP | PHP persistent | Rust |
|---|---|---:|---:|---:|
| New article form | not used | 82,100 | 81,900 | 481,500 |
| Article page | on the same host | 18,400 | 30,600 | 61,200 |
| | 1 ms away | 5,600 | 9,100 | 9,700 |
| Article list | on the same host | 16,200 | 24,000 | 32,400 |
| | 1 ms away | 5,600 | 9,000 | 9,500 |
| Post a comment | on the same host | 3,400 | 6,100 | 6,900 |
| | 1 ms away | 3,200 | 3,600 | 5,300 |

**CPU time and memory for an article page**

| | PHP | PHP persistent | Rust |
|---|---:|---:|---:|
| App CPU per request, MySQL on the same host | 177 µs | 120 µs | 44 µs |
| App CPU per request, MySQL 1 ms away | 200 µs | 147 µs | 63 µs |
| MySQL CPU per request, MySQL on the same host | 142 µs | 71 µs | 50 µs |
| Memory under load | 46 MB | 44 MB | 22 MB |
| Memory with no traffic | 28 MB | 24 MB | 14 MB |

What the numbers say:

- **With no database, Rust serves almost six times as many requests** and spends 6 µs of CPU on each, against PHP's 47 µs.
- **With MySQL on the same host, the gap narrows.** Rust serves twice as many article pages as PHP with persistent connections, and 1.3 times as many article lists. MySQL now does a large share of the work: for a Rust article page it uses more CPU than the app does.
- **With MySQL 1 ms away, PHP with persistent connections and Rust tie.** Both sit at about 32 connections ÷ (3 round trips × 1.1 ms), which is 9,700 requests per second. Default PHP needs five round trips and serves 5,600. The language no longer decides requests per second. The number of round trips and connections does.
- **Rust still does the same work with less.** With MySQL 1 ms away it serves 9,700 article pages per second on 0.6 CPU cores and 20 MB. PHP with persistent connections serves 9,100 on 1.3 cores and 44 MB.
- **More connections bring the difference back.** With 128 PHP-FPM workers, 128 pool connections and 256 load-generator connections, at 1 ms, the article page reached 15,800, 25,200 and 34,200 requests per second. PHP used 3.4 to 3.7 of its four cores and 115 MB to get there. Rust used 1.6 cores and 42 MB. That is the median of three runs, in `results/delay-1ms-128-connections.md`.
- **The comment numbers cannot rank the apps.** MySQL waits for the disk on every insert, and the same app's result varied by a factor of two or more between rounds.

## What to keep in mind

- **These are numbers from one laptop.** Docker runs in a Linux VM on macOS. Another program on the laptop was busy during 8 of the 99 runs, and those ran 10–35% slow. No result had more than one slow round, so the medians hold, but treat gaps under 10% as ties.
- **The apps do almost nothing.** There is no framework, ORM, session or logging in either. A real PHP app spends most of its time in framework and application code, which this does not measure.
- **The Rust numbers with MySQL on the same host are not the app's limit.** Rust used 2.7 to 3.1 of its four cores and spent the rest of the time waiting for MySQL and the load generator. PHP used 3.0 to 3.9.
- **The Rust app uses mimalloc, which is not Rust's default allocator.** With MySQL on the same host it makes the app 25–50% faster, and it doubles the app's memory under load. The numbers for both allocators are in [docs/measurement.md](docs/measurement.md).
- **The delay is simulated.** It is a fixed delay on MySQL's replies, with no jitter or packet loss.
- **Not tested:** PHP's long-running modes (FrankenPHP worker mode, Swoole, RoadRunner), Laravel or any other framework, TLS, and data too large to fit in memory.

## Layout

| Path | What it is |
|---|---|
| `php/app` | The PHP app: `public/index.php` is the router, `src` has the models and controllers, `views` the templates |
| `rust` | The Rust app: `src/main.rs` has the routes and handlers, `src/models.rs` the queries, `templates` the pages |
| `db-delay` | The proxy that delays MySQL's replies |
| `db` | Schema and seed data, loaded when MySQL first starts. `scripts/make-seed.mjs` regenerates the seed |
| `test/parity.mjs` | Checks that the apps behave the same |
| `bench/run.mjs`, `bench/chart.mjs` | The load test and the chart |
| `results` | Output of the last runs |
| `docs/measurement.md` | How the numbers are measured and which tuning was tried |
