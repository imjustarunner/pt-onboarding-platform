# Stage Matrix: option-a-tuned-shell (scenario2-auth-shell.js)

- Target: `https://perf-onboarding-backend-65v3jdyqba-wm.a.run.app`
- Stage Duration: `25s`
- Aborted Early: Safety threshold exceeded at 25 VUs (err=0%, p95=12538.25ms)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 120 | 4.42 | 0% | 652.66 | 3807.52 | 5881.8 | 309.51 | 67.76 | 1499.22 | 20/11 |
| 10 | 168 | 5.37 | 0% | 844.68 | 6282.12 | 11589.61 | 405.39 | 34.78 | 1836.37 | 20/17 |
| 25 | 264 | 6.47 | 0% | 1480.01 | 12538.25 | 21496.53 | 505.34 | 61.57 | 1697.42 | 20/43 |
