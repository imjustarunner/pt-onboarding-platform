# Stage Matrix: option-c-local-clinical (scenario3-clinical-office.js)

- Target: `http://127.0.0.1:38080`
- Stage Duration: `10s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 415 | 39.56 | 0% | 27.83 | 196.25 | 261.45 | 24.37 | 1.96 | 0 | 9/0 |
| 10 | 650 | 61.58 | 0% | 41.01 | 299.59 | 509.64 | 35.1 | 3.52 | 0 | 12/0 |
| 25 | 960 | 86.23 | 0% | 102.86 | 595.3 | 811.32 | 88.61 | 10.13 | 0 | 20/9 |
