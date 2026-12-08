# Stage Matrix: option-a-baseline-clinical (scenario3-clinical-office.js)

- Target: `https://perf-onboarding-backend-378990906760.us-west3.run.app`
- Stage Duration: `25s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 305 | 11.52 | 0% | 194.67 | 887.17 | 1693.72 | 98.11 | 8.2 | 0 | 15/0 |
| 10 | 405 | 14.23 | 0% | 504.32 | 1300.99 | 2020.23 | 114.5 | 9.5 | 0 | 12/0 |
| 25 | 375 | 12.33 | 0% | 1713.45 | 3765.49 | 5247.62 | 112.41 | 10.54 | 0 | 12/0 |
