declare global {
  interface Window {
    xrayStartupTiming?: (stage: string) => void;
  }
}

export function startupTiming(stage: string): void {
  window.xrayStartupTiming?.(stage);
}
