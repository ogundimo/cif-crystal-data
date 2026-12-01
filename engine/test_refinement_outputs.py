"""Verify managed output and listing behavior against native RietX records."""
import hashlib
import io
import json
import math
from contextlib import redirect_stderr
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import rietx as rx
from rietx.gui.session import GuiError, GuiSession
from rietx.project import Project
from rietx.schemas.common import Diagnostic
from rietx.schemas.params import ParameterRow

sys.path.insert(0, str(Path(__file__).resolve().parent))
from refinement_outputs import (
    OWNER, OWNER_FOOTER, PROJECT_KEY, DesktopOutputs, ListingConflict, agreement, allocate_output, fit_path,
    listing_path, number, read_history, read_owner, stage_changes, statistic_line, write_listing,
)
from test_refinement import cif


class RefinementOutputTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory(prefix='rietx-outputs-'))).resolve()
        self.cif = self.folder / 'phase.cif'
        self.cif.write_text(cif, encoding='utf-8')
        self.source = self.folder / 'NaCl µ Scan.xy'
        x = np.linspace(15, 65, 501)
        y = rx.Refinement(self.structure(), self.instrument()).predict(x) + 20
        np.savetxt(self.source, np.column_stack((x, y)))
        self.source_hash = hashlib.sha256(self.source.read_bytes()).hexdigest()
        self.cif_hash = hashlib.sha256(self.cif.read_bytes()).hexdigest()

    def structure(self):
        return rx.Structure.from_cif(str(self.cif))

    def instrument(self):
        return rx.Instrument.debye_scherrer(1.5406)

    def project(self, mode='rietveld', source=None, pattern=None, structure=None):
        source = source or self.source
        folder = allocate_output(source, mode)
        project = Project.create(folder / 'sample.rex', pattern=pattern or source, structure=structure or self.structure(),
                                 instrument=self.instrument(), mode=mode,
                                 ui={PROJECT_KEY:dict(source=str(source), id=folder.name, outputMethod=mode)})
        return project

    def fit(self, project, label):
        parameter = 'phases.*.scale' if project.doc.mode == 'rietveld' else 'instrument.profile.w'
        return project.run_stage(rx.Stage(label, [parameter], max_iter=3))

    def outputs(self, project):
        return DesktopOutputs(GuiSession(project, state_dir=self.folder / 'state'))

    def test_open_existing_listing_is_read_only_after_reopen_or_copy(self):
        project = self.project()
        self.fit(project, 'Saved stage')
        path = write_listing(project)
        expected = path.read_bytes(), path.stat().st_mtime_ns
        copy = self.folder / 'copied.rex'
        shutil.copytree(project.path, copy)
        for folder in (project.path, copy):
            with self.subTest(folder=folder):
                reopened = Project.open(folder)
                outputs = self.outputs(reopened)
                with patch('refinement_outputs.atomic_write', side_effect=AssertionError('GET must not write')):
                    self.assertEqual(outputs.listing_action(False), {'path':str(path), 'status':'current'})
                self.assertEqual((path.read_bytes(), path.stat().st_mtime_ns), expected)

    def test_automatic_refresh_keeps_existing_archived_listing(self):
        project = self.project()
        self.fit(project, 'Archived stage')
        active = write_listing(project)
        archived = self.folder / 'archive' / active.name
        archived.parent.mkdir()
        active.rename(archived)
        # Older archives have the ownership line immediately below the title.
        lines = archived.read_text(encoding='utf-8').splitlines()
        archived.write_text('\n'.join([lines[0], lines[-1], *lines[1:-3]]) + '\n', encoding='utf-8')
        original = archived.read_bytes(), archived.stat().st_mtime_ns
        with patch('refinement_archive.archived_listing', return_value=archived):
            with patch('refinement_outputs.atomic_write', side_effect=AssertionError('Archived listing must stay intact')):
                self.outputs(project).finish(project, None)
                self.assertEqual(self.outputs(project).listing_action(False), {'path':str(archived), 'status':'current'})
        self.assertEqual((archived.read_bytes(), archived.stat().st_mtime_ns), original)
        self.assertFalse(active.exists())

    def test_owner_footer_and_legacy_header_round_trip(self):
        project = self.project()
        self.fit(project, 'Saved stage')
        path = write_listing(project)
        lines = path.read_text(encoding='utf-8').splitlines()
        self.assertEqual(lines[1], '')
        self.assertEqual(lines[-2], OWNER_FOOTER)
        self.assertTrue(lines[-1].startswith(OWNER))
        owner = read_owner(path)
        legacy = [lines[0], lines[-1], *lines[1:-3]]
        path.write_text('\n'.join(legacy) + '\n', encoding='utf-8-sig')
        self.assertEqual(read_owner(path), owner)
        self.assertEqual(self.outputs(project).listing_action(False)['status'], 'current')
        result = self.fit(project, 'Another saved stage')
        self.outputs(project).finish(project, result)
        self.assertEqual(read_owner(path)['stages'][:-1], owner['stages'])
        self.assertEqual(path.read_text(encoding='utf-8').splitlines()[-2], OWNER_FOOTER)
        for invalid in ([*lines, 'trailing text'], [*lines[:-1], OWNER + '{"id":"broken"}'],
                        ['Unrelated report', *lines[1:]]):
            path.write_text('\n'.join(invalid) + '\n', encoding='utf-8')
            with self.assertRaises(ListingConflict) as conflict:
                read_owner(path)
            self.assertEqual(conflict.exception.status, 'unverified')

    def test_stage_details_only_omit_small_repeated_background_changes(self):
        project = self.project()
        result = self.fit(project, 'Saved stage')
        tree = read_history(project)
        node = tree.nodes[result.node_id]
        cases = [
            ('instrument.background.c0', 100, 100.01, 1),
            ('instrument.background.c1', 100, 100.2, 1),
            ('instrument.background.c2', 1e-9, 1.1e-9, 1e-6),
            ('instrument.background.c3', 100, 100.01, None),
            ('instrument.background.c4', 100, 100.01, 1),
            ('instrument.background.c5', 100, 100.01, 1),
            ('phases.0.scale', 1e-9, 1.0001e-9, 1),
        ]
        before = {path: ParameterRow(path=path, value=old, vary=True) for path, old, _, _ in cases}
        after = {path: ParameterRow(path=path, value=new, vary=True) for path, _, new, _ in cases}
        node.metrics.stderr = {path: esd for path, _, _, esd in cases if esd is not None}
        warned = cases[4][0]
        node.diagnostics = [Diagnostic(level='warning', code='BOUND_HIT', message='Near bound', where=[warned])]
        released = cases[5][0]
        detail = list(stage_changes(tree, node, before, after, {'freed': [released]}, {}))
        rows = [line.split() for line in detail if len(line.split()) == 4]
        self.assertIn('  Released: ' + released, detail)
        self.assertIn('  Omitted 1 negligible background coefficient changes.', detail)
        for path, old, new, esd in cases[1:]:
            self.assertIn([path, number(old), number(new), number(esd)], rows)
        self.assertFalse(any(row[0] == cases[0][0] for row in rows))

    def test_missing_or_stale_listing_only_regenerates_on_explicit_write(self):
        project = self.project()
        outputs = self.outputs(project)
        path = listing_path(project)
        with self.assertRaisesRegex(GuiError, 'No successfully persisted'):
            outputs.listing_action(False)
        self.fit(project, 'First saved stage')
        missing = outputs.listing_action(False)
        self.assertEqual(missing['status'], 'missing')
        self.assertFalse(path.exists())
        with self.assertRaisesRegex(GuiError, 'active project changed'):
            outputs.listing_action(True, {**missing['expected'], 'owner':'another project'})
        self.assertFalse(path.exists())
        self.assertEqual(outputs.listing_action(True, missing['expected'])['status'], 'current')
        previous = path.read_bytes(), path.stat().st_mtime_ns
        copy = self.folder / 'older.rex'
        shutil.copytree(project.path, copy)
        self.fit(project, 'Second saved stage')
        self.assertEqual(outputs.listing_action(False)['status'], 'stale')
        self.assertEqual((path.read_bytes(), path.stat().st_mtime_ns), previous)
        outputs.listing_action(True)
        self.assertEqual(outputs.listing_action(False)['status'], 'current')
        self.assertIn('Second saved stage', path.read_text(encoding='utf-8'))
        newer = path.read_bytes()
        old_outputs = self.outputs(Project.open(copy))
        self.assertEqual(old_outputs.listing_action(False), {'path':str(path), 'status':'different-history'})
        with self.assertRaisesRegex(GuiError, 'newer or different project copy'):
            old_outputs.listing_action(True)
        self.assertEqual(path.read_bytes(), newer)

    def test_method_folders_are_unique_and_native_dependencies_reopen(self):
        for method in ('rietveld', 'pawley', 'lebail'):
            with self.subTest(method=method):
                project = self.project(method)
                self.assertEqual(project.path.parent.parent.name, f'ritex_{method}')
                self.assertIn(self.source.stem, project.path.parent.name)
                self.assertEqual((project.path / project.data_ref.filename).read_bytes(), self.source.read_bytes())
                restored = Project.open(project.path)
                self.assertEqual(restored.doc.mode, method)
                self.assertEqual(listing_path(restored), self.folder / f'{self.source.stem}_{method}.lst')
        independent = self.project()
        self.assertNotEqual(independent.path, self.project().path)
        other = self.folder / 'Second dataset.xy'
        other.write_bytes(self.source.read_bytes())
        self.assertIn(other.stem, self.project(source=other).path.parent.name)
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).hexdigest(), self.source_hash)
        self.assertEqual(hashlib.sha256(self.cif.read_bytes()).hexdigest(), self.cif_hash)

    def test_unavailable_method_folder_fails_without_redirecting(self):
        collision = self.folder / 'ritex_rietveld'
        collision.write_text('occupied', encoding='utf-8')
        with self.assertRaises(OSError):
            self.project()
        self.assertEqual(collision.read_text(encoding='utf-8'), 'occupied')
        with patch('pathlib.Path.mkdir', side_effect=PermissionError('read-only directory')):
            with self.assertRaisesRegex(PermissionError, 'read-only'):
                self.project('pawley')

    def test_agreement_uses_native_weights_and_effective_fit_count(self):
        for method in ('rietveld', 'pawley', 'lebail'):
            with self.subTest(method=method):
                project = self.project(method)
                project.doc.two_theta_limits = (20, 60)
                project.set_excluded_regions([(30, 35)])
                result = self.fit(project, 'Weighted fit')
                stats = result.statistics
                y, calc, sigma = np.array(result.y_obs), np.array(result.y_calc), np.array(result.sigma)
                dof = len(y) - stats.n_free_parameters
                norm = float(np.sum((y / sigma)**2))
                chi2 = float(np.sum(((y - calc) / sigma)**2)) / dof
                values = agreement(stats)
                self.assertEqual(stats.n_points, int(project.fitted_mask().sum()))
                self.assertAlmostEqual(values['rp'], 100 * np.sum(np.abs(y-calc)) / np.sum(np.abs(y)))
                self.assertAlmostEqual(values['rexp'], 100 * math.sqrt(dof / norm))
                self.assertAlmostEqual(values['gof'], math.sqrt(chi2))
                self.assertAlmostEqual(values['rwp'] / values['rexp'], values['gof'])
                invalid = stats.model_copy(update={'n_free_parameters': len(y)})
                self.assertIsNone(agreement(invalid)['rexp'])
                self.assertIsNone(agreement(invalid)['gof'])
                self.outputs(project).finish(project, result)
                report = listing_path(project).read_text(encoding='utf-8')
                self.assertIn('Fit range (° 2θ): 20 to 60', report)
                self.assertIn('Excluded regions (° 2θ): 30 to 35', report)
                self.assertIn(statistic_line(stats), report)
                if method != 'rietveld':
                    self.assertIn('Atomic coordinates and occupancies were held', report)
                    self.assertIn(f'{method}_' + ('refined' if method == 'pawley' else 'extracted'), report)
                    self.assertNotIn('Atomic sites (fractional coordinates', report.split('5. FINAL REFINED PARAMETERS')[1])

    def test_listing_refresh_and_exact_historical_curves(self):
        project = self.project()
        session = GuiSession(project, state_dir=self.folder / 'state')
        outputs = DesktopOutputs(session)
        first = self.fit(project, 'First saved stage')
        outputs.finish(project, first)
        path = listing_path(project)
        self.assertEqual(path.parent, self.source.parent)
        first_report = path.read_text(encoding='utf-8')
        second = self.fit(project, 'Second saved stage')
        outputs.finish(project, second)
        report = path.read_text(encoding='utf-8')
        self.assertIn('First saved stage', first_report)
        self.assertEqual(report.count('First saved stage'), 1)
        self.assertEqual(report.count('Second saved stage'), 1)
        self.assertLess(report.index('First saved stage'), report.index('Second saved stage'))
        self.assertIn(f'Final saved stage: {second.node_id}', report)
        self.assertIn('function evaluation count', report)
        self.assertIn('Optimizer iterations are unavailable', report)
        tree = read_history(project)
        for node_id in (first.node_id, second.node_id):
            node = tree.nodes[node_id]
            row, = (line for line in report.splitlines() if line.split()[1:2] == [node_id]
                    and line.split()[:1] in (['1'], ['2']))
            self.assertEqual(row.split()[3], str(node.metrics.n_iterations))
            self.assertTrue(row.endswith(f'{node.metrics.status} / {node.action.name}'))
        node = tree.nodes[first.node_id]
        parent = tree.nodes[node.parent]
        expected_delta = ['phases.0.scale', number(parent.state.structure.phases[0].scale.value),
                          number(node.state.structure.phases[0].scale.value),
                          number(node.metrics.stderr['phases.0.scale'])]
        history = report.split('Stage 1 changes', 1)[1].split('Stage 2 changes', 1)[0]
        self.assertIn(expected_delta, [line.split() for line in history.splitlines()])
        self.assertIn(statistic_line(second.statistics), report)
        self.assertEqual(len(read_owner(path)['stages']), 2)
        self.assertNotIn('model_dump', report)
        self.assertNotIn('PERSISTED RUN TELEMETRY', report)
        self.assertNotIn('{"', '\n'.join(report.splitlines()[:-2]))
        settings = report.split('3. REFINEMENT SETTINGS')[1].split('4. SAVED REFINEMENT HISTORY')[0]
        self.assertIn('Background: Chebyshev (4 coefficients)', settings)
        self.assertIn('Peak profile: TCHZ pseudo-Voigt', settings)
        self.assertIn('Zero shift: 0° (fixed)', settings)
        self.assertIn('Phase scales 1/0/0', settings)
        self.assertIn('Background 0/4/0', settings)
        self.assertIn('Symmetry constraints:', settings)
        self.assertTrue(fit_path(project, first.node_id).is_file())
        self.assertEqual(outputs.context()['statistics'], agreement(second.statistics))
        project.doc.two_theta_limits = (25, 45)
        self.assertIsNone(outputs.context()['statistics']['rwp'])
        session.history_checkout({'node_id': first.node_id})
        historical = outputs.plot({'max_points':['20000']})
        self.assertEqual(historical['statistics'], agreement(first.statistics))
        self.assertEqual(historical['curves']['y_calc'], first.y_calc)
        self.assertEqual(read_history(project).head, first.node_id)
        native = {file:file.read_bytes() for file in (project.path / 'project.json', project.path / project.doc.history_file)}
        write_listing(project)
        self.assertTrue(all(file.read_bytes() == content for file,content in native.items()))
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).hexdigest(), self.source_hash)
        self.assertEqual(hashlib.sha256(self.cif.read_bytes()).hexdigest(), self.cif_hash)

    def test_listing_reports_multiphase_cells_and_atomic_sites(self):
        structure = self.structure()
        first = structure.phases[0]
        second = first.model_copy(deep=True)
        second.name = 'Partial occupancy phase'
        second.cell.a.value = second.cell.b.value = second.cell.c.value = 5.8
        second.atoms[0].occ.value = 0.75
        structure.phases.append(second)
        project = self.project(structure=structure)
        stage = project.run_stage(rx.Stage('Refine first cell', ['phases.0.cell.a'], max_iter=3))
        self.outputs(project).finish(project, stage)
        report = listing_path(project).read_text(encoding='utf-8')
        self.assertEqual(report.count('Phase 2  Partial occupancy phase'), 2)
        initial, final = report.split('2. INITIAL STRUCTURAL MODEL')[1].split('5. FINAL REFINED PARAMETERS')
        saved = read_history(project).nodes[stage.node_id]
        a = saved.state.structure.phases[0].cell.a.value
        esd = saved.metrics.stderr['phases.0.cell.a']
        expected = ['phases.0.cell.a', number(first.cell.a.value), number(a), number(esd), 'free']
        self.assertIn(expected, [line.split() for line in final.splitlines()])
        site = second.atoms[0]
        expected_site = [site.label, site.species, number(site.x.value), number(site.y.value),
                         number(site.z.value), '0.75', number(site.biso.value)]
        for section in (initial, final):
            self.assertIn(expected_site, [line.split()[:7] for line in section.splitlines()])

    def test_listing_collisions_and_failed_writes_preserve_previous_file(self):
        internal_pattern = self.folder / 'experimental.xy'
        shutil.copyfile(self.source, internal_pattern)
        project = self.project(pattern=internal_pattern)
        with self.assertRaisesRegex(ValueError, 'No successfully persisted'):
            write_listing(project)
        self.fit(project, 'Saved stage')
        path = listing_path(project)
        path.write_text('External listing', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'unrelated listing'):
            write_listing(project)
        self.assertEqual(path.read_text(encoding='utf-8'), 'External listing')
        path.unlink()
        write_listing(project)
        saved = path.read_bytes()
        independent = self.project(pattern=internal_pattern)
        self.fit(independent, 'Other project stage')
        with self.assertRaisesRegex(ValueError, 'Another refinement project'):
            write_listing(independent)
        outputs = self.outputs(independent)
        with redirect_stderr(io.StringIO()) as log:
            self.assertEqual(outputs.listing_action(False), {'path':str(path), 'status':'foreign'})
        diagnostic = json.loads(log.getvalue().split(': ', 1)[1])
        self.assertEqual(diagnostic['listingOwner'], project.doc.ui[PROJECT_KEY]['id'])
        self.assertEqual(diagnostic['projectOwner'], independent.doc.ui[PROJECT_KEY]['id'])
        self.assertEqual(diagnostic['project'], str(independent.path))
        self.assertEqual(diagnostic['originalPattern'], str(self.source))
        self.assertEqual(diagnostic['internalPattern'], 'experimental.xy')
        self.assertEqual(diagnostic['projectMode'], diagnostic['listingMode'])
        with self.assertRaisesRegex(GuiError, 'Another refinement project'):
            outputs.listing_action(True)
        with patch('refinement_outputs.os.replace', side_effect=PermissionError('read-only destination')):
            with self.assertRaises(PermissionError):
                write_listing(project)
        self.assertEqual(path.read_bytes(), saved)
        (project.path / project.doc.history_file).write_text('broken native history', encoding='utf-8')
        with self.assertRaises(ValueError):
            write_listing(project)
        self.assertEqual(path.read_bytes(), saved)

    def test_legacy_text_listing_can_be_inspected_without_claiming_it(self):
        project = self.project()
        self.fit(project, 'Saved stage')
        path = listing_path(project)
        path.write_bytes('Legacy powder refinement\nRwp 2.8431%\n'.encode('utf-8'))
        before = path.read_bytes(), path.stat().st_mtime_ns
        outputs = self.outputs(project)
        self.assertEqual(outputs.listing_action(False), {'path':str(path), 'status':'unverified'})
        with self.assertRaisesRegex(GuiError, 'legacy listing without ownership'):
            outputs.listing_action(True)
        self.assertEqual((path.read_bytes(), path.stat().st_mtime_ns), before)


if __name__ == '__main__':
    unittest.main(verbosity=2)
