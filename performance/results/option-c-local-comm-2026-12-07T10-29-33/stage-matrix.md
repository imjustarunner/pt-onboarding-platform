# Stage Matrix: option-c-local-comm (scenario1-comm-heavy.js)

- Target: `http://127.0.0.1:38080`
- Stage Duration: `10s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 341 | 32.65 | 0% | 98.51 | 256.3 | 434.57 | 30.39 | 2.98 | 100.21 | 12/0 |
| 10 | 472 | 42.97 | 0% | 144.18 | 505.28 | 710.7 | 37.27 | 3.69 | 96.03 | 15/0 |
