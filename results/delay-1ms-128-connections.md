# Results

Every reply from MySQL is held back for 1 ms. A `SELECT 1` round trip from the PHP container takes 1.08 ms. PHP-FPM runs 128 workers and the Rust app's pool holds up to 128 MySQL connections.

Median of 3 rounds. Each run is 15 seconds of load on 256 connections, after a 3-second warm-up.
Run on 2026-12-07 with PHP 8.5.13, MySQL 8.4.13 and oha 1.17.0.

"Slowest to fastest" is the requests per second of the slowest and the fastest round.
"Cores" is CPU time divided by run time, so 4.0 means four cores were fully busy. Each app may use at most four.

## Article page (2 queries)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 15,823 | 10,475 to 16,047 | 15.48 ms | 20.79 ms | 3.39 | 2.44 | 219 µs | 115 MB | 0 |
| PHP, persistent MySQL connections | 25,199 | 20,960 to 26,387 | 9.97 ms | 14.42 ms | 3.66 | 1.85 | 145 µs | 113 MB | 0 |
| Rust | 34,181 | 28,649 to 34,183 | 7.54 ms | 8.83 ms | 1.57 | 1.96 | 46 µs | 42 MB | 0 |

## Memory with no traffic

| App | Memory |
|---|---:|
| PHP, new MySQL connection per request | 41.2 MB |
| PHP, persistent MySQL connections | 40.7 MB |
| Rust | 12.1 MB |
