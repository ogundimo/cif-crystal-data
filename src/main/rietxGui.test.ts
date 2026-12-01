import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RietxGuiStartupResult } from '../shared/refinementPreparation';
import { registerRietxGui } from './rietxGui';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: {sender: unknown}, input?: unknown) => Promise<RietxGuiStartupResult>>(),
  app: { getPath: vi.fn(), getAppPath: vi.fn(), on: vi.fn() },
  spawn: vi.fn(),
}));
vi.mock('electron', () => ({
  app: mocks.app,
  ipcMain: {handle: (channel: string, handler: never) => mocks.handlers.set(channel, handler)},
  shell: {},
}));
vi.mock('node:child_process', () => ({spawn: mocks.spawn}));
vi.mock('./refinement', () => ({
  getExperimental: () => ({fileName:'test.xy', points:[{twoTheta:20, intensity:100}]}),
}));

class TestChild extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill = vi.fn();
  constructor(readonly pid: number) { super(); }
  ready(port: number) { this.stdout.write(JSON.stringify({url:`http://127.0.0.1:${port}/`}) + '\n'); }
  exit(code: number | null, signal: NodeJS.Signals | null = null) { this.emit('exit', code, signal); }
  close(code: number | null, signal: NodeJS.Signals | null = null) { this.emit('close', code, signal); }
}

class Owner extends EventEmitter {
  send = vi.fn();
  destroyed = false;
  constructor(readonly id: number) { super(); }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; this.emit('destroyed'); }
}

const input = {entryIds:[1], experimentalId:'test', method:'rietveld', wavelength:1.5406};
const invoke = (channel: string, sender: Owner, request?: unknown) => mocks.handlers.get(channel)!({sender}, request);
const start = (owner: Owner) => invoke('cif:startRietxGui', owner, input);
const reopen = (owner: Owner) => invoke('cif:reopenRietxGui', owner);
let folder: string;
let children: TestChild[];
async function childAt(index: number) {
  return vi.waitFor(() => {
    expect(children[index]).toBeDefined();
    return children[index];
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  folder = await mkdtemp(join(tmpdir(), 'xray-rietx-lifecycle-'));
  children = [];
  mocks.app.getPath.mockReturnValue(folder);
  mocks.app.getAppPath.mockReturnValue(folder);
  mocks.spawn.mockImplementation(() => {
    const child = new TestChild(1000 + children.length);
    children.push(child);
    return child;
  });
  registerRietxGui(async () => ({text:'data_test', formula:'NaCl', warnings:[]}));
});

afterEach(async () => {
  for (const child of children) child.exit(0);
  await rm(folder, {recursive:true, force:true});
});

describe('RietX GUI process ownership', () => {
  it('shares a pending start and suppresses intentional closure notifications', async () => {
    const owner = new Owner(1);
    const pending = start(owner);
    const duplicate = start(owner);
    const child = await childAt(0);
    child.ready(5100);
    expect(await pending).toMatchObject({url:'http://127.0.0.1:5100/', sessionId:expect.any(String)});
    expect(await duplicate).toEqual(await pending);
    expect(children).toHaveLength(1);
    owner.destroy();
    expect(child.kill).toHaveBeenCalledOnce();
    child.exit(null, 'SIGTERM');
    expect(owner.send).not.toHaveBeenCalled();
  });

  it('reports a bounded diagnostic and keeps a reopened server despite a late old close', async () => {
    const owner = new Owner(1);
    const initial = start(owner);
    const first = await childAt(0);
    first.ready(5100);
    const old = await initial;
    if ('error' in old) throw new Error(old.error.details);
    first.stderr.write('x'.repeat(4200) + ' crash');
    first.exit(7);
    expect(owner.send).toHaveBeenCalledExactlyOnceWith('cif:rietxGuiExit', {
      sessionId:old.sessionId, pid:1000, code:7, signal:null, folder:old.folder,
      details:'x'.repeat(3994) + ' crash',
    });
    expect(await start(owner)).toMatchObject({error:{message:expect.stringContaining('Reopen RietX')}});
    expect(children).toHaveLength(1);
    const recovered = reopen(owner);
    const second = await childAt(1);
    second.ready(5101);
    const next = await recovered;
    expect(next).toMatchObject({url:'http://127.0.0.1:5101/', sessionId:expect.any(String)});
    if ('error' in next) throw new Error(next.error.details);
    expect(next.sessionId).not.toBe(old.sessionId);
    expect(JSON.parse(await readFile(join(next.folder, 'gui-request.json'), 'utf8'))).toEqual({
      folder:next.folder, reopenFrom:old.folder, stateDir:join(folder,'refinements','gui-state'),
    });
    first.close(7);
    expect(await start(owner)).toEqual(next);
    await vi.waitFor(async () => {
      expect(await readFile(join(old.folder, 'gui-startup.log'), 'utf8')).toContain('Exit: 7');
    });
    expect(owner.send).toHaveBeenCalledOnce();
  });

  it('releases a failed start for retry and isolates a second owner', async () => {
    const a = new Owner(1);
    const b = new Owner(2);
    const failing = start(a);
    const first = await childAt(0);
    first.stderr.write('startup failed');
    first.exit(3);
    first.close(3);
    expect(await failing).toMatchObject({error:{details:expect.stringContaining('startup failed')}});
    expect(a.send).not.toHaveBeenCalled();
    const retry = start(a);
    const second = await childAt(1);
    const independent = start(b);
    const other = await childAt(2);
    second.ready(5101);
    other.ready(5102);
    expect(await retry).toMatchObject({url:'http://127.0.0.1:5101/'});
    expect(await independent).toMatchObject({url:'http://127.0.0.1:5102/'});
    second.exit(null, 'SIGTERM');
    expect(a.send).toHaveBeenCalledWith('cif:rietxGuiExit', expect.objectContaining({signal:'SIGTERM'}));
    expect(b.send).not.toHaveBeenCalled();
    expect(await start(b)).toEqual(await independent);
  });

  it('stops owned children at app shutdown and refuses another launch', async () => {
    const owner = new Owner(1);
    const pending = start(owner);
    const child = await childAt(0);
    child.ready(5100);
    await pending;
    const quit = mocks.app.on.mock.calls.find(([event]) => event === 'before-quit')![1];
    quit();
    expect(child.kill).toHaveBeenCalledOnce();
    child.exit(null, 'SIGTERM');
    expect(owner.send).not.toHaveBeenCalled();
    expect(await start(new Owner(2))).toMatchObject({error:{details:'Refinement window closed.'}});
    expect(children).toHaveLength(1);
  });
});
