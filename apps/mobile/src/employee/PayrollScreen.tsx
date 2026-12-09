import { AppearanceText, AppearanceInput } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, TextInput, Alert } from 'react-native';
import { File, Paths, Directory } from 'expo-file-system';
import { shareAsync, isAvailableAsync } from 'expo-sharing';
import type { MobilePayrollFile } from '../../../../packages/api-client/finance-operations';
import { ActionButton } from './ActionButton';
import { request, requestBytes } from './api';
export default function PayrollScreen({
  token,
  selectedDocument,
}: {
  token: string;
  selectedDocument?: string | undefined;
}) {
  const s = useAppearanceStyles(baseAppearanceStyles);
  const { language: interfaceLocale, localize } = useInterfaceText();

  const [year, setYear] = useState(String(new Date().getFullYear())),
    [filter, setFilter] = useState(String(new Date().getFullYear())),
    [data, setData] = useState<{ items: MobilePayrollFile[]; next: string | null } | null>(null),
    [cursor, setCursor] = useState<string | null>(null),
    [pages, setPages] = useState<(string | null)[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    setData(null);
    request<{ items: MobilePayrollFile[]; next: string | null }>(
      '/payroll?' + new URLSearchParams({ year: filter, ...(cursor ? { after: cursor } : {}) }),
      token,
    )
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [token, filter, cursor, refresh]);
  async function open(item: Pick<MobilePayrollFile, 'id'>) {
    if (busy) return;
    setBusy(true);
    let local: File | undefined;
    try {
      if (!(await isAvailableAsync()))
        throw Error('Das Öffnen von Dateien ist auf diesem Gerät nicht verfügbar.');
      const bytes = await requestBytes('/payroll/' + item.id + '/content', token);
      const folder = new Directory(Paths.cache, 'payroll');
      folder.create({ idempotent: true, intermediates: true });
      local = new File(folder, item.id + '.pdf');
      local.write(new Uint8Array(bytes));
      await shareAsync(local.uri, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
        dialogTitle: 'Abrechnung öffnen',
      });
    } catch (e) {
      Alert.alert(
        'Abrechnung',
        e instanceof Error ? e.message : 'Die Datei konnte nicht geöffnet werden.',
      );
    } finally {
      try {
        if (local?.exists) local.delete();
      } catch {}
      setBusy(false);
    }
  }
  return (
    <View style={s.wrap}>
      <View style={s.card}>
        <AppearanceText style={s.title}>Meine Abrechnungen</AppearanceText>
        {selectedDocument && (
          <View style={s.file}>
            <AppearanceText style={s.month}>Abrechnung aus Ihrer Mitteilung</AppearanceText>
            <ActionButton
              label="PDF öffnen"
              disabled={busy}
              onPress={() => void open({ id: selectedDocument })}
              quiet
            />
          </View>
        )}
        <AppearanceText style={s.help}>
          Hier finden Sie Ihre vom Arbeitgeber freigegebenen Gehaltsunterlagen.
        </AppearanceText>
        <View style={s.filter}>
          <AppearanceInput
            accessibilityLabel="Abrechnungsjahr"
            value={year}
            maxLength={4}
            keyboardType="number-pad"
            onChangeText={setYear}
            style={s.input}
          />
          <ActionButton
            label="Anzeigen"
            disabled={busy || !/^[1-9][0-9]{3}$/.test(year)}
            onPress={() => {
              setFilter(year);
              setCursor(null);
              setPages([]);
              setRefresh((v) => v + 1);
            }}
            quiet
          />
        </View>
        {error ? (
          <>
            <AppearanceText accessibilityRole="alert" style={s.error}>
              {error}
            </AppearanceText>
            <ActionButton label="Erneut versuchen" onPress={() => setRefresh((v) => v + 1)} quiet />
          </>
        ) : !data ? (
          <AppearanceText style={s.help}>Abrechnungen werden geladen …</AppearanceText>
        ) : !data.items.length ? (
          <AppearanceText style={s.help}>
            Für dieses Jahr wurden noch keine Abrechnungen freigegeben.
          </AppearanceText>
        ) : (
          data.items.map((item) => (
            <View style={s.file} key={item.id}>
              <View style={s.caption}>
                <AppearanceText style={s.month}>
                  {new Intl.DateTimeFormat(interfaceLocale, {
                    month: 'long',
                    year: 'numeric',
                    timeZone: 'UTC',
                  }).format(new Date(Date.UTC(item.year, item.month - 1, 1)))}
                </AppearanceText>
                <AppearanceText style={s.help} numberOfLines={2}>
                  {item.original_name}
                </AppearanceText>
                <AppearanceText style={s.small}>
                  {Math.ceil(item.byte_size / 1024)} KB · PDF
                </AppearanceText>
              </View>
              <ActionButton
                label={busy ? 'Bitte warten …' : 'Öffnen'}
                disabled={busy}
                onPress={() => void open(item)}
                quiet
              />
            </View>
          ))
        )}
        {(pages.length > 0 || data?.next) && (
          <View style={s.filter}>
            <ActionButton
              label={localize('Zurück')}
              disabled={!pages.length || busy}
              quiet
              onPress={() => {
                setCursor(pages[pages.length - 1] ?? null);
                setPages((p) => p.slice(0, -1));
              }}
            />
            <ActionButton
              label="Weitere"
              disabled={!data?.next || busy}
              quiet
              onPress={() => {
                if (data?.next) {
                  setPages((p) => [...p, cursor]);
                  setCursor(data.next);
                }
              }}
            />
          </View>
        )}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: 16 },
  card: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e7def0',
    borderRadius: 20,
    padding: 20,
    gap: 14,
  },
  title: { fontSize: 20, fontWeight: '700', color: '#30233f' },
  help: { fontSize: 14, lineHeight: 21, color: '#706580' },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  input: {
    minWidth: 100,
    borderWidth: 1,
    borderColor: '#dbceea',
    borderRadius: 12,
    padding: 12,
    color: '#30233f',
    backgroundColor: '#fcfaff',
  },
  error: { color: '#a12d40', lineHeight: 21 },
  file: { borderTopWidth: 1, borderTopColor: '#eee7f4', paddingTop: 18, gap: 12 },
  caption: { gap: 5 },
  month: { fontSize: 16, fontWeight: '700', color: '#50307c' },
  small: { fontSize: 12, color: '#83758f' },
});

const baseAppearanceStyles = s;
