# Experimental PXRD converter prototype

Double-click **start.cmd** on Windows. This opens a separate test window using the project's existing Electron runtime. No installer or production-app changes are involved.

1. Leave format selection at Auto-detect, or choose a reader explicitly if detection fails.
2. Open an experimental file. All 26 readers reported by the bundled xylib engine are available.
3. Select the scan/block. For multi-column files, choose X and intensity columns.
4. Confirm that X is **2θ in degrees**. XRDML's named 2Theta column is recognized automatically.
5. Inspect the plot and download `.xy`. Each scan is exported separately as exactly two numeric columns.

The output can be opened using the main application's existing **Import experimental** command. Automatic conversion inside that command is the planned integration step after testing this prototype with user files. CIF simulation is untouched.

## Coverage and fidelity

The engine includes XRDML, Bruker RAW/UXD/SPC, Rigaku DAT/RAW, Philips UDF/RD/SD, pdCIF, CPI, VAMAS, WinSpec SPE, Canberra MCA/CNF, XFIT XDD, RIET7, DBWS, CHI, Spectra, SpecsLab XY, Ortec CHN/SPC, CSV/TSV, XSYG and plain text. Reader availability does **not** guarantee support for every vendor's version of a format. See xylib's documented limitations.

Several xylib formats are spectroscopy or other experimental data, not PXRD. This prototype does not convert energy, channel number, Q, d-spacing or time into 2θ. Such data require a suitable calibration/physical conversion first. Values outside 0–180°, duplicate X positions, non-finite values, and unequal columns are rejected for PXRD export. No arbitrary spectrum is silently treated as a powder pattern.

Original intensity values are preserved as returned by xylib. No normalization, smoothing, resampling, count-time correction, scan merging, or background subtraction is performed. Rows are sorted into increasing angle. The current app normalizes experimental intensity for display separately.

Limits: 10 MB input, 100 blocks, 200,000 points per block, 64 columns, 2 million numeric values per file; 60-second reader timeout. The converter is run in a separate process.

## Validation performed

- Official xylib samples: `empyrean.xrdml`, `BT86_.UXD`, `Cu3Au-1.raw`, `1517474.cif`, `xy_text.txt`, and `with_sigma.txt`.
- XRDML: 196 points, 30.05–41.75°, all intensities matched against a separate XML reader; angles matched within 1e-10 degrees.
- Converted XRDML output passed the application's actual existing two-column parser.
- Hidden Electron UI test: 26-reader list, open, plot, axis confirmation, and `.xy` download.
- Other reader families are exposed but have not yet been validated with actual instrument files.
- Windows tested locally; macOS runtime assembly/testing remains future integration work.

Run from the version 2 directory:

```powershell
node prototypes/pxrd-converter/test.cjs
# Electron UI smoke test (ensure ELECTRON_RUN_AS_NODE is unset):
.\node_modules\electron\dist\electron.exe prototypes/pxrd-converter/smoke.cjs
```

`index.html` can also be opened directly in a browser for an XRDML-only fallback using the independent XML reader. **Use start.cmd for the full xylib prototype.**

## Runtime and attribution

- xylib upstream: https://github.com/wojdyr/xylib (LGPL 2.1; see XYLIB-LICENSE.txt).
- Windows wheel: `xylib-py-wheels` 1.7.3, CPython 3.11 x64, from https://pypi.org/project/xylib-py-wheels/ . The embedded native library reports **xylib 1.6.0**, independently of the wheel package version.
- Wheel SHA-256: `8c890de5752e333166b7fe9c0e8dfb5ace02a4cd3fffe48163ffb87b4c168027` (verified at download).
- Python 3.11.9 embeddable Windows x64 distribution from python.org; its license is retained inside runtime/python.
- Fixtures copied from https://github.com/wojdyr/xylib/tree/master/samples . Upstream's sample-urls file states permission to distribute those samples. No user data is included.
- `runtime/` is local and Git-ignored. Run `setup.ps1` to reproduce it. No packages were installed globally or into the application's refinement runtime.

Before distributing a production build, assemble native dependencies for each target platform and retain the corresponding library licenses/source availability. No Windows or Mac installer has been built.
