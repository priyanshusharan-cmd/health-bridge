import { useId } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Line, Pattern as SvgPattern, Rect } from 'react-native-svg';
import type { StepState } from '@web/lib/types';
import { HAIR, useColors } from './theme';

/** Solid: done. Hatched: needs you. Dotted: with someone else. Crossed: a conflict. Empty: not started. */
export type Fill = 'done' | 'you' | 'wait' | 'clash' | 'none' | 'stale';

const FILL_FOR: Record<StepState, Fill> = {
  done: 'done',
  current: 'you',
  flag: 'clash',
  empty: 'none',
  busy: 'you',
  stale: 'stale',
};

export const fillFor = (state: StepState): Fill => FILL_FOR[state];

export function Pattern({ fill, style }: { fill: Fill; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const id = `p${useId().replace(/\W/g, '')}`; // on the web every drawing on the page shares one set of names
  const line = fill === 'clash' ? c.clash : fill === 'stale' ? c.faint : c.ink;
  return (
    <View
      style={[
        { width: 16, height: 16, borderWidth: HAIR, borderColor: line, overflow: 'hidden' },
        fill === 'done' && { backgroundColor: c.ink },
        style,
      ]}
    >
      {fill === 'done' || fill === 'none' ? null : (
        <Svg width="100%" height="100%">
          <Defs>
            <SvgPattern id={id} width={5} height={5} patternUnits="userSpaceOnUse">
              {fill === 'wait' ? <Circle cx={2.5} cy={2.5} r={1.1} fill={line} /> : null}
              {fill === 'stale' ? <Line x1={1} y1={0} x2={1} y2={5} stroke={line} strokeWidth={1} /> : null}
              {fill === 'you' || fill === 'clash' ? (
                <>
                  <Line x1={-1} y1={6} x2={6} y2={-1} stroke={line} strokeWidth={1.1} />
                  <Line x1={-1} y1={1} x2={1} y2={-1} stroke={line} strokeWidth={1.1} />
                  <Line x1={4} y1={6} x2={6} y2={4} stroke={line} strokeWidth={1.1} />
                </>
              ) : null}
              {fill === 'clash' ? (
                <>
                  <Line x1={-1} y1={-1} x2={6} y2={6} stroke={line} strokeWidth={1.1} />
                  <Line x1={4} y1={-1} x2={6} y2={1} stroke={line} strokeWidth={1.1} />
                  <Line x1={-1} y1={4} x2={1} y2={6} stroke={line} strokeWidth={1.1} />
                </>
              ) : null}
            </SvgPattern>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
      )}
    </View>
  );
}
