# X-ray Suite
## User manual
Desktop 1.1.0 • RietX 1.4.0 • Revised 8 October 2026

Import and search crystal structures, compare powder diffraction patterns, refine single or multiple phases, and prepare reproducible results.

This guide describes the current X-ray Suite desktop interface. The refinement engine is RietX 1.4.0, with desktop additions for live plots, phase labels, range controls and cycle comparisons. Instructions for older CIF Crystal Data windows and legacy checkpoint files are superseded by this guide.

The manual opens locally through the main application's Manual button in your system PDF viewer. Internet access is needed only for external references, not for reading this document or using the bundled refinement engine.

> Start with Chapter 1 for a complete first run. Chapters 7-13 explain the refinement controls and how to interpret their results. Chapter 18 identifies the pinned RietX sources used for the technical guidance.

---
# 1. A complete first workflow
## From CIF to a reviewed fit
1. Launch X-ray Suite. Quick search opens automatically; close it temporarily if the library is empty.
2. Choose Import CIFs… in the main toolbar and select the folder containing your CIF files. Review the import results, including failures.
3. Open Quick search, enter a chemical or crystallographic criterion, run the search and select a result. Check the formula, cell, space group and structural information.
4. In the simulated PXRD panel, choose the wavelength used for your measurement. Import the experimental pattern with Import Exp. Compare peak positions before attempting refinement.
5. For a mixture, select each candidate structure and use Keep to retain its simulated pattern. Remove candidates that do not belong in the refinement.
6. Open Refine and select Rietveld, Le Bail or Pawley. If several experimental patterns are loaded, select the one to fit. A separate refinement window opens with the project prepared.
7. In Model, check the phases, wavelength, geometry and profile settings. The starting instrument defaults are assumptions, not settings recovered from your diffractometer.
8. Set Fit Range if only part of the scan is appropriate. In Plan, choose a suitable staged plan or review the existing one. Run the fit and watch the calculated and difference curves.
9. When the fit stops, inspect Report, the residual, parameter changes and any warnings. Converged describes the numerical termination; it does not establish that the structural model is correct.
10. Open Work Folder and preserve the project and its inputs. Use Export Plot for a final figure or numerical snapshot after the intended fit has completed.

## Before the first run
Confirm that angles are 2θ in degrees, the wavelength is in Å, and the structure corresponds to the specimen. A cell from a different temperature, an incorrect radiation setting or an unmodeled phase can prevent a meaningful fit.

> Do not free every parameter at once. Establish scale/background and peak positions first, then profile shape, and only then structural or specialized corrections that the data can support.

---
# 2. Installation, opening and local data
## Open the appropriate desktop build
Use the Windows executable or the macOS application supplied for your operating system and processor. A packaged distribution includes its refinement runtime; users do not need a separate Python or RietX installation. Source checkouts require the development setup described in the repository README.

Close the previous application before opening an updated build. The product is now named X-ray Suite; internal storage may still use the earlier cif-crystal-data identifier. This is expected and avoids abandoning existing data.

## Main workspace
The main window combines the CIF library, search results, compound information, a structure viewer and simulated PXRD. Select a result to update its associated views. Resize the workspace dividers when a table or plot needs more room.

| Action | What it does |
| Import CIFs… | Scans the selected folder and subfolders for CIF structures. |
| Refresh CIFs | Rescans the remembered folder for new or changed files. |
| Quick search | Opens the chemical and crystallographic search dialog. |
| Manual | Opens this PDF in the system's associated PDF viewer. |
| About | Shows application identity and version information. |

## Preserve the right files
Keep the original CIFs and experimental files, the local library if you need its indexed contents, and complete refinement work folders. A figure alone is not a recoverable refinement project. Removing an overlay from a plot does not delete its original measurement file.

On Windows, desktop refinement projects are normally created below %APPDATA%/cif-crystal-data/refinements/. Each run workspace has its own identifier. Prefer Work Folder to locate the exact active project rather than guessing its identifier. The project is stored as refinement.rex together with copied inputs and associated records.

## PDF viewer behavior
Manual uses the operating system's default PDF application. If no viewer opens, first check that the new manual is present in the application's docs resources and that the operating system has a PDF association. Restart X-ray Suite after updating application files. The manual is not a web page and does not require an online account.

---
# 3. Import and maintain a CIF library
## Import a folder
Choose Import CIFs… and select a directory. The importer scans recursively. Successful structures become local database records; files that cannot be read are reported individually so that one malformed CIF does not stop the whole batch.

