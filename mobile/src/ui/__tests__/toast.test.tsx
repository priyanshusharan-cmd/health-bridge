import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Sheet, Text, toast } from '@/ui';
import { Toaster } from '@/ui/toast';

const EDGES = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

const app = (sheetOpen: boolean) => (
  <SafeAreaProvider initialMetrics={EDGES}>
    <Toaster />
    {sheetOpen ? (
      <Sheet title="Cancel this visit?" onClose={() => {}}>
        <Text>14:20</Text>
      </Sheet>
    ) : null}
  </SafeAreaProvider>
);

test('a message said in a sheet is seen there, once, and is still seen after the sheet closes', async () => {
  const { rerender } = await render(app(true));
  await act(async () => toast.error('That time has passed.'));
  expect(screen.getAllByText('That time has passed.')).toHaveLength(1);
  await rerender(app(false));
  expect(screen.getAllByText('That time has passed.')).toHaveLength(1);
});
