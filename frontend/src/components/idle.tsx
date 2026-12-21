import { useEffect, useState } from 'react';
import { useAuth, useUser } from '../lib/auth';
import { Button, Dialog } from './ui';

const KEY = 'hb-active';
const WARNING = 60_000;
export const ENDED = 'hb-ended';

/** Clinic computers are shared, so an unattended screen signs itself out. Activity in any tab counts for all of them. */
export function IdleGuard() {
  const user = useUser();
  const { signOut } = useAuth();
  const minutes = user.role === 'patient' ? 30 : 15;
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const limit = minutes * 60_000;
    let written = 0;
    const touch = () => {
      const now = Date.now();
      if (now - written < 5000) return;
      written = now;
      localStorage.setItem(KEY, String(now));
    };
    touch();
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = setInterval(() => {
      const idle = Date.now() - Number(localStorage.getItem(KEY) ?? 0);
      if (idle >= limit) {
        clearInterval(timer);
        sessionStorage.setItem(ENDED, String(minutes));
        void signOut();
      } else setLeft(idle >= limit - WARNING ? Math.ceil((limit - idle) / 1000) : null);
    }, 1000);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, [minutes, signOut]);

  const stay = () => {
    localStorage.setItem(KEY, String(Date.now()));
    setLeft(null);
  };
  return (
    <Dialog
      open={left !== null}
      onOpenChange={(o) => !o && stay()}
      title="Still there?"
      footer={
        <>
          <Button onClick={() => signOut()}>Sign out now</Button>
          <Button variant="primary" onClick={stay}>
            Stay signed in
          </Button>
        </>
      }
    >
      <p>
        To protect patient information, you will be signed out in <b className="num">{left ?? 0} seconds</b>.
      </p>
    </Dialog>
  );
}
