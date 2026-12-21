import Constants from 'expo-constants';

const API_PORT = 8000;

/** While developing, the API runs on the computer the app was loaded from. */
function developmentServer(): string {
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:${API_PORT}`;
}

/** Where the HealthBridge server is. Store builds have it built in; see app.config.ts. */
export const SERVER = (process.env.EXPO_PUBLIC_API_URL || developmentServer()).replace(/\/+$/, '');
