# Stage Matrix: option-a-baseline-shell (scenario2-auth-shell.js)

- Target: `https://perf-onboarding-backend-378990906760.us-west3.run.app`
- Stage Duration: `25s`
- Aborted Early: Safety threshold exceeded at 25 VUs (err=0%, p95=10732.27ms)

| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 120 | 4.22 | 0% | 495.22 | 4001.64 | 7355.52 | 143.28 | 11.23 | 373.01 | 17/0 |
| 10 | 198 | 6.53 | 0% | 489.07 | 5225.01 | 10011.47 | 209.43 | 19.4 | 297.43 | 20/23 |
| 25 | 258 | 6.92 | 0% | 1280.2 | 10732.27 | 26405.68 | 491.85 | 32.34 | 255.1 | 20/14 |
