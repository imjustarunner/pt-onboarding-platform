# Stage Matrix: option-a-tuned2-comm (scenario1-comm-heavy.js)

- Target: `https://perf-onboarding-backend-65v3jdyqba-wm.a.run.app`
- Stage Duration: `25s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 210 | 7.77 | 0% | 445.21 | 1451.58 | 2032.2 | 108.97 | 14.26 | 676.98 | 20/2 |
| 10 | 207 | 7.84 | 0% | 816.39 | 2842.54 | 3587.75 | 162.22 | 15.17 | 700.06 | 20/34 |
| 25 | 322 | 7.36 | 0% | 2751.42 | 7046.34 | 8190.27 | 164.04 | 13.96 | 695.37 | 20/3 |
