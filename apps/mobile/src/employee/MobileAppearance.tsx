import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import * as storage from 'expo-secure-store';
import { mobileColors } from './mobileTheme';

const modes = ['system', 'light', 'dark'] as const;
const accents = ['violet', 'blue', 'green'] as const;
type Mode = (typeof modes)[number];
type Accent = (typeof accents)[number];
type Preferences = { mode: Mode; accent: Accent };
const initial: Preferences = { mode: 'light', accent: 'violet' };
const key = 'reluvo.mobile.appearance';
const palette = {
  violet: ['#542d86', '#d2b5ef'],
  blue: ['#175c91', '#a5d5ff'],
  green: ['#206749', '#a5dfbe'],
} as const;
const Appearance = createContext({ ...initial, dark: false, change: (_next: Preferences) => {} });

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const [preferences, setPreferences] = useState(initial);
  const touched = useRef(false);
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    void storage
      .getItemAsync(key)
      .then((raw) => {
        if (!raw || !active || touched.current) return;
        const parsed = JSON.parse(raw);
        if (modes.includes(parsed?.mode) && accents.includes(parsed?.accent))
          setPreferences(parsed);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const dark = preferences.mode === 'dark' || (preferences.mode === 'system' && scheme === 'dark');
  function change(next: Preferences) {
    touched.current = true;
    setPreferences(next);
    queue.current = queue.current
      .then(() => storage.setItemAsync(key, JSON.stringify(next)))
      .catch(() => {});
  }
  return (
    <Appearance.Provider value={{ ...preferences, dark, change }}>{children}</Appearance.Provider>
  );
}

export const useMobileAppearance = () => useContext(Appearance);

function themedColor(value: string, property: string, dark: boolean, accent: Accent) {
  const ink = property === 'color';
  const base = value.toLowerCase();
  if (['#542d86', '#482572', '#64358d', '#3e1c68'].includes(base))
    return palette[accent][dark && ink ? 1 : 0];
  if (!dark) return value;
  if (ink && ['#fff', '#ffffff', 'white'].includes(base)) return '#ffffff';
  if (base === mobileColors.canvas || base === '#f8f9fc') return '#17191f';
  if (!ink && ['#fff', '#ffffff', 'white'].includes(base)) return '#24262f';
  if (!/^#[a-f0-9]{6}$/.test(base)) return value;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
  // Retain distinct success, warning and error surfaces and their matching foregrounds.
  if (g > b + 12 || r > b + 12) return value;
  if (property.endsWith('Color') && property.startsWith('border')) return '#575060';
  if (!ink && Math.min(r, g, b) > 176) return '#34313c';
  if (ink && Math.max(r, g, b) < 190) return '#f2edf7';
  return value;
}

export function useAppearanceStyles<T extends Record<string, object>>(sheet: T): T {
  const { dark, accent } = useMobileAppearance();
  return useMemo(() => {
    if (!dark && accent === 'violet') return sheet;
    return Object.fromEntries(
      Object.entries(sheet).map(([name, style]) => [
        name,
        Object.fromEntries(
          Object.entries(style).map(([key, value]) => [
            key,
            typeof value === 'string' && (key === 'color' || key.endsWith('Color'))
              ? themedColor(value, key, dark, accent)
              : value,
          ]),
        ),
      ]),
    ) as T;
  }, [sheet, dark, accent]);
}

export function AppearanceMenu({ english }: { english: boolean }) {
  const { dark, accent, mode, change } = useMobileAppearance();
  const [expanded, setExpanded] = useState(false);
  const ink = dark ? '#f3eff8' : '#38234b';
  function group<T extends string>(
    values: readonly T[],
    labels: string[],
    selected: T,
    select: (v: T) => void,
  ) {
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {values.map((v, i) => (
          <Pressable
            key={v}
            accessibilityRole="radio"
            accessibilityState={{ checked: v === selected }}
            onPress={() => select(v)}
            style={{
              minHeight: 44,
              justifyContent: 'center',
              paddingHorizontal: 14,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: dark ? '#756d82' : '#d8cee1',
              backgroundColor: selected === v ? palette[accent][0] : 'transparent',
            }}
          >
            <Text
              style={{
                color: selected === v ? 'white' : ink,
                fontWeight: selected === v ? '700' : '500',
              }}
            >
              {labels[i]}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  }
  return (
    <View style={{ gap: 8, paddingHorizontal: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        style={{ minHeight: 44, justifyContent: 'center' }}
      >
        <Text style={{ color: ink, fontWeight: '700' }}>
          {english ? 'Appearance' : 'Darstellung'} {expanded ? '▴' : '▾'}
        </Text>
      </Pressable>
      {expanded && (
        <>
          <Text style={{ color: ink }}>{english ? 'Theme' : 'Farbmodus'}</Text>
          {group(
            modes,
            english ? ['Device', 'Light', 'Dark'] : ['Wie Gerät', 'Hell', 'Dunkel'],
            mode,
            (mode) => change({ mode, accent }),
          )}
          <Text style={{ color: ink }}>{english ? 'Accent colour' : 'Akzentfarbe'}</Text>
          {group(
            accents,
            english
              ? ['Violet', 'Ocean blue', 'Forest green']
              : ['Violett', 'Ozeanblau', 'Waldgrün'],
            accent,
            (accent) => change({ mode, accent }),
          )}
        </>
      )}
    </View>
  );
}
