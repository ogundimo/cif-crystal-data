# X-ray Suite 4.0.0

X-ray Suite 4.0.0 includes local CIF search, simulated and experimental PXRD
overlays, Quick Match and Auto Match, reflection navigation, and an integrated
structure editor with live JSmol. RietX 1.4.0 provides Rietveld, Le Bail and
Pawley refinement.

## Windows

Run the x64 setup wizard and choose a destination. The wizard offers a desktop
shortcut, creates a Start Menu shortcut, and installs an uninstaller. The
installer retains the existing application identity so supported upgrades use
the same local application data. Keep a backup of your source CIFs and
refinement projects when upgrading.

The manual and the NaCl tutorial are available under the installation folder
in `resources/docs`. **Manual** opens the 42-page PDF offline. Copy
`resources/docs/manual-example` to a writable folder before starting the
tutorial.

## macOS

Use an architecture-specific DMG and drag **X-ray Suite** to **Applications**.
The manual and tutorial are under `Contents/Resources/docs` inside the app.
Use **Show Package Contents** to locate and copy the tutorial. See the
[native macOS build instructions](docs/macos-build.md) for signing, checksums
and build verification.

## Offline NaCl tutorial

Import `manual-example/data/import` and use `data/NaCl-synthetic.xy` for the
worked example. The scan is synthetic. The companion folder includes the
original published COD 9008678 CIF, the app-ready CIF, a generator, the final
SVG, a completed `.rex` project and its listing.

The shipped `.rex` is a standalone copy of the demonstrated fit. It preserves
the native history and saved fits. Its machine-specific project registration
and transient run files were excluded. Use **Work Folder → Open Existing RietX
Project…** to open the copied project. Read its bundled listing directly.
Run Chapter 11 from the copied XY to create a new managed project and listing.

The application initializes an empty local CIF database on first launch.
Import your CIF directory to populate it. The database belongs to the user
profile and refinement outputs belong beside the selected scan.
