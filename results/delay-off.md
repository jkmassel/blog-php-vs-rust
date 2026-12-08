# Results

The apps connect straight to MySQL. A `SELECT 1` round trip from the PHP container takes 0.04 ms. PHP-FPM runs 32 workers and the Rust app's pool holds up to 32 MySQL connections.

Median of 5 rounds. Each run is 15 seconds of load on 64 connections, after a 3-second warm-up.
Run on 2026-12-07 with PHP 8.5.13, MySQL 8.4.13 and oha 1.17.0.

"Slowest to fastest" is the requests per second of the slowest and the fastest round.
"Cores" is CPU time divided by run time, so 4.0 means four cores were fully busy. Each app may use at most four.

## New article form (no database)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 82,127 | 80,950 to 85,469 | 0.67 ms | 2.91 ms | 3.85 | 0.01 | 47 µs | 41 MB | 0 |
| PHP, persistent MySQL connections | 81,854 | 78,181 to 83,651 | 0.67 ms | 3.00 ms | 3.83 | 0.01 | 47 µs | 38 MB | 0 |
| Rust | 481,505 | 466,238 to 492,849 | 0.09 ms | 0.73 ms | 2.72 | 0.01 | 6 µs | 14 MB | 0 |

## Article page (2 queries)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 18,358 | 16,359 to 20,670 | 3.26 ms | 6.99 ms | 3.26 | 2.63 | 177 µs | 46 MB | 0 |
| PHP, persistent MySQL connections | 30,607 | 28,870 to 31,031 | 1.94 ms | 5.43 ms | 3.64 | 2.15 | 120 µs | 44 MB | 0 |
| Rust | 61,230 | 60,773 to 66,322 | 0.84 ms | 2.92 ms | 2.71 | 3.10 | 44 µs | 22 MB | 0 |

## Article list (2 queries, 100 rows)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 16,173 | 14,720 to 16,525 | 3.78 ms | 7.46 ms | 3.46 | 2.89 | 215 µs | 51 MB | 0 |
| PHP, persistent MySQL connections | 24,046 | 22,986 to 24,523 | 2.47 ms | 6.05 ms | 3.68 | 2.57 | 153 µs | 48 MB | 0 |
| Rust | 32,435 | 29,285 to 33,521 | 1.81 ms | 4.79 ms | 2.96 | 3.09 | 92 µs | 23 MB | 0 |

## Post a comment (1 query, 1 insert)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 3,409 | 3,003 to 7,433 | 17.83 ms | 106.43 ms | 0.69 | 0.77 | 203 µs | 52 MB | 0 |
| PHP, persistent MySQL connections | 6,127 | 3,878 to 7,777 | 7.73 ms | 33.65 ms | 0.78 | 0.73 | 127 µs | 49 MB | 0 |
| Rust | 6,925 | 4,094 to 9,397 | 7.09 ms | 21.33 ms | 0.30 | 0.63 | 43 µs | 19 MB | 0 |

## Memory with no traffic

| App | Memory |
|---|---:|
| PHP, new MySQL connection per request | 28.0 MB |
| PHP, persistent MySQL connections | 24.5 MB |
| Rust | 14.1 MB |
