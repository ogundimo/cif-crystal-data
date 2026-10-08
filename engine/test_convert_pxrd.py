import sys
import unittest
import tempfile
import struct
import zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_pxrd import convert


class ConverterTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def file(self, name, data):
        path = Path(self.folder.name) / name
        path.write_bytes(data.encode() if isinstance(data, str) else data)
        return path

    def xrdml(self, tag='intensities'):
        return f'''<xrdMeasurements xmlns="http://www.xrdml.com/XRDMeasurement/1.0">
          <xrdMeasurement><scan scanAxis="Gonio"><dataPoints>
          <positions axis="2Theta"><startPosition>10</startPosition><endPosition>11</endPosition></positions>
          <{tag}>2 8 4</{tag}></dataPoints></scan></xrdMeasurement></xrdMeasurements>'''

    def test_xrdml_both_intensity_tags(self):
        for tag in ('intensities', 'counts'):
            self.assertEqual(convert(self.file('test.XRDML', self.xrdml(tag))).tolist(), [[10, 2], [10.5, 8], [11, 4]])

    def test_ras_and_wrong_axis(self):
        text = '*RAS_HEADER_START\n*MEAS_SCAN_AXIS_X "2Theta/Omega"\n*RAS_HEADER_END\n*RAS_INT_START\n10 2\n10.5 8\n11 4\n*RAS_INT_END'
        self.assertEqual(convert(self.file('test.ras', text)).tolist(), [[10, 2], [10.5, 8], [11, 4]])
        with self.assertRaisesRegex(ValueError, '2-theta'):
            convert(self.file('wrong.ras', text.replace('2Theta/Omega', 'Omega')))
        with self.assertRaisesRegex(ValueError, 'one RAS'):
            convert(self.file('multi.ras', text + '\n' + text))

    def test_rasx_attenuation_and_multiscan(self):
        path = Path(self.folder.name) / 'test.rasx'
        with zipfile.ZipFile(path, 'w') as archive:
            archive.writestr('Data0/Profile0.txt', '10 2 1\n10.5 4 2\n11 4 1')
        self.assertEqual(convert(path).tolist(), [[10, 2], [10.5, 8], [11, 4]])
        with zipfile.ZipFile(path, 'a') as archive:
            archive.writestr('Data1/Profile1.txt', '10 1\n11 2')
        with self.assertRaisesRegex(ValueError, 'one RASX'):
            convert(path)

    def test_raw1_and_raw4(self):
        raw = bytearray(1028)
        raw[:7] = b'RAW1.01'
        struct.pack_into('<i', raw, 12, 1)
        struct.pack_into('<ii', raw, 712, 304, 3)
        struct.pack_into('<d', raw, 728, 10)
        struct.pack_into('<d', raw, 888, .5)
        struct.pack_into('<fff', raw, 1016, 2, 8, 4)
        self.assertEqual(convert(self.file('one.raw', raw)).tolist(), [[10, 2], [10.5, 8], [11, 4]])
        with self.assertRaisesRegex(ValueError, 'truncated'):
            convert(self.file('truncated.raw', raw[:-4]))
        raw4 = bytearray(112)
        raw4[:7] = b'RAW4.00'
        struct.pack_into('<ddi', raw4, 32, 10, .5, 3)
        struct.pack_into('<fff', raw4, 100, 2, 8, 4)
        self.assertEqual(convert(self.file('four.raw', raw4)).tolist(), [[10, 2], [10.5, 8], [11, 4]])

    def test_bad_data(self):
        for name, data in [('bad.raw', b'random'), ('bad.xrdml', '<bad>'), ('bad.rasx', b'not zip'), ('nan.xrdml', self.xrdml().replace('2 8 4', '2 nan 4'))]:
            with self.assertRaises(Exception):
                convert(self.file(name, data))


if __name__ == '__main__':
    unittest.main()
