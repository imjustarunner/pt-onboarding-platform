# Stage Matrix: option-a-baseline-comm (scenario1-comm-heavy.js)

- Target: `https://perf-onboarding-backend-378990906760.us-west3.run.app`
- Stage Duration: `25s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 210 | 7.5 | 0% | 525.55 | 1331.91 | 2104.09 | 145.87 | 11.72 | 550.35 | 14/0 |
| 10 | 274 | 8.45 | 0% | 979.51 | 2437.37 | 2961.25 | 141.42 | 11.81 | 534.51 | 20/5 |
| 25 | 322 | 8.14 | 0% | 2473.61 | 5950.1 | 6980.35 | 204.26 | 14.05 | 536.42 | 20/1 |
