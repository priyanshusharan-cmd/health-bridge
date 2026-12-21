import { ChevronDown } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Field, Input } from './Field';
import { List, Row } from './layout';
import { Pattern } from './Pattern';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { HAIR, TOUCH, space, useColors } from './theme';

const SEARCH_FROM = 9; // a list longer than one screen gets a search box

interface Option<T extends string> {
  value: T;
  label: string;
  note?: string;
}

/** One of many: shows the choice, and opens the list over the page. */
export function Picker<T extends string>({
  label,
  value,
  onChange,
  options,
  hint,
  error,
}: {
  label: string;
  value: T | undefined;
  onChange: (value: T) => void;
  options: Option<T>[];
  hint?: string;
  error?: string;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const chosen = options.find((o) => o.value === value);
  const wanted = q.trim().toLowerCase();
  const found = options.filter((o) => `${o.label} ${o.note ?? ''}`.toLowerCase().includes(wanted));
  const close = () => {
    setOpen(false);
    setQ('');
  };
  return (
    <Field label={label} hint={hint} error={error}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen?.label ?? 'not chosen'}`}
        accessibilityHint="Opens the list of choices"
        onPress={() => setOpen(true)}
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
          <Text style={{ flex: 1 }} numberOfLines={1}>
            {chosen?.label ?? 'Choose'}
          </Text>
          <ChevronDown size={18} color={c.ink} />
        </Row>
      </Pressable>
      {open ? (
        <Sheet title={label} onClose={close}>
          {options.length >= SEARCH_FROM ? (
            <Input label="Search" value={q} onChangeText={setQ} autoCorrect={false} />
          ) : null}
          <List items={found} keyOf={(o) => o.value}>
            {(o) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: o.value === value }}
                accessibilityLabel={o.note ? `${o.label}, ${o.note}` : o.label}
                onPress={() => {
                  onChange(o.value);
                  close();
                }}
                style={({ pressed }) => ({
                  minHeight: TOUCH,
                  paddingVertical: space.md,
                  backgroundColor: pressed ? c.band : 'transparent',
                })}
              >
                <Row>
                  <Pattern fill={o.value === value ? 'done' : 'none'} />
                  <View style={{ flex: 1 }}>
                    <Text>{o.label}</Text>
                    {o.note ? (
                      <Text v="small" tone="mute">
                        {o.note}
                      </Text>
                    ) : null}
                  </View>
                </Row>
              </Pressable>
            )}
          </List>
          {found.length ? null : <Text tone="mute">Nothing matches.</Text>}
        </Sheet>
      ) : null}
    </Field>
  );
}
