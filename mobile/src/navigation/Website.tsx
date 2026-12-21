import { Linking } from 'react-native';
import { SERVER } from '@/lib/server';
import { Button } from '@/ui';

/** For the work that needs a larger screen than a phone. */
export function Website({ title, path = '/' }: { title: string; path?: string }) {
  return (
    <Button
      title={title}
      accessibilityHint="Opens in your browser"
      onPress={() => void Linking.openURL(SERVER + path)}
      style={{ alignSelf: 'flex-start' }}
    />
  );
}
