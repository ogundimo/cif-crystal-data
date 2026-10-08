# Instrument PXRD imports

Import Exp. and the plot's drag-and-drop area accept two-column XY/TXT/CSV/DAT,
XRDML (including counts arrays), Rigaku RAS/RASX and Bruker RAW1.01/RAW4.
Instrument files are converted locally to two-column 2-theta/intensity data using
the pinned xrd-file-converter readers. No upload or separate conversion step is
required, and the source file is never overwritten. Converted data uses the same
plotting, normalization, five-experimental-pattern limit, export and refinement
selection as text imports. The original filename and import directory are retained.

Import one scan per file. Multi-scan XRDML/RAS/RASX and multi-range RAW1.01 are
rejected with an explanation, rather than silently discarding scans. Other RAW
versions are not supported. RAW4 support uses the upstream scan-block detector;
vendor-specific RAW layouts may require an instrument export to XY. Files are
limited to 10 MB and 200,000 points. RASX expanded contents are limited to 30 MB.

Source: https://github.com/bracerino/xrd-file-converter
Pinned revision and MIT notice: third_party/xrd-file-converter.
The source parser remains unmodified; engine/convert_pxrd.py provides the desktop
adapter and validation. Pandas dependencies are included in engine/requirements.txt
and the bundled runtime. Converter scripts are included in future packaging.

Validation: engine/test_convert_pxrd.py checks synthetic XRDML, RAS, RASX,
RAW1.01 and RAW4 fixtures against known angles/intensities, plus error handling.
src/main/experimentalImport.test.ts exercises the actual bundled subprocess and
compares converted XRDML points to existing XY imports. Physical instrument files
with vendor-specific variations should also be checked against known exports.
