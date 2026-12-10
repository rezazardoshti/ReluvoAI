import { AppearanceText, AppearanceInput } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import type { NotificationTarget } from '../../../../packages/api-client/notifications';
import { mobileCard } from './mobileTheme';
import { AbsenceYearField, AbsenceMonthField } from './AbsenceDateField';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  StyleSheet,
  Text,
  TextInput,
  View,
  Modal,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton } from './ActionButton';
import { AbsenceForm, type AbsenceSend } from './AbsenceForm';
import LeaveBalance from './LeaveBalance';
import { request } from './api';
import {
  absenceActions,
  absenceDate,
  absenceKinds,
  absenceStatuses,
  absenceStatusOptions,
  leaveRemainingLabel,
  leaveDaysLabel,
  absenceDurationLabel,
  type AbsenceDuration,
  sicknessDaysLabel,
  type LeaveOverview,
  type AbsenceKind,
  type AbsenceRecord,
  type AbsenceView,
  type AbsenceEvent,
  type DayPart,
} from '../../../../packages/api-client/absences';
export default function AbsencesScreen({
  token,
  notificationTarget,
}: {
  token: string;
  notificationTarget?: NotificationTarget | undefined;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize, language: interfaceLocale } = useInterfaceText();

  const [view, setView] = useState<AbsenceView | null>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    working = useRef(false),
    mounted = useRef(true),
    loadVersion = useRef(0);
  const [year, setYear] = useState(String(notificationTarget?.year ?? new Date().getFullYear())),
    [month, setMonth] = useState(0),
    [statuses, setStatuses] = useState({ leave: '', sick: '', other: '' }),
    [filterKind, setFilterKind] = useState<AbsenceKind>('leave'),
    [pages, setPages] = useState({ leave: 1, sick: 1, other: 1 }),
    [sectionViews, setSectionViews] = useState<Partial<Record<AbsenceKind, AbsenceView>>>({}),
    [overview, setOverview] = useState<LeaveOverview | null>(null),
    [expanded, setExpanded] = useState({ leave: true, sick: false, other: false }),
    [formKind, setFormKind] = useState<AbsenceKind>('leave'),
    [filters, setFilters] = useState(false),
    [form, setForm] = useState(false),
    [editing, setEditing] = useState<AbsenceRecord | null>(null),
    [opened, setOpened] = useState<string | null>(notificationTarget?.id ?? null),
    [detail, setDetail] = useState<{
      item: AbsenceRecord;
      events: AbsenceEvent[];
      days: { day: string; part: DayPart }[];
    } | null>(null),
    [reason, setReason] = useState(''),
    [history, setHistory] = useState(false),
    [withdrawal, setWithdrawal] = useState(false);
  const query = new URLSearchParams({
    year,
    ...(notificationTarget && opened === notificationTarget.id
      ? { id: notificationTarget.id }
      : {}),
    month: String(month),
  }).toString();
  const load = useCallback(async () => {
    if (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > 9998) return;
    const version = ++loadVersion.current;
    const kinds: AbsenceKind[] = ['leave', 'sick', 'other'];
    const [results, balances] = await Promise.all([
      Promise.all(
        kinds.map((kind) =>
          request<AbsenceView>(
            '/absences?' +
              query +
              '&kind=' +
              kind +
              '&page=' +
              pages[kind] +
              '&status=' +
              encodeURIComponent(statuses[kind]),
            token,
          ),
        ),
      ),
      request<LeaveOverview>('/absences/leave-overview?year=' + year, token).catch(() => null),
    ]);
    if (!mounted.current || version !== loadVersion.current) return;
    const x = { ...results[0]!, items: results.flatMap((x) => x.items) };
    setSectionViews(Object.fromEntries(kinds.map((kind, i) => [kind, results[i]!])));
    setOverview((current) => balances ?? (current?.year === Number(year) ? current : null));
    setView(x);
    setError('');
    if (opened && x.items.some((item) => item.id === opened)) {
      const d = await request<{
        item: AbsenceRecord;
        events: AbsenceEvent[];
        days: { day: string; part: DayPart }[];
      }>('/absences/' + opened, token);
      if (mounted.current && version === loadVersion.current) setDetail(d);
    } else if (opened && mounted.current) {
      setOpened(null);
      setDetail(null);
    }
  }, [token, query, opened, year, pages, statuses]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    const run = () =>
      load().catch((e) => {
        if (current) setError((e as Error).message);
      });
    void run();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !working.current) void run();
    }, 15000);
    const listener = AppState.addEventListener('change', (s) => {
      if (s === 'active' && !working.current) void run();
    });
    return () => {
      current = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [load]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(''), 5000);
    return () => clearTimeout(t);
  }, [message]);
  const previewDuration = useCallback(
    (input: unknown) => request<AbsenceDuration | null>('/absences/preview', token, input),
    [token],
  );
  const send: AbsenceSend = async <T,>(path: string, body: unknown, method?: string) => {
    if (working.current) throw new Error('Bitte die laufende Anfrage abwarten.');
    working.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const x = await request<T>(path, token, body, method);
      if (!path.endsWith('/preview')) {
        await load();
        if (mounted.current) setMessage('Ihre Meldung wurde gespeichert.');
      }
      return x;
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
      throw e;
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const listRow = opened ? view?.items.find((x) => x.id === opened) : null,
    current =
      listRow && detail?.item.id === opened
        ? { ...listRow, ...detail.item, credited_days: listRow.credited_days }
        : null;
  function reset() {
    setYear(String(new Date().getFullYear()));
    setMonth(0);
    setStatuses({ leave: '', sick: '', other: '' });
    resetPages();
  }
  async function action(name: string) {
    if (!current) return;
    await send('/absences/' + current.id + '/action', {
      action: name,
      version: current.version,
      reason,
    });
    setReason('');
  }
  function edit(row: AbsenceRecord) {
    setEditing({
      ...row,
      firstPart: row.firstPart ?? detail?.days[0]?.part ?? 'full',
      lastPart: row.lastPart ?? detail?.days.at(-1)?.part ?? 'full',
    });
    setForm(true);
    setWithdrawal(false);
    setError('');
  }
  function closeSheet() {
    if (working.current) return;
    setForm(false);
    setEditing(null);
    setFilters(false);
    setOpened(null);
    setDetail(null);
    setError('');
    setReason('');
    setHistory(false);
    setWithdrawal(false);
  }
  function openDetails(id: string) {
    setForm(false);
    setEditing(null);
    setFilters(false);
    setOpened(id);
    setDetail(null);
    setReason('');
    setHistory(false);
    setWithdrawal(false);
    setError('');
    setMessage('');
  }
  const sheetOpen = form || filters || !!opened;
  const statusStyle = (value: string) =>
    ['approved', 'acknowledged'].includes(value)
      ? styles.statusApproved
      : ['rejected', 'cancelled'].includes(value)
        ? styles.statusRejected
        : styles.statusPending;
  function resetPages() {
    setPages({ leave: 1, sick: 1, other: 1 });
  }
  const renderRecord = (x: AbsenceRecord) => (
    <Pressable
      key={x.id}
      accessibilityRole="button"
      accessibilityLabel={
        absenceKinds[x.kind] +
        ', ' +
        absenceDate(x.start_date) +
        ', ' +
        absenceStatuses[x.status] +
        '. Details öffnen'
      }
      disabled={busy}
      onPress={() => openDetails(x.id)}
      style={({ pressed }) => [styles.requestCard, pressed && styles.requestPressed]}
    >
      <View style={styles.recordHeading}>
        <AppearanceText style={styles.label}>{absenceKinds[x.kind]}</AppearanceText>
        <AppearanceText style={[styles.badge, statusStyle(x.status)]}>
          {absenceStatuses[x.status]}
        </AppearanceText>
      </View>
      <AppearanceText style={styles.period}>
        {absenceDate(x.start_date)} – {absenceDate(x.end_date)}
      </AppearanceText>
      {x.duration && (
        <AppearanceText style={styles.small}>
          {absenceDurationLabel(x.duration, x.kind, x.status)}
        </AppearanceText>
      )}
      {!!x.start_time && (
        <AppearanceText style={styles.small}>
          {x.start_time} – {x.end_time} Uhr
        </AppearanceText>
      )}
      {!!x.note && (
        <AppearanceText style={styles.text} numberOfLines={2}>
          {x.note}
        </AppearanceText>
      )}
      {!!x.decision_reason && (
        <View style={styles.reply}>
          <AppearanceText style={styles.replyLabel}>Antwort Ihrer Firma</AppearanceText>
          <AppearanceText style={styles.text} numberOfLines={2}>
            {x.decision_reason}
          </AppearanceText>
        </View>
      )}
      <AppearanceText style={styles.openHint}>Ansehen & Details ›</AppearanceText>
    </Pressable>
  );
  return (
    <View style={styles.stack}>
      {!sheetOpen && !!error && (
        <AppearanceText style={styles.error} accessibilityRole="alert">
          {error}
        </AppearanceText>
      )}
      {!sheetOpen && !!message && (
        <AppearanceText style={styles.success} accessibilityLiveRegion="polite">
          {message}
        </AppearanceText>
      )}
      <View style={styles.card}>
        <AppearanceText style={styles.title}>Urlaub & Abwesenheiten</AppearanceText>
        <AppearanceText style={styles.text}>
          Zeitraum wählen, senden und die Antwort Ihrer Firma hier sehen.
        </AppearanceText>
        <View style={styles.toolbar}>
          <ActionButton
            label="Zeitraum & Filter"
            quiet
            disabled={busy}
            onPress={() => {
              setError('');
              setFilters(true);
            }}
          />
          <ActionButton
            label={localize('Aktualisieren')}
            quiet
            disabled={busy}
            onPress={() => void load().catch((e) => setError(e.message))}
          />
        </View>
      </View>
      <AppearanceText style={styles.small}>
        {month
          ? new Date(Number(year), month - 1, 1).toLocaleString(interfaceLocale, { month: 'long' })
          : 'Alle Monate'}{' '}
        · {year}
      </AppearanceText>
      {!view && !error && (
        <AppearanceText style={styles.text}>Abwesenheiten werden geladen …</AppearanceText>
      )}
      {(['leave', 'sick', 'other'] as AbsenceKind[]).map((kind) => {
        const data = sectionViews[kind];
        const summary = overview?.items[0]?.summary;
        return (
          <View style={styles.group} key={kind}>
            <Pressable
              style={styles.groupHeader}
              accessibilityRole="button"
              accessibilityState={{ expanded: expanded[kind] }}
              onPress={() => setExpanded({ ...expanded, [kind]: !expanded[kind] })}
            >
              <View style={styles.modalHeading}>
                <AppearanceText style={styles.sectionTitle}>
                  {kind === 'sick'
                    ? 'Krankmeldung'
                    : kind === 'leave'
                      ? 'Urlaub'
                      : 'Weitere Abwesenheiten'}
                </AppearanceText>
                <AppearanceText style={styles.small}>
                  {kind === 'leave'
                    ? summary
                      ? 'Genehmigt: ' +
                        leaveDaysLabel(summary.approved) +
                        ' · Resturlaub: ' +
                        leaveRemainingLabel(summary)
                      : 'Jahreswerte noch nicht verfügbar'
                    : kind === 'sick'
                      ? 'Summe: ' +
                        sicknessDaysLabel(summary?.sickDays, summary?.sickOngoing) +
                        ' · ' +
                        year
                      : 'Weitere Gründe und Freistellungen'}
                </AppearanceText>
              </View>
              <AppearanceText style={styles.groupChevron}>
                {expanded[kind] ? '⌃' : '⌄'}
              </AppearanceText>
            </Pressable>
            {expanded[kind] && (
              <View style={styles.groupContent}>
                {kind === 'leave' && summary && <LeaveBalance summary={summary} />}
                {kind === 'sick' && summary && (
                  <View style={styles.sicknessTotal}>
                    <AppearanceText style={styles.label}>
                      Summe Krankheitstage · {year}
                    </AppearanceText>
                    <AppearanceText style={styles.period}>
                      {sicknessDaysLabel(summary.sickDays, summary.sickOngoing)}
                    </AppearanceText>
                    <AppearanceText style={styles.small}>
                      Kalendertage einschließlich Wochenenden und Feiertagen. Überschneidungen
                      zählen nur einmal.
                    </AppearanceText>
                  </View>
                )}
                <ActionButton
                  label={
                    kind === 'leave'
                      ? 'Urlaub beantragen'
                      : kind === 'sick'
                        ? 'Krankmeldung senden'
                        : 'Abwesenheit melden'
                  }
                  disabled={busy}
                  onPress={() => {
                    setFormKind(kind);
                    setEditing(null);
                    setOpened(null);
                    setDetail(null);
                    setFilters(false);
                    setError('');
                    setMessage('');
                    setForm(true);
                  }}
                />
                {data && !data.items.length && (
                  <AppearanceText style={styles.text}>
                    Für diesen Zeitraum liegen keine{' '}
                    {kind === 'leave' ? 'Urlaubsanträge' : 'Meldungen'} vor.
                  </AppearanceText>
                )}
                {data?.items.map(renderRecord)}
                {data && (pages[kind] > 1 || data.hasNext) && (
                  <View style={styles.pagination}>
                    <ActionButton
                      label={localize('Zurück')}
                      quiet
                      disabled={pages[kind] === 1 || busy}
                      onPress={() => setPages({ ...pages, [kind]: pages[kind] - 1 })}
                    />
                    <AppearanceText style={styles.small}>Seite {pages[kind]}</AppearanceText>
                    <ActionButton
                      label={localize('Weiter')}
                      quiet
                      disabled={!data.hasNext || busy}
                      onPress={() => setPages({ ...pages, [kind]: pages[kind] + 1 })}
                    />
                  </View>
                )}
              </View>
            )}
          </View>
        );
      })}
      <Modal
        visible={sheetOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeSheet}
      >
        <SafeAreaView style={styles.overlay}>
          <KeyboardAvoidingView
            style={styles.modalPosition}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <View style={styles.modal} accessibilityViewIsModal>
              <View style={styles.modalHeader}>
                <View style={styles.modalHeading}>
                  <AppearanceText style={styles.title}>
                    {form
                      ? editing
                        ? 'Angaben bearbeiten'
                        : formKind === 'leave'
                          ? 'Urlaub beantragen'
                          : formKind === 'sick'
                            ? 'Krankmeldung senden'
                            : 'Abwesenheit melden'
                      : filters
                        ? 'Zeitraum & Filter'
                        : 'Details der Meldung'}
                  </AppearanceText>
                </View>
                <ActionButton
                  label={localize('Schließen')}
                  quiet
                  disabled={busy}
                  onPress={closeSheet}
                />
              </View>
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
              >
                {!!error && (
                  <AppearanceText style={styles.error} accessibilityRole="alert">
                    {error}
                  </AppearanceText>
                )}
                {!!message && (
                  <AppearanceText style={styles.success} accessibilityLiveRegion="polite">
                    {message}
                  </AppearanceText>
                )}
                {form && view && (
                  <AbsenceForm
                    key={editing?.id ?? 'new'}
                    today={view.today}
                    initialKind={editing?.kind ?? formKind}
                    editing={editing}
                    busy={busy}
                    send={send}
                    preview={previewDuration}
                    onDone={(requestYear) => {
                      if (requestYear) {
                        setYear(requestYear);
                        setMonth(0);
                        setStatuses({ leave: '', sick: '', other: '' });
                        resetPages();
                      }
                      setForm(false);
                      setEditing(null);
                    }}
                  />
                )}
                {filters && (
                  <View style={styles.stack}>
                    <AbsenceYearField
                      label={localize('Jahr')}
                      value={year}
                      disabled={busy}
                      onChange={(v) => {
                        setYear(v);
                        resetPages();
                      }}
                    />
                    <AbsenceMonthField
                      label={localize('Monat')}
                      value={month}
                      disabled={busy}
                      onChange={(v) => {
                        setMonth(v);
                        resetPages();
                      }}
                    />
                    <AppearanceText style={styles.label}>Status filtern für</AppearanceText>
                    <View style={styles.row}>
                      {(['leave', 'sick', 'other'] as AbsenceKind[]).map((kind) => (
                        <ActionButton
                          key={kind}
                          label={absenceKinds[kind]}
                          quiet={filterKind !== kind}
                          onPress={() => setFilterKind(kind)}
                        />
                      ))}
                    </View>
                    <AppearanceText style={styles.label}>
                      {absenceKinds[filterKind]} · Status
                    </AppearanceText>
                    <View style={styles.row}>
                      {[['', 'Alle'], ...absenceStatusOptions(filterKind)].map(([key, label]) => (
                        <ActionButton
                          key={key}
                          label={label!}
                          quiet={statuses[filterKind] !== key}
                          onPress={() => {
                            setStatuses((previous) => ({ ...previous, [filterKind]: key! }));
                            resetPages();
                          }}
                        />
                      ))}
                    </View>
                    <ActionButton label={localize('Zurücksetzen')} quiet onPress={reset} />
                  </View>
                )}
                {!form && !filters && !!opened && (
                  <View style={styles.stack}>
                    {!current ? (
                      <AppearanceText style={styles.text}>Details werden geladen …</AppearanceText>
                    ) : (
                      <>
                        <AppearanceText style={styles.label}>
                          {absenceKinds[current.kind]} · {absenceStatuses[current.status]}
                        </AppearanceText>
                        <AppearanceText style={styles.text}>
                          {absenceDate(current.start_date)} bis {absenceDate(current.end_date)}
                        </AppearanceText>
                        {current.kind !== 'sick' && current.duration && (
                          <AppearanceText style={styles.small}>
                            {absenceDurationLabel(current.duration, current.kind, current.status)}
                          </AppearanceText>
                        )}
                        {current.kind === 'sick' && (
                          <View style={styles.reply}>
                            <AppearanceText style={styles.label}>
                              {absenceDurationLabel(current.duration, current.kind, current.status)}
                            </AppearanceText>
                            <AppearanceText style={styles.small}>
                              Kalendertage einschließlich Anfang und Ende
                              {current.sick_days_ongoing ? ' · bis heute' : ''}
                            </AppearanceText>
                          </View>
                        )}
                        {current.note && (
                          <AppearanceText style={styles.text}>{current.note}</AppearanceText>
                        )}
                        {current.kind === 'leave' &&
                          ((current.firstPart ?? 'full') !== 'full' ||
                            (current.lastPart ?? 'full') !== 'full') && (
                            <AppearanceText style={styles.text}>
                              Erster Tag:{' '}
                              {current.firstPart === 'am'
                                ? 'Erste Tageshälfte'
                                : current.firstPart === 'pm'
                                  ? 'Zweite Tageshälfte'
                                  : 'Ganzer Tag'}
                              {current.start_date !== current.end_date &&
                                ' · Letzter Tag: ' +
                                  (current.lastPart === 'am'
                                    ? 'Erste Tageshälfte'
                                    : current.lastPart === 'pm'
                                      ? 'Zweite Tageshälfte'
                                      : 'Ganzer Tag')}
                            </AppearanceText>
                          )}
                        {current.decision_reason && (
                          <AppearanceText style={styles.text}>
                            Begründung der Firma: {current.decision_reason}
                          </AppearanceText>
                        )}
                        {current.kind === 'sick' && (
                          <AppearanceText style={styles.text}>
                            Nachweis:{' '}
                            {
                              {
                                pending: 'Ausstehend',
                                confirmed: 'Von der Firma bestätigt',
                                not_required: 'Nicht erforderlich',
                              }[current.proof_status]
                            }
                          </AppearanceText>
                        )}
                        {(current.status === 'pending' ||
                          (current.kind === 'sick' &&
                            ['reported', 'acknowledged'].includes(current.status))) && (
                          <ActionButton
                            label={
                              current.kind === 'sick'
                                ? 'Angaben ändern / Verlängerung'
                                : 'Antrag ändern'
                            }
                            quiet
                            disabled={busy || current.credited_days > 0}
                            onPress={() => edit(current)}
                          />
                        )}
                        {current.credited_days > 0 && (
                          <AppearanceText style={styles.text}>
                            Bei einer Korrektur der Krankmeldung muss die Firma zuerst die
                            Urlaubsgutschrift prüfen.
                          </AppearanceText>
                        )}
                        {(['pending', 'approved'].includes(current.status) ||
                          (current.kind === 'sick' &&
                            ['reported', 'acknowledged'].includes(current.status))) && (
                          <View style={styles.stack}>
                            <ActionButton
                              label={
                                withdrawal
                                  ? 'Rücknahme abbrechen'
                                  : current.status === 'approved'
                                    ? 'Stornierung anfragen'
                                    : 'Meldung zurückziehen'
                              }
                              quiet
                              disabled={busy}
                              onPress={() => setWithdrawal(!withdrawal)}
                            />
                            {withdrawal && (
                              <>
                                <AppearanceText style={styles.label}>
                                  Grund für Rücknahme oder Stornierung
                                </AppearanceText>
                                <AppearanceInput
                                  style={styles.input}
                                  accessibilityLabel="Grund für Rücknahme oder Stornierung"
                                  multiline
                                  maxLength={1000}
                                  value={reason}
                                  editable={!busy}
                                  onChangeText={setReason}
                                />
                                <ActionButton
                                  label={
                                    current.status === 'approved'
                                      ? 'Stornierungsanfrage senden'
                                      : 'Rücknahme senden'
                                  }
                                  quiet
                                  disabled={busy || !reason.trim()}
                                  onPress={() =>
                                    void action(
                                      current.status === 'approved' ? 'cancel_request' : 'withdraw',
                                    ).catch(() => {})
                                  }
                                />
                              </>
                            )}
                          </View>
                        )}
                        {!!detail?.events.length && (
                          <ActionButton
                            label={
                              history ? 'Änderungsverlauf schließen' : 'Änderungsverlauf ansehen'
                            }
                            quiet
                            onPress={() => setHistory(!history)}
                          />
                        )}
                        {history && !!detail?.events.length && (
                          <View style={styles.stack}>
                            {detail?.events.map((x) => (
                              <View key={x.id} style={styles.event}>
                                <AppearanceText style={styles.label}>
                                  {absenceActions[x.action] ?? 'Aktivität'}
                                </AppearanceText>
                                <AppearanceText style={styles.small}>
                                  {new Date(x.created_at).toLocaleString(interfaceLocale)}
                                  {x.new_status
                                    ? ' · ' +
                                      ((absenceStatuses as Record<string, string>)[x.new_status] ??
                                        x.new_status)
                                    : ''}
                                </AppearanceText>
                                {x.private_changes?.summary && (
                                  <AppearanceText style={styles.text}>
                                    {x.private_changes.summary}
                                  </AppearanceText>
                                )}
                                {x.private_reason && (
                                  <AppearanceText style={styles.text}>
                                    {x.private_reason}
                                  </AppearanceText>
                                )}
                              </View>
                            ))}
                          </View>
                        )}
                      </>
                    )}
                  </View>
                )}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}
const styles = StyleSheet.create({
  stack: { gap: 14 },
  sicknessTotal: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: '#faf7fd' },
  group: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e8e0f0',
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 17 },
  groupContent: { paddingHorizontal: 14, paddingBottom: 16, gap: 14 },
  groupChevron: { color: '#542d86', fontSize: 24, fontWeight: '600' },
  card: { ...mobileCard, gap: 12 },
  title: { fontSize: 18, lineHeight: 25, fontWeight: '700', color: '#30203e' },
  sectionTitle: { fontSize: 16, lineHeight: 23, fontWeight: '700', color: '#30203e' },
  label: { fontSize: 14, lineHeight: 21, fontWeight: '700', color: '#38224f' },
  text: { fontSize: 14, lineHeight: 21, color: '#51475e' },
  small: { fontSize: 12, lineHeight: 18, color: '#665974' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  listHeading: { gap: 3, paddingHorizontal: 3, marginTop: 3 },
  requestCard: {
    padding: 16,
    gap: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e8e0f0',
    backgroundColor: '#fff',
  },
  requestPressed: { backgroundColor: '#faf6ff', borderColor: '#b899da' },
  recordHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  period: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: '#30203e' },
  badge: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
  },
  statusApproved: { color: '#256038', backgroundColor: '#edf8f0' },
  statusRejected: { color: '#9f2440', backgroundColor: '#fff0f3' },
  statusPending: { color: '#542d86', backgroundColor: '#f3edf9' },
  reply: { borderLeftWidth: 3, borderLeftColor: '#b899da', paddingLeft: 10, gap: 3 },
  replyLabel: { fontSize: 12, lineHeight: 18, fontWeight: '600', color: '#542d86' },
  openHint: { fontSize: 12, lineHeight: 18, color: '#542d86', fontWeight: '600', marginTop: 2 },
  pagination: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  error: { padding: 12, borderRadius: 10, color: '#9f2440', backgroundColor: '#fff0f3' },
  success: { padding: 12, borderRadius: 10, color: '#256038', backgroundColor: '#edf8f0' },
  input: {
    minHeight: 90,
    borderWidth: 1,
    borderColor: '#dacde5',
    borderRadius: 10,
    padding: 12,
    color: '#281a39',
    textAlignVertical: 'top',
  },
  event: { padding: 10, borderRadius: 9, backgroundColor: '#faf7fd', gap: 4 },
  overlay: { flex: 1, backgroundColor: '#21152f88', padding: 12 },
  modalPosition: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  modal: {
    width: '100%',
    maxWidth: 600,
    maxHeight: '94%',
    flexShrink: 1,
    backgroundColor: '#fff',
    borderRadius: 20,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee7f3',
  },
  modalHeading: { flex: 1, minWidth: 160 },
  modalScroll: { flexShrink: 1 },
  modalContent: { padding: 16, gap: 14, flexGrow: 1 },
});

const baseAppearanceStyles = styles;
