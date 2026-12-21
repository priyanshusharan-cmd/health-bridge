import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ErrorState, Glyph } from '../../components/ui';
import { api } from '../../lib/api';
import { time } from '../../lib/format';

export function Board() {
  const { key = '' } = useParams();
  const { data, error } = useQuery({
    queryKey: ['board', key],
    queryFn: () =>
      api.get<{ clinic: string; rooms: { doctor: string; now: number | null; next: number[] }[] }>(`/board/${key}`),
    refetchInterval: 8000,
  });
  if (error)
    return (
      <main className="content">
        <ErrorState error={error} />
      </main>
    );
  return (
    <main className="board">
      <header className="spread">
        <span className="cluster">
          <Glyph />
          <b className="display" style={{ fontSize: '1.5rem' }}>
            {data?.clinic}
          </b>
        </span>
        <span className="display num" style={{ fontSize: '1.5rem' }}>
          {time(new Date())}
        </span>
      </header>
      <div className="board-rooms">
        {(data?.rooms ?? []).map((r) => (
          <section key={r.doctor}>
            <h2 className="label">{r.doctor}</h2>
            <div className="board-now num" aria-label={r.now ? `Now seeing token ${r.now}` : 'Between patients'}>
              {r.now ?? '–'}
            </div>
            <p className="label muted">{r.now ? 'Now seeing' : 'Please wait'}</p>
            <ol className="board-next num" aria-label="Next tokens">
              {r.next.slice(0, 5).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
          </section>
        ))}
        {data && !data.rooms.length ? <p style={{ fontSize: '1.5rem' }}>No patients are waiting.</p> : null}
      </div>
    </main>
  );
}
