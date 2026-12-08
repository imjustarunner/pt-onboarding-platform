# Stage Matrix: option-c-local-auth (scenario2-auth-shell.js)

- Target: `http://127.0.0.1:38080`
- Stage Duration: `10s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 318 | 30.28 | 0% | 73.02 | 381.11 | 851.52 | 35.24 | 4.83 | 52.08 | 20/13 |
| 10 | 462 | 42.25 | 0% | 100.02 | 683.49 | 1367.2 | 55.88 | 6.36 | 43.07 | 20/5 |
| 25 | 624 | 52.33 | 3.04% | 113.34 | 1963.87 | 4737.36 | 85.42 | 12.35 | 49.35 | 20/50 |