Review the failure list before assuming the library is complete. Correct invalid source data and import again. Missing cell dimensions, incomplete atom data or unresolved symmetry may allow partial metadata while limiting diffraction simulation or refinement.

## Updates and identity
Records are deduplicated by filename; importing another file with the same filename can update the existing record. Give distinct structures distinct filenames. Files containing several data_ blocks can produce several structure records, while retaining their shared physical source file.

Refresh CIFs checks the remembered folder. Path, modification time and file size are used to skip unchanged files. After changing a CIF outside the app, refresh or reimport it so that the stored structure reflects those edits.

The library retains available cell lengths and angles, symmetry information, atom coordinates, occupancies, displacement parameters, wavelength and bibliographic metadata. Imported metadata is only as complete and reliable as the source CIF.

## Sources, exports and missing files
Keep the source directory accessible. Where an original CIF is unavailable, the refinement preparation code can reconstruct a structure from stored crystallographic information. Treat that reconstruction as a derived input and retain the notice and exported project inputs with your records. It may not reproduce every annotation in the original file.

Export CIF is for saving the selected structure's CIF representation. Check whether an export came from the source block or reconstructed stored data when provenance matters. Do not assume that an imported database record automatically tracks later edits to the external file.

## Clear with care
The library-clearing action removes imported records after confirmation; it is different from clearing a search or removing a plotted curve. Original input files should be maintained as a separate archive. For a backup, close the app before copying its database files and preserve the entire chosen refinement work folder after fitting has stopped.

---
# 4. Search and inspect structures
## Build a query
Open Quick search. Use the element selector for chemical criteria, then add crystallographic restrictions only as needed. Available criteria include the number of elements, space-group number or symbol, reference information, structural-study level and cell-length ranges.

The element criterion boxes combine as AND conditions; alternatives within a box are OR choices. Use the exclusion control when the selected elements must be absent. For example, a box containing Sm and a second containing Se requests both criteria; putting alternatives into one box broadens that part of the query.

Use periodic-table group or period selection when appropriate. Unavailable elements are shown differently from those represented in the current library. Read the query summary before searching, especially when exclusions are active.

## Run and refine the search
1. Start with one or two criteria and run Search!.
2. Select a result and inspect its formula and crystallographic details.
3. Add cell or symmetry restrictions if there are too many candidates.
4. If there are no results, remove constraints one at a time. Check units and whether the requested elements were actually imported.
5. Sort results by a relevant column and load additional results when available. A currently displayed subset is not necessarily the entire answer set.

Recent searches help repeat a query. Clear all resets the query; it does not remove imported structures. An empty results panel before searching does not mean the database itself is empty.

## Structure and reference checks
The compound panel brings together the formula, cell, symmetry and available source information. Bibliographic links can lead to DOI, publication or structure resources and may require internet access or institutional access. A link is not a guarantee that the linked article is freely available.

Use the JSmol viewer to inspect the unit cell, axis directions and larger cell blocks. Coordination polyhedra and ball-and-stick connections are visualization aids derived from geometric criteria; they are not independent evidence of chemical bonding. Check occupancies and displacement parameters in the structural record before interpreting a simulated pattern.

---
# 5. Compare experimental and simulated PXRD
## Set the simulation
Select a CIF result to preview its calculated powder pattern. Choose the wavelength that matches the experiment and adjust the simulated peak FWHM if needed for visual comparison. This FWHM changes the preview broadening; it is not a substitute for refining the instrument profile parameters.

Keep retains a simulated candidate while another result is selected. Up to five kept simulations plus the current preview can be present. Their colored labels identify the curves. Remove a candidate with its × control when it should no longer be compared or sent to refinement.

## Import measured data
Import Exp. supports text angle-intensity files (.xy, .txt, .csv, .dat) and supported instrument formats (.xrdml, .ras, .rasx, .raw). Up to five experimental patterns can be loaded for comparison. Each pattern has its own label and remove control.

For text input, supply two numeric columns: 2θ in degrees followed by intensity. Use decimal points and whitespace or comma separators. Recognized headings and comment lines are allowed. A simple example is:

```
2theta intensity
10.000 120
10.020 127
10.040 142
```

The desktop importer limits input files to 10 MB and 200,000 points. Supported binary/XML conversions are performed locally. RAW 1.01 and RAW 4 are supported variants; not every file with a .raw extension has one of those formats. Multiscan or multirange instrument files may be rejected: export a single scan instead. Compressed RASX data also has an expanded-size limit.

