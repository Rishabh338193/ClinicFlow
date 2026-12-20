# Phase H local performance report

20 December 2026 · Apple Silicon macOS · 8 logical cores · 8 GiB RAM · Node 26.15.1 · k6 2.4.0. One local Express process with Prisma, disposable embedded PostgreSQL and authenticated loopback Redis. The generator shared the host. No external requests or usage telemetry from k6.

## Measured HTTP bursts

Each cell shows requests per second, then p50 / p95 / p99 request duration in milliseconds. Each VU made one request per operation. Short bursts include startup and cache effects. Percentiles at low sample counts approximate the slowest observations. These are contention checks, not sustained capacity estimates.

| VUs | Booking | Check-in | Analytics | Call next |
| ---: | --- | --- | --- | --- |
| 10 | 113.01 · 71.07 / 77.83 / 78.81 | 178.34 · 39.66 / 52.28 / 53.34 | 323.80 · 26.97 / 28.32 / 28.51 | 320.77 · 20.19 / 27.61 / 28.17 |
| 25 | 551.26 · 33.64 / 39.86 / 40.20 | 275.60 · 57.64 / 81.59 / 84.24 | 753.56 · 22.27 / 27.90 / 28.04 | 521.28 · 32.32 / 41.94 / 42.66 |
| 50 | 598.11 · 57.90 / 73.05 / 73.81 | 339.46 · 93.13 / 133.66 / 137.36 | 801.33 · 36.02 / 53.31 / 53.53 | 365.36 · 91.07 / 117.47 / 119.48 |
| 100 | 518.60 · 135.69 / 173.20 / 174.39 | 303.30 · 213.23 / 303.78 / 310.01 | 649.51 · 80.74 / 133.89 / 134.88 | 448.57 · 150 / 193.76 / 197.03 |

- 740 requests, 378 successful operations and 362 deliberate HTTP 409 responses (48.92% of traffic). Unexpected error rate was 0% in every burst. Each booking race targeted one available slot and each call targeted one queue version. PostgreSQL confirmed one winner per race and consecutive unique tokens for all 185 check-ins.
- Each stage used a fresh clinic, doctor, patient and staff sessions. VUs within a burst shared the corresponding role session. Analytics targeted the same clinic-local day. Tests used the existing higher test-mode API budget. Production single-IP limits would throttle this pattern.
- Host CPU averaged 26.61–52.70% across individual bursts. Node CPU ranged from 44.39 to 111.25% of one core including orchestration. Peak sampled Node RSS was 331.8 MiB. RSS sampling every 25 ms can miss brief peaks and excludes k6, Docker and database processes. The 1 GiB Node and 95% host CPU guards did not trigger.
- The 100-VU check-in burst had the largest p95, 303.78 ms. Per-doctor locking intentionally serializes token assignment. Test a longer mixed workload with separate clinics before deriving capacity targets.

## Socket.IO

Real socket.io-client connections authenticated and subscribed alongside k6. Each stage respected the existing limit of 60 handshakes per IP per minute by spreading connections across windows. All sockets were connected together at call time. Timing starts at connection initiation or at the server's post-commit signal. Percentiles use nearest rank. Delivery measures invalidation receipt, excluding REST reload and painting.

| Sockets | Connect + subscribe p50 / p95 / p99 ms | Commit to event p50 / p95 / p99 ms | Received |
| ---: | --- | --- | --- |
| 10 | 27.19 / 28.51 / 28.51 | 1.44 / 1.54 / 1.54 | 10/10 |
| 25 | 30.18 / 36.65 / 36.68 | 2.81 / 2.93 / 2.95 | 25/25 |
| 50 | 33.95 / 119.16 / 119.92 | 9.12 / 9.48 / 9.51 | 50/50 |
| 100 | 148.17 / 178.02 / 178.45 | 10.11 / 10.96 / 11.02 | 100/100 |

Run from client/ with Docker available and k6 on PATH or K6_BIN pointing to the executable. Use `node tests/browser.mjs --queue --load` separately from integration tests. The harness supplies ephemeral credentials, verifies PostgreSQL's data directory and chooses the API loopback port. Do not supply an external target.
