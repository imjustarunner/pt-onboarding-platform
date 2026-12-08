# Stage Matrix: option-a-tuned2-shell (scenario2-auth-shell.js)

- Target: `https://perf-onboarding-backend-65v3jdyqba-wm.a.run.app`
- Stage Duration: `25s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 222 | 8.27 | 0% | 426.54 | 1322.43 | 2531.49 | 135.54 | 26.71 | 617.32 | 20/12 |
| 10 | 306 | 10.93 | 0% | 580.85 | 2035.39 | 3152.93 | 157.56 | 19.04 | 867.99 | 20/32 |
| 25 | 354 | 11.46 | 0% | 981.76 | 5340.77 | 8411.36 | 205.61 | 27.08 | 716.18 | 20/24 |