## Comparison is not refinement
The comparison display can normalize patterns for visibility. Refinement uses the measurement intensities prepared for the selected experimental pattern, not the apparent height of a normalized overlay. Check positions, relative intensities and unmatched peaks, but do not infer phase fractions from normalized preview heights.

Export .xy saves a simulated profile, with the optional header setting. Export Plot provides styled images and numerical snapshots. Experimental overlays are session views, not new entries in the CIF structure library.

---
# 6. Prepare a refinement project
## Choose inputs and method
With the candidate phases visible in the PXRD panel, open Refine and choose a method. If several experimental scans are loaded, choose the one to fit. The desktop prepares a project using the selected phase structures and a copy of the measured pattern, then opens the RietX refinement window.

| Method | Intensity treatment | Appropriate use |
| Rietveld | Reflection intensities come from the structural model. | Refine a defensible structure and, for mixtures, evaluate phase fractions. |
| Le Bail | Reflection intensities are extracted iteratively. | Test a cell, symmetry and profile without relying on atomic intensities. |
| Pawley | Individual reflection intensities are fitted parameters. | Profile/cell fitting with explicit intensity parameters. |

Le Bail and Pawley do not determine atomic coordinates or structural phase scales from the measured intensities in the same way as Rietveld. RietX holds mode-incompatible parameters fixed. A good profile fit in these modes does not validate the atomic structure or provide Rietveld weight fractions. [R1, R2]

## Inspect the starting model
In Model, inspect each formula-labelled phase, its space group, cell and atomic sites. Verify the wavelength and radiation configuration. Check sample geometry and instrument parameters against the measurement. The desktop's starting Bragg-Brentano geometry and 250 mm radius must be changed when inappropriate.

The GUI project is a working copy; editing it does not rewrite your original library CIF. Formula labels make phases easier to recognize, and atom-site labels identify the sites within a phase. Duplicate formulas may carry an additional identifier to distinguish separate entries.

## Work folder and reopening
Work Folder opens the active workspace. Preserve the complete refinement.rex project and its associated files; it is not a legacy .checkpoint.json file. Open… provides the native project opening workflow for an existing project. Read the project's current mode, phases, selected history state and fit range before restarting a reopened analysis.

> A restored parameter state is not necessarily a stored calculated pattern. After checkout or restoration, run refinement again when the GUI indicates that no fitted curves are available.

---
# 7. Find your way around refinement
## Top bar and display
The top bar identifies the data, point count and fitting mode, and displays Rwp and GoF when available. The stage/status indicator describes the current run. Run starts fitting; Cancel requests that the active calculation stop. Give cancellation time to reach a safe computation boundary.

Split and Full change the working layout. Simple and Advanced affect the level of parameter detail shown. The desktop follows the system theme; there is no separate theme selector. Getting started can be dismissed when it is no longer useful.

| Tab | Primary purpose |
| Parameters | Inspect values, filter parameter paths and choose which eligible parameters may vary. |
| Plan | Select or edit the ordered refinement stages; run one stage or the complete plan. |
| Peaks | Inspect the available peak/reflection information. |
| Model | Edit structure and instrument settings and inspect the structure view. |
| Text | Inspect or edit the underlying project document. |
| Series | Work with sequences of patterns where the native workflow supports them. |
| Report | Review diagnostics, discrepancies and limits on interpretation. |
| History | Inspect and restore recorded model states. |
| Build | Inspect the engine/build information for this installation. |

## Parameters and constraints
An enabled vary checkbox permits a parameter to move in the next fit. Fixing a parameter keeps its value constant. Some parameters are held by symmetry, constraints or the selected method; a missing or disabled checkbox does not necessarily indicate an error. Advanced mode exposes additional held-parameter information. Filter by words or parameter-path patterns to narrow a long list. [R2, R3]

## Text, console and autosave
Project edits are saved by the native GUI. Use Text only when you understand the project schema and validate the resulting model before a long run. The console records stages, evaluations and termination details; expand it to diagnose a failed or cancelled run. Do not interpret every live evaluation as an accepted improvement.

Closing the refinement window ends its active desktop session. Prefer Cancel and wait for completion before closing or copying a working project. Use the RietX documentation for advanced Series and project-document operations; those workflows are broader than the desktop quick-start path. [R1, R4]

