import { Barlow_400Regular } from '@expo-google-fonts/barlow/400Regular';
import { Barlow_600SemiBold } from '@expo-google-fonts/barlow/600SemiBold';
import { BarlowSemiCondensed_600SemiBold } from '@expo-google-fonts/barlow-semi-condensed/600SemiBold';
import { Federo_400Regular } from '@expo-google-fonts/federo/400Regular';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack as Pages } from 'expo-router/stack';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/lib/auth';
import { AppLock } from '@/lib/lock';
import { queryClient, refreshOnReturn } from '@/lib/queryClient';
import { ErrorState, space, useColors } from '@/ui';
import { Toaster } from '@/ui/toast';

/** Pages for people who are signed in. A page missing here would open for anyone with its address. */
const PRIVATE = [
  '(tabs)',
  'visit',
  'records/[id]',
  'health',
  'messages/[id]',
  'notifications',
  'visits/[id]',
  'bills/index',
  'bills/[id]',
  'settings',
  'patients/[pid]/index',
  'patients/[pid]/brief',
  'patients/[pid]/visits',
  'patients/[pid]/records/index',
  'patients/[pid]/records/[rid]',
  'patients/[pid]/health',
  'patients/[pid]/care-plan',
  'patients/[pid]/messages',
];

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  useEffect(refreshOnReturn, []);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AppLock>
            <App />
          </AppLock>
          <Toaster />
          <StatusBar style="auto" />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function App() {
  const c = useColors();
  const { user, loading, error, retry } = useAuth();
  const [drawn, failed] = useFonts({
    Federo_400Regular,
    Barlow_400Regular,
    Barlow_600SemiBold,
    BarlowSemiCondensed_600SemiBold,
  });
  const ready = (drawn || !!failed) && !loading; // without its fonts the app still works, in the phone's own

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  if (error && !user) return <NoServer error={error} retry={retry} />;
  return (
    <Pages screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.paper } }}>
      <Pages.Protected guard={!!user} redirectTo="signin">
        {PRIVATE.map((name) => (
          <Pages.Screen key={name} name={name} />
        ))}
      </Pages.Protected>
      <Pages.Protected guard={!user} redirectTo="(tabs)">
        <Pages.Screen name="signin" options={{ animation: 'fade' }} />
        <Pages.Screen name="forgot" />
      </Pages.Protected>
    </Pages>
  );
}

function NoServer({ error, retry }: { error: unknown; retry: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{ flex: 1, justifyContent: 'center', padding: space.lg, paddingTop: insets.top, backgroundColor: c.paper }}
    >
      <ErrorState error={error} retry={retry} />
    </View>
  );
}
