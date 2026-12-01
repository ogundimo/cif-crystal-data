"""Desktop ownership, relocation and rollback for managed native RietX projects."""
import hashlib
import json
import os
import shutil
import stat
import tempfile
import uuid
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

from rietx.project import Project
from rietx.runs import read_run, liveness_of
from rietx.history.tree import RefinementTree

from refinement_outputs import (PROJECT_KEY, METHODS, ListingConflict, atomic_write,
                                read_owner, metadata, source_path, stage_signature)

MANIFEST = '.xray-archive.json'


class ArchiveError(ValueError):
    pass


def document(project):
    return json.loads((project / 'project.json').read_text(encoding='utf-8'))


def lease(path):
    if os.path.lexists(path) and (path.resolve() != path or not path.is_file() or path.stat().st_nlink != 1):
        raise ArchiveError(f'The project lock is not a private regular file: {path}')
    try:
        handle = path.open('a+b')
    except OSError as error:
        raise ArchiveError(f'Cannot access the project lock at {path}: {error}') from error
    try:
        if os.name == 'nt':
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        return handle
    except OSError as error:
        handle.close()
        raise ArchiveError('This refinement project is open or its lock is unavailable. Close it and try again.') from error


def portable_project(path):
    """Validate dependencies using a disposable native open (which writes HEAD)."""
    doc = document(path)
    files = [Path('project.json'), Path(doc['history_file']),
             *(Path(pattern['filename']) for pattern in doc['patterns'])]
    for run_dir in (path / 'live').glob('*'):
        if not run_dir.is_dir():
            continue
        run = read_run(run_dir)
        if (run is None and (run_dir / 'run.lock').exists()
                or run is not None and liveness_of(run).state in ('running', 'unknown')):
            raise ArchiveError(f'An active or unverified native run exists at {run_dir}. Close the writer first.')
    modified = path.stat().st_mtime
    for entry in path.rglob('*'):
        info = entry.lstat()
        if (entry.resolve() != entry or
                not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode) and info.st_nlink == 1)):
            raise ArchiveError(f'The project contains an external or shared file: {entry}')
        modified = max(modified, info.st_mtime)
    with tempfile.TemporaryDirectory(prefix='xray-archive-check-') as folder:
        copy = Path(folder)
        for relative in files:
            if relative.anchor or '..' in relative.parts:
                raise ArchiveError(f'The project references a file outside its native directory: {relative}')
            target = copy / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path / relative, target)
        Project.open(copy)
    return modified


