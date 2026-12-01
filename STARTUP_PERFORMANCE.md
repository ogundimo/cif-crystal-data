# X-ray Suite startup on Windows

The 4.0.0 portable launcher repeatedly extracts the app before it starts Electron. In this test the portable executable took a median **82,015 ms** to reach a verified search. Launching the unpacked release with the same app payload took **477 ms**. Use the installed app from Setup for regular launches. The unpacked executable was measured as the direct-launch equivalent. The installer itself was not run.

## Measurements

Each row shows five consecutive warm launches. Times are **minimum / median / maximum**, in milliseconds. The initial launch in each series is excluded. Every test used an isolated Electron profile and a fresh copy of the same SQLite backup with 5,424 indexed CIFs. A usable launch required the workspace and Quick Search form plus a successful real paginated search.

| Launch path | Native window visible | Visible to verified search | Launch to verified search |
| --- | ---: | ---: | ---: |
| Released portable 4.0.0 | 79,293 / 81,794 / 92,020 | 192 / 238 / 1,181 | 79,531 / 82,015 / 93,200 |
| Released unpacked 4.0.0 | 262 / 271 / 314 | 167 / 209 / 213 | 438 / 477 / 524 |

The two released builds had the same `app.asar` SHA-256. Both used the same localhost inspector method to isolate the profile and collect window events. The direct launch cut the median by **81,538 ms (99.4%)** and the maximum by **92,677 ms (99.4%)** in this test. The size of the improvement will depend on the machine and its filesystem state.

| Current source, local Electron | First Chromium frame | Workspace paint | Launch to verified search | Startup refresh complete |
| --- | ---: | ---: | ---: | ---: |
| Baseline with trace | see raw timings | 324 / 352 / 380 | 341 / 373 / 398 | 531 / 583 / 602 |
| Final trace | 323 / 349 / 352 | 326 / 357 / 359 | 344 / 368 / 376 | 528 / 565 / 581 |
| Vite renderer, server already running | 359 / 379 / 391 | 377 / 385 / 413 | 385 / 399 / 432 | 588 / 621 / 718 |

The local harness did not receive a native show event. It measured Chromium's first frame and the workspace paint separately. The first local production and Vite launches took 771 ms and 1,867 ms respectively. These are first-run observations, with no forced Windows cache eviction. The local before/after difference is too small to establish an application-code speedup.

## Where the time goes

- In the portable runs, the estimated start of Electron's Node runtime came **79–92 seconds after launch**. The portable launcher expands the bundle on each run. The matching unpacked release contains 8,668 files totaling about 894 MB. The application UI and database can only initialize after that step.
- One first direct launch took **16,935 ms** to reach search, with about **16,355 ms before Node initialization**. Subsequent direct launches were much faster. Windows loader and filesystem costs could account for this observation. The benchmark does not isolate Defender, SmartScreen, or other causes of that first-launch delay. Security settings were left as configured.
- In the local baseline, SQLite opened in **8–19 ms** on warm launches. The automatic CIF scan took **204–237 ms** in its existing worker and skipped all 5,424 unchanged CIFs. Search succeeded before that worker finished. The final trace confirmed one import worker and a clean exit on each launch.
- Auto Match and the editor simulation worker are created on demand. Startup opens an empty workspace and reads layout and recent-search preferences. Active searches, experimental patterns, and calculated phases are not restored on launch. No RietX startup occurred before a refinement request. The separate refinement smoke test measured about **1.59 s** from Python spawn to the server's ready signal.
- The final local runs reported the expected browser, GPU, renderer, and utility processes. The summed working sets were **435–441 MiB**, with shared pages potentially counted more than once. Five idle samples were at or below **0.05%** combined CPU. One sample reached **4.39%**. The test processes exited. No file-lock delay appeared in the SQLite timings.

## Capturing a slow launch

From the project folder, set the diagnostic flag and capture the development console:

```powershell
$env:XRAY_SUITE_STARTUP_TRACE = '1'
.\npm.cmd run dev 2>&1 | Tee-Object startup-trace.log
Remove-Item Env:XRAY_SUITE_STARTUP_TRACE
```

`XRAY_STARTUP` records contain high-resolution timestamps, stage names, and counts. They cover main startup, BrowserWindow and renderer milestones, initial DB requests, folder access, CIF worker enumeration/completion, and scientific workers or RietX when requested. The first record includes the PID and process uptime. Record the launch command and wall time as well when investigating a gap before the first record. Older release executables predate these trace points.

## Validation

- 92 focused tests passed across 10 files. Electron checks passed for the import worker, Quick Search, automatic matching, the built match worker, and HKL/Quick Match and the detachable live editor.
- The actual app imported a CIF and experimental XY file into a test profile, opened RietX 1.4.0 on request, and received HTTP 200 from its project API. The broader refinement GUI test lost its localhost connection, so that full workflow did not pass in this run.
- Both TypeScript checks and the production build passed. Vite reported the existing JSmol script notice. The full regression suite was not repeated because the changes add diagnostics and launch guidance. Startup ordering, database and scientific behavior follow the existing code paths.
- The pre-upgrade tag still resolves to `1106b0dab6092294858047b4331112ce34553506`. The bundled 1.4.0 compatibility check passed.

[Raw measurements, harnesses, and validation logs](C:/Users/mishrav/.codex/visualizations/2026/11/02/01a19cc7-39ad-74f1-8673-fb27f8013cba/startup-study/)
