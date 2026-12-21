import { QueryClient, focusManager } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';
import { ApiError } from '@web/lib/errors';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

/** Coming back to the app refreshes what is on the screen, as returning to a browser tab does. */
export function refreshOnReturn() {
  if (Platform.OS === 'web') return () => {};
  const listener = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
  return () => listener.remove();
}
