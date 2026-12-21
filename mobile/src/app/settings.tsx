import { ChevronRight, ExternalLink } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Pressable, Switch } from 'react-native';
import { Devices } from '@/features/account/Devices';
import { PasswordSheet } from '@/features/account/Password';
import { ProfileSheet } from '@/features/account/Profile';
import { useAuth, useUser } from '@/lib/auth';
import { useAppLock } from '@/lib/lock';
import { SERVER } from '@/lib/server';
import { go } from '@/navigation/go';
import { Button, Grow, List, Row, Screen, Section, Stack, TOUCH, Text, space, toast, useColors } from '@/ui';

/** Kept on the website, which has more room to explain them. */
const ON_THE_WEB = [
  { title: 'Two-step sign-in, email and deleting your account', path: '/settings' },
  { title: 'Help', path: '/help' },
  { title: 'Privacy policy', path: '/privacy' },
  { title: 'Terms of use', path: '/terms' },
  { title: 'Contact us', path: '/contact' },
];

export default function Settings() {
  const user = useUser();
  const { signOut } = useAuth();
  const [sheet, setSheet] = useState<'profile' | 'password'>();
  const [leaving, setLeaving] = useState(false);
  const close = () => setSheet(undefined);
  return (
    <Screen back title={user.name} sub={user.email}>
      <List items={LINKS.filter((l) => !l.role || l.role === user.role)} keyOf={(l) => l.title}>
        {(l) => <Line title={l.title} onPress={() => go(l.to)} />}
      </List>
      <Section title="Account">
        <List items={['profile', 'password'] as const} keyOf={(s) => s}>
          {(s) =>
            s === 'password' && user.is_demo ? (
              <Text tone="mute" style={{ paddingVertical: space.md }}>
                Demo accounts are shared, so the password cannot be changed.
              </Text>
            ) : (
              <Line title={s === 'profile' ? 'Profile' : 'Change password'} onPress={() => setSheet(s)} />
            )
          }
        </List>
      </Section>
      <LockSetting />
      <Devices />
      <Section title="On the website">
        <List items={ON_THE_WEB} keyOf={(l) => l.path}>
          {(l) => <Line title={l.title} outside onPress={() => void Linking.openURL(SERVER + l.path)} />}
        </List>
      </Section>
      <Button
        title="Sign out"
        busy={leaving}
        onPress={() => {
          setLeaving(true);
          void signOut().finally(() => setLeaving(false));
        }}
      />
      {sheet === 'profile' ? <ProfileSheet onClose={close} /> : null}
      {sheet === 'password' ? <PasswordSheet onClose={close} /> : null}
    </Screen>
  );
}

const LINKS: { title: string; to: string; role?: string }[] = [
  { title: 'Notifications', to: '/notifications' },
  { title: 'Health', to: '/health', role: 'patient' },
  { title: 'Bills', to: '/bills', role: 'patient' },
];

function Line({ title, outside, onPress }: { title: string; outside?: boolean; onPress: () => void }) {
  const c = useColors();
  const Icon = outside ? ExternalLink : ChevronRight;
  return (
    <Pressable
      accessibilityRole={outside ? 'link' : 'button'}
      accessibilityHint={outside ? 'Opens in your browser' : undefined}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: TOUCH, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <Row apart>
        <Text style={{ flex: 1 }}>{title}</Text>
        <Icon size={18} color={c.mute} strokeWidth={1.6} />
      </Row>
    </Pressable>
  );
}

function LockSetting() {
  const c = useColors();
  const { available, on, turn } = useAppLock();
  return (
    <Section title="App lock">
      <Row apart>
        <Grow>
          <Stack gap="xs">
            <Text>Ask to unlock HealthBridge</Text>
            <Text v="small" tone="mute">
              {available
                ? 'Uses your face, finger or phone code after a minute away.'
                : 'Set a screen lock on this phone first.'}
            </Text>
          </Stack>
        </Grow>
        <Switch
          accessibilityLabel="App lock"
          value={on}
          disabled={!available}
          onValueChange={(next) => void turn(next).catch(() => toast.error('The app lock could not be changed.'))}
          trackColor={{ true: c.ink, false: c.rule }}
          thumbColor={c.paper}
          ios_backgroundColor={c.rule}
        />
      </Row>
    </Section>
  );
}
