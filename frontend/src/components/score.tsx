import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { time } from '../lib/format';
import { cx } from './ui';

export interface StaffEvent {
  id: string;
  start: string;
  end: string;
  label: string;
  sub?: string;
  fill: string;
  to?: string;
}

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * A vertical time staff for one day: hour numerals down the left, a double staff line,
 * each visit drawn as a block whose height is its real length, and a beat band at the current time.
 */
export function DayStaff({
  events,
  day = new Date(),
  fromHour,
  toHour,
  pxPerHour = 96,
  emptySlots = [],
}: {
  events: StaffEvent[];
  day?: Date;
  fromHour?: number;
  toHour?: number;
  pxPerHour?: number;
  emptySlots?: { start: string; end: string }[];
}) {
  const now = useNow();
  const { start, end } = useMemo(() => {
    const hours = events.flatMap((e) => [new Date(e.start).getHours(), new Date(e.end).getHours() + 1]);
    const lo = fromHour ?? Math.min(9, ...hours);
    const hi = toHour ?? Math.max(lo + 4, ...hours);
    return { start: lo, end: Math.min(24, hi) };
  }, [events, fromHour, toHour]);
  const base = new Date(day.getFullYear(), day.getMonth(), day.getDate(), start).getTime();
  const y = (iso: string | Date) => ((new Date(iso).getTime() - base) / 3_600_000) * pxPerHour;
  const height = (end - start) * pxPerHour;
  const showNow = now.toDateString() === day.toDateString() && now.getHours() >= start && now.getHours() < end;

  return (
    <div className="daystaff" style={{ height: height + 12 }}>
      {Array.from({ length: end - start + 1 }, (_, i) => (
        <span key={i} className="daystaff-hour" style={{ top: i * pxPerHour }}>
          {start + i}
        </span>
      ))}
      <span className="daystaff-lines" />
      {showNow ? (
        <div className="daystaff-now label" style={{ top: y(now) - 10 }}>
          Now {time(now)}
        </div>
      ) : null}
      {emptySlots.map((s) => (
        <i
          key={s.start}
          className="daystaff-slot"
          style={{ top: y(s.start), height: Math.max(8, y(s.end) - y(s.start) - 4) }}
          aria-hidden="true"
        />
      ))}
      {events.map((e) => {
        const top = y(e.start);
        const h = Math.max(14, y(e.end) - top - 4);
        const body = (
          <>
            <i className={cx('daystaff-block', e.fill)} style={{ top, height: h }} />
            <span className="daystaff-label" style={{ top: top - 2 }}>
              <b>{e.label}</b>
              <span className="muted"> {time(e.start)}</span>
              {e.sub ? (
                <span className="xs muted" style={{ display: 'block' }}>
                  {e.sub}
                </span>
              ) : null}
            </span>
          </>
        );
        return e.to ? (
          <Link key={e.id} to={e.to} className="daystaff-event" aria-label={`${e.label} at ${time(e.start)}`}>
            {body}
          </Link>
        ) : (
          <div key={e.id} className="daystaff-event">
            {body}
          </div>
        );
      })}
    </div>
  );
}

export interface Series {
  key: string;
  label: string;
  points: { t: string; v: number }[];
  dashed?: boolean;
}

/**
 * Readings over time. Focusing a series pulls it forward while the others drop to a faint trace.
 * Values are shown as recorded; no interpretation or target bands are drawn.
 */
export function LineChart({
  series,
  unit,
  height = 180,
  days,
}: {
  series: Series[];
  unit: string;
  height?: number;
  days: number;
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null);
  const width = 640;
  const pad = { l: 40, r: 12, t: 12, b: 24 };
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  const tMax = Date.now();
  const tMin = tMax - days * 86_400_000;
  const vals = all.map((p) => p.v);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || Math.max(1, hi * 0.1);
  const vMin = lo - span * 0.15;
  const vMax = hi + span * 0.15;
  const x = (t: number) => pad.l + ((t - tMin) / (tMax - tMin)) * (width - pad.l - pad.r);
  const yv = (v: number) => pad.t + (1 - (v - vMin) / (vMax - vMin)) * (height - pad.t - pad.b);
  const ticks = [vMin + (vMax - vMin) * 0.2, vMin + (vMax - vMin) * 0.5, vMin + (vMax - vMin) * 0.8];
  const nearest = (s: Series) => {
    if (!hover) return null;
    let best: { t: string; v: number } | null = null;
    for (const p of s.points) {
      if (!best || Math.abs(Date.parse(p.t) - hover.t) < Math.abs(Date.parse(best.t) - hover.t)) best = p;
    }
    return best;
  };

  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${series.map((s) => s.label).join(' and ')} over the last ${days} days`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * width;
          const t = tMin + ((px - pad.l) / (width - pad.l - pad.r)) * (tMax - tMin);
          setHover(px >= pad.l ? { x: px, t } : null);
        }}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={yv(v)} y2={yv(v)} className="chart-grid" />
            <text x={pad.l - 6} y={yv(v) + 4} textAnchor="end" className="chart-tick">
              {Math.round(v)}
            </text>
          </g>
        ))}
        <line x1={pad.l} x2={width - pad.r} y1={height - pad.b} y2={height - pad.b} className="chart-axis" />
        <text x={pad.l} y={height - 6} className="chart-tick">
          {days} days ago
        </text>
        <text x={width - pad.r} y={height - 6} textAnchor="end" className="chart-tick">
          today
        </text>
        {series.map((s) => {
          const pts = [...s.points].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
          const d = pts
            .map((p, i) => `${i ? 'L' : 'M'}${x(Date.parse(p.t)).toFixed(1)} ${yv(p.v).toFixed(1)}`)
            .join(' ');
          const faded = focus && focus !== s.key;
          return (
            <g key={s.key} className={cx('chart-series', faded && 'chart-faded')}>
              <path d={d} strokeDasharray={s.dashed ? '5 4' : undefined} />
              {pts.map((p) => (
                <rect
                  key={p.t}
                  x={x(Date.parse(p.t)) - 2.5}
                  y={yv(p.v) - 2.5}
                  width={5}
                  height={5}
                  className={s.dashed ? 'chart-dot-hollow' : 'chart-dot'}
                />
              ))}
            </g>
          );
        })}
        {hover ? <line x1={hover.x} x2={hover.x} y1={pad.t} y2={height - pad.b} className="chart-cursor" /> : null}
      </svg>
      <figcaption className="chart-legend">
        {series.map((s) => {
          const n = nearest(s);
          const last = s.points.length ? [...s.points].sort((a, b) => Date.parse(b.t) - Date.parse(a.t))[0] : null;
          const shown = n ?? last;
          return (
            <button
              key={s.key}
              type="button"
              className="chart-key"
              aria-pressed={focus === s.key}
              onMouseEnter={() => setFocus(s.key)}
              onMouseLeave={() => setFocus(null)}
              onFocus={() => setFocus(s.key)}
              onBlur={() => setFocus(null)}
            >
              <i className={s.dashed ? 'chart-swatch-dashed' : 'chart-swatch'} />
              <span className="label">{s.label}</span>
              {shown ? (
                <span className="num">
                  {shown.v} {unit}
                  <span className="muted xs">
                    {' '}
                    · {new Date(shown.t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  </span>
                </span>
              ) : null}
            </button>
          );
        })}
      </figcaption>
    </figure>
  );
}
