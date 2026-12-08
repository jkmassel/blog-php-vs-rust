# Results

Every reply from MySQL is held back for 1 ms. A `SELECT 1` round trip from the PHP container takes 1.08 ms. PHP-FPM runs 128 workers and the Rust app's pool holds up to 128 MySQL connections.

Median of 3 rounds. Each run is 15 seconds of load on 256 connections, after a 3-second warm-up.
Run on 2026-12-08 with PHP 8.5.13, MySQL 8.4.13 and oha 1.17.0.

"Slowest to fastest" is the requests per second of the slowest and the fastest round.
"Cores" is CPU time divided by run time, so 4.0 means four cores were fully busy. Each app may use at most four.

## Article page (2 queries)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 16,103 | 16,067 to 16,731 | 15.11 ms | 19.84 ms | 3.47 | 2.45 | 215 µs | 115 MB | 0 |
| PHP, persistent MySQL connections | 27,128 | 27,081 to 27,272 | 9.36 ms | 12.45 ms | 3.86 | 1.91 | 141 µs | 114 MB | 0 |
| Rust, default memory allocator | 33,820 | 33,684 to 33,887 | 7.59 ms | 9.20 ms | 1.79 | 1.95 | 53 µs | 26 MB | 0 |
| Rust, mimalloc memory allocator | 34,235 | 34,153 to 34,243 | 7.52 ms | 8.77 ms | 1.57 | 1.96 | 46 µs | 46 MB | 0 |

## Memory with no traffic

| App | Memory |
|---|---:|
| PHP, new MySQL connection per request | 45.6 MB |
| PHP, persistent MySQL connections | 41.1 MB |
| Rust, default memory allocator | 2.0 MB |
| Rust, mimalloc memory allocator | 14.0 MB |
