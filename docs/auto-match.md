# PXRD Auto Match

Auto Match is a screening tool, not refinement or a phase-identity probability.
It compares every phase in the current database answer set, fetching additional
search pages without forcing the user to scroll. Selection does not rerun ranking.

The numerical work runs in a renderer Web Worker. Structure factors are calculated
once per candidate and reused from the workspace reflection cache when available.
The bounded cache holds 256 phases. Unavailable structures remain in the table with
zero scores and an explanatory tooltip. Loading and ranking can be cancelled;
results from an invalidated session cannot replace the current table.

Experimental preprocessing operates on a copy: a sliding morphological opening
estimates the baseline, three-sample smoothing assists local-maximum detection,
and prominence/noise thresholds plus 0.12° minimum spacing reject tiny maxima.
The processed data is cached for repeated matching against the same dataset.
Displayed experimental intensities remain unchanged.

Stage 1 compares significant peak lists within the shared experimental/5–80° range.
Intensities normalize independently. Sparse candidate pairs within 3 × 0.12° are
ordered by Gaussian position compatibility. Deterministic greedy one-to-one
assignment avoids a dense assignment matrix and additional dependencies. This is
an approximation to global optimal assignment, particularly for crowded patterns.
The score combines position (50%), experimental coverage (25%), calculated coverage
(15%), and assigned intensity cosine similarity (10%).

Only the top 10 stage-1 candidates receive full-profile cosine scoring. Experimental
baseline-corrected data is linearly interpolated onto the existing calculated grid.
Raw combines peak score (75%) and profile similarity (25%); other candidates retain
their stage-1 score. Tooltips distinguish these scoring levels.

Only the top 5 stage-1 candidates are optimized. A coarse search (0.20% cell,
0.05° offset) followed by a local fine search (0.05%, 0.01°) stays inside ±2% cell
scale and ±0.30° offset around the original structure. It reuses Quick Match's
physical reciprocal-lattice transformation and existing reflection intensities.
Trials use peak scores; a profile is generated only for the best solution. If the
combined score would decrease, the original solution is retained. Match sorts
descending, then Raw, then entry ID for deterministic ties.

Raw always uses original CIF parameters, regardless of manual display adjustments.
Selecting a ranked row applies its stored adjustment once to that displayed phase;
subsequent manual edits to a retained phase are preserved. CIFs, database records,
structure models, and refinement inputs are unchanged. Preferred orientation,
mixtures, background, overlapping peaks, broadening and limited calculation range
can all affect screening quality; inspect the overlay before refinement.

Constants and score weights are centralized in `src/renderer/src/autoMatch.ts`.
Focused numerical tests: `./npm.cmd test -- src/renderer/src/autoMatch.test.ts`.
Focused Electron UI test: set `CIF_UI_RUNNER=scripts/auto-match-ui-electron.cjs`
and run `./npm.cmd run test:ui`.