class ProjectSlot:
    def __init__(self, source, method):
        if not source.is_absolute() or method not in METHODS:
            raise ArchiveError('Invalid experimental source or refinement method.')
        self.source = source.resolve()
        self.method = method
        self.root = source.parent.resolve(strict=True) / f'ritex_{method}'
        self.path = self.root / (source.stem + '.rex')
        self.listing = self.root.parent / f'{source.stem}_{method}.lst'
        self.archives = self.root / 'archived_projects'
        token = hashlib.sha256(os.path.normcase(source.stem).encode()).hexdigest()[:16]
        self.lock = self.root / f'.xray-{token}.lock'
        self.journal = self.root / f'.xray-{token}.transaction.json'
        self.published_archive = None

    def acquire(self, archive=None):
        if self.root.resolve() != self.root:
            raise ArchiveError(f'The method folder points to another directory: {self.root}')
        return lease(archive / '.xray-open.lock' if archive else self.lock)

    def verify_owner(self, path, expected=None, require_mode=True):
        if path.resolve(strict=True) != path:
            raise ArchiveError(f'The project location is an alias: {path}')
        doc = document(path)
        info = doc.get('ui', {}).get(PROJECT_KEY, {})
        if (not info.get('archiveSlot') or not info.get('id')
                or Path(info.get('source', '')).resolve() != self.source
                or info.get('outputMethod') != self.method
                or require_mode and doc.get('mode') != self.method
                or expected is not None and info['id'] != expected):
            raise ArchiveError(f'Cannot safely replace the project at {path}. Open its original saved project to check its source, method and ownership.')
        return info['id']

    def related_recoveries(self, owner, candidate):
        for path in self.root.glob('*/refinement.rex'):
            if path == candidate or path.parent.parent != self.root:
                continue
            try:
                info = document(path).get('ui', {}).get(PROJECT_KEY, {})
            except (OSError, ValueError):
                continue
            if info.get('archiveSlot') and info.get('id') == owner and not info.get('archiveDirectory'):
                self.verify_owner(path, owner)
                yield path

    def archive_directory(self, timestamp):
        self.archives.mkdir(exist_ok=True)
        if self.archives.resolve() != self.archives:
            raise ArchiveError(f'The archive folder is an alias: {self.archives}')
        stamp = datetime.fromtimestamp(timestamp).strftime('%Y%m%d_%H%M%S')
        attempt = 0
        while True:
            folder = self.archives / (stamp if attempt == 0 else f'{stamp}-{attempt}')
            try:
                folder.mkdir()
                return folder
            except FileExistsError:
                attempt += 1

    def primary_project(self, candidates, listing):
        def priority(path):
            tree = RefinementTree.load(path / document(path)['history_file'])
            signatures = [stage_signature(tree.nodes[node]) for node in tree.order
                          if tree.nodes[node].action.kind == 'stage']
            recorded = listing['stages'] if listing else []
            return (signatures[:len(recorded)] == recorded, len(tree.order))
        return max(candidates, key=priority)

    def rollback(self, transaction):
        for source, target in reversed(transaction['started']):
            source, target = Path(source), Path(target)
            if any(path != self.listing and not path.resolve().is_relative_to(self.root)
                   for path in (source, target)):
                raise ArchiveError(f'Unsafe interrupted transaction. Inspect {self.journal}.')
            if target.exists():
                if source.exists():
                    raise ArchiveError(f'Both transaction paths exist. Preserve both and inspect {self.journal}.')
                target.rename(source)
            elif not source.exists():
                raise ArchiveError(f'A transaction path is missing. Inspect {self.journal}.')
        archive = transaction.get('archive')
        if archive:
            archive = Path(archive)
            if archive.parent != self.archives or archive.resolve() != archive:
                raise ArchiveError(f'Unsafe archive location in {self.journal}.')
            (archive / MANIFEST).unlink(missing_ok=True)
            if not any(archive.iterdir()):
                archive.rmdir()
        self.journal.unlink()

    @contextmanager
    def publish(self, candidate, candidate_owner):
        # Caller holds the lifetime slot lease, including through publication.
        listing_lock = self.listing.with_name('.' + self.listing.name + '.xray-lock')
        if self.journal.exists():
            interrupted = json.loads(self.journal.read_text(encoding='utf-8'))
            if listing_lock.exists() and listing_lock.read_text(encoding='ascii') != interrupted.get('lockToken'):
                raise ArchiveError(f'Cannot verify the interrupted transaction lock. Inspect {self.journal}.')
            if interrupted.get('committed'):
                self.verify_owner(self.path, interrupted['newOwner'])
                listing_lock.unlink(missing_ok=True)
                self.journal.unlink()
            elif listing_lock.exists():
                self.rollback(interrupted)
                listing_lock.unlink()
            else:
                fd = os.open(listing_lock, os.O_WRONLY | os.O_CREAT | os.O_EXCL)
                try:
                    os.close(fd)
                    self.rollback(interrupted)
                finally:
                    listing_lock.unlink()
        if candidate.resolve() != candidate or not candidate.is_relative_to(self.root):
            raise ArchiveError('The staged project is outside its method folder.')
        self.verify_owner(candidate, candidate_owner)
        moves = []
        archive = None
        info = {}
        try:
            fd = os.open(listing_lock, os.O_WRONLY | os.O_CREAT | os.O_EXCL)
        except FileExistsError as error:
            raise ArchiveError(f'A listing writer is active or left an unfinished lock at {listing_lock}.') from error
        lock_owned = True
        try:
            token = uuid.uuid4().hex
            with os.fdopen(fd, 'w', encoding='ascii') as stream:
                stream.write(token)
            if os.path.lexists(self.path):
                owner = self.verify_owner(self.path)
                modified = portable_project(self.path)
                recovered = list(self.related_recoveries(owner, candidate))
                for path in recovered:
                    modified = max(modified, portable_project(path))
                info = {'projectOwner': owner, 'source':str(self.source), 'method':self.method}
                stored = None
                if os.path.lexists(self.listing):
                    try:
                        stored = read_owner(self.listing)
                        info.update(listingOwner=stored['id'], listingMethod=stored['mode'])
                    except ListingConflict:
                        info.update(listingOwner=None, listingMethod=None)
                matched = stored if stored and stored['id'] == owner and stored['mode'] == self.method else None
                primary = self.primary_project([self.path, *recovered], matched)
                archive = self.archive_directory(modified)
                for path in [self.path, *recovered]:
                    name = self.path.name if path == primary else (
                        self.path.stem + '.original.rex' if path == self.path else path.parent.name + '.rex')
                    moves.append((path, archive / name))
                info['relocated'] = {str(path):destination.name for path, destination in moves}
                if os.path.lexists(self.listing):
                    moves.append((self.listing, archive / self.listing.name))
            elif os.path.lexists(self.listing):
                raise ArchiveError(f'A pre-existing listing has no verifiable managed predecessor at {self.path}. '
                                   'Open the existing project to retain its history, or use a separate PXRD directory for a new project.')
            moves.append((candidate, self.path))
            transaction = {'archive':str(archive) if archive else None, 'started':[], 'lockToken':token,
                           'newOwner':candidate_owner}
            atomic_write(self.journal, json.dumps(transaction))
            try:
                for source, target in moves:
                    if os.path.lexists(target):
                        raise ArchiveError(f'Archive destination already exists: {target}')
                    transaction['started'].append([str(source), str(target)])
                    atomic_write(self.journal, json.dumps(transaction))
                    source.rename(target)
                yield self.path
                if archive:
                    atomic_write(archive / MANIFEST, json.dumps(info), create=True)
                transaction['committed'] = True
                atomic_write(self.journal, json.dumps(transaction))
                listing_lock.unlink()
                lock_owned = False
                self.journal.unlink()
                self.published_archive = archive / self.path.name if archive else None
            except BaseException:
                saved = json.loads(self.journal.read_text(encoding='utf-8'))
                if not saved.get('committed'):
                    self.rollback(saved)
                raise
        finally:
            if lock_owned:
                listing_lock.unlink(missing_ok=True)


