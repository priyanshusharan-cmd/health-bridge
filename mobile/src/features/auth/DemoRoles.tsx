import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { DEMO_NOTE } from '@web/features/auth/demoNotes';
import type { User } from '@web/lib/types';
import { api, generalError } from '@/lib/api';
import { FormError, Grow, List, Row, Section, Text, space, useColors } from '@/ui';

/** Opens the shared demo clinic in one of its roles. There is no password to type or to publish. */
export function DemoRoles({ onOpen }: { onOpen: (user: User) => void }) {
  const c = useColors();
  const roles = useQuery({
    queryKey: ['demo-roles'],
    queryFn: () => api.get<{ role: string; label: string; name: string }[]>('/demo/roles'),
    staleTime: Infinity,
  });
  const open = useMutation({
    mutationFn: (role: string) => api.post<User>('/demo/session', { role }),
    onSuccess: onOpen,
  });
  if (!roles.data?.length) return null;
  return (
    <Section title="Or open the demo clinic as">
      <FormError message={generalError(open.error)} />
      <List items={roles.data} keyOf={(r) => r.role}>
        {({ role, label }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label}. ${DEMO_NOTE[role] ?? ''}`}
            disabled={open.isPending}
            onPress={() => open.mutate(role)}
            style={({ pressed }) => ({
              paddingVertical: space.md,
              backgroundColor: pressed ? c.band : 'transparent',
            })}
          >
            <Row>
              <Grow>
                <Text strong>{label}</Text>
                <Text v="small" tone="mute">
                  {DEMO_NOTE[role]}
                </Text>
              </Grow>
              <ChevronRight size={18} color={c.mute} />
            </Row>
          </Pressable>
        )}
      </List>
      <Text v="tiny" tone="mute">
        Demo accounts are shared and hold sample patients only. The demo resets daily.
      </Text>
    </Section>
  );
}
