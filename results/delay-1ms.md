# Results

Every reply from MySQL is held back for 1 ms. A `SELECT 1` round trip from the PHP container takes 1.08 ms. PHP-FPM runs 32 workers and the Rust app's pool holds up to 32 MySQL connections.

Median of 5 rounds. Each run is 15 seconds of load on 64 connections, after a 3-second warm-up.
Run on 2026-12-08 with PHP 8.5.13, MySQL 8.4.13 and oha 1.17.0.

"Slowest to fastest" is the requests per second of the slowest and the fastest round.
"Cores" is CPU time divided by run time, so 4.0 means four cores were fully busy. Each app may use at most four.

## New article form (no database)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 90,335 | 88,904 to 91,365 | 0.64 ms | 2.34 ms | 3.97 | 0.01 | 44 µs | 41 MB | 0 |
| PHP, persistent MySQL connections | 90,749 | 83,652 to 92,104 | 0.64 ms | 2.29 ms | 3.96 | 0.01 | 44 µs | 38 MB | 0 |
| Rust, default memory allocator | 419,495 | 399,631 to 440,813 | 0.14 ms | 0.36 ms | 2.39 | 0.01 | 6 µs | 5 MB | 0 |
| Rust, mimalloc memory allocator | 514,278 | 491,314 to 525,343 | 0.09 ms | 0.61 ms | 2.75 | 0.01 | 5 µs | 14 MB | 0 |

## Article page (2 queries)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 5,660 | 5,658 to 5,670 | 11.18 ms | 13.84 ms | 1.11 | 0.86 | 197 µs | 47 MB | 0 |
| PHP, persistent MySQL connections | 9,584 | 9,412 to 9,594 | 6.64 ms | 7.31 ms | 1.32 | 0.70 | 138 µs | 44 MB | 0 |
| Rust, default memory allocator | 9,969 | 9,963 to 9,970 | 6.40 ms | 6.87 ms | 0.66 | 0.59 | 66 µs | 9 MB | 0 |
| Rust, mimalloc memory allocator | 9,975 | 9,970 to 9,985 | 6.39 ms | 6.92 ms | 0.62 | 0.59 | 62 µs | 20 MB | 0 |

## Article list (2 queries, 100 rows)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 5,573 | 5,567 to 5,580 | 11.36 ms | 14.21 ms | 1.32 | 1.05 | 237 µs | 52 MB | 0 |
| PHP, persistent MySQL connections | 9,378 | 9,257 to 9,387 | 6.79 ms | 7.51 ms | 1.62 | 0.97 | 173 µs | 48 MB | 0 |
| Rust, default memory allocator | 9,580 | 9,536 to 9,591 | 6.64 ms | 7.48 ms | 1.06 | 0.88 | 110 µs | 14 MB | 0 |
| Rust, mimalloc memory allocator | 9,664 | 9,651 to 9,677 | 6.58 ms | 7.40 ms | 0.95 | 0.89 | 98 µs | 24 MB | 0 |

## Post a comment (1 query, 1 insert)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 3,856 | 1,859 to 3,891 | 16.31 ms | 22.93 ms | 0.72 | 0.84 | 185 µs | 54 MB | 0 |
| PHP, persistent MySQL connections | 5,391 | 3,917 to 5,411 | 11.61 ms | 18.72 ms | 0.62 | 0.62 | 116 µs | 50 MB | 0 |
| Rust, default memory allocator | 5,566 | 5,122 to 5,668 | 11.21 ms | 17.92 ms | 0.24 | 0.55 | 44 µs | 14 MB | 0 |
| Rust, mimalloc memory allocator | 5,619 | 3,269 to 5,677 | 11.09 ms | 17.69 ms | 0.24 | 0.55 | 42 µs | 19 MB | 0 |

## Memory with no traffic

| App | Memory |
|---|---:|
| PHP, new MySQL connection per request | 28.5 MB |
| PHP, persistent MySQL connections | 24.5 MB |
| Rust, default memory allocator | 2.2 MB |
| Rust, mimalloc memory allocator | 10.2 MB |
