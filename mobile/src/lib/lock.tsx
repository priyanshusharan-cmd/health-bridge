import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, SheetsHidden, Stack, Text, Wordmark, space, useColors } from '@/ui';
import { useAuth } from './auth';

const SETTING = 'app-lock';
const PHONE = Platform.OS !== 'web';
/** Long enough to read a code in the mail app and come back. */
const GRACE = 60_000;

interface Lock {
  /** Whether this phone has a face, finger or code to ask for. */
  available: boolean;
  on: boolean;
  turn: (on: boolean) => Promise<void>;
}

const LockContext = createContext<Lock>({ available: false, on: false, turn: async () => {} });
export const useAppLock = () => useContext(LockContext);

const canProve = async () =>
  PHONE && (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;

const prove = async (reason: string) =>
  (await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: 'Cancel' })).success;

/** An unreadable setting counts as on: it must never unlock anything. */
const readSetting = async () => {
  if (!PHONE) return false;
  try {
    return (await SecureStore.getItemAsync(SETTING)) === 'on';
  } catch {
    return true;
  }
};

/** Keeps records out of the list of open apps. On Android the same switch also stops screenshots. */
function hideInAppList(on: boolean) {
  if (Platform.OS === 'ios') void ScreenCapture.enableAppSwitcherProtectionAsync(1).catch(() => {});
  if (Platform.OS === 'android')
    void (on ? ScreenCapture.preventScreenCaptureAsync() : ScreenCapture.allowScreenCaptureAsync()).catch(() => {});
}

/** Asks for the face, finger or code of the phone's owner before health records are shown. */
export function AppLock({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const [available, setAvailable] = useState(false);
  const [on, setOn] = useState<boolean>(); // unknown until the setting is read, and nothing is drawn before that
  const [locked, setLocked] = useState(true);
  const leftAt = useRef<number | null>(null);
  const asking = useRef(false);

  useEffect(() => {
    void canProve().then(setAvailable, () => setAvailable(false));
    void readSetting().then(setOn);
  }, []);

  useEffect(() => {
    if (on !== undefined) hideInAppList(on);
  }, [on]);

  useEffect(() => {
    const listening = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt.current ??= Date.now();
      if (state !== 'active') return;
      if (leftAt.current && Date.now() - leftAt.current > GRACE) setLocked(true);
      leftAt.current = null;
    });
    return () => listening.remove();
  }, []);

  /** One question at a time: a second one would cancel the first. */
  const ask = useCallback(async (reason: string) => {
    if (asking.current) return false;
    asking.current = true;
    try {
      return await prove(reason);
    } finally {
      asking.current = false;
    }
  }, []);

  const unlock = useCallback(() => {
    void ask('Unlock HealthBridge').then((proved) => {
      if (proved) setLocked(false);
    });
  }, [ask]);

  const shut = !!user && !!on && locked;
  useEffect(() => {
    if (shut) unlock();
  }, [shut, unlock]);

  const value = useMemo<Lock>(
    () => ({
      available,
      on: !!on,
      turn: async (next) => {
        if (!(await ask(next ? 'Turn on the app lock' : 'Turn off the app lock'))) return;
        await SecureStore.setItemAsync(SETTING, next ? 'on' : 'off');
        setLocked(false);
        setOn(next);
      },
    }),
    [available, on, ask],
  );

  if (on === undefined) return null;
  return (
    <LockContext.Provider value={value}>
      <SheetsHidden.Provider value={shut}>
        {/* Pages stay in place while locked, so nothing half-written is lost. */}
        <View
          style={{ flex: 1, display: shut ? 'none' : 'flex' }}
          accessibilityElementsHidden={shut}
          importantForAccessibility={shut ? 'no-hide-descendants' : 'auto'}
        >
          {children}
        </View>
      </SheetsHidden.Provider>
      {shut ? <Locked onUnlock={unlock} onSignOut={() => void signOut()} /> : null}
    </LockContext.Provider>
  );
}

function Locked({ onUnlock, onSignOut }: { onUnlock: () => void; onSignOut: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.xxl,
        paddingHorizontal: space.xl,
        paddingBottom: insets.bottom,
        backgroundColor: c.paper,
      }}
    >
      <Wordmark />
      <Stack gap="lg" style={{ alignItems: 'center' }}>
        <Text tone="mute">Locked to keep your records private</Text>
        <Button kind="main" title="Unlock" onPress={onUnlock} />
        <Button kind="quiet" title="Sign out" onPress={onSignOut} />
      </Stack>
    </View>
  );
}
