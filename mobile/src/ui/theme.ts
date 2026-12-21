/**
 * The score: ink on paper, hairline rules, square corners. State is a pattern, never only a colour.
 * The values match frontend/src/styles/tokens.css.
 */
import { useColorScheme } from 'react-native';

const light = {
  paper: '#ffffff',
  paper2: '#fafafa',
  paper3: '#f3f3f2',
  band: '#e6e6e6',
  ink: '#111111',
  mute: '#666666',
  faint: '#8c8c8c',
  rule: '#d6d6d6',
  clash: '#c4261d',
  clashInk: '#a51f17',
  clashWash: '#fbeceb',
  onInk: '#ffffff',
};

const dark: typeof light = {
  paper: '#111111',
  paper2: '#171717',
  paper3: '#1d1d1d',
  band: '#2a2a2a',
  ink: '#f2f2f0',
  mute: '#a3a3a1',
  faint: '#7d7d7b',
  rule: '#333333',
  clash: '#ff5a4f',
  clashInk: '#ff7b72',
  clashWash: '#2a1513',
  onInk: '#111111',
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

export const font = {
  display: 'Federo_400Regular',
  text: 'Barlow_400Regular',
  strong: 'Barlow_600SemiBold',
  label: 'BarlowSemiCondensed_600SemiBold',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export type Space = keyof typeof space;

/** One hairline everywhere, thick enough to read as ink rather than as a shadow. */
export const HAIR = 1.2;
/** The smallest height of anything that can be pressed. */
export const TOUCH = 48;
