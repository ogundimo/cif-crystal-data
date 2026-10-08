"""Offline adapter for bracerino/xrd-file-converter; emits validated two-column XY."""
import sys
import types
import struct
import zipfile
from pathlib import Path
from io import BytesIO
import xml.etree.ElementTree as ET
import numpy as np

# The upstream readers only use Streamlit to report messages. No web UI is needed.
messages = []
sys.modules['streamlit'] = types.SimpleNamespace(
    error=lambda text: messages.append(str(text)),
    warning=lambda text: messages.append(str(text)), success=lambda text: None)
sys.path.insert(0, str(Path(__file__).resolve().parent / 'vendor'))
import xrd_parsers as readers


def convert(path):
    messages.clear()
    path = Path(path)
    if path.stat().st_size > 10_000_000:
        raise ValueError('Choose a data file smaller than 10 MB.')
    data = path.read_bytes()
    suffix = path.suffix.lower()
    metadata = {}
    if suffix == '.xrdml':
        if b'<!DOCTYPE' in data.upper() or b'<!ENTITY' in data.upper():
            raise ValueError('XRDML documents with entity declarations are not supported.')
        root = ET.fromstring(data)
        scans = [node for node in root.iter() if node.tag.split('}')[-1] == 'scan']
        if len(scans) != 1:
            raise ValueError('This XRDML contains multiple scans or no scan. Export one powder scan per file.')
        # Newer XRDML exports call the same measured intensity array "counts".
        for node in root.iter():
            if node.tag.split('}')[-1] == 'counts':
                node.tag = node.tag.replace('counts', 'intensities')
        metadata, frame = readers.parse_xrdml(ET.tostring(root, encoding='unicode'))
    elif suffix == '.ras':
        text = readers._decode_rasx_text(data)
        if text.count('*RAS_INT_START') != 1:
            raise ValueError('Import one RAS powder scan per file.')
        metadata, _, frame = readers.parse_ras(text)
    elif suffix == '.rasx':
        with zipfile.ZipFile(BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > 1000 or sum(item.file_size for item in entries) > 30_000_000:
                raise ValueError('RASX archive is too large to import.')
            names = [item.filename.lower() for item in entries if not item.is_dir()]
            profiles = [name for name in names if 'profile' in name and name.endswith('.txt')]
            profiles = profiles or [name for name in names if name.endswith('.asc')]
            profiles = profiles or [name for name in names if name.endswith('.txt')]
            if len(profiles) != 1:
                raise ValueError('Import one RASX powder scan per file.')
        metadata, _, frame = readers.parse_rasx(BytesIO(data))
    elif suffix == '.raw':
        if data.startswith(b'RAW1.01'):
            if len(data) < 1016 or struct.unpack_from('<i', data, 12)[0] != 1:
                raise ValueError('Import one Bruker RAW1.01 scan per file.')
            header, count = struct.unpack_from('<ii', data, 712)
            if header < 304 or count < 2 or 712 + header + count * 4 != len(data):
                raise ValueError('Unsupported or truncated RAW1.01 data layout. Export as XRDML or XY.')
        elif not data.startswith(b'RAW4'):
            raise ValueError('Supported Bruker RAW signatures are RAW1.01 and RAW4. Export other RAW variants as XY.')
        metadata, frame = readers.parse_raw(data)
    else:
        raise ValueError('Unsupported instrument format.')
    if frame is None:
        raise ValueError(' '.join(messages) or 'The file contains no readable powder diffraction data.')
    axis = str((metadata or {}).get('Scan Axis', (metadata or {}).get('MEAS_SCAN_AXIS_X', ''))).lower()
    if suffix != '.xrdml' and axis and axis != 'n/a' and '2theta' not in axis.replace(' ', '').replace('θ', 'theta'):
        raise ValueError('This is not a 2-theta powder scan. Export a 2-theta pattern.')
    values = frame[['2Theta', 'Intensity']].to_numpy(dtype=float)
    if not 2 <= len(values) <= 200_000:
        raise ValueError('Choose a pattern with 2 to 200,000 points.')
    if not np.isfinite(values).all() or (values[:, 0] < 0).any() or (values[:, 0] > 180).any():
        raise ValueError('Instrument file contains invalid angles or intensities.')
    values = values[np.argsort(values[:, 0])]
    if (np.diff(values[:, 0]) <= 0).any():
        raise ValueError('The scan must contain distinct 2-theta angles.')
    return values


if __name__ == '__main__':
    if sys.argv[1:] == ['--check']:
        print('Instrument-file converter ready.')
        sys.exit(0)
    try:
        values = convert(sys.argv[1])
        np.savetxt(sys.stdout, values, fmt='%.17g')
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
