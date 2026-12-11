import { useEffect, useState } from 'react';
import { SettingsSection } from './CompanySettings';
import './appearance.css';

const modes = ['system', 'light', 'dark'] as const;
const accents = ['violet', 'blue', 'green'] as const;

function readChoice<T extends string>(key: string, choices: readonly T[], fallback: T): T {
  try {
    return choices.find((value) => value === localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* The choice still applies for this session. */
  }
}

export function useAppearance() {
  const [mode, setMode] = useState(() => readChoice('reluvo.company.mode', modes, 'light'));
  const [accent, setAccent] = useState(() =>
    readChoice('reluvo.company.accent', accents, 'violet'),
  );
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return {
    mode,
    accent,
    dark: mode === 'dark' || (mode === 'system' && systemDark),
    chooseMode(value: typeof mode) {
      setMode(value);
      persist('reluvo.company.mode', value);
    },
    chooseAccent(value: typeof accent) {
      setAccent(value);
      persist('reluvo.company.accent', value);
    },
  };
}

export function AppearanceSettings({
  appearance,
  english,
}: {
  appearance: ReturnType<typeof useAppearance>;
  english: boolean;
}) {
  const modeNames = english
    ? ['Use device setting', 'Light', 'Dark']
    : ['Wie auf dem Gerät', 'Hell', 'Dunkel'];
  const accentNames = english
    ? ['Violet', 'Ocean blue', 'Forest green']
    : ['Violett', 'Ozeanblau', 'Waldgrün'];
  return (
    <SettingsSection
      title={english ? 'Appearance' : 'Darstellung'}
      icon="overview"
      description={
        english
          ? 'Theme and accent colour for this browser'
          : 'Modus und Akzentfarbe für diesen Browser'
      }
    >
      <div className="appearance-groups">
        <fieldset>
          <legend>{english ? 'Theme' : 'Farbmodus'}</legend>
          <div>
            {modes.map((value, i) => (
              <label key={value}>
                <input
                  type="radio"
                  name="company-theme"
                  checked={appearance.mode === value}
                  onChange={() => appearance.chooseMode(value)}
                />
                {modeNames[i]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>{english ? 'Accent colour' : 'Akzentfarbe'}</legend>
          <div>
            {accents.map((value, i) => (
              <label key={value}>
                <input
                  type="radio"
                  name="company-accent"
                  checked={appearance.accent === value}
                  onChange={() => appearance.chooseAccent(value)}
                />
                <span className={'appearance-swatch swatch-' + value} aria-hidden="true" />
                {accentNames[i]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </SettingsSection>
  );
}