---
# 8. Fit Range, exclusions and plot navigation
## Set the fitting interval
Fit Range sits beside Show plot controls at the top right of the plot. Hover over Fit Range to see the current interval. Click it to open the transparent editor, enter From and To, and choose Set. Typed limits must be integers and From must be less than To. Applying the values closes the editor and leaves the compact button.

The original scan endpoints can be fractional angles. An integer entered by the user is a selection boundary, not a request to resample the data onto integer angles. The small channel count below Fit Range tells you how many measured points are currently included.

## Select graphically
Open Fit Range and select range or exclude. The editor closes so the next drag on the plot can select an interval. Range changes the fitting window; exclude masks the selected region. Press Escape to leave an armed selection mode. Record why any measured region is excluded.

All resets the explicit fitting bounds to the complete experimental range. Explicit excluded regions are a separate mask: inspect and remove those separately if the aim is to include every point. Check the fitted-channel count rather than relying only on how wide the plot looks.

## Zoom without changing the fit
Outside selection mode, drag a zoom region or use the plot's zoom interactions to inspect peaks. Double-click resets the view. The horizontal extent is bounded by the measured experimental pattern, preventing empty margins beyond its first and last angles.

The main intensity scale follows the visible region. Its lower extent uses the lower observed or calculated intensity in that region; outward zoom is limited to 110% of the highest relevant intensity. The difference panel uses its own scale. Display transformations such as square root or logarithm change how intensities are drawn, not the fitted measurements.

## Recognize masks
Grey data and shaded regions identify measurements excluded by the active fitting interval or exclusions. Included observed points should retain their normal appearance. If unexpected greying remains, inspect the interval, explicit exclusions and channel count before running again. Zooming the view alone is not the same action as excluding data.

> Comparisons of fit statistics are most meaningful with the same data, fit interval, exclusions and weighting. A lower Rwp after removing difficult regions is not evidence of an improved structural model.

---
# 9. Read the live plot and phase labels
## The three plot regions
The upper region shows observed points with calculated and background curves when available. Reflection marks below it show allowed Bragg positions, with a separate row for each phase. The lower panel displays the difference or selected residual view.

On the light theme, observed points are dark, the calculated profile is orange, the background is brown-toned and the residual is grey. Phase reflection colors are separate from these curve colors. Live fitting updates the profile during calculation; final values and diagnostics should be read after termination.

## Phase colors and percentages
After a Rietveld result provides quantitative phase analysis, the phase with the largest weight fraction is red, the next is blue and the third is green. Additional phases use further distinct colors. Phase labels and reflection lines share their phase color. Colors can change after a new result changes the abundance ranking.

Before quantitative fractions are available, colors identify phases without proving their abundance. A formula can appear as O₂Se₁Sm₂ [16.99%]. The bracketed number is the modeled crystalline weight percentage when available. See Chapter 13 for its assumptions and limitations.

## Hover readout
The strip above the plot reports the cursor's 2θ, d-spacing, observed, calculated and background intensity, and normalized residual when available. Phase-specific readouts follow the formula and percentage with the nearby reflection's Miller indices and angular offset. Missing values are shown as a dash rather than a fabricated number.

## Show plot controls
Controls start hidden. Show plot controls and Hide occupy the same anchor position. The transparent control group can be moved using its blank drag area; double-click that area to return it to the default position. Its available choices include:

| Control | Meaning |
| Δ/σ | Residual normalized by the measurement uncertainty. |
| Δ | Unnormalized observed-minus-calculated residual. |
| Σχ² | Cumulative weighted squared residual. |
| lin / √ / log | Intensity display transformation. |
| Curve and phase buttons | Toggle the corresponding plotted series. |
| data only | Simplifies the displayed data view. |

The point-count message describes decimation used for responsive drawing. A live preview may contain fewer samples than the full measurement. Inspect and export the completed fit when preparing a final result.

---
# 10. Run a staged refinement
## Establish a stable model first
A staged plan frees related groups in a deliberate order. In the standard progression, scale/background settle before cell and profile parameters, followed by structural and specialized corrections. Later stages can retain parameters freed by earlier stages. Read the stage's parameter patterns before running it. [R1, R2]

1. Check the phases, wavelength, geometry, measurement and fit interval.
2. In Plan, select an appropriate preset. Review its description and the parameters it frees.
3. Run one stage when diagnosing a particular group, or Run all for the chosen sequence.
4. Watch peak alignment, peak widths and the residual. Expand the console if progress appears stalled.
5. Inspect each completed stage and the final Report. Revise one related aspect of the model at a time.

