import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { useNow } from '@/lib/useNow';
import { Row, Stack, Text, font, useColors } from '@/ui';

export interface Series {
  key: string;
  label: string;
  points: { t: string; v: number }[];
  dashed?: boolean;
}

const HEIGHT = 190;
const EDGE = { left: 34, right: 8, top: 10, bottom: 24 };
const DAY = 86_400_000;
const DOT = 5;

/** Readings over time. A second line is dashed with hollow marks, so the two are told apart without colour. */
export function Trend({ series, unit, days }: { series: Series[]; unit: string; days: number }) {
  const c = useColors();
  const now = useNow();
  const [width, setWidth] = useState(0);
  const values = series.flatMap((s) => s.points.map((p) => p.v));
  if (!values.length) return null;

  const low = Math.min(...values);
  const high = Math.max(...values);
  const room = (high - low || Math.max(1, high * 0.1)) * 0.15;
  const [from, to] = [low - room, high + room];
  const start = now - days * DAY;
  const x = (t: string) => EDGE.left + ((Date.parse(t) - start) / (now - start)) * (width - EDGE.left - EDGE.right);
  const y = (v: number) => EDGE.top + (1 - (v - from) / (to - from)) * (HEIGHT - EDGE.top - EDGE.bottom);
  const grid = [0.2, 0.5, 0.8].map((part) => from + (to - from) * part);
  const small = { fill: c.mute, fontSize: 11, fontFamily: font.text };
  const lines = series.map((s) => ({ ...s, points: [...s.points].sort((a, b) => a.t.localeCompare(b.t)) }));

  return (
    <Stack
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${lines
        .map((s) => `${s.label}, latest ${s.points.at(-1)?.v} ${unit}, between ${lowest(s)} and ${highest(s)}`)
        .join('. ')}. Last ${days} days.`}
    >
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
        {width ? (
          <Svg width={width} height={HEIGHT}>
            {grid.map((v) => (
              <Line key={v} x1={EDGE.left} x2={width - EDGE.right} y1={y(v)} y2={y(v)} stroke={c.rule} />
            ))}
            {grid.map((v) => (
              <SvgText key={v} x={EDGE.left - 6} y={y(v) + 4} textAnchor="end" {...small}>
                {Math.round(v)}
              </SvgText>
            ))}
            <Line
              x1={EDGE.left}
              x2={width - EDGE.right}
              y1={HEIGHT - EDGE.bottom}
              y2={HEIGHT - EDGE.bottom}
              stroke={c.ink}
              strokeWidth={1.2}
            />
            <SvgText x={EDGE.left} y={HEIGHT - 6} {...small}>
              {`${days} days ago`}
            </SvgText>
            <SvgText x={width - EDGE.right} y={HEIGHT - 6} textAnchor="end" {...small}>
              today
            </SvgText>
            {lines.map((s) => (
              <Path
                key={s.key}
                d={s.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)} ${y(p.v)}`).join(' ')}
                fill="none"
                stroke={c.ink}
                strokeWidth={1.8}
                strokeDasharray={s.dashed ? '5 4' : undefined}
              />
            ))}
            {lines.flatMap((s) =>
              s.points.map((p) => (
                <Rect
                  key={`${s.key}${p.t}`}
                  x={x(p.t) - DOT / 2}
                  y={y(p.v) - DOT / 2}
                  width={DOT}
                  height={DOT}
                  fill={s.dashed ? c.paper : c.ink}
                  stroke={c.ink}
                />
              )),
            )}
          </Svg>
        ) : null}
      </View>
      <Row wrap gap="xl">
        {lines.map((s) => (
          <Row key={s.key} gap="sm">
            <Svg width={20} height={8}>
              <Line
                x1={0}
                x2={20}
                y1={4}
                y2={4}
                stroke={c.ink}
                strokeWidth={1.8}
                strokeDasharray={s.dashed ? '5 4' : undefined}
              />
            </Svg>
            <Text v="small">
              {s.label} <Text strong>{s.points.at(-1)?.v}</Text> {unit}
            </Text>
          </Row>
        ))}
      </Row>
    </Stack>
  );
}

const lowest = (s: Series) => Math.min(...s.points.map((p) => p.v));
const highest = (s: Series) => Math.max(...s.points.map((p) => p.v));
