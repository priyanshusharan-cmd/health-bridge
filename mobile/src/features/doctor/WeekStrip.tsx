import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { isoDate, mondayOf, weekFrom } from '@web/features/clinician/week';
import { longDay } from '@web/lib/format';
import { HAIR, Row, TOUCH, Text, space, useColors } from '@/ui';

interface WeekStripProps {
  selected: Date;
  onSelect: (day: Date) => void;
  /** How many visits are booked on a day, by its `YYYY-MM-DD`. */
  booked: Record<string, number>;
}

const moved = (day: Date, by: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + by);

/** Seven days side by side. A mark under a day means someone is booked. */
export function WeekStrip({ selected, onSelect, booked }: WeekStripProps) {
  const c = useColors();
  const today = isoDate(new Date());
  return (
    <Row gap="xs">
      <Arrow icon={ChevronLeft} label="Previous week" onPress={() => onSelect(moved(selected, -7))} />
      {weekFrom(mondayOf(selected)).map((d) => {
        const key = isoDate(d);
        const on = key === isoDate(selected);
        const visits = booked[key] ?? 0;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${longDay(d)}${visits ? `, ${visits} booked` : ''}`}
            onPress={() => onSelect(d)}
            style={({ pressed }) => ({
              flex: 1,
              alignItems: 'center',
              gap: 3,
              paddingVertical: space.sm,
              borderWidth: HAIR,
              borderColor: key === today ? c.ink : 'transparent',
              backgroundColor: on ? c.ink : pressed ? c.band : 'transparent',
            })}
          >
            <Text v="label" maxFontSizeMultiplier={1.2} tone={on ? 'onInk' : 'mute'} style={{ letterSpacing: 0.4 }}>
              {d.toLocaleDateString(undefined, { weekday: 'narrow' })}
            </Text>
            <Text strong maxFontSizeMultiplier={1.2} tone={on ? 'onInk' : 'ink'}>
              {d.getDate()}
            </Text>
            <View style={{ width: 14, height: 4, backgroundColor: visits ? (on ? c.onInk : c.ink) : 'transparent' }} />
          </Pressable>
        );
      })}
      <Arrow icon={ChevronRight} label="Next week" onPress={() => onSelect(moved(selected, 7))} />
    </Row>
  );
}

function Arrow({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ left: space.lg, right: space.sm }}
      onPress={onPress}
      style={{ width: 24, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon size={22} color={c.ink} strokeWidth={1.6} />
    </Pressable>
  );
}
