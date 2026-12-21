import { useState } from 'react';
import { plural } from '@web/lib/format';
import { InviteSheet } from '@/features/doctor/InviteSheet';
import { PatientRow } from '@/features/doctor/PatientRow';
import { useUser } from '@/lib/auth';
import { keys, usePatients, useRefresh } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { Button, ErrorState, Input, List, Loading, Screen, Text } from '@/ui';

export default function Patients() {
  const { is_demo } = useUser();
  const { data, isPending, error, refetch } = usePatients();
  const refresh = useRefresh(keys.patients);
  const [name, setName] = useState('');
  const [inviting, setInviting] = useState(false);
  const wanted = name.trim().toLowerCase();
  const rows = (data ?? []).filter((card) => card.patient.name.toLowerCase().includes(wanted));
  return (
    <Screen
      title="Patients"
      sub={data ? `${plural(data.length, 'patient')} on your care list` : undefined}
      corner={<Corner />}
      actions={is_demo ? undefined : <Button kind="main" title="Invite patient" onPress={() => setInviting(true)} />}
      onRefresh={refresh}
    >
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data?.length ? (
        <Input label="Find by name" value={name} onChangeText={setName} autoCorrect={false} />
      ) : data ? (
        <Text tone="mute">Patients join your list when they accept an email invitation.</Text>
      ) : null}
      {wanted && !rows.length ? <Text tone="mute">Nobody on your list has that name.</Text> : null}
      <List items={rows} keyOf={(card) => card.patient.id}>
        {(card) => <PatientRow card={card} />}
      </List>
      {inviting ? <InviteSheet onClose={() => setInviting(false)} /> : null}
    </Screen>
  );
}
