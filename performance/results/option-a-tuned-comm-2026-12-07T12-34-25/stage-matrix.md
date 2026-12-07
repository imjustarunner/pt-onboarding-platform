# Stage Matrix: option-a-tuned-comm (scenario1-comm-heavy.js)

- Target: `https://perf-onboarding-backend-65v3jdyqba-wm.a.run.app`
- Stage Duration: `25s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 175 | 6.34 | 0% | 518.48 | 1984.93 | 2295.83 | 207.12 | 13.61 | 1730.15 | 16/0 |
| 10 | 207 | 6.17 | 0% | 1022.29 | 3724.72 | 4360.92 | 347.31 | 17.91 | 3382.41 | 20/18 |
| 25 | 316 | 7.06 | 0% | 2694.7 | 7265.14 | 9118.51 | 527.96 | 45.37 | 3598.55 | 20/20 |