## What to free and when
Scale and background control broad intensity agreement. Cell and zero shift affect positions, but can be correlated. Profile terms control peak shapes. Atomic coordinates, occupancies and displacement parameters are meaningful only when a structural model and sufficient intensity information support them.

Do not compensate for a wrong wavelength or missing phase by adding many free profile or structural parameters. Avoid using a highly flexible background to absorb genuine peaks. If occupancy and scale both vary without adequate constraints, their correlation may make the result poorly determined.

## Termination is information
Converged indicates that a solver stopping criterion was satisfied. max_iter indicates an iteration limit, not automatically a valid or invalid structure. Cancelled or failed runs need inspection of their last accepted state and log. A flat cost can mean a stable solution, a poor starting point or parameters that the data cannot distinguish.

## Practical diagnostic sequence
If all peaks are displaced similarly, verify zero offset and geometry. If displacement varies systematically with angle, inspect wavelength, cell and sample displacement. If positions match but widths do not, inspect profile terms. If isolated intensity mismatches remain, examine structure, preferred orientation, omitted phases and experimental artifacts before adding corrections.

> Use Report as evidence, not as an automatic instruction to alter the model. A report may decline to attribute a discrepancy when its assumptions or diagnostic gates are not satisfied. [R5]

---
# 11. Parameter changes and cycle history
## Read the comparison panel
The panel above the plot compares Before and After values with their refinement status. Changed only is enabled by default. It uses the underlying values and vary-state changes; two values that round to the same displayed number can still qualify as changed.

The layout uses up to three compact tables, with the first three phases assigned to separate columns when space permits. Independent cell parameters are ordered a, b, c, α, β, γ at the top. Symmetry-held or equivalent redundant cell entries are skipped; not every structure needs six independent lattice entries. Other parameters follow. The default panel height accommodates six data rows; narrower windows can rearrange the columns.

## Short, readable names
| Display example | Underlying meaning |
| Ga₁O₁Se₅Sm₃ · a | The a lattice parameter of that phase. |
| Ga₁O₁Se₅Sm₃.Sm1.biso | Isotropic displacement parameter of site Sm1. |
| zero.shift | Instrument zero-shift parameter. |
| u, v, w, x, y | Instrument profile terms, not atomic coordinates in this context. |
| sample_displacement | Geometry sample-displacement parameter. |
| bgr.c[0] | Background coefficient c0. |

Background coefficients are grouped under a collapsed Background entry. Click it to inspect the individual changes. Hover a value or parameter label for fuller precision or its underlying path where provided.

## Precision and uncertainty
Before and After values are displayed to four decimal places. When an estimated standard deviation is available, compact brackets give uncertainty in the last displayed decimal place: 3.9266 [27] means 3.9266 ± 0.0027. [<1] indicates a positive uncertainty too small to represent as a whole last-place unit at this precision. Missing uncertainty is omitted; it does not mean zero uncertainty.

Fix and Free describe the before/after vary state. Display rounding does not modify the stored parameter or the values used by the engine.

## Restore a cycle
Choose a recorded cycle from the selector, inspect its Before and After states, then use Restore before or Restore after. Restoration checks out a model state through native history. It does not guarantee that the corresponding curves remain available: run again to obtain a fit for the restored state. Keep the project when comparing several cycles. [R4]

---
# 12. Parameter reference
## Structure, atom sites and symmetry
| Parameter | Interpretation and checks |
| a, b, c | Unit-cell lengths in Å; symmetry may tie or fix entries. |
| α, β, γ | Cell angles in degrees; many lattices constrain one or more. |
| Site x, y, z | Fractional coordinates relative to the unit cell. |
| occ | Site occupancy; use chemical and crystallographic constraints. |
| biso | Isotropic atomic displacement B, normally in Å². |
| dof.0, dof.1, … | Independent positional degrees of freedom allowed by site symmetry. |
| scale | Structural intensity scale; not a percentage by itself. |

A dof index is an index into a site's symmetry-allowed coordinate basis. It is not universally x, y or z, nor an atom number. Values can be displacement coordinates relative to a reference site rather than absolute fractional positions. Reanchoring during fitting can change the representation without changing the physical site. [R3]

In the example Ga₁O₁Se₅Sm₃ structure examined for this guide, Sm1 had independent x and z motion represented by dof.0 and dof.1, while y was fixed at 0.25. In the example O₂Se₁Sm₂ structure, Sm1's sole degree of freedom was z. These examples apply to those structures and settings only; inspect the site and symmetry before using that interpretation elsewhere.

