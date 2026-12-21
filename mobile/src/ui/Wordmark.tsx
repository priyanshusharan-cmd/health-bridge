import { View } from 'react-native';
import { Row } from './layout';
import { Pattern } from './Pattern';
import { Text } from './Text';
import { useColors } from './theme';

/** The product's mark: a staff holding a finished block and one that is waiting for someone. */
export function Wordmark() {
  const c = useColors();
  return (
    <Row gap="md" accessible accessibilityLabel="HealthBridge">
      <View
        style={{
          borderLeftWidth: 1.5,
          borderRightWidth: 1.5,
          borderColor: c.ink,
          paddingHorizontal: 2.5,
          paddingVertical: 3,
          gap: 3,
        }}
      >
        <Pattern fill="done" style={{ width: 8, height: 11 }} />
        <Pattern fill="you" style={{ width: 8, height: 11 }} />
      </View>
      <Text v="display" style={{ fontSize: 24, lineHeight: 30 }}>
        HealthBridge
      </Text>
    </Row>
  );
}
