import { AppearanceText } from './AppearanceText';
import { useInterfaceText } from '../InterfaceLanguage';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ActionButton } from './ActionButton';
import { request } from './api';
export function FinishTime({ token, onDone }: { token: string; onDone: () => void }) {
  const { language: interfaceLocale } = useInterfaceText();

  const [entry, setEntry] = useState<{ id: string; started_at: string } | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const key = useRef(randomUUID());
  useEffect(() => {
    let active = true;
    void request<{ open: { entry: { id: string; started_at: string } } | null }>('/time', token)
      .then((s) => {
        if (active) setEntry(s.open?.entry ?? null);
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, [token]);
  async function finish() {
    if (!entry) return;
    setBusy(true);
    try {
      await request('/time/actions', token, {
        kind: 'end',
        entryId: entry.id,
        requestId: key.current,
      });
      setEntry(null);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ padding: 20, gap: 16, borderRadius: 18, backgroundColor: '#fff' }}>
      <AppearanceText style={{ fontSize: 20, fontWeight: '700', color: '#38234b' }}>
        Laufende Arbeitszeit
      </AppearanceText>
      <AppearanceText style={{ lineHeight: 23, color: '#70637f' }}>
        Sie können Ihre begonnene Arbeitszeit hier abschließen. Für weitere Buchungen wenden Sie
        sich bitte an den Firmenadmin.
      </AppearanceText>
      {entry && (
        <AppearanceText>
          Beginn: {new Date(entry.started_at).toLocaleString(interfaceLocale)}
        </AppearanceText>
      )}
      {error && (
        <AppearanceText accessibilityRole="alert" style={{ color: '#a22b46' }}>
          {error}
        </AppearanceText>
      )}
      <ActionButton
        label={entry ? 'Arbeit beenden' : 'Zur Übersicht'}
        disabled={busy}
        onPress={() => (entry ? void finish() : onDone())}
      />
    </View>
  );
}