## Instrument and profile
Zero shift adjusts the angular origin. Sample displacement, transparency and axial terms represent geometry-dependent effects; use the units shown beside each control. Sample displacement is a physical geometry term and should not be treated as an interchangeable name for zero shift.

Profile u, v and w govern the Gaussian angular-width contribution in the chosen profile model; x and y govern Lorentzian contributions. Their interpretation and units follow the selected RietX profile. Size and strain terms describe additional phase broadening. Instrument broadening, sample broadening and peak overlap can be strongly correlated. Calibrate the instrument with a suitable reference before interpreting size or strain quantitatively. [R6]

## Background and specialized corrections
The background model and its number of terms determine the available coefficients. Increasing the term count changes the model, not merely a display preference. Extinction, preferred orientation and other corrections should be introduced only for an appropriate physical reason. Check the native model and technical documentation before changing advanced terms. [R3, R6]

---
# 13. Multiphase refinement and phase fractions
## Prepare and distinguish phases
Retain the relevant simulated structures before launching refinement. The desktop accepts up to six distinct candidate phases from the kept patterns and current preview. Verify every formula, cell and space group in Model. Selecting a tab or label identifies a phase; it does not establish that the phase is present.

Fit the mixture against one selected experimental scan. The calculated curve represents the combined model, while separate Bragg rows show which phase can contribute at each angle. Strong overlap makes visual assignment and abundance estimation less certain. Missing peaks can indicate an omitted phase, a wrong cell or experimental contamination.

## Meaning of the percentage
For a suitable Rietveld result, RietX computes normalized crystalline weight fractions using the phase scale together with unit-cell contents, mass and volume. In Hill-Howard notation, the proportional contribution is S × Z × M × V and each phase is normalized by the sum over modeled phases. Raw scale values alone must not be read as percentages. [R7]

The desktop label uses RietX's weight_fraction result, displayed as a percentage in brackets after the chemical formula. The same fractions determine the majority/minority color ranking. The displayed fraction is the uncorrected result; a separately available microabsorption-corrected fraction should not be confused with it.

## What normalization does not establish
Fractions sum over the modeled crystalline phases. They do not automatically measure amorphous content, unidentified material or an unmodeled phase. A two-phase result totaling 100% does not prove the sample contains only those two phases. Absolute amorphous quantification needs an appropriate experimental and analytical method, such as a suitable standard-based approach.

Preferred orientation, microabsorption, overlapping peaks, inaccurate structures, occupancies and poorly known background can bias phase fractions. Report these assumptions with any quantitative claim. Do not infer weight percentages from Le Bail or Pawley intensity extraction as if it were a structural Rietveld quantification.

## Review before reporting
Check that each phase accounts for distinctive reflections and has a plausible refined structure. Compare the final calculated pattern over the whole fitted range. Inspect phase uncertainties and correlations where available in the result/report; the short percentage label alone is not an uncertainty statement. Preserve the full project and identify the exact cycle used for the reported fractions.

---
# 14. Statistics, uncertainty and diagnostics
## Read Rwp and GoF together
Rwp is a weighted profile residual, shown as a percentage in the GUI. It compares observed and calculated intensities across included data. GoF compares weighted misfit with the expected statistical scale and depends on the weighting and effective degrees of freedom. Consult the pinned engine's statistics definition when reproducing a reported number. [R5, R8]

A lower Rwp can result from a better model, a changed fitting interval, altered weighting or more flexible parameters. Compare equivalent data selections. A GoF near one is meaningful only if the uncertainty model is appropriate; it is not a universal pass/fail threshold.

## Residual shape matters
| Observation | Checks to consider |
| Systematic offsets at many peaks | Wavelength, zero shift, cell and sample geometry. |
| Width-dependent positive/negative features | Instrument profile, size/strain and overlap. |
| Isolated missing peaks | Additional phases, contamination or incorrect symmetry. |
| Smooth residual curvature | Background model and measured background treatment. |
| Large localized intensity disagreement | Structural model, orientation, occupancy or absorption. |

These are diagnostic possibilities, not unique explanations. A plotted discrepancy does not identify one cause by itself.

## Standard deviations are conditional
An estimated standard deviation is derived under the fitted model and statistical assumptions. It does not include every systematic error from sample preparation, calibration or omitted physics. A missing or very large uncertainty, extreme correlations or parameters pinned at bounds can indicate weak identifiability.

