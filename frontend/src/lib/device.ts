/** Turns what a browser or the phone app says about itself into a name a person recognises. */
const BROWSERS: [RegExp, string][] = [
  [/HealthBridge\//, 'HealthBridge app'],
  [/Edg\//, 'Edge'],
  [/Chrome\//, 'Chrome'],
  [/Firefox\//, 'Firefox'],
  [/Safari\//, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad/, 'iOS'],
  [/Android/, 'Android'],
  [/Mac OS X/, 'macOS'],
  [/Windows/, 'Windows'],
  [/Linux/, 'Linux'],
];

const first = (names: [RegExp, string][], text: string) => names.find(([pattern]) => pattern.test(text))?.[1];

export function deviceName(userAgent: string): string {
  if (!userAgent) return 'Unknown device';
  const program = first(BROWSERS, userAgent) ?? 'Browser';
  const system = first(SYSTEMS, userAgent);
  return system ? `${program} on ${system}` : program;
}

/** A keyboard shortcut as it is written on the person's own keyboard. */
export function shortcut(key: string, userAgent = navigator.userAgent): string {
  return /Mac|iPhone|iPad/.test(userAgent) ? `⌘${key.length > 1 ? ' ' : ''}${key}` : `Ctrl ${key}`;
}
