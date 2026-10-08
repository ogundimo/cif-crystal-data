"""Isolated xylib reader. Emits data, never writes or normalizes user input."""
import json
import math
import pathlib
import shutil
import sys
import tempfile
import xylib


def formats():
    result = []
    for i in range(100):
        fmt = xylib.xylib_get_format(i)
        if fmt is None:
            break
        result.append(dict(name=fmt.name, description=fmt.desc, extensions=fmt.exts))
    return dict(version=xylib.xylib_get_version(), formats=result)


def read(path, fmt=''):
    source = pathlib.Path(path)
    if not source.is_file() or source.stat().st_size > 10_000_000:
        raise ValueError('Choose a file smaller than 10 MB.')
    if fmt and fmt not in [f['name'] for f in formats()['formats']]:
        raise ValueError('Unknown input format.')
    # The native Windows reader may not support Unicode filenames.
    with tempfile.TemporaryDirectory(prefix='pxrd-convert-') as folder:
        copy = pathlib.Path(folder) / ('input' + source.suffix)
        shutil.copyfile(source, copy)
        dataset = xylib.load_file(str(copy), fmt, '')
        if dataset.get_block_count() > 100:
            raise ValueError('Prototype supports at most 100 scans per file.')
        scans = []
        total = 0
        for i in range(dataset.get_block_count()):
            block = dataset.get_block(i)
            n = block.get_point_count()
            count = block.get_column_count()
            total += n * count
            if n < 2 or n > 200000 or count > 64 or total > 2_000_000:
                raise ValueError('Scan size exceeds prototype limits (2–200,000 points, 64 columns, 2 million values per file).')
            columns = []
            for j in range(1, count + 1):
                column = block.get_column(j)
                values = [column.get_value(k) for k in range(n)]
                if any(not math.isfinite(v) for v in values):
                    raise ValueError(f'Scan {i + 1}, column {j} contains non-finite values.')
                columns.append(dict(name=column.get_name() or f'Column {j}', values=values))
            scans.append(dict(index=i + 1, name=block.get_name(), columns=columns))
        if not scans:
            raise ValueError('No scans found.')
        return dict(scans=scans, filename=source.name)


if __name__ == '__main__':
    try:
        result = formats() if sys.argv[1:] == ['--formats'] else read(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else '')
        print(json.dumps(result, allow_nan=False))
    except Exception as error:
        print(json.dumps(dict(error=str(error))))
        sys.exit(1)