Tied or constrained parameters need special interpretation: their displayed uncertainty can depend on the independent parameterization. Fixed parameters are not independently estimated just because they have a numerical value. Preserve full precision in the project; the four-decimal table is a readable summary.

## Report and history
Report can organize misfit regions, unmatched peaks, parameter identifiability and model-based diagnostic evidence. Some sections are absent when prerequisites are not met. Read abstention reasons and diagnostic gate failures before acting on a proposed explanation. Suggestions are advisory; they do not replace checking the physics. History records the model states that allow you to compare or restore an earlier choice. [R4, R5]

---
# 15. Export plots and numerical data
## Capture the intended result
Choose Export Plot from the relevant PXRD or refinement window. It opens an independent editor containing a snapshot. A later refinement does not silently update that snapshot. For a final figure, wait for completion and open a fresh export window.

1. Set width and height in inches. For raster output, choose resolution. The current export preset is 5 × 5 inches at 600 dpi; confirm the fields before saving.
2. Select a format. Check the preview's aspect ratio and the intended X/Y limits.
3. Use the available axis, label and font controls to set titles, tick formatting and readable text sizes.
4. Open Curve appearance… and select the curve before editing its color, line or marker style and visibility.
5. Position the legend and available statistics away from peaks. Verify that phase colors and labels remain interpretable.
6. Choose Save plot…, select a destination, confirm the saved message and inspect the resulting file.

| Format | Best use and behavior |
| PNG | Lossless raster image for reports and presentations. |
| JPG | Compressed raster image; inspect fine lines for artifacts. |
| TIFF | Raster workflows requiring TIFF and resolution metadata. |
| SVG / PDF | Vector artwork; remains sharp when scaled. DPI does not increase vector detail. |
| CSV | Snapshot data for numerical analysis, not a styled image. |

## Dimensions and data limits
Raster pixel dimensions equal inches × dpi on each axis. A 6 × 4 inch image at 300 dpi is 1800 × 1200 pixels. The editor allows width 4-24 inches, height 3-18 inches and resolution 72-1200 dpi, subject to a 40-megapixel raster limit. Reduce dimensions or dpi if that limit is exceeded.

The preview fits its on-screen area and is not a promise of physical print size. Full pattern restores the complete captured X extent; inspect Y limits independently. Export presentation changes do not modify refinement parameters.

## Understand CSV
Refinement CSV exports the snapshot's profile data and a separate list of exact Bragg angles; the reflection list is not row-aligned to the profile sampling grid. Blank cells pad shorter lists. In this build the reflection header reads Bragg Refelctions. Plot zoom and styling do not crop the refinement CSV.

Simulated-pattern CSV uses separate angle/intensity pairs on the curves' own grids and exports visible curves. Export .xy is a separate simulated-profile export. Live snapshots may be decimated; prefer completed-fit data for detailed analysis.

---
# 16. Save, restore and reproduce a result
## A useful analysis record
Preserve the original experimental measurement, source CIFs, instrument/radiation settings, the complete refinement work folder, and the final exported figures or numerical snapshots. Identify the method, fitting interval, excluded regions, selected plan and exact final cycle.

The desktop prepares copied inputs in its work folder. The native .rex project stores the working model and history. The desktop also records cycle comparisons for its Before/After panel. Keep associated files together rather than selecting one convenient-looking file and discarding the rest.

## Restore deliberately
Use the Parameter changes cycle selector and Restore before/after for a comparison cycle, or History for the native model-state tree. Review the restored values and vary flags. If fitted curves disappear or a no-fit message appears, rerun the model: a history checkout restores parameter state, not necessarily a cached fit. [R4]

To compare two modeling choices, start from a known recorded state, change one related group and run again using equivalent observations and weights. Keep both history branches when they address different hypotheses. A favorable rounded table or a lower headline residual alone is not enough to choose between them.

## Reopen after a restart
Use Open… in the refinement window to open the saved native project through its project selection workflow. Confirm that its experimental data and phase inputs resolve. Check the active history state and run again if necessary. The earlier standalone GUI's Load checkpoint and Resume refinement instructions do not describe the current integrated workflow.

