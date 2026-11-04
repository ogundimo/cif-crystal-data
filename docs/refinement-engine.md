# rietx refinement adapter

The app pins rietx 1.4.0 at commit `41c5f64ed88070a7acbd1bab1c074478c88df9f3`
from https://github.com/yue-here/rietx (MIT). No GSAS-II runtime is used.

Each phase is serialized as a fresh canonical refinement CIF from the imported
structure saved in the database. Source-file publication, audit and private tags
are never copied to the refinement workspace. Cell parameters, fractional coordinates,
occupancies, species, stored symmetry and supported displacement data are retained.
B-only displacements are written as equivalent U values so Gemmi reads them correctly.
Missing or invalid required structure fields produce a phase-specific preparation error;
no crystallographic defaults are invented. Reimport an externally edited CIF to use
its changes. Quick Match and Auto Match display adjustments do not enter these inputs.

The bundled Python/Gemmi runtime writes every `phase-N.cif`, then validates every
phase with `gemmi.read_small_structure` before any RietX structure/project is opened.
One invalid phase blocks the complete launch. The refinement window shows a concise
phase and available line/column; **Technical details** expands the engine error and
CIF path. Failed CIFs and `cif-preflight.log` remain in the existing per-session
`userData/refinements/<session>` folder for diagnosis. Startup stderr is retained
as `gui-startup.log`. The original CIF and database record are never rewritten.

New runs default to editable Bragg–Brentano geometry and a 250 mm radius for all
three methods. Verify both against the actual instrument. Radius is required for
Bragg–Brentano and optional for Debye–Scherrer. Wavelength, polarization, peak
shape, U/V/W/X/Y, zero, range and solver limits are editable. A single phase and
a single constant X-ray wavelength are supported by the standalone adapter. The native RietX GUI also supports selected multiphase structures and its declared source lines. Two-column data use rietx's
Poisson fallback, sigma = sqrt(max(intensity, 1)); normalized or processed data
do not have valid counting uncertainties under that assumption.

The upstream staged plans are `profile_only`, `pawley_default` and
`mccusker_default`. Optional Rietveld stages expose symmetry-allowed coordinates,
isotropic/anisotropic displacements and occupancies. Le Bail repeats the plan
until Rwp stabilizes or the pass limit is reached, retaining the best pass.
An error-level upstream diagnostic prevents the app from reporting convergence.
Convergence is numerical; inspect residuals and all diagnostics for validity.

Live snapshots observe the existing NumPy residual at most every 150 ms. They
include trial evaluations and do not necessarily improve monotonically. The
adapter returns the original residual unchanged and does not run an extra
forward calculation per evaluation. This private integration seam is covered by
numerical tests and must be rechecked before changing the pinned rietx revision.
Figure colors, reflection ticks and peak-preserving decimation follow upstream.

Outputs have unique names beside the experimental file: checkpoint JSON,
rietx result JSON, fit CSV, refined CIF, report, event/history JSONL, request and
process log. A checkpoint includes complete structural/instrument state,
reflection intensities, input data and source CIF. Resume verifies engine version,
method and the data fingerprint. Load checkpoint works after an app restart;
outputs then go beside the selected checkpoint. Atomic replacement protects the
last saved checkpoint. Stop saves the last completed stage; forced termination
can be recovered by loading that file. Input files are never overwritten.

Windows setup: `npm run setup:refinement`. Verify with `npm run test:refinement`,
`npm run typecheck` and `npm run build`. `npm run package` includes the isolated
Python runtime and licenses; recipients need no separate Python installation.
Numba compiles numerical kernels on first use and caches them in `.rietx-cache`
beside the experimental pattern. Cold startup is slower than subsequent runs.

## Absorption-edge source policy

Pinned RietX 1.4.0 normally resolves X-ray dispersion while compiling every mode.
The reproducible `engine/rietx_compat.py --patch` changes one compiler assignment:
only Rietveld resolves anomalous factors; Le Bail/Pawley retain the source model,
reflection geometry and empirical intensity algorithms without the unused lookup.
Windows/macOS setup and the packaging runtime check apply this version-checked,
idempotent patch. A runtime with an unrecognized compiler is refused.

X-ray Suite preflights every phase/element and every modeled emission line with
RietX's own `dispersion` and `resolve` functions. This includes forbidden table
intervals and the cross-line drift guard. The runtime's 50 eV `near_edge` window
is an advisory, not an additional exclusion; the app retains that distinction.
No edge energies or scattering tables are added. Wavelengths are in Å; energies
come from the same bundled hc constant used by the forward model.

The refinement window's source controls offer three explicit policies:

- Standard table (default): unsupported Rietveld calculations remain blocked.
- Measured overrides: supply element, numeric fp/fpp in electrons (fpp ≥ 0), every
  applicable source wavelength in Å, and identifiable provenance. RietX supports
  one pair per element shared across the declared lines, not different per-line
  pairs. The app validates scope and metadata; the user is responsible for the
  physical applicability of the measurement. No measured numbers are prefilled.
- Neglect dispersion: requires explicit acknowledgement. `source.dispersion=None`
  applies f=f0 to the entire source, changing calculated intensities and potentially
  structural parameters. A finite fit is not evidence of physical accuracy.

Project/source changes and fit requests revalidate the policy. Le Bail/Pawley do
not need anomalous factors for their extracted/refined reflection intensities.
Source policy is retained in the native instrument/history and project UI metadata;
measured provenance, warnings and validation results are also retained in
`dispersion-policy.json` / `dispersion-preflight.log`. Relevant exported files have
an adjacent `.dispersion.json`; reports and CIFs also identify the policy in text
or comments. Original CIFs, species, coordinates, occupancies and data are unchanged.

The override tests use clearly identified synthetic API-plumbing inputs, including
bundled table values at a different safe energy. They are not measured Eu/Cu data
and must not be used as physical near-edge corrections.
