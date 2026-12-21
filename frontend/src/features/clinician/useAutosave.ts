import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import type { AllergyMatch, Encounter, VisitNote } from '../../lib/types';

/**
 * Saves the note a moment after typing stops. One request at a time, each carrying the revision the
 * server last confirmed, so a slow save can never overwrite a newer one.
 */
export function useAutosave(visit: Encounter) {
  const [note, setNote] = useState<VisitNote>(visit.note);
  const [state, setState] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [problem, setProblem] = useState('');
  const [matches, setMatches] = useState<AllergyMatch[]>(visit.allergy_matches);
  const latest = useRef(note);
  const rev = useRef(visit.note_rev);
  const dirty = useRef(false);
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    // Anything typed while a save is under way is picked up by the next turn of the loop.
    const saveUntilClean = async () => {
      while (dirty.current) {
        dirty.current = false;
        setState('saving');
        const body = {
          ...latest.current,
          rev: rev.current,
          prescription: latest.current.prescription.filter((m) => m.name.trim().length > 1),
        };
        try {
          const saved = await api.put<{ rev: number; allergy_matches: AllergyMatch[] }>(
            `/encounters/${visit.id}/note`,
            body,
          );
          rev.current = saved.rev;
          setMatches(saved.allergy_matches);
          setProblem('');
        } catch (err) {
          dirty.current = true;
          setProblem(errorMessage(err));
          setState('error');
          return false;
        }
      }
      setState('saved');
      return true;
    };
    running.current ??= saveUntilClean().finally(() => {
      running.current = null;
    });
    return running.current;
  }, [visit.id]);

  const change = useCallback(
    (patch: Partial<VisitNote>) => {
      setNote((n) => {
        latest.current = { ...n, ...patch };
        return latest.current;
      });
      dirty.current = true;
      setState('unsaved');
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 900);
    },
    [flush],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || running.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (dirty.current) void flush();
    };
  }, [flush]);

  return { note, change, flush, state, problem, matches, rev };
}
