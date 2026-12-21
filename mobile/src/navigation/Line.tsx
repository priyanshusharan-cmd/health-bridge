import { ChevronRight, ExternalLink } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { Row, TOUCH, Text, useColors } from '@/ui';

interface LineProps {
  title: string;
  /** What is behind it, in a word or two. */
  note?: string;
  /** Opens the website rather than a page of the app. */
  outside?: boolean;
  onPress: () => void;
}

/** One line of a menu. */
export function Line({ title, note, outside, onPress }: LineProps) {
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
        {note ? (
          <Text v="small" tone="mute">
            {note}
          </Text>
        ) : null}
        <Icon size={18} color={c.mute} strokeWidth={1.6} />
      </Row>
    </Pressable>
  );
}
