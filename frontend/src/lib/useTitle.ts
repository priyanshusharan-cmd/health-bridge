import { useEffect } from 'react';

const APP = 'HealthBridge';

/** Name the browser tab after the page, so tabs, history and screen readers can tell pages apart. */
export function useTitle(title?: string) {
  useEffect(() => {
    if (!title) return;
    document.title = `${title} · ${APP}`;
    return () => {
      document.title = APP;
    };
  }, [title]);
}
