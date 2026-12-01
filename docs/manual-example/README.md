# NaCl manual example

Use a writable copy of this folder for the Chapter 11 tutorial. RietX creates a native project and a listing beside the working scan.

| File | Role |
|---|---|
| `data/cif/9008678.cif` | Published COD 9008678 CIF, revision 1210, from AMCSD 0011009 and R. W. G. Wyckoff, *Crystal Structures*, 2nd ed., vol. 1 (1963), pp. 85–237. |
| `data/import/NaCl-9008678.cif` | Import this folder in X-ray Suite. The copy adds explicit Na and Cl type symbols and full occupancies to the published atom-site loop. Its coordinates, cell and symmetry are the published values. |
| `data/NaCl-synthetic.xy` | Synthetic Poisson counts at 15–80° 2θ with a 0.02° step and 1.5406 Å single-line radiation. No measured sample or instrument data were used. |
| `generate-nacl.py` | Recreates the synthetic scan with RietX 1.4.0 and NumPy. Run it with the pinned RietX Python environment. It writes the XY file, so run it in a writable copy. |
| `NaCl-refinement.svg` | Genuine figure exported from the final tutorial fit. |

The public-domain structure was obtained from this [COD CIF mirror](https://github.com/manassharma07/CrystalVisualizer/blob/master/app/src/main/assets/crystals/halides/NaCl-Halite.cif). The unchanged source file SHA-256 is `9f1c5bbd2af8a70b0b0bb752618b5fb0259df7dc6c7fa6115dcc10bb652660ba`. The supplied synthetic scan SHA-256 is `07e17586ab93fb334991f766033de667e199b70c682c371dbd8b3c939d5597d7`.

The documented run used 3,251 channels, Poisson weights, no exclusions and the original site model. It released scale and four Chebyshev coefficients first, then zero and cubic a, then TCHZ W and X. The final saved stage reported Rwp 7.06834%, Rp 2.44368%, Rexp 6.85820%, GoF 1.03064 and cubic a = 5.648542 Å. The uncertainty on a was 0.000016 Å. This is an internal synthetic recovery example.
