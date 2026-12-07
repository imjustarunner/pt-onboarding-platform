# Stage Matrix: option-c-local-mixed (progressive-mixed.js)

- Target: `http://127.0.0.1:38080`
- Stage Duration: `10s`
- Aborted Early: No (all stages passed)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 62 | 6.14 | 0% | 61.28 | 270.6 | 296.92 | 28.9 | 3.98 | 84.29 | 1/0 |
| 3 | 177 | 16.59 | 0% | 70.51 | 249.26 | 575.14 | 32.39 | 2.85 | 92.68 | 7/0 |
| 5 | 289 | 27.47 | 0% | 78.57 | 231.94 | 776.88 | 27.23 | 3.07 | 78.89 | 10/0 |
