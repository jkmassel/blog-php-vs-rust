# Results

The apps connect straight to MySQL. A `SELECT 1` round trip from the PHP container takes 0.07 ms. PHP-FPM runs 32 workers and the Rust app's pool holds up to 32 MySQL connections.

Median of 5 rounds. Each run is 15 seconds of load on 64 connections, after a 3-second warm-up.
Run on 2026-12-08 with PHP 8.5.13, MySQL 8.4.13 and oha 1.17.0.

"Slowest to fastest" is the requests per second of the slowest and the fastest round.
"Cores" is CPU time divided by run time, so 4.0 means four cores were fully busy. Each app may use at most four.

## New article form (no database)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 89,021 | 82,891 to 90,964 | 0.64 ms | 2.30 ms | 3.97 | 0.01 | 44 µs | 42 MB | 0 |
| PHP, persistent MySQL connections | 90,322 | 89,895 to 90,934 | 0.63 ms | 2.20 ms | 3.96 | 0.01 | 44 µs | 38 MB | 0 |
| Rust, default memory allocator | 437,654 | 407,694 to 455,088 | 0.13 ms | 0.37 ms | 2.44 | 0.01 | 6 µs | 5 MB | 0 |
| Rust, mimalloc memory allocator | 512,163 | 507,673 to 535,159 | 0.09 ms | 0.63 ms | 2.75 | 0.01 | 5 µs | 15 MB | 0 |

## Article page (2 queries)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 20,623 | 20,093 to 21,668 | 2.97 ms | 6.13 ms | 3.57 | 2.80 | 170 µs | 49 MB | 0 |
| PHP, persistent MySQL connections | 34,786 | 33,518 to 35,173 | 1.74 ms | 4.01 ms | 3.90 | 2.27 | 112 µs | 44 MB | 0 |
| Rust, default memory allocator | 62,357 | 59,808 to 63,318 | 0.93 ms | 2.31 ms | 2.67 | 3.08 | 43 µs | 10 MB | 0 |
| Rust, mimalloc memory allocator | 68,392 | 66,015 to 69,529 | 0.79 ms | 2.29 ms | 2.89 | 3.24 | 42 µs | 20 MB | 0 |

## Article list (2 queries, 100 rows)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 17,562 | 17,421 to 18,034 | 3.52 ms | 6.58 ms | 3.68 | 3.00 | 206 µs | 54 MB | 0 |
| PHP, persistent MySQL connections | 26,220 | 25,865 to 27,072 | 2.32 ms | 5.33 ms | 3.88 | 2.68 | 147 µs | 48 MB | 0 |
| Rust, default memory allocator | 24,378 | 24,009 to 24,570 | 2.58 ms | 4.31 ms | 2.29 | 2.22 | 94 µs | 13 MB | 0 |
| Rust, mimalloc memory allocator | 34,685 | 30,646 to 36,025 | 1.70 ms | 3.94 ms | 3.06 | 3.27 | 88 µs | 23 MB | 0 |

## Post a comment (1 query, 1 insert)

| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PHP, new MySQL connection per request | 7,527 | 3,245 to 8,304 | 8.09 ms | 26.59 ms | 1.31 | 1.40 | 178 µs | 54 MB | 0 |
| PHP, persistent MySQL connections | 9,261 | 9,121 to 9,401 | 6.74 ms | 11.75 ms | 1.01 | 0.90 | 109 µs | 50 MB | 0 |
| Rust, default memory allocator | 9,802 | 2,608 to 10,798 | 6.03 ms | 20.41 ms | 0.38 | 0.71 | 38 µs | 12 MB | 0 |
| Rust, mimalloc memory allocator | 10,432 | 8,364 to 10,679 | 5.94 ms | 10.62 ms | 0.38 | 0.74 | 36 µs | 19 MB | 0 |

## Memory with no traffic

| App | Memory |
|---|---:|
| PHP, new MySQL connection per request | 28.9 MB |
| PHP, persistent MySQL connections | 24.8 MB |
| Rust, default memory allocator | 2.1 MB |
| Rust, mimalloc memory allocator | 12.1 MB |