## Suggested reporting record
| Item | Record |
| Software | X-ray Suite 1.1.0; RietX 1.4.0; build/commit when available. |
| Measurement | File, radiation/wavelength, geometry and sample conditions. |
| Model | Phases, source CIFs, constraints and corrections. |
| Refinement | Method, stage plan, fit limits, exclusions and uncertainty model. |
| Result | Termination, statistics, diagnostics, uncertainties and chosen cycle. |
| Quantification | Modeled crystalline basis and relevant phase-fraction assumptions. |

Back up projects after fitting has stopped. An exported PDF plot or screenshot is a presentation artifact, not a replacement for the numerical model and provenance.

---
# 17. Troubleshooting
| Symptom | What to check or do |
| No search results | Confirm import succeeded; relax exclusions, element counts and cell limits. |
| CIF import fails | Read its individual error; check syntax, data blocks, cell and symmetry content. |
| Structure cannot simulate | Check that atoms, symmetry and cell information are complete. Refresh changed sources. |
| Instrument file rejected | Verify supported RAW variant or single-scan format. Export a two-column angle/intensity file if needed. |
| Peaks occur at wrong angles | Verify 2θ units, wavelength, cell and measurement geometry before fitting offsets. |
| Refinement window cannot start | Confirm the installed distribution contains its refinement runtime. Source builds need the setup described in README. |
| No fitted curves | Run the prepared or restored model; inspect the console for errors. Check curve visibility. |
| Live updates seem slow | Read the active stage and evaluation log. Large multiphase models can have expensive evaluations. |
| Grey points remain | Inspect Fit Range and explicit exclusions; All resets range bounds, not every exclusion. |
| Plot looks compressed | Reset the view by double-clicking and check the intensity transform and selected curves. |
| A parameter cannot be freed | Inspect symmetry, ties, mode-specific holds and Advanced details. |
| Values look unchanged | Four-decimal rounding can conceal small changes; inspect full values and vary-state changes. |
| Background rows are missing | Expand Background in Parameter changes; check Changed only. |
| Fraction missing or implausible | Confirm Rietveld mode, a completed QPA result and credible phase/instrument models. |
| Restore removes curves | History restores the model. Run again to produce a corresponding fit. |
| Export looks stale | Open a new Export Plot snapshot after the intended fit finishes. |
| Manual does not open | Check that the PDF is bundled and the system has a default PDF viewer. |

## When reporting a problem
Include the app and engine versions, method, phase count, last action, termination or console error, and whether the issue occurs before, during or after fitting. Preserve a minimal project and input files that reproduce it. A screenshot helps explain layout issues; numerical problems usually also require the model and data.

---
# 18. RietX references and glossary
## Versioned reference material
Technical guidance in this manual was checked against the bundled RietX 1.4.0 source at commit 41c5f64ed88070a7acbd1bab1c074478c88df9f3. The desktop implementation is authoritative for the custom controls described here. The public manual may document a newer release.

The following chapter paths are relative to docs/manual/using/ in the pinned source. The PDF links lead to that exact revision, making the reference reproducible.

| Reference | RietX chapter and use in this guide |
| R1 | gui-quickstart.md and gui-guide.md: native workflow and tabs. |
| R2 | refining.md and concepts.md: methods, plans and staged fitting. |
| R3 | model.md and constraints.md: parameters, holds and constraints. |
| R4 | history.md and files.md: project persistence and checkout. |
| R5 | report.md: diagnostics, evidence and abstentions. |
| R6 | Technical profiles.md and microstructure.md: broadening models. |
| R7 | qpa.md: crystalline weight fractions and correction assumptions. |
| R8 | results.md and data.md: statistics, measurement and uncertainty. |

Pinned source: https://github.com/yue-here/rietx/tree/41c5f64ed88070a7acbd1bab1c074478c88df9f3/docs/manual

Public documentation: https://rietx.org/manual.html

## Short glossary
| Term | Meaning |
| CIF | Crystallographic Information File containing structure data and metadata. |
| PXRD | Powder X-ray diffraction. |
| 2θ / d | Scattering angle / lattice-plane spacing. |
| hkl | Miller indices identifying a reflection. |
| DOF | Independent degree of freedom in the model parameterization. |
| ESD | Estimated standard deviation under the fitted statistical model. |
| QPA | Quantitative phase analysis. |
| FWHM | Full width at half maximum of a peak. |
| Mask | Selection that excludes observations from fitting. |
| Checkout | Restoration of a recorded model state in history. |

This manual was rewritten for X-ray Suite's current interface. The older CIF Crystal Data PDF and Word document, if retained in a development checkout, are historical documents and should not be used as current instructions.
