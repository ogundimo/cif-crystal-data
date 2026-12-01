# X-ray Suite 4.0.0
## Illustrated user manual
**Powder diffraction · Structure editing · Rietveld refinement**
Windows and macOS desktop edition · November 2026
Refinement engine **RietX 1.4.0**

Follow a published NaCl crystal structure from CIF search through simulated diffraction and a reproducible refinement. The tutorial scan is synthetic and is labeled as such throughout.

---

# 1. Introduction to X-ray Suite

## From structural records to a scientific result

X-ray Suite is a desktop workbench for finding crystal structures, comparing their calculated powder diffraction patterns with a measured scan, and refining a supported model against powder data. A local CIF library supplies the searchable structures. A structure viewer, pattern overlays, and reflection navigation help you see how those models relate to the scan. The bundled RietX interface handles refinement and its native project files.

| Task | Question it answers | What you keep |
|---|---|---|
| Search and inspect | Which records have the chemistry, cell or symmetry I expect? | Candidate CIF and citation |
| Simulate and compare | Which candidates explain the main observed peak positions and intensities? | Overlays, candidate rankings and plot exports |
| Test a virtual structure | How would a cell or atomic-site change affect the calculated trace? | A temporary draft and its displayed comparison |
| Refine and evaluate | How well does an explicit model describe the measured profile under stated assumptions? | Native project, stage history, listing and final figure |

## Choose the right level of analysis

Phase matching is a screening step. Several structures can share similar peak positions, especially with broadened lines, narrow scan coverage, preferred orientation or mixtures. A high ranking warrants inspection of reflections that distinguish candidates and of strong observed peaks that remain unassigned. Refine when the model, data and instrument description support a quantitative question. The fit residual and parameter uncertainties depend on those choices.

Students can use the NaCl walkthrough to practice assignments and staged refinement. Laboratory users can apply the same workflow to a measured pattern with its actual wavelength, geometry, units and uncertainty model. Keep the original inputs and acquisition notes before changing any settings.

