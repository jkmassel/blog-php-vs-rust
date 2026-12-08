# Results

Every reply from MySQL is held back for 1 ms. A `SELECT 1` round trip from the PHP container takes 1.10 ms. PHP-FPM runs 32 workers and the Rust app's pool holds up to 32 MySQL connections.

Median of 5 rounds. Each run is 15 seconds of load on 64 connections, after a 3-second warm-up.
Run on 2026-12-07 with PHP 8.5.13, MySQL 8.4.13 and oha 1.17.0.

"Slowest to fastest" is the requests per second of the slowest and the fastest round.
"Cores" is CPU time divided by run time, so 4.0 means four cores were fully busy. Each app may use at most four.

## New article form (no database)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 86,846 | 78,208 to 88,993 | 0.66 ms | 2.18 ms | 3.95 | 0.01 | 46 µs | 40 MB | 0 |
| PHP, persistent MySQL connections | 81,654 | 72,323 to 89,608 | 0.67 ms | 2.89 ms | 3.83 | 0.01 | 47 µs | 38 MB | 0 |
| Rust | 498,920 | 418,504 to 519,453 | 0.09 ms | 0.66 ms | 2.85 | 0.01 | 6 µs | 14 MB | 0 |

## Article page (2 queries)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 5,645 | 4,590 to 5,658 | 11.22 ms | 13.85 ms | 1.13 | 0.87 | 200 µs | 45 MB | 0 |
| PHP, persistent MySQL connections | 9,078 | 8,770 to 9,566 | 6.71 ms | 9.70 ms | 1.34 | 0.73 | 147 µs | 44 MB | 0 |
| Rust | 9,739 | 9,474 to 9,971 | 6.42 ms | 9.06 ms | 0.62 | 0.63 | 63 µs | 20 MB | 0 |

## Article list (2 queries, 100 rows)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 5,553 | 4,427 to 5,562 | 11.41 ms | 14.41 ms | 1.35 | 1.08 | 243 µs | 50 MB | 0 |
| PHP, persistent MySQL connections | 8,990 | 8,759 to 9,368 | 6.87 ms | 10.72 ms | 1.64 | 0.99 | 185 µs | 49 MB | 0 |
| Rust | 9,547 | 9,256 to 9,677 | 6.61 ms | 8.85 ms | 0.95 | 0.91 | 101 µs | 23 MB | 0 |

## Post a comment (1 query, 1 insert)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 3,204 | 1,749 to 3,877 | 16.67 ms | 55.66 ms | 0.63 | 0.73 | 189 µs | 51 MB | 0 |
| PHP, persistent MySQL connections | 3,626 | 2,948 to 4,594 | 13.12 ms | 45.50 ms | 0.48 | 0.48 | 133 µs | 51 MB | 0 |
| Rust | 5,291 | 4,104 to 5,595 | 11.44 ms | 21.17 ms | 0.24 | 0.56 | 46 µs | 18 MB | 0 |

## Memory with no traffic

| App | Memory |
|---|---:|
| PHP, new MySQL connection per request | 27.1 MB |
| PHP, persistent MySQL connections | 24.9 MB |
| Rust | 14.1 MB |
