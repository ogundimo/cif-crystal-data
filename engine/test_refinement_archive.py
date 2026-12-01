"""Exercise managed archive transactions with real native RietX projects."""
import hashlib
import json
import os
import shutil
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np
import rietx as rx
from rietx.project import Project

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refinement_archive import ArchiveError, MANIFEST, ProjectSlot, document, recovery_path
from refinement_outputs import PROJECT_KEY, listing_path, read_history, write_listing
from test_refinement import cif


def hashes(folder):
    return {str(path.relative_to(folder)):hashlib.sha256(path.read_bytes()).hexdigest()
            for path in folder.rglob('*') if path.is_file()}


class ProjectArchiveTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory(prefix='rietx-archive-'))).resolve()
        self.source = self.folder / 'NaCl scan.xy'
        self.cif = self.folder / 'structure.cif'
        self.cif.write_text(cif, encoding='utf-8')
        self.instrument = rx.Instrument.debye_scherrer(1.5406)
        x = np.linspace(15, 65, 401)
        y = rx.Refinement(self.structure(), self.instrument).predict(x) + 20
        np.savetxt(self.source, np.column_stack((x, y)))
        self.original = {file:file.read_bytes() for file in (self.source, self.cif)}
        self.addCleanup(self.check_sources)
        self.slot = self.make_slot(self.source)

    def check_sources(self):
        for file, data in self.original.items():
            self.assertEqual(file.read_bytes(), data)

    def structure(self):
        return rx.Structure.from_cif(str(self.cif))

    def make_slot(self, source, method='rietveld'):
        slot = ProjectSlot(source, method)
        slot.root.mkdir(exist_ok=True)
        return slot

    def candidate(self, owner, slot=None):
        slot = slot or self.slot
        folder = slot.root / owner
        folder.mkdir()
        path = folder / 'refinement.rex'
        Project.create(path, pattern=slot.source, structure=self.structure(), instrument=self.instrument,
                       mode=slot.method, ui={PROJECT_KEY:dict(source=str(slot.source), id=owner,
                       outputMethod=slot.method, archiveSlot=True)})
        return path

    def publish(self, owner, slot=None):
        slot = slot or self.slot
        candidate = self.candidate(owner, slot)
        with slot.acquire(), slot.publish(candidate, owner) as path:
            return Project.open(path)

    def fit(self, project, name='saved stage'):
        return project.run_stage(rx.Stage(name, ['phases.*.scale'], max_iter=2))

    def test_archive_preserves_all_files_and_reopens_saved_history(self):
        project = self.publish('first')
        self.assertEqual(project.path, self.slot.path)
        self.fit(project)
        self.fit(project, 'repeat stage')
        self.assertFalse(self.slot.archives.exists())
        listing = write_listing(project)
        report = listing.read_bytes()
        head = read_history(project).head
        (project.path / 'exports' / 'keep.csv').write_bytes(b'example export\n')
        # Use a fixed last-modified time and reserve its archive name.
        timestamp = 1700000000
        for path in [*project.path.rglob('*'), project.path]:
            os.utime(path, (timestamp, timestamp))
        self.slot.archive_directory(timestamp)
        before = hashes(project.path)
        marker = self.folder / 'active-project.json'
        marker.write_text(json.dumps({**project.doc.ui[PROJECT_KEY], 'path':str(project.path)}), encoding='utf-8')
        newer = self.publish('second')
        archived = next(path for path in self.slot.archives.iterdir() if (path / MANIFEST).exists())
        self.assertTrue(archived.name.endswith('-1'))
        old_path = archived / self.slot.path.name
        self.assertEqual(recovery_path(marker), old_path)
        self.assertEqual(hashes(old_path), before)
        self.assertEqual((archived / listing.name).read_bytes(), report)
        self.assertFalse(listing.exists())
        old = Project.open(old_path)
        self.assertEqual(read_history(old).head, head)
        self.assertEqual(listing_path(old), archived / listing.name)
        self.fit(newer, 'new project stage')
        self.assertEqual(write_listing(newer), listing)
        self.assertEqual((archived / listing.name).read_bytes(), report)

    def test_failed_initialization_rolls_back_project_listing_and_candidate(self):
        original = self.publish('first')
        self.fit(original)
        listing = write_listing(original)
        report, before = listing.read_bytes(), hashes(original.path)
        staged = self.candidate('second')
        with self.assertRaisesRegex(RuntimeError, 'initialization'):
            with self.slot.acquire(), self.slot.publish(staged, 'second'):
                raise RuntimeError('initialization failed')
        self.assertTrue(staged.is_dir())
        self.assertEqual(hashes(original.path), before)
        self.assertEqual(listing.read_bytes(), report)
        self.assertFalse(self.slot.journal.exists())

    def test_retry_recovers_interrupted_rename_before_publishing(self):
        original = self.publish('first')
        self.fit(original)
        listing = write_listing(original)
        before, report = hashes(original.path), listing.read_bytes()
        incomplete = self.slot.archive_directory(original.path.stat().st_mtime)
        archived_project, archived_listing = incomplete / original.path.name, incomplete / listing.name
        self.slot.journal.write_text(json.dumps({
            'archive':str(incomplete), 'lockToken':'interrupted',
            'started':[[str(original.path),str(archived_project)],[str(listing),str(archived_listing)]],
        }), encoding='utf-8')
        lock = listing.with_name('.' + listing.name + '.xray-lock')
        lock.write_text('interrupted', encoding='ascii')
        original.path.rename(archived_project)
        listing.rename(archived_listing)
        self.publish('retry')
        complete = next(path for path in self.slot.archives.iterdir() if (path / MANIFEST).exists())
        self.assertEqual(hashes(complete / original.path.name), before)
        self.assertEqual((complete / listing.name).read_bytes(), report)
        self.assertFalse(self.slot.journal.exists())
        self.assertFalse(lock.exists())

    def test_recovery_copy_with_newer_history_becomes_primary_archive(self):
        original = self.publish('first')
        self.fit(original)
        recovery_path = self.slot.root / 'recovery-copy' / 'refinement.rex'
        shutil.copytree(original.path, recovery_path)
        recovered = Project.open(recovery_path)
        self.fit(recovered, 'after recovery')
        report = write_listing(recovered).read_bytes()
        original_hashes, recovered_hashes = hashes(original.path), hashes(recovered.path)
        self.publish('next')
        archive = next(self.slot.archives.iterdir())
        self.assertEqual(hashes(archive / original.path.name), recovered_hashes)
        self.assertEqual(hashes(archive / (original.path.stem + '.original.rex')), original_hashes)
        self.assertEqual((archive / self.slot.listing.name).read_bytes(), report)

    def test_open_project_and_native_writer_block_relocation(self):
        project = self.publish('first')
        staged = self.candidate('second')
        with self.slot.acquire():
            with self.assertRaisesRegex(ArchiveError, 'project is open'):
                self.slot.acquire()
            run = project.path / 'live' / 'active'
            run.mkdir()
            (run / 'run.lock').touch()
            before = hashes(project.path)
            with self.assertRaisesRegex(ArchiveError, 'active or unverified'):
                with self.slot.publish(staged, 'second'):
                    self.fail('A native writer must block archival')
        self.assertEqual(hashes(project.path), before)

    def test_same_stem_other_source_and_legacy_listing_are_protected(self):
        project = self.publish('first')
        other_source = self.source.with_suffix('.dat')
        other_source.write_bytes(self.source.read_bytes())
        other = self.make_slot(other_source)
        staged = self.candidate('second', other)
        with self.assertRaisesRegex(ArchiveError, 'source, method and ownership'):
            with other.acquire(), other.publish(staged, 'second'):
                self.fail('Different experimental sources must remain separate')
        self.assertEqual(document(project.path)['ui'][PROJECT_KEY]['id'], 'first')
        separate = self.folder / 'separate.xy'
        separate.write_bytes(self.source.read_bytes())
        legacy = self.make_slot(separate, 'pawley')
        legacy.listing.write_bytes(b'legacy report\n')
        staged = self.candidate('legacy-candidate', legacy)
        with self.assertRaisesRegex(ArchiveError, 'no verifiable managed predecessor'):
            with legacy.acquire(), legacy.publish(staged, 'legacy-candidate'):
                self.fail('A legacy listing must remain protected')
        self.assertEqual(legacy.listing.read_bytes(), b'legacy report\n')

    def test_unverified_listing_is_preserved_in_archive(self):
        project = self.publish('first')
        self.slot.listing.write_bytes(b'listing with no ownership\n')
        self.publish('second')
        archive = next(self.slot.archives.iterdir())
        info = json.loads((archive / MANIFEST).read_text(encoding='utf-8'))
        self.assertEqual(info['projectOwner'], 'first')
        self.assertIsNone(info['listingOwner'])
        self.assertEqual((archive / self.slot.listing.name).read_bytes(), b'listing with no ownership\n')
        self.assertFalse(self.slot.listing.exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