> Start with [Chapter 4](#chapter-4) for search, [Chapter 9](#chapter-9) for virtual edits, or [Chapter 11](#chapter-11) for the reproducible synthetic NaCl fit.

---

# 2. Installation and first launch

## Windows

The Windows packaging configuration defines an NSIS installer and a portable build. Use the artifact provided for your release. With an installer, follow its prompts and launch X-ray Suite. With the portable artifact, run it from a user-writable location. If Windows presents a security prompt, check the publisher, origin and any release checksum with your distributor before proceeding.

## macOS

The macOS configuration defines DMG and ZIP outputs. Select the release artifact for your machine’s processor architecture. For a DMG, open the image and follow the distribution instructions for copying the app. For a ZIP, extract the app to a suitable location. Use a writable working directory for scans and refinement output. Consult your distributor if Gatekeeper reports a signing or notarization problem.

> The packaging configuration is verified at source level. Installer launch, signing, notarization, Gatekeeper behavior and release-specific prompts depend on the actual artifacts and should be checked on both platforms before distribution.

### Check the release bundle before first use

Open **About** and record the desktop version. Open **Manual** and verify that the PDF opens with network access disabled. On a new install, import one small CIF directory and open a representative structure. These checks separate a missing PDF association, a folder permission problem and an unavailable refinement runtime. Keep experimental scans and outputs outside the app installation directory so updating the app does not move them.

<!-- page -->

## Set up a local CIF library

1. Put the CIFs you want to search in a stable directory you can read. Keep a separate backup of your originals.

2. Use **Import CIFs…** and select that folder. Wait for indexing to finish. Large libraries can take time, and a scan may report files it skipped.

3. Open **Quick search** and check that a known entry appears. Use **Refresh CIFs** after adding or updating source files in the indexed folder.

4. Use **Clear CIFs** only when you intend to clear the local index. The button has a confirmation step. Source CIFs remain on disk.

## Keep input and output locations predictable

The CIF index is stored in the application’s local profile. The original structures remain in the selected folder. Import experimental patterns from a user-writable work folder if you plan to refine. RietX’s **Work Folder** opens the original scan’s parent directory. Listings are written there, while native refinement data go into method-specific subfolders. See [Chapter 13](#chapter-13).

Choose **Manual** in the main toolbar to open the bundled PDF in the system viewer. It is available offline. The documentation links to online references for optional reading. **About** identifies the application build.

---

# 3. Understanding the main interface

![The main workspace. A marks application commands, B the result list, C the Data and Structure pane, D the PXRD toolbar and plot, and E the status bar.](manual-assets/01-workspace.png)

## Application toolbar and upper workspace

| Control | Use |
|---|---|
| Quick search | Open the search form and select chemical or crystallographic criteria. |
| Export CIF | Save a copy of the selected original record to a chosen destination. |
| Import CIFs… · Refresh CIFs · Clear CIFs | Index a folder, scan it again, or clear the local index after confirmation. |
| Manual · About | Open this offline guide or view the application information. |
| Results · Data · Structure | Select a record, review its cell and sites, or inspect the JSmol model. |

## Lower workspace

The overlay list and **Import Exp.** appear beside the plot commands. **Export Plot** opens the figure editor. **λ** sets the simulation wavelength, **fwhm** sets display broadening, **HKL** selects a reflection family or a particular reflection, **Edit Structure** opens the integrated editor and **Refine** offers supported refinement methods. The horizontal workspace divider controls how much room the plot has.

The bottom status bar shows ordinary application status and, while hovering near a calculated peak or Bragg tick, a one-line reflection readout. Watch the status bar and the selected phase together when comparing nearby reflections.

---

# 4. Searching for NaCl
<a name="chapter-4"></a>

## Find a binary sodium chloride entry

1. Import the tutorial’s **data/import** folder. In **Quick search**, activate an element criterion and click **Na** on the periodic table. Activate a second AND criterion and click **Cl**.

2. Set **Number of elements** to **2** to restrict the search to a binary compound. If your library has many sodium chlorides, narrow by space-group number **225** or by lattice range around 5.64 Å. Use filters as search criteria and check the returned record independently.

3. Click **Search!**. Select the row matching the tutorial cell and open the **Data** pane. The formula may appear as **ClNa**, the normalized element order used by this record. If several rows match, check the source filename and publication details before simulating.

![Quick search with Na and Cl in separate criteria and the element count set to two.](manual-assets/02-search.png)

<!-- page -->

## Verify the structure before using it

The tutorial uses natural halite from COD **9008678**, corresponding to AMCSD **0011009**, with the source entry attributed to R. W. G. Wyckoff, *Crystal Structures*, 2nd ed., vol. 1 (1963), pp. 85–237. It is the standard rock-salt arrangement with space group **Fm−3m (No. 225)**. Fractional coordinates are expressed relative to the unit-cell edges.

| Starting model | Value |
|---|---|
| Cubic cell | a = b = c = 5.64056 Å |
| Cell angles | α = β = γ = 90° |
| Sodium site | Na at (0, 0, 0) |
| Chlorine site | Cl at (½, ½, ½) |
| Site occupancy | The published file omits this column. The tutorial import copy explicitly declares occupancy 1 for each site. |

Face centering generates four positions for each independent site. Full occupancy gives four Na and four Cl per conventional cubic cell, or NaCl after reduction. In the rock-salt structure each Na has six nearest Cl neighbors, and each Cl has six nearest Na neighbors. A recorded space group and lattice identify a geometric model. Simulation also requires sufficient atomic-site information and usable symmetry.

An incomplete record can remain searchable with unknown values shown as **unk**. A missing atom loop or missing structure-critical information can make simulation and refinement unavailable. Compare against the cited original or select a complete entry when the next step requires a full model.

![The Structure tab shows the selected NaCl model in JSmol. The Data tab provides the independent sites and cell values.](manual-assets/03-structure.png)

---

# 5. Simulating NaCl PXRD
<a name="chapter-5"></a>

## Interpret the calculated peaks

Selecting a complete result previews its calculated pattern. Use **λ** to select the wavelength. The tutorial uses one line at **1.5406 Å**. Read the x-axis as **2θ**, twice the Bragg angle. The relation between interplanar spacing and reflection angle is **λ = 2d sin θ**, with higher orders represented by indexed planes in the reflection list. In a cubic cell, **d = a / √(h² + k² + l²)**.

| Reflection | d (Å) | 2θ at 1.5406 Å |
|---|---|---|
| (111) | 3.2566 | 27.36° |
| (200) | 2.8203 | 31.70° |
| (220) | 1.9942 | 45.44° |
| (311) | 1.7007 | 53.86° |
| (222) | 1.6283 | 56.47° |

Values in this table are Bragg-law positions from the published cell, rounded for orientation. They apply before Quick Match shifts. An F-centered lattice allows indices that are all odd or all even. A mixed-parity reflection such as (100) is systematically absent. A geometrically allowed reflection can still be weak because intensities depend on the structure factor, scattering strengths, multiplicity and the simulation model.

## Change one display control at a time

**fwhm** adjusts the displayed width. Narrow widths reveal close reflections when the available resolution and viewport permit. Increasing FWHM broadens the trace. The lower visualization limit is 0.001° 2θ. This setting describes the calculated display and is separate from the instrument profile refined in RietX.

Increased cell dimensions increase d and generally move reflections to lower 2θ. Increased wavelength moves a given reflection toward higher 2θ while it remains accessible. Individual shifts vary with angle. A pure 2θ offset is instead a constant translation. Read the Bragg strip and status readout to check a position even when the calculated peak is very narrow. Figure 1 shows the starting simulation before the scan is imported.

<!-- page -->

## Work one assignment from the cell to the plot

For (200), the cubic metric gives **d = 5.64056 / 2 = 2.82028 Å**. Then **sin θ = 1.5406 / (2 × 2.82028)**, so **2θ ≈ 31.70°**. Click **HKL → h00**, then select the (200) member and compare the plotted position with this result. This calculation uses the published cell and no display adjustment. If the angles differ, confirm the wavelength, offset and active phase first.

### Use symmetry and the motif together

The face-centering translations cancel structure-factor contributions from mixed-parity indices. On the allowed reflections, the two independent rock-salt sites still contribute with different phases. At (200) their phases are the same. At (111) the second site contributes with the opposite sign. The X-ray scattering strengths of Na and Cl differ, so (111) remains allowed. This reasoning helps explain why an allowed odd line can be weaker than an even line. The plotted ratio also depends on multiplicity, scattering angle and intensity conventions.

### Separate broadening from peak positions

Compare two fwhm settings using the same cell, wavelength and range. The indexed positions stay fixed and broadened features may merge. Next apply a small **Cell scale (%)** adjustment and inspect both (200) and (220). The Bragg ticks move by different amounts because the shift depends on angle. Reset the phase, then apply **2θ offset (°)**. The two indexed positions translate by the same amount. Reset again to recover the starting trace.

---

# 6. Importing experimental PXRD

## Prepare the scan and compare it with the calculation

Use **Import Exp.** to select a scan, or drop the file into the PXRD workspace. The native dialog accepts two-column **XY, TXT, CSV and DAT**, plus instrument formats **XRDML, RAS, RASX and Bruker RAW** through the supported converters. Vendor formats can have unsupported variants. A clean two-column export containing ascending 2θ in degrees and observed intensities is a useful interchange format.

For this tutorial, choose **NaCl-synthetic.xy**. The file contains 3,251 samples from 15° to 80° 2θ in 0.02° steps. The same workflow applies to a measured scan. Before comparing, verify the measured wavelength and instrument configuration from the acquisition record. Similar element labels such as Cu Kα can describe either a single line or an unresolved doublet.

![The synthetic NaCl scan imported as an experimental-style overlay alongside the published-cell calculation.](manual-assets/04-overlay.png)

The overlay presents normalized intensity for shape and position comparison. Read peak positions, shoulders and unexplained lines across the full range. Use original counts and their uncertainty model for quantitative refinement. Keep useful simulated candidates with **Keep**, activate them using their phase chips, and remove an overlay using its **×**. Save a comparison through **Export Plot** once the range and visible phases are set.

---

# 7. Quick Match and Auto Match

## Align a candidate interactively

Select the intended simulated phase and use **Quick Match**. **Cell scale (%)** applies isotropic scaling to lattice lengths and recomputes d and 2θ. A positive scale increases the cell. **2θ offset (°)** translates the displayed positions without changing d or HKL. The Structure Editor provides spinner arrows on these two inputs. You can also type values directly.

**Preserve symmetry** is on by default. The independent lattice fields reflect the phase constraints. For cubic NaCl, a controls the equal cell edges. Verify your interpretation across several lines before changing symmetry. **Reset** clears the phase’s Quick Match adjustments. These adjustments are useful for comparison and are separate from RietX instrument or structural parameters.

## Rank candidates with Auto Match

With a scan loaded, click **Auto Match** when it is shown. An element search starts automatic matching when an experimental pattern is available. If several experimental overlays are available, confirm which pattern supplies the observed peaks. Auto Match compares detected and calculated peaks using positions and intensities, and can propose a small scale and offset. Review matched strong peaks, missing expected lines and remaining observed peaks.

Candidates may trade off position agreement against intensities. Preferred orientation, overlapping phases, instrument effects, very broad peaks and a mismatched wavelength can change the ranking. Keep plausible candidates and check distinctive lines with HKL navigation. A ranking score expresses neither a probability nor a quantitative phase fraction.

![Auto Match on the synthetic NaCl overlay. The candidate score is evidence for comparison within this search.](manual-assets/05-match.png)

---

# 8. HKL Navigator and Reflection Analysis

## Locate a reflection by its indices

Open **HKL**, choose a family on the left, then select an indexed reflection on the right. The families are **h00**, **0k0**, **00l** and **All HKL**. Choose **h00** for a focused axial search or **All HKL** to find reflections like (111) and (220). In cubic NaCl, (200), (020) and (002) share a d-spacing. Depending on the indexing displayed, a member such as (002) may appear for the same powder line. Use **Clear** to remove the selection.

![The HKL menu filters the active phase’s indexed reflections. The Bragg strip stays below the profile.](manual-assets/06-hkl.png)

## Read the Bragg strip and the status line

Each short Bragg tick marks a calculated position for the active phase. Tick height has no intensity meaning. A selected reflection is highlighted, with compact labels where the navigator shows them. Move the pointer over a tick or its calculated peak to read HKL, displayed 2θ, d and relative intensity in the bottom status bar. **+N overlapping** counts nearby reflections. The nearest reflection is preferred, with intensity resolving a tie.

Zoom in if many reflections share the same screen pixels. Exact coincidences remain coincident after zooming. Switch the phase to inspect another Bragg strip. With Quick Match, a lattice edit updates both d and position, while a display offset moves the tick at its unchanged d. Use [Chapter 5](#chapter-5) to distinguish systematically absent mixed-parity lines in NaCl from weak allowed lines.

---

# 9. Virtual Structure Editor
<a name="chapter-9"></a>

## Open the integrated workspace

Click **Edit Structure** with a complete calculated phase selected. The upper workspace defaults to about **66% editor and 34% live JSmol viewer**. PXRD remains below the horizontal divider. The **Phase Overview** is the editor’s phase selector. Read the phase formula, space group and independent-site count there. The active phase card also shows the live **Virtual formula**, with chemical subscripts where appropriate.

![The integrated editor. The compact atomic-site table is beside Phase Overview, Quick Match and Editor Actions. Live JSmol is on the right.](manual-assets/07-editor.png)

## Edit one site and verify the live result

Select a numeric or editable site-label cell. Double-click or press **F2** to edit it. **Enter** commits, **Tab** commits and moves through editable cells, and **Escape** cancels that inline edit. Change the element using its element picker. Coordinates are fractional. Occupancy is the fraction of the modeled site occupied by that species. Consider the chemical and crystallographic implications before changing it.

Use the row’s copy icon to duplicate a site or **×** to remove it. Duplicating splits the original occupancy equally between the two draft rows. **Add atomic site** inserts another independent site. Check for symmetry-equivalent or coincident sites when duplicating or adding. The live JSmol model and simulated PXRD follow valid changes. If a draft is invalid, the editor retains the draft, reports the validation issue and uses the last valid preview where available.

<!-- page -->

## Manage drafts and detach the editor

| Control | Effect |
|---|---|
| Reset Lattice | Restore the selected phase’s lattice and Quick Match settings. |
| Reset Structure | Restore its original atomic-site draft. |
| Reset Entire Phase | Restore its original sites and lattice adjustments. |
| Pop Out | Detach the same editor to an independent window. |
| Embed Back | Rejoin the editor with the integrated workspace. |
| Close | Leave editing and restore the results and structure-details workspace. |

The detached editor leaves the normal results workspace visible behind it. You can move the separate window to another monitor. The editor retains phase drafts during switching and window transitions. Narrow layouts may stack Phase Overview beneath the site table. The active calculated phase keeps its original color during editing. Inactive simulated phases stay visible in gray, while the experimental overlay retains its own styling.

A virtual edit is a simulation draft. The source CIF, original database record and completed refinements remain intact. The current refinement launcher accepts original database phases. If a virtual phase is selected, use **Preview prototype** to return to an eligible original model. Plot export uses each displayed phase’s canonical color and exports separate Bragg rows for the displayed phases. See [Chapter 14](#chapter-14).

![The detached editor uses the same phase draft and Quick Match state. Its header shows Embed Back and Close.](manual-assets/08-detached.png)

---

# 10. Introduction to Powder Refinement

## Choose a model appropriate to the question

| Method | Model and legitimate interpretation |
|---|---|
| Le Bail | Extracts reflection intensities by fitting the whole powder pattern with cell, profile and background terms. Useful for testing indexing and cell/profile fit without a structural intensity model. Overlap limits interpretation of individual extracted intensities. |
| Pawley | Fits reflection intensities as parameters in a whole-pattern least-squares model with cell and profile terms. It can test a proposed cell and symmetry. Coincident intensities can be strongly correlated. |
| Rietveld | Calculates intensities from a crystal structure and fits the whole profile. A supported model and adequate data can constrain lattice, profile and structural parameters. Phase quantities require suitable data, phase models and interpretation. |

## Read the plot and control correlations

The observed profile is the input scan. The calculated profile combines modeled phase contributions and background. The difference curve shows the residual, usually displayed vertically offset for readability. Bragg ticks show where each phase can diffract. Use all of them together. A residual centered on a peak can signal intensity mismatch; alternating lobes may indicate a position or width mismatch. Baseline trends suggest background or unmodeled broad scattering.

Start with scale and background to establish intensity and baseline. Release cell parameters to correct angle-dependent position errors and zero shift when calibration and scan coverage support it. Profile terms control width and shape. Structural terms such as coordinates, occupancy and displacement are more demanding. Inspect parameter uncertainties and correlations, keep symmetry constraints, and release groups in an order that lets you explain the change in the residual.

![The Refine menu offers the supported powder methods for an original calculated database phase.](manual-assets/09-refine-menu.png)

---

# 11. Complete NaCl Rietveld Refinement Tutorial
<a name="chapter-11"></a>

## Before you start

Allow one session for setup, three progressively released fits and review. Use a writable working folder. Keep the tutorial scan’s name and extension. Keep the published CIF separate from the app-ready import copy so you can trace the source of every starting value.

| Input | Provenance or role |
|---|---|
| Published CIF | COD 9008678, revision 1210, from AMCSD 0011009 and Wyckoff’s halite model. |
| NaCl-9008678.cif | App-ready copy of the published structure. Makes the element types and full occupancies explicit and preserves the reported coordinates, cell and symmetry. |
| NaCl-synthetic.xy | Simulated Poisson-distributed counts, generated by RietX 1.4.0 with a fixed seed. No diffractometer or measured sample was used. |
| generate-nacl.py | Generator and exact synthetic settings, including the one-line source, true cell, zero shift, background, width and count model. |

### 1–3. Import, select and launch

1. Import the folder containing **NaCl-9008678.cif** and search for Na and Cl as in [Chapter 4](#chapter-4). Use **Import Exp.** to load **NaCl-synthetic.xy**. Confirm that the scan covers 15–80° and that the overlay contains the main rock-salt lines.

2. Select the original NaCl phase with **Fm−3m** and **a = 5.64056 Å**. Remove unrelated calculated phases if you kept them earlier. Use **Preview prototype** if a virtual model is active.

3. Set the simulation wavelength to **1.5406 Å** and choose **Refine → Rietveld**. If prompted to select an experimental pattern, pick **NaCl-synthetic.xy**. The launcher prepares and validates the phase CIF before opening RietX. Address any reported phase-specific problem before retrying.

### 4–5. Inspect Model and establish the project

4. Confirm that **Model** is selected in a new session. The right navigation reads **Model · Plan · Parameters · History · Report · Advanced**. The teal **Run** button uses the current refinement setup. For the staged walkthrough, use the per-stage action in **Plan** so you control what is released each time.

5. The launcher initializes a native project for this pattern and method. A new project can archive the previous managed project for the same scan and method. To preserve continuity, use **Work Folder → Open Existing RietX Project…** to open the intended **.rex**. Use a fresh copy of the scan in a new work folder for an independent run.

<!-- page -->

## Inspect the starting model and fitting domain

![The initial RietX Model view with the observed synthetic NaCl pattern and the teal Run control.](manual-assets/10-model.png)

### 6–8. Check the phase, instrument and scan

6. Inspect **Model** for the phase, structure and instrument. The starting cell is cubic, the two independent sites are fully occupied, and the phase uses the published coordinates. Leave all atomic parameters fixed for this tutorial.

7. Confirm Bragg–Brentano geometry, one wavelength of **1.5406 Å**, the angular convention and the instrument settings. The synthetic generator uses a 250 mm radius and a polarization setting of 0.5. The generation cell is **5.64856 Å**, deliberately 0.008 Å above the starting model. Its true constant zero shift is **+0.012°**.

8. Check that the observed scan has the expected low-angle onset, baseline and strong lines. A fit can look misplaced if the wavelength, angular units or selected scan are wrong. Fix inputs before releasing model terms.

<!-- page -->

### 9. Configure Fit Range and exclusions

Use **Fit Range** in **Plot controls** to inspect the channels included in refinement. Use **15–80°** and leave the exclusion list empty for this clean synthetic scan. The plot can be zoomed without changing the fit domain. Only apply exclusions for documented reasons such as a known holder line, a masked detector region or an artifact, and record their limits in the analysis.

![Fit Range controls apply to the solver domain. The full synthetic scan is used in this example.](manual-assets/11-fit-range.png)

### 10. Set up a staged plan

Open **Plan**. Use the **Standard (profile only)** preset as a starting point. Edit the stage names and **frees** fields to match the three rows on the next page, with comma-separated paths, and remove any extra stages. Click **Save plan**. Expand a stage summary to verify which paths are free, already free or held by the model. Use **Run this stage** in sequence so the next run starts from the current fit. **Run all** starts the plan from a table where nothing is free.

The profile starts from the application’s own initialization. The synthetic data were generated with TCHZ pseudo-Voigt and nonzero W and X terms. Keep U, V and other profile terms fixed in this example to limit correlation. Keep the cell-angle constraints and the equal cubic edges.

<!-- page -->

## Stage 1 · Establish the background and phase scale

![The starting Standard (profile only) preset. Edit the stage names and frees fields for the tutorial, then use Run this stage.](manual-assets/12-plan.png)

| Stage | Newly released | Parameter path |
|---|---|---|
| 01 Background and scale | Phase scale and four existing Chebyshev coefficients | phases.*.scale, instrument.background.c* |
| 02 Zero shift and cubic cell | Constant zero and independent cubic a | instrument.zero_shift and phases.*.cell.a |
| 03 Profile W and X | The two selected TCHZ width parameters | instrument.profile.w and instrument.profile.x |

### 11. Run the first stage

Free the existing background coefficients and the NaCl scale. Run this stage and wait for its saved result before continuing. Background estimates the smooth baseline. Scale matches the overall intensity of the phase. If the baseline chases the peaks, inspect its function and coefficient count. Adding terms indiscriminately can absorb broad phase features or hide model errors.

<!-- page -->

### 12. Review the first fit

![After background and scale. Peak-position and width differences remain because the cell, zero and profile are still fixed.](manual-assets/13-first-fit.png)

Look at several strong peaks and inspect the residual near their centers and wings. An offset modeled line gives a positive and negative residual pair. The phase may still explain the series of observed peaks even if its current lattice and instrument offsets differ from the scan. The objective at this stage is a sensible intensity and baseline, not a final fit.

Use **Parameters** to check the values and vary flags. Verify that coordinates, occupancies and displacement parameters remain fixed. If the optimizer reports a bound, poor convergence or an unusable covariance, inspect it before freeing more terms. Changing several correlated terms at once can improve Rwp while making the values less interpretable.

<!-- page -->

## Stage 2 · Release zero shift and cubic a

### 13–14. Resolve the position errors

13. Free **instrument.zero_shift** for this intentionally displaced synthetic scan. In measured work, use a calibrated zero when possible. An angular zero is a constant shift in degrees, while an incorrect cell yields a shift that varies with angle. Over narrow coverage they can be correlated.

14. Free **phases.*.cell.a**. The cubic constraints derive b and c. Keep all angles at 90°. Run the second stage, maintaining the background and scale released earlier. Check low- and high-angle residuals together. The wide fit range helps distinguish constant and lattice-dependent shifts.

![After freeing zero shift and cubic a. Read the fitted peak centers and the remaining width mismatch.](manual-assets/14-cell-fit.png)

If the signs of the residuals reverse from one end of the range to the other, check wavelength, zero and lattice together. Do not use an arbitrary display offset in the main workspace as a substitute for calibrating the RietX instrument. If you change the fit domain, record the change before comparing statistics.

<!-- page -->

## Stage 3 · Refine W and X, then assess the result

### 15–18. Check widths, stability, statistics and uncertainties

15. Free the TCHZ **W** and **X** terms and run the third stage. W contributes to Gaussian width squared and X is a Lorentzian width term. The full profile includes angle-dependent contributions. Leave unused width terms fixed so the two chosen parameters stay interpretable.

16. Check convergence, physical widths, constraints, any warning and whether the plot improves across the scan. Fixed and derived values carry a different interpretation from independently varied parameters. Keep the profile positive and inspect the numerical uncertainty before quoting precision.

17. Read **Rwp**, **Rp**, **Rexp** and **GoF** in the header and compare stages on the same channels. This synthetic example uses an intentionally matched generating and fitting model. Its final agreement cannot be generalized to measured NaCl or another instrument.

18. Review **Parameters** and the listing. Compare the independently refined cubic edge and zero to the known generating values. Inspect uncertainties where available. Report which terms were held, varied or derived, rather than treating every displayed value as independently estimated.

![After the width terms are released. The right panel shows the final parameters and the plot shows the residual.](manual-assets/15-profile-fit.png)

<!-- page -->

## Saved results and review

All three native stages converged on the same 3,251 channels using RietX’s Poisson weights and no exclusions. The values below use the GUI’s display precision.

| Stage | Free | Rwp | Rp | Rexp | GoF |
|---|---|---|---|---|---|
| 01 Background and scale | 5 | 92.76% | 88.36% | 6.86% | 13.52 |
| 02 Zero shift and cubic cell | 7 | 48.63% | 35.75% | 6.86% | 7.09 |
| 03 Profile W and X | 9 | 7.07% | 2.44% | 6.86% | 1.03 |

| Final parameter | Native estimate ± standard uncertainty | Synthetic input |
|---|---|---|
| Cubic a | 5.648542 ± 0.000016 Å | 5.64856 Å |
| Zero shift | 0.011789 ± 0.000145° | 0.012° |
| Profile W | 0.0029968 ± 0.0000136 deg² | 0.003 deg² |
| Profile X | 0.0039997 ± 0.0000711° | 0.004° |
| Scale | 0.0099967 ± 0.0000204 | 0.01 |
| Background c0 | 24.107 ± 0.159 counts | 25 counts |

The final reduced χ² was **1.0622**. The cell, zero and width terms recover the generating values closely. The fitted c0 is lower than the generating baseline even with a GoF near one. This is a reason to inspect the baseline and weighting before interpreting any one fitted value. The test is an internal recovery exercise using the same engine for generation and fitting.

<!-- page -->

### 19. Inspect the main views

**Model** describes the setup. **Plan** shows staged releases and run controls. **Parameters** exposes values, vary flags and available uncertainties. **History** shows saved refinement states and cycles. **Report** summarizes the current result and available scientific checks. Review history and the residual as well as the final R-factors.

![History shows the completed saved runs and allows review of earlier states.](manual-assets/16-history.png)

In this example, History records the three converged stages. Use the before/after change table to check the expected progression. The cubic edge remains fixed in the first run and becomes independent in the second. The final run releases only W and X in addition to previously free terms. Read Report to see how that fitted model is assessed.

<!-- page -->

### 20. Find the Advanced tools

**Peaks** provides peak-oriented views and tools. **Text** exposes RietX’s text-model workflow. **Series** handles series refinements. **Build** provides model-building tools. These are the same existing views, grouped under **Advanced**. Selecting one keeps Advanced marked as active. The tutorial is a single-pattern refinement and does not require those workflows.

![The Report view summarizes the selected refinement result.](manual-assets/17-report.png)

![The Advanced menu shows Peaks, Text, Series and Build in that order.](manual-assets/18-advanced.png)

<!-- page -->

### 21–22. Restore a stage and review before branching

21. Open **History** or the saved cycle controls. Choose the first completed stage and restore its after-state. Check the cell, zero, profile and vary flags against that stage. Select the final after-state again to resume the published tutorial result. Earlier stages remain available in the history.

22. Run another stage only if the restored state, residuals and model justify it. A new run can branch from the current saved state. Write down which branch you report. A better residual with extra terms needs a scientific explanation and a check of uncertainty and correlation.

### 23. Inspect the listing

23. Choose **Open Listing**. In this example the automatic report is **NaCl-synthetic_rietveld.lst**, beside the input. Read its configuration, stage table and final values. The listing preserves more precision than the GUI and records available uncertainties.

![The automatic scientific listing viewed as text. The excerpt records the fit range, structural model and settings.](manual-assets/20-listing.png)

<!-- page -->

### 24. Export the final refinement figure

Click **Export Plot**, review the observed, calculated, difference and Bragg components, and select a format. Choose SVG or PDF for vector output or PNG for a raster figure. Click **Save plot…** and select a destination. Use the exported legend and note the synthetic provenance in your caption.

![The final NaCl fit in the Export Plot preview. Figure statistics use one decimal place.](manual-assets/19-export.png)

The model caption identifies the synthetic tutorial pattern. Check the curve labels and note that the residual is offset below the main profile. RietX’s detailed result and listing carry the higher-precision values used to prepare the stage comparison.

<!-- page -->

### 25. Close and reopen the native project

Choose **Work Folder → Open Existing RietX Project…** and select the saved **NaCl-synthetic.rex** directory. Keep the directory intact. When it reopens, compare the stored history and final values. The current view may show the saved parameters before showing fitted curves. Restore or select the intended saved result for inspection. Run again only when another fit is warranted.

![The native project reopened at its saved cell and scale. A reopened model can show saved parameters before drawing fitted curves.](manual-assets/21-reopened.png)

Before changing anything in the reopened project, check that the cell, constraints and refined scale match your final listing. Compare the saved stage names and record the chosen result. If you only want a report or figure from an existing project, preserve its original inputs and use its saved state.

---

# 12. Refinement Statistics and Scientific Interpretation

## Understand what each number measures

Let yᵢ be the observed intensity, ŷᵢ the calculated intensity, and wᵢ the weight of channel i. The channel residual is yᵢ − ŷᵢ. RietX uses the stored observations, weights and fit-domain definition. Compare values only when those definitions match.

| Statistic | Interpretation |
|---|---|
| Rp | Unweighted profile agreement, proportional to the sum of absolute residuals divided by the sum of absolute observed intensities. |
| Rwp | Weighted profile agreement, the square root of the weighted residual sum of squares divided by the weighted observed-intensity sum of squares. |
| Rexp | Expected profile residual from the available degrees of freedom and the same weighted denominator. |
| GoF | Goodness of fit. In this RietX configuration, GoF = Rwp / Rexp = √(reduced χ²) where these values are defined. |
| Reduced χ² | Weighted residual sum of squares divided by the effective degrees of freedom. Its interpretation depends on the uncertainty model. |

### Relate the statistics

Write **S = Σ wᵢ(yᵢ − ŷᵢ)²**, **D = Σ wᵢyᵢ²**, and **ν** for the effective degrees of freedom. The agreement fractions are **Rwp = √(S/D)** and **Rexp = √(ν/D)**. Their ratio is **√(S/ν)** when the denominator and degrees of freedom are positive. The display multiplies the fractions by 100 to show percentages. This makes it possible to compare Rwp and Rexp directly without changing the dimensionless GoF.

Rwp, Rp and Rexp are shown as percentages. GoF is dimensionless. The RietX GUI header displays two decimal places and plot export uses one. Missing or nonfinite displayed values use an em dash. The listing and native history retain the underlying numerical precision.

<!-- page -->

## Evaluate the fit beyond the header

Inspect residuals at the strongest peaks, weak diagnostic lines and the baseline. Look for signed patterns across peak centers, width mismatches and peaks with no modeled phase. Report convergence and constraints along with the model and statistics. Convergence indicates that the solver reached a stopping condition. It does not establish uniqueness, physical correctness or absence of bias.

An estimated standard uncertainty describes local precision conditional on the fit model, weights and parameter constraints. It omits many systematic effects such as instrument calibration, incomplete models, preferred orientation and specimen displacement. Correlated terms can be individually uncertain even if their combined curve is well defined. If uncertainties are unavailable or unstable, report that limitation rather than inventing digits.

### Compare two results on the same channels

In the NaCl tutorial, the scale/background stage and final profile stage use the same 3,251 data points. Rexp stays near 6.86% because only a few additional parameters are varied. Rwp falls from 92.76% to 7.07% as the center and width errors are corrected. Use the residual to understand that reduction. A fit over fewer channels or with a different weighting model would have a different basis for comparison.

GoF near one is consistent with the assigned noise level only when the weights and model are suitable. Inspect the fitted baseline separately. The synthetic example illustrates that an attractive global statistic can coexist with a biased parameter. Check signed residuals near the baseline, compare the uncertainty to the parameter’s magnitude and report limitations that influence the intended conclusion.

---

# 13. RietX Project Files and History
<a name="chapter-13"></a>

## Locate your data and refinements

**Work Folder → Open Work Folder** opens the directory of the original experimental scan. X-ray Suite maintains method-specific **ritex_rietveld**, **ritex_pawley** and **ritex_lebail** output directories. A native **.rex** project is a directory with its model, fit state, saved history and associated files. Treat the entire directory as a unit when copying, backing up or restoring it.

```
work/
  NaCl-synthetic.xy
  NaCl-synthetic_rietveld.lst
  ritex_rietveld/
    NaCl-synthetic.rex/
    archived_projects/  (if used)
  ritex_pawley/       (if used)
  ritex_lebail/       (if used)
```

## Understand the listing

The listing is automatically generated or refreshed after eligible saved runs. Its filename follows **[pxrd_filename]_[type_of_refinement].lst**, using the input stem without its extension. **Open Listing** opens the owned report for reading. The seven sections cover general refinement information, the initial structural model, settings, saved history, final parameters, final agreement factors, and scientific warnings and diagnostics. The machine-readable ownership record identifies the native project and stage content. Preserve it with the file.

## Resume or archive safely

Use **Work Folder → Open Existing RietX Project…** to continue an existing project. Use **History** and the cycle controls to inspect before/after parameters and restore saved states. Starting a new managed project for the same scan and method archives the prior project and its owned listing together. Open an archived project through the native project picker. Keep the archived directory together with its associated files.

Ownership checks prevent overwriting a report from another project. If a listing conflict appears, compare the full input and project paths and identify the owner. Move or copy files only after resolving ownership. Keep the original scan and CIFs. If a run is interrupted, reopen the last persisted state. Unsaved inputs and work in an interrupted solver iteration may need to be re-entered. Use the retained diagnostics if the native process fails to reopen.

---

# 14. Multiphase Analysis and Refinement
<a name="chapter-14"></a>

## Build and inspect an overlay

Select a candidate and click **Keep** before previewing the next candidate. Keep useful phases visible and remove those you have ruled out. Each phase chip identifies its color and active state. Use the active phase’s Bragg strip to associate observed lines with its indexed reflections. Start with lines that distinguish candidates, then inspect regions with overlaps.

Phase Overview switches among loaded phases while editing. Each draft has its own site values and Quick Match settings. The active simulated phase retains its assigned color. The inactive simulated phases appear gray and the observed scan keeps its normal color. Leaving Edit Structure restores their normal colors. The image export includes each displayed phase’s original color and its own Bragg marker row, regardless of the phase being edited.

### Advanced illustration · two europium sulfide phases

B₂Eu₆S₁₄Si₂ and B₂EuS₄ illustrate why a multiphase workflow matters. Keep both candidates and compare their calculated tick sets across the observed range. If two peaks coincide, use a separated line elsewhere or independent composition evidence to distinguish them. The presence of both patterns in an overlay establishes only that both were selected for comparison.

![Two existing phase records in Structure Editing Mode. The active phase has the colored profile and Bragg strip.](manual-assets/22-multiphase.png)

<!-- page -->

![The export preview uses original phase colors and separate Bragg rows.](manual-assets/23-multiphase-export.png)

## Start a multiphase fit

Keep the original database phases intended for refinement. Select the observed scan and supported method. The launcher validates each phase structure before RietX starts. Check the project’s model panel to verify the intended phases. Refine stable background and scale before releasing phase-specific cells or profiles. A trace contribution or a pattern match score is not itself a phase fraction. Quantitative results require physically meaningful models, compatible data and scrutiny of shared peaks and bias. If one phase has an absorption-edge issue, review the source policy for the whole project in [Chapter 15](#chapter-15).

---

# 15. Anomalous Scattering and Absorption Edges
<a name="chapter-15"></a>

## Interpret the warning

The atomic X-ray scattering factor includes a normal part and energy-dependent corrections **f′** and **f″**. Near an absorption edge those corrections can change rapidly. Interpolating coarse tables at the wrong energy can change predicted intensities and derived parameters. Check the element, phase, wavelength and energy presented in the absorption-edge warning. Eu-containing phases at Cu Kα near **1.5406 Å** (about **8.048 keV**) are a documented example. The warning shows which phase and source triggered its actual check.

| Choice | When to use it |
|---|---|
| Standard table | The usual policy away from blocked near-edge cases. If the warning indicates unsupported interpolation, standard-dispersion Rietveld remains blocked. |
| Calculated Cromer–Liberman | Use the supplied calculated mode where the preflight accepts the source and supported elements. Review the near-edge model limitations, especially for quantitative work. |
| Measured overrides | Use validated f′ and f″ values with wavelength coverage and provenance for the actual source. Record the citation, energy and values. |
| Neglect anomalous dispersion | Explicit approximation requiring acknowledgment. The source-wide change affects the calculated intensity model. Record the choice and scientific justification. |
| Le Bail or Pawley | Use intensity extraction if it answers the scientific question. These methods can proceed with the mode-specific dispersion bypass. |

## Confirm radiation and proceed deliberately

The calculated option uses the bundled Gemmi implementation of Cromer–Liberman factors for supported elements and a single fixed wavelength in this integration. A multi-line source, an unsupported element, a nonfinite value or inadequate measured-factor coverage can block the corresponding policy. Enter independently justified measured factors. The app does not supply measured Eu values for an unspecified instrument or sample.

Use **Continue to Refinement** only after the selected mode and policy pass the panel’s validation. Use **Cancel / Back** to keep the existing inputs while reassessing. In the RietX toolbar the compact status indicator shows the selected dispersion policy and details. A routine policy indicator is informational. Preserve any real warning, acknowledgment and factor provenance with the refinement.

<!-- page -->

## Example warning · Eu under Cu Kα

![RietX preflight warning from the advanced Eu phase selection at 1.5406 Å. The example used the synthetic NaCl scan only to reach preflight. No Eu refinement was run.](manual-assets/24-eu-warning.png)

This panel identifies the actual absorbing element and the phase used for the check. At this wavelength the issue concerns the Rietveld intensity model. Inspect **Technical details** if you need to identify the policy or trace the affected phase in a multiphase project. The calculated factors assume a single fixed emission line and do not model source bandwidth or near-edge fine structure. A measured correction is meaningful only for the relevant source and with traceable factor provenance.

Theoretical atomic factors near an edge omit sample-specific effects. A calculated option passing preflight means the configured model can run. For measured data, assess whether independent factor measurements, a different source or a whole-pattern extraction better answer the question. This illustration demonstrates the warning and its available controls.

---

# 16. Exporting and Sharing Results

## Choose an export for its intended use

| Export | Use and scope |
|---|---|
| PNG, JPG, TIFF | Raster figure with selected physical size and resolution. Inspect line and font readability at final publication size. |
| SVG, PDF | Vector figure for layout, reporting and publication. Verify that symbols and phase labels remain legible in the target viewer. |
| CSV | Numeric data from the snapshot. Simulation exports preserve the curves’ sampling grids. Refinement exports include the available profile data and separate exact Bragg angles. View styling and zoom do not truncate the refinement CSV. |
| CIF | Copy of a selected original structure record via **Export CIF**. Choose a safe destination distinct from imported originals. |
| .lst and .rex | Scientific listing and native project. Keep the source scan, phase CIFs and provenance alongside them. |

## Prepare a reproducible figure

Open **Export Plot** from the relevant plot. Choose format, width, height and, for raster, resolution. Adjust the axes, legend and curve appearance where needed. Review the plotted intensity scale and displayed range. For a phase comparison, the displayed simulated phases use their original colors and distinct Bragg rows in the export. A refinement plot can show the observed, calculated, background, difference and phase tick components. Verify each component before saving.

Keep the final figure with the native project and listing. Include scan range, step or sampling scheme, wavelength, geometry, phase identifiers, exclusion ranges, fitting method, reported stage, weighting and any anomalous-dispersion policy. Cite the CIF source even if you used a separately documented working copy. Clearly label plots of synthetic data.

<!-- page -->

## Example · exported NaCl refinement

![The saved SVG as rendered for the manual. It contains the observed, calculated and difference profiles, NaCl tick marks and rounded agreement factors.](manual-assets/25-saved-export.png)

An example caption for this figure would identify **NaCl synthetic powder counts**, 15–80° 2θ with a 0.02° step, single-line Cu Kα at 1.5406 Å, and the third saved Rietveld stage. Note the use of a TCHZ pseudo-Voigt profile, a Chebyshev background and full cubic cell symmetry. Cite the COD structure and preserve the matching native listing alongside the figure.

---

# 17. Troubleshooting and Known Limitations

## Search, import and simulation

| Symptom | Check |
|---|---|
| No search results | Confirm the folder was indexed. Review the AND groups, exclusions and element count. Broaden one criterion at a time. |
| Missing formula or skipped CIF | Review the import message and the formula and site metadata. Keep the source and acquire a more complete record when reliable composition cannot be derived. |
| unk or simulation unavailable | Check the cell, space group, fractional coordinates and explicit site occupancies. Searchable records can be incomplete. |
| Simulated peaks appear at the wrong angles | Compare wavelength, angle units, cell and display offset. Check a known line at low and high 2θ. |
| A line is missing | Review systematic absences, scan limits, weak intensities, overlap, and whether the selected model is the expected phase. |
| Auto Match scores are poor | Check wavelength, background, candidate eligibility, scan coverage and possible mixtures. Inspect ranking evidence and unexplained peaks. |
| An edit appears ineffective | Check which phase is active and whether the draft is valid. The last valid preview remains when validation rejects a change. |

### Diagnose the first mismatch

Start with the strongest isolated line you can index confidently. Confirm the angle, d-spacing and wavelength, then check a second line well separated in 2θ. A similar angular discrepancy at both lines suggests a zero adjustment, while a growing discrepancy with angle can point to a cell or wavelength difference. If neither candidate line accounts for the observation, revisit chemistry and indexing before broadening the search tolerance.

If a CIF provides cell and symmetry metadata without a complete site model, keep it as an identification clue and obtain the full structural record before calculating intensities. Re-index after correcting a separate copy. Preserve the original publication data and write down any added metadata.

## Refinement and files

| Symptom | Check |
|---|---|
| Preflight or canonical CIF error | Read the phase-specific error and diagnostic details. Correct a separate working input or select a complete record. |
| Run stalls, fails or reaches a bound | Return to the last stable stage. Verify data and geometry, constrain more terms and release fewer together. Review solver diagnostics. |
| Small Rwp with structured residuals | Compare all lines and baseline regions. Check missing phases, position errors, profile mismatch, preferred orientation and weights. |
| Absorption-edge warning | Review the actual phase, element and source. Use a validated policy or an appropriate extraction method. |
| Listing ownership conflict | Identify the project and owned report. Preserve each project and any archived listing before reusing the filename. |
| Project cannot reopen | Verify the whole .rex directory, permissions and original scan path. Restore a known saved state and retain diagnostics. |
| App or PDF will not open | Check release architecture, permissions, system PDF association and your distributor’s signing instructions. |

Real-world limits include overlapping reflections, incomplete structures, noisy data, fit-parameter correlation and mismatch between the physical specimen and the model. Packaged platform behavior, signing and notarization require release-level verification.

### Recover a documented state

If the solver fails, record the stage name, warning, range and latest valid parameters before retrying. Reopen the saved project through Work Folder and verify its identity in History. Inspect which terms were varied at the failed stage and return to the last defensible state. If an output file is locked, close the external program using that file and check that you can create a separate test file in the work folder. Keep the previous report and native project intact while resolving a collision.

---

# 18. Glossary and Quick Reference

## Crystallographic and fitting terms

| Term | Meaning |
|---|---|
| CIF | Crystallographic Information File. Holds structure metadata, cell, symmetry and, when present, atomic sites. |
| Space group | Symmetry of the crystal in three dimensions, including centering and operations. |
| Atomic site | Independent representative position, with an element and occupancy. Symmetry generates equivalent positions. |
| d and HKL | Interplanar spacing and Miller indices of the corresponding lattice planes. |
| FWHM | Full width at half maximum of a peak. The main simulation width is a display setting. |
| Bragg tick | Marker of a calculated reflection position, independent of peak height. |
| Constraint · uncertainty | An exact relationship or fixed value, and an estimate of precision under the fitted model. |
| Residual · fit range | Observed minus calculated intensity, and the channels included in the fit. |
| Native stage | Saved step with parameters, flags and refinement outcomes available for review. |

## Controls and shortcuts

| Location | Shortcut or action |
|---|---|
| Quick search field | Enter runs the search. Use the periodic table for element criteria. |
| Workspace splitter | Drag or use arrow keys. Enter or double-click restores its default. |
| Atomic-site cells | Double-click or F2 to edit. Enter commits, Tab commits and moves, Escape cancels. |
| HKL or RietX Advanced menu | Escape closes the menu. In RietX Advanced, arrow keys navigate and Home selects the first item. |
| Data files | CIF for structures. XY, TXT, CSV, DAT, XRDML, RAS, RASX and supported RAW for PXRD. |
| Native project and report | .rex directory for state and history. .lst for a human-readable scientific record. |

<!-- page -->

## Publication checklist

Record sample provenance and preparation, diffractometer and geometry, radiation lines and wavelengths, scan range, step and counting conditions. Describe the phase models with CIF identifiers and any changes to the originals. Record constraints and exclusions, fit stages, background and profile models, corrections, dispersion policy and factor sources. Preserve observed and calculated curves, residuals, Bragg markers, statistics and uncertainties. Report features the model does not explain. Retain the native project, input scan and listing.

## References and tutorial inputs

**Halite structure.** R. W. G. Wyckoff, *Crystal Structures*, 2nd ed., vol. 1 (1963), pp. 85–237. AMCSD 0011009. [COD 9008678](https://www.crystallography.net/cod/9008678.html). The [public CIF mirror](https://github.com/manassharma07/CrystalVisualizer/blob/master/app/src/main/assets/crystals/halides/NaCl-Halite.cif) contains the source file used for the tutorial.

**Reflection conditions.** [IUCr Online Dictionary of Crystallography](https://dictionary.iucr.org/Reflection_conditions).

**Powder refinement practice.** L. B. McCusker and colleagues, [Rietveld refinement guidelines](https://journals.iucr.org/j/issues/1999/01/00/gl0561/), *Journal of Applied Crystallography* 32 (1999), 36–50.

**RietX.** [Manual source pinned to the integrated 1.4.0 revision](https://github.com/yue-here/rietx/tree/41c5f64ed88070a7acbd1bab1c074478c88df9f3/docs/manual).

**Anomalous dispersion.** [Gemmi scattering documentation](https://gemmi.readthedocs.io/en/stable/scattering.html).

In the editable manual distribution, the **manual-example** folder contains the published CIF, the occupancy-completed import copy, the synthetic XY and the generator. The PDF and its screenshots remain readable offline. Reference links use public URLs and may require a network connection.
