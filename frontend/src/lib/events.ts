import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { API } from './api';
import { keys } from './queries';
import type { Notification } from './types';

type Typing = { conversation_id: string; user: { id: string; name: string } };

const typingListeners = new Set<(t: Typing) => void>();

/** Listen to the live stream for the signed-in user and keep cached data fresh. */
export function useLiveUpdates(enabled: boolean) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    let source: EventSource | null = null;
    let retry = 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const connect = () => {
      source = new EventSource(`${API}/events`, { withCredentials: true });
      source.addEventListener('ready', () => {
        retry = 1000;
      });
      source.addEventListener('patient.changed', (e) => {
        const { patient_id, areas } = JSON.parse((e as MessageEvent).data) as { patient_id: string; areas: string[] };
        for (const area of areas) {
          qc.invalidateQueries({ queryKey: keys.area(patient_id, area) });
          if (area === 'uploads') qc.invalidateQueries({ queryKey: keys.area(patient_id, 'records') });
          if (area === 'conversations') qc.invalidateQueries({ queryKey: ['inbox'] });
        }
        qc.invalidateQueries({ queryKey: keys.area(patient_id, 'overview') });
        qc.invalidateQueries({ queryKey: keys.area(patient_id, 'activity') });
        qc.invalidateQueries({ queryKey: keys.today });
        qc.invalidateQueries({ queryKey: keys.patients });
      });
      source.addEventListener('message.created', (e) => {
        const { conversation_id } = JSON.parse((e as MessageEvent).data) as { conversation_id: string };
        qc.invalidateQueries({ queryKey: keys.thread(conversation_id) });
        qc.invalidateQueries({ queryKey: ['inbox'] });
      });
      source.addEventListener('upload.progress', (e) => {
        const { patient_id, state } = JSON.parse((e as MessageEvent).data) as { patient_id: string; state?: string };
        if (state === 'done' || state === 'failed')
          qc.invalidateQueries({ queryKey: keys.area(patient_id, 'records') });
      });
      source.addEventListener('schedule.changed', () => {
        qc.invalidateQueries({ queryKey: ['schedule'] });
        qc.invalidateQueries({ queryKey: ['desk'] });
        qc.invalidateQueries({ queryKey: ['queue'] });
        qc.invalidateQueries({ queryKey: keys.today });
      });
      source.addEventListener('queue.changed', (e) => {
        const { encounter_id } = JSON.parse((e as MessageEvent).data) as { encounter_id: string };
        for (const queryKey of [['queue'], ['encounter', encounter_id], ['invoices'], ['desk']])
          qc.invalidateQueries({ queryKey });
      });
      source.addEventListener('lab.changed', () => {
        for (const queryKey of [['lab'], ['encounter']]) qc.invalidateQueries({ queryKey });
      });
      source.addEventListener('typing', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as Typing;
        typingListeners.forEach((fn) => fn(payload));
      });
      source.addEventListener('notification', (e) => {
        const n = JSON.parse((e as MessageEvent).data) as Notification;
        qc.invalidateQueries({ queryKey: keys.notifications });
        toast(n.title, {
          description: n.body || undefined,
          action: n.link ? { label: 'Open', onClick: () => navigate(n.link!) } : undefined,
        });
      });
      source.onerror = () => {
        source?.close();
        if (closed) return;
        timer = setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30_000);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      source?.close();
    };
  }, [enabled, qc, navigate]);
}

/** Names of people typing in a conversation right now. */
export function useTyping(conversationId: string | undefined): string[] {
  const [names, setNames] = useState<Record<string, { name: string; until: number }>>({});
  useEffect(() => {
    if (!conversationId) return;
    const listener = (t: Typing) => {
      if (t.conversation_id !== conversationId) return;
      setNames((prev) => ({ ...prev, [t.user.id]: { name: t.user.name, until: Date.now() + 3500 } }));
    };
    typingListeners.add(listener);
    const tick = setInterval(() => {
      setNames((prev) => {
        const now = Date.now();
        const next = Object.fromEntries(Object.entries(prev).filter(([, v]) => v.until > now));
        return Object.keys(next).length === Object.keys(prev).length ? prev : next;
      });
    }, 1000);
    return () => {
      typingListeners.delete(listener);
      clearInterval(tick);
    };
  }, [conversationId]);
  return Object.values(names).map((v) => v.name);
}
