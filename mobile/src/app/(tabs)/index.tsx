import { firstName, longDay } from '@web/lib/format';
import { useAuth, useUser } from '@/lib/auth';
import { Button, Screen } from '@/ui';

export default function Home() {
  const user = useUser();
  const { signOut } = useAuth();
  return (
    <Screen title={firstName(user.name)} sub={longDay(new Date())}>
      <Button title="Sign out" onPress={signOut} />
    </Screen>
  );
}
