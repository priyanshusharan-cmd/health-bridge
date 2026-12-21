import Constants from 'expo-constants';
import { Platform } from 'react-native';

const API_PORT = 8000;

/** While developing, the API runs on the computer the app was loaded from. */
function developmentServer(): string {
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:${API_PORT}`;
}

/** Where the HealthBridge server is. Store builds have it built in; see app.config.ts. */
export const SERVER = (process.env.EXPO_PUBLIC_API_URL || developmentServer()).replace(/\/+$/, '');

const system =
  Platform.OS === 'ios'
    ? `${Platform.isPad ? 'iPad' : 'iPhone'}; iOS ${Platform.Version}`
    : Platform.OS === 'android'
      ? `${Platform.constants.Model}; Android ${Platform.constants.Release}`
      : '';

/** Names this phone in the list of signed-in devices. A browser always sends its own name instead. */
export const USER_AGENT: Record<string, string> = system
  ? { 'User-Agent': `HealthBridge/${Constants.expoConfig?.version ?? '1'} (${system.replace(/[^\x20-\x7e]/g, '')})` }
  : {};
