import DateTimePicker from '@react-native-community/datetimepicker';
import { CalendarDays } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { day, localInput, time } from '@web/lib/format';
import { Button, LinkText } from './Button';
import { Field, Input } from './Field';
import { Row } from './layout';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { HAIR, TOUCH, space, useColors } from './theme';

interface DateFieldProps {
  label: string;
  /** `2026-12-22`, or `2026-12-22T09:30` with `withTime`; empty when nothing is chosen. */
  value: string;
  onChange: (value: string) => void;
  withTime?: boolean;
  latest?: Date;
  earliest?: Date;
  clearable?: boolean;
  hint?: string;
  error?: string;
}

const DATE_LENGTH = 10;
const asDate = (value: string) =>
  value ? new Date(value.length > DATE_LENGTH ? value : `${value}T12:00`) : new Date();

/** A date, chosen with the phone's own calendar and clock. */
export function DateField(props: DateFieldProps) {
  if (Platform.OS === 'web') return <TypedDate {...props} />;
  return <ChosenDate {...props} />;
}

/** Browsers have no phone calendar; only seen while developing. */
function TypedDate({ label, value, onChange, withTime, hint, error }: DateFieldProps) {
  return (
    <Input
      label={label}
      value={value}
      onChangeText={onChange}
      placeholder={withTime ? 'YYYY-MM-DDTHH:MM' : 'YYYY-MM-DD'}
      hint={hint}
      error={error}
    />
  );
}

function ChosenDate({ label, value, onChange, withTime, latest, earliest, clearable, hint, error }: DateFieldProps) {
  const c = useColors();
  const [asking, setAsking] = useState<'date' | 'time'>();
  const chosen = asDate(value);
  const give = (d: Date) => onChange(withTime ? localInput(d) : localInput(d).slice(0, DATE_LENGTH));
  const words = value ? `${day(chosen, { year: true })}${withTime ? `, ${time(chosen)}` : ''}` : 'Not set';
  const ios = Platform.OS === 'ios';
  const picker = (mode: 'date' | 'time') => (
    <DateTimePicker
      mode={mode}
      value={chosen}
      display={ios ? (mode === 'date' ? 'inline' : 'spinner') : 'default'}
      accentColor={c.ink}
      maximumDate={latest}
      minimumDate={earliest}
      onValueChange={(_, picked) => {
        give(picked);
        if (!ios) setAsking(mode === 'date' && withTime ? 'time' : undefined); // Android asks in two dialogs
      }}
      onDismiss={() => setAsking(undefined)}
    />
  );
  return (
    <Field label={label} hint={hint} error={error}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${words}`}
        accessibilityHint="Opens the calendar"
        onPress={() => setAsking('date')}
        style={({ pressed }) => ({
          minHeight: TOUCH,
          paddingHorizontal: space.md,
          justifyContent: 'center',
          borderWidth: HAIR,
          borderColor: error ? c.clash : c.ink,
          backgroundColor: pressed ? c.band : c.paper,
        })}
      >
        <Row apart>
          <Text tone={value ? 'ink' : 'mute'}>{words}</Text>
          <CalendarDays size={18} color={c.ink} />
        </Row>
      </Pressable>
      {clearable && value ? <LinkText title="Remove the date" onPress={() => onChange('')} /> : null}
      {asking && !ios ? picker(asking) : null}
      {asking && ios ? (
        <Sheet
          title={label}
          onClose={() => setAsking(undefined)}
          footer={
            <Button
              kind="main"
              title="Done"
              onPress={() => {
                give(chosen);
                setAsking(undefined);
              }}
            />
          }
        >
          <View>
            {picker('date')}
            {withTime ? picker('time') : null}
          </View>
        </Sheet>
      ) : null}
    </Field>
  );
}
