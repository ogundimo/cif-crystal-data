const enabled = process.env.XRAY_SUITE_STARTUP_TRACE === '1';

export function startupTiming(stage: string, details?: Record<string, number>, timeMs?: number): void {
  if (!enabled) return;
  console.info('XRAY_STARTUP ' + JSON.stringify({
    stage, timeMs: timeMs ?? performance.timeOrigin + performance.now(), ...details
  }));
}

export const startupTracing = enabled;
