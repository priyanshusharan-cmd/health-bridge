import { describe, expect, it } from 'vitest';
import { deviceName, shortcut } from './device';

describe('deviceName', () => {
  it.each([
    ['HealthBridge/1.0.0 (iPhone; iOS 26.1)', 'HealthBridge app on iOS'],
    ['HealthBridge/1.0.0 (Pixel 10; Android 16)', 'HealthBridge app on Android'],
    ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0', 'Edge on Windows'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/18 Safari/605', 'Safari on macOS'],
    ['curl/8.7', 'Browser'],
    ['', 'Unknown device'],
  ])('%s', (agent, name) => expect(deviceName(agent)).toBe(name));
});

it('names shortcuts by the keys the keyboard has', () => {
  expect(shortcut('K', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('⌘K');
  expect(shortcut('K', 'Mozilla/5.0 (Windows NT 10.0; Win64)')).toBe('Ctrl K');
});
