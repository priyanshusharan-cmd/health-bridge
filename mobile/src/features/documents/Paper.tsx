import type { ReactNode } from 'react';
import { person } from '@web/lib/format';
import type { ClinicAddress, PatientIdentity } from '@web/lib/types';
import { Rule, Stack, Text } from '@/ui';

/** The clinic's letterhead, then the person it is about: the same order as on the printed page. */
export function Letterhead({ clinic, patient }: { clinic?: ClinicAddress; patient?: PatientIdentity }) {
  const where = [clinic?.address || clinic?.city, clinic?.phone].filter(Boolean).join(' · ');
  return (
    <Stack gap="md">
      {clinic ? (
        <Stack gap="xs">
          <Text v="number">{clinic.name}</Text>
          <Text v="small" tone="mute">
            {where}
            {clinic.registration_no ? `\nReg. ${clinic.registration_no}` : ''}
          </Text>
        </Stack>
      ) : null}
      {patient ? (
        <Text v="small">
          <Text v="small" strong>
            {patient.name}
          </Text>
          {'  '}
          {[person(patient), patient.mrn].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      <Rule strong />
    </Stack>
  );
}

/** One labelled part of a document. Left out when there is nothing to say. */
export function Part({ label, children }: { label: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <Stack gap="xs">
      <Text v="label" tone="mute">
        {label}
      </Text>
      {typeof children === 'string' ? <Text selectable>{children}</Text> : children}
    </Stack>
  );
}
