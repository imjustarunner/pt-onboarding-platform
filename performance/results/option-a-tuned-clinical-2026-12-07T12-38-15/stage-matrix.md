# Stage Matrix: option-a-tuned-clinical (scenario3-clinical-office.js)

- Target: `https://perf-onboarding-backend-65v3jdyqba-wm.a.run.app`
- Stage Duration: `25s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 600 | 23.08 | 0% | 157.13 | 214.83 | 590.76 | 71.85 | 8.62 | 0 | 9/0 |
| 10 | 1090 | 41.87 | 0% | 168.12 | 274.97 | 803.86 | 91.94 | 11.03 | 0 | 20/8 |
| 25 | 1245 | 47.09 | 0% | 468.88 | 715.6 | 995.01 | 128.33 | 12.74 | 0 | 20/3 |
