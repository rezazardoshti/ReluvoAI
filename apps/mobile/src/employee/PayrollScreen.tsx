import { AppearanceText } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { useEffect, useState } from 'react';
import { StyleSheet, View, Pressable } from 'react-native';
import type { MobilePayrollFile } from '../../../../packages/api-client/finance-operations';
import { ActionButton } from './ActionButton';
import { ChoiceField } from './ChoiceField';
import { request } from './api';
import { AttachmentPreview, type MobileAttachment } from './AttachmentPreview';
import { AppIcon } from './AppIcon';
import { mobileColors, mobileCard } from './mobileTheme';
export default function PayrollScreen({
  token,
  selectedDocument,
}: {
  token: string;
  selectedDocument?: string | undefined;
}) {
  const s = useAppearanceStyles(baseAppearanceStyles);
  const { language: interfaceLocale, localize } = useInterfaceText();

  const [latestYear, setLatestYear] = useState(() => new Date().getFullYear());
  const [filter, setFilter] = useState('');
  const [data, setData] = useState<{ items: MobilePayrollFile[]; next: string | null } | null>(
    null,
  );
  const [cursor, setCursor] = useState<string | null>(null);
  const [expandedYear, setExpandedYear] = useState<number | null>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<MobileAttachment | null>(null);
  useEffect(() => {
    let active = true;
    setError('');
    setLoading(true);
    request<{ items: MobilePayrollFile[]; next: string | null }>(
      '/payroll?' +
        new URLSearchParams({
          ...(filter ? { year: filter } : {}),
          ...(cursor ? { after: cursor } : {}),
        }),
      token,
    )
      .then((page) => {
        if (!active) return;
        if (!filter && !cursor && page.items.length) {
          const newestYear = page.items[0].year;
          setLatestYear(Math.max(new Date().getFullYear(), newestYear));
        }
        setData((current) => {
          if (!cursor || !current) return page;
          const items = new Map(current.items.map((item) => [item.id, item]));
          page.items.forEach((item) => items.set(item.id, item));
          return { items: [...items.values()], next: page.next };
        });
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, filter, cursor, refresh]);

  const groups = new Map<number, MobilePayrollFile[]>();
  for (const item of data?.items ?? []) {
    const group = groups.get(item.year);
    if (group) group.push(item);
    else groups.set(item.year, [item]);
  }
  const years = [...groups.keys()];
  const openYear = expandedYear === undefined ? years[0] : expandedYear;
  const monthLabel = new Intl.DateTimeFormat(interfaceLocale, { month: 'long', timeZone: 'UTC' });
  function search(year: number) {
    const nextYear = year ? String(year) : '';
    if (nextYear === filter) return;
    setData(null);
    setFilter(nextYear);
    setCursor(null);
    setExpandedYear(undefined);
    setRefresh((v) => v + 1);
  }
  function open(id: string, name: string) {
    setPreview({
      name,
      path: '/payroll/' + encodeURIComponent(id) + '/content',
      mimeType: 'application/pdf',
    });
  }
  return (
    <View style={s.wrap}>
      {selectedDocument && (
        <View style={s.card}>
          <AppearanceText style={s.heading}>Abrechnung aus Ihrer Mitteilung</AppearanceText>
          <ActionButton
            label="PDF ansehen"
            onPress={() => open(selectedDocument, 'Abrechnung.pdf')}
            quiet
          />
        </View>
      )}
      <View style={s.card}>
        <AppearanceText accessibilityRole="header" style={s.heading}>
          {localize('Jahresarchiv')}
        </AppearanceText>
        <ChoiceField
          label={localize('Abrechnungsjahr')}
          title={localize('Jahr auswählen')}
          value={Number(filter)}
          initialValue={0}
          placeholder={localize('Alle Jahre')}
          options={[
            { value: 0, label: localize('Alle Jahre') },
            ...Array.from({ length: latestYear - 1899 }, (_, index) => {
              const year = latestYear - index;
              return { value: year, label: String(year) };
            }),
          ]}
          onSelect={search}
        />
        {filter && (
          <ActionButton label={localize('Alle Jahre anzeigen')} onPress={() => search(0)} quiet />
        )}
      </View>
      {years.map((groupYear) => (
        <View key={groupYear} style={s.folder}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: openYear === groupYear }}
            onPress={() => setExpandedYear(openYear === groupYear ? null : groupYear)}
            style={s.folderHeader}
          >
            <View style={s.folderIcon}>
              <AppIcon name="documents" />
            </View>
            <AppearanceText style={[s.heading, s.caption]}>{groupYear}</AppearanceText>
            <AppearanceText style={s.link}>{openYear === groupYear ? '−' : '+'}</AppearanceText>
          </Pressable>
          {openYear === groupYear &&
            groups.get(groupYear)?.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={
                  monthLabel.format(new Date(Date.UTC(item.year, item.month - 1, 1))) +
                  ', PDF ansehen'
                }
                onPress={() => open(item.id, item.original_name)}
                style={({ pressed }) => [s.file, pressed && s.pressed]}
              >
                <View style={s.caption}>
                  <AppearanceText style={s.month}>
                    {monthLabel.format(new Date(Date.UTC(item.year, item.month - 1, 1)))}
                  </AppearanceText>
                  <AppearanceText style={s.help} numberOfLines={2}>
                    {item.original_name}
                  </AppearanceText>
                  <AppearanceText style={s.small}>
                    PDF · {Math.ceil(item.byte_size / 1024)} KB
                  </AppearanceText>
                </View>
                <AppIcon name="arrow" />
              </Pressable>
            ))}
        </View>
      ))}
      {error ? (
        <View style={s.card}>
          <AppearanceText accessibilityRole="alert" style={s.error}>
            {error}
          </AppearanceText>
          <ActionButton label="Erneut versuchen" onPress={() => setRefresh((v) => v + 1)} quiet />
        </View>
      ) : loading ? (
        <AppearanceText style={s.help}>Abrechnungen werden geladen …</AppearanceText>
      ) : (
        !years.length && (
          <AppearanceText style={s.help}>
            {filter
              ? 'Für dieses Jahr wurden keine Abrechnungen freigegeben.'
              : 'Es wurden noch keine Abrechnungen freigegeben.'}
          </AppearanceText>
        )
      )}
      {!!data?.next && !error && (
        <ActionButton
          label="Ältere Abrechnungen laden"
          disabled={loading}
          quiet
          onPress={() => setCursor(data.next)}
        />
      )}
      {preview && (
        <AttachmentPreview token={token} file={preview} onClose={() => setPreview(null)} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 12 },
  card: { ...mobileCard, gap: 10 },
  heading: { fontSize: 17, fontWeight: '700', color: mobileColors.text },
  help: { fontSize: 13, lineHeight: 19, color: mobileColors.muted },
  link: { fontWeight: '700', color: mobileColors.brand },
  error: { color: '#a12d40', lineHeight: 21 },
  folder: { ...mobileCard, padding: 0 },
  folderHeader: {
    minHeight: 60,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  folderIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: mobileColors.brandSoft,
  },
  file: {
    minHeight: 70,
    marginHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: mobileColors.border,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  caption: { flex: 1, minWidth: 0, gap: 3 },
  month: { fontSize: 15, fontWeight: '700', color: mobileColors.text },
  small: { fontSize: 12, color: mobileColors.muted },
  pressed: { opacity: 0.7 },
});

const baseAppearanceStyles = s;
