"""Exercise optional cycle I/O failures through the pinned native GUI worker."""
import errno
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

import numpy as np
import rietx as rx
from rietx.gui import server
from rietx.gui.session import EventStream, GuiSession
from rietx.history import tree
from rietx.model.forward import CompiledModel
from rietx.project import Project

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gui_live import install
from rietx_compat import check_runtime
from test_refinement import cif


STAGE = {'kind': 'stage', 'stage': {'name': 'scale', 'turn_on': ['phases.*.scale'],
                                    'max_iter': 3, 'lebail_cycles': 2}}


class CycleHistoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        check_runtime()

    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory(prefix='rietx-cycle-'))
        self.folder = Path(temp)
        self.cycle_file = self.folder / 'desktop-cycles.json'
        self.enterContext(patch.dict(server.ROUTES))
        self.enterContext(patch.object(server, 'STATIC_DIR', server.STATIC_DIR))
        self.enterContext(patch.object(CompiledModel, 'evaluate', CompiledModel.evaluate))
        self.streams = []

        def stream_factory(*args, **kwargs):
            stream = EventStream(*args, **kwargs)
            stream.close = Mock(wraps=stream.close)
            self.streams.append(stream)
            return stream

        self.enterContext(patch('rietx.gui.session.EventStream', side_effect=stream_factory))

    def create_session(self, mode='rietveld'):
        phase_file = self.folder / 'nacl.cif'
        phase_file.write_text(cif, encoding='utf-8')
        structure = rx.Structure.from_cif(str(phase_file))
        instrument = rx.Instrument.debye_scherrer(1.5406)
        x = np.linspace(15, 65, 501)
        y = rx.Refinement(structure, instrument).predict(x)
        pattern = self.folder / 'observed.xy'
        np.savetxt(pattern, np.column_stack((x, y)))
        self.project = Project.create(self.folder / 'sample.rex', pattern=pattern,
                                      structure=structure, instrument=instrument, mode=mode)
        self.session = GuiSession(self.project, state_dir=self.folder / 'gui')
        install(self.session, self.folder)

    def cycles(self):
        return server.ROUTES[('GET', '/api/desktop/cycles')](None, None, None)

    def finish_run(self):
        with self.session._cond:
            self.assertTrue(self.session._cond.wait_for(lambda: self.session._state == 'idle', 30))
        self.assertIsNone(self.session._worker)
        self.assertIsNone(self.session._cancel)
        self.streams[-1].close.assert_called_once()
        self.assertFalse(self.cycles()['running'])
        return self.session.run_state()['run']

    def run_stage(self):
        self.session.run(STAGE)
        return self.finish_run()

    def assert_result(self, state):
        self.assertIsNone(state['error'], state)
        self.assertIsNotNone(state['node_id'])
        self.assertTrue(np.isfinite(self.project.refinement.result_.statistics.rwp))
        cycle = self.cycles()['cycles'][-1]
        self.assertEqual(cycle['status'], state['status'])
        self.assertEqual(cycle['after_node'], state['node_id'])

    def fail_cycle_write(self, error, attempt):
        original = Path.write_text
        calls = 0

        def write(path, *args, **kwargs):
            nonlocal calls
            if path == self.cycle_file.with_suffix('.tmp'):
                calls += 1
                if calls == attempt:
                    raise error
            return original(path, *args, **kwargs)

        return patch.object(Path, 'write_text', write)

    def test_normal_rietveld_history_and_restore(self):
        self.create_session()
        self.assert_result(self.run_stage())
        payload = self.cycles()
        self.assertIsNone(payload['warning'])
        self.assertEqual(json.loads(self.cycle_file.read_text()), payload['cycles'])
        cycle = payload['cycles'][-1]
        restore = server.ROUTES[('POST', '/api/desktop/cycles/restore')]
        restore(None, None, {'id': cycle['id'], 'side': 'before'})
        self.assertEqual(self.session.params()['head'], cycle['before_node'])

    def test_lebail_starts_after_read_only_before_snapshot(self):
        self.create_session('lebail')
        with self.fail_cycle_write(OSError(errno.EROFS, 'read-only destination'), 1):
            self.assert_result(self.run_stage())
        self.assertIn('has since been saved', self.cycles()['warning'])
        self.assert_result(self.run_stage())
        self.assertEqual(len(json.loads(self.cycle_file.read_text())), 2)

    def test_pawley_keeps_result_after_disk_full_on_final_snapshot(self):
        self.create_session('pawley')
        with self.fail_cycle_write(OSError(errno.ENOSPC, 'disk full'), 2):
            self.assert_result(self.run_stage())
        self.assertIn('disk full', self.cycles()['warning'])
        self.assertIn('only in this session', self.cycles()['warning'])
        self.assertIsNone(json.loads(self.cycle_file.read_text())[-1]['after_node'])
        self.assert_result(self.run_stage())
        self.assertEqual(json.loads(self.cycle_file.read_text()), self.cycles()['cycles'])

    def test_cancel_and_run_again_while_cycle_file_is_locked(self):
        self.create_session()
        self.assert_result(self.run_stage())
        previous = self.cycle_file.read_bytes()
        original_replace = Path.replace
        original_run_stage = self.project.run_stage
        entered = threading.Event()
        release = threading.Event()

        def replace(path, target):
            if target == self.cycle_file:
                raise PermissionError(errno.EACCES, 'simulated sharing violation')
            return original_replace(path, target)

        def gated_stage(*args, **kwargs):
            entered.set()
            if not release.wait(10):
                raise RuntimeError('Test did not release the stage')
            return original_run_stage(*args, **kwargs)

        with patch.object(Path, 'replace', replace):
            with patch.object(self.project, 'run_stage', side_effect=gated_stage):
                self.session.run(STAGE)
                try:
                    self.assertTrue(entered.wait(10))
                    self.assertEqual(self.session.cancel()['state'], 'cancelling')
                finally:
                    release.set()
                self.assertEqual(self.finish_run()['status'], 'cancelled')
            self.assert_result(self.run_stage())
        self.assertEqual(self.cycle_file.read_bytes(), previous)
        self.assertIn('sharing violation', self.cycles()['warning'])

    def test_unreadable_existing_history_is_never_replaced(self):
        saved = b'[{"id":1,"project":"older-project.rex"}]'
        self.cycle_file.write_bytes(saved)
        original_read = Path.read_text

        def read(path, *args, **kwargs):
            if path == self.cycle_file:
                raise PermissionError(errno.EACCES, 'access denied')
            return original_read(path, *args, **kwargs)

        with patch.object(Path, 'read_text', read):
            self.create_session()
        self.assert_result(self.run_stage())
        self.assertEqual(self.cycle_file.read_bytes(), saved)
        self.assertIn('left intact', self.cycles()['warning'])

    def test_required_native_history_failure_is_not_a_saved_result(self):
        self.create_session()
        history = self.project.history.path
        previous = history.read_bytes()
        with patch.object(tree, 'append_record', side_effect=OSError(errno.ENOSPC, 'native history disk full')):
            failed = self.run_stage()
        self.assertEqual(failed['status'], 'failed')
        self.assertEqual(failed['error']['code'], 'RUN_FAILED')
        self.assertIn('native history disk full', failed['error']['message'])
        self.assertIsNone(self.cycles()['cycles'][-1]['after_node'])
        self.assertEqual(history.read_bytes(), previous)


if __name__ == '__main__':
    unittest.main(verbosity=2)
