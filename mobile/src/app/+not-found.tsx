import { router } from 'expo-router';
import { AuthPage } from '@/features/auth/AuthPage';
import { Button } from '@/ui';

export default function NotFound() {
  return (
    <AuthPage title="Page not found" intro="The link may be old or incomplete.">
      <Button kind="main" title="Go to home" onPress={() => router.replace('/')} />
    </AuthPage>
  );
}
