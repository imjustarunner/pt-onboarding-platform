# Stage Matrix: option-a-scaled-mixed (progressive-mixed.js)

- Target: `https://perf-onboarding-backend-65v3jdyqba-wm.a.run.app`
- Stage Duration: `25s`
- Aborted Early: Safety threshold exceeded at 50 VUs (err=0%, p95=12954.73ms)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 223 | 7.78 | 0% | 818.29 | 2887.12 | 3814.76 | 170.76 | 11.97 | 1320.47 | 12/35 |
| 25 | 338 | 10.43 | 0% | 427.89 | 6698.55 | 13076.09 | 240.48 | 19.19 | 1522.6 | 12/5 |
| 50 | 388 | 9.78 | 0% | 843.46 | 12954.73 | 25606.53 | 531.56 | 56.57 | 1613.4 | 12/31 |