def slot_for(info):
    if not info.get('archiveSlot'):
        return None
    return ProjectSlot(Path(info['source']), info['outputMethod'])


def archive_for(project_path, info, slot):
    if slot is None:
        return None
    explicit = info.get('archiveDirectory')
    root = Path(explicit) if explicit else next((parent for parent in project_path.parents
                                                if parent.parent == slot.archives), None)
    if root is None:
        return None
    if root.parent != slot.archives or root.resolve(strict=True) != root:
        raise ArchiveError(f'Invalid archived project location: {root}')
    manifest = json.loads((root / MANIFEST).read_text(encoding='utf-8'))
    if (manifest.get('projectOwner') != info.get('id') or manifest.get('source') != str(slot.source)
            or manifest.get('method') != slot.method):
        raise ArchiveError(f'Archived project ownership does not match {root}.')
    return root


def archived_listing(project):
    info = metadata(project)
    slot = slot_for(info)
    archive = archive_for(project.path.resolve(), info, slot)
    if archive is None:
        return None
    return archive / f'{source_path(project).stem}_{project.doc.mode}.lst'


def recovery_path(marker):
    record = json.loads(marker.read_text(encoding='utf-8'))
    if isinstance(record, str):
        return Path(record).resolve(strict=True)  # older, uniquely named projects
    original = Path(record['path'])
    slot = slot_for(record)
    if slot is None:
        raise ArchiveError('The saved recovery marker has no managed project identity.')
    owner = record['id']
    if original.exists() and document(original).get('ui', {}).get(PROJECT_KEY, {}).get('id') == owner:
        slot.verify_owner(original, owner, require_mode=False)
        return original
    matches = []
    for manifest_path in slot.archives.glob('*/' + MANIFEST):
        archive = manifest_path.parent
        info = json.loads(manifest_path.read_text(encoding='utf-8'))
        name = info.get('relocated', {}).get(str(original))
        if info.get('projectOwner') == owner and name and Path(name).name == name:
            candidate = archive / name
            slot.verify_owner(candidate, owner)
            archive_for(candidate, record, slot)
            matches.append(candidate)
    if len(matches) != 1:
        raise ArchiveError('The original recovery project moved or was replaced. Open its archived project from Work Folder.')
    return matches[0]
