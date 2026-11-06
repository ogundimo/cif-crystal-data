import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BrowserWindow, Rectangle } from 'electron';

const { screen } = vi.hoisted(() => ({ screen: {
  getDisplayMatching: vi.fn(), getDisplayNearestPoint: vi.fn(), getCursorScreenPoint: vi.fn(),
  on: vi.fn(), removeListener: vi.fn()
} }));
vi.mock('electron', () => ({ screen }));

import { movableWindowBounds, recoverMovableWindow } from './windowBounds';

const primary = { x: 0, y: 0, width: 1280, height: 720 };
const secondary = { x: -1600, y: 40, width: 1600, height: 960 };
beforeEach(() => {
  vi.clearAllMocks();
  screen.getDisplayNearestPoint.mockReturnValue({ workArea: primary });
  screen.getDisplayMatching.mockImplementation((bounds: Rectangle) => ({
    workArea: bounds.x + bounds.width / 2 < 0 ? secondary : primary
  }));
});

it('restores a native window on the secondary display at its saved size', () => {
  const saved = { x: -1480, y: 100, width: 1200, height: 800 };
  expect(movableWindowBounds(1400, 850, 700, 500, null, saved)).toEqual({
    ...saved, minWidth: 700, minHeight: 500
  });
});

it('lets a window cross displays and clamps only after display removal', () => {
  const bounds = { x: -1480, y: 100, width: 1400, height: 800 };
  const win = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, isMaximized: () => false, isMinimized: () => false, isFullScreen: () => false,
    getNormalBounds: () => bounds, setBounds: vi.fn(), setMinimumSize: vi.fn()
  });
  const save = vi.fn();
  recoverMovableWindow(win as unknown as BrowserWindow, 700, 500, save);
  win.emit('move'); win.emit('resize');
  expect(win.setBounds).not.toHaveBeenCalled();
  screen.getDisplayMatching.mockReturnValue({ workArea: primary });
  screen.on.mock.calls.find(([name]) => name === 'display-removed')![1]();
  expect(win.setBounds).toHaveBeenCalledWith(primary);
  win.emit('close'); win.emit('closed');
  expect(save).toHaveBeenCalledWith(bounds);
  expect(screen.removeListener).toHaveBeenCalledTimes(2);
});
