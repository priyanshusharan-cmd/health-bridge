import type { ExpoConfig } from 'expo/config';

const api = process.env.EXPO_PUBLIC_API_URL ?? '';

// A store build that cannot reach a server, or talks to it unencrypted, must never leave the build machine.
if (process.env.EAS_BUILD_PROFILE === 'production' && !api.startsWith('https://'))
  throw new Error('Set EXPO_PUBLIC_API_URL to the https address of your HealthBridge server.');

const paper = '#ffffff';
const ink = '#111111';

const config: ExpoConfig = {
  name: 'HealthBridge',
  slug: 'healthbridge',
  version: '1.0.0',
  scheme: 'healthbridge',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: 'com.healthbridge.app',
    supportsTablet: true,
    config: { usesNonExemptEncryption: false },
  },
  android: {
    package: 'com.healthbridge.app',
    allowBackup: false, // sign-in and health data stay on this phone
    adaptiveIcon: {
      backgroundColor: paper,
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/adaptive-icon.png',
    },
  },
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    '@react-native-community/datetimepicker',
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        imageWidth: 96,
        backgroundColor: paper,
        dark: { image: './assets/splash-dark.png', backgroundColor: ink },
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission:
          'HealthBridge uses the camera so you can photograph a paper report and add it to your records.',
        photosPermission: 'HealthBridge opens your photos so you can choose a report to add to your records.',
        microphonePermission: false,
      },
    ],
    [
      'expo-local-authentication',
      { faceIDPermission: 'HealthBridge uses Face ID to keep your health records private on this phone.' },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default config;
