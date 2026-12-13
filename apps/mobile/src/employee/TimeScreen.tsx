import { AppearanceText, AppearanceInput } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { InterfaceLabel } from '../InterfaceLanguage';
import type { NotificationTarget } from '../../../../packages/api-client/notifications';
import { mobileCard } from './mobileTheme';
import { ActionButton } from './ActionButton';
import { useEffect, useRef, useState } from 'react';
import {
  AppState,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import {
  hours,
  showTime,
  timeField,
  timeInstant,
  timeReportMonth,
  timeStatuses,
  type TimeDetail,
  type TimeEntry,
  type TimeReport,
  type TimeSettings,
} from '../../../../packages/api-client/time';
import { MobileApiError, request } from './api';

interface State {
  timezone: string;
  settings: TimeSettings;
  open: TimeDetail | null;
  confirmation: TimeDetail | null;
  history: TimeEntry[];
  projects: { id: string; name: string; project_number: string }[];
}
export type Stamp = {
  requestId: string;
  kind: string;
  entryId?: string;
  projectId?: string;
  choice?: string;
};

async function locationPoint() {
  const { granted } = await Location.getForegroundPermissionsAsync();
  if (!granted) return undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<undefined>((resolve) => {
        timeout = setTimeout(resolve, 4000);
      }),
    ]);
    if (!result) return undefined;
    const { latitude, longitude, accuracy } = result.coords;
    return { latitude, longitude, accuracy, timestamp: Math.trunc(result.timestamp) };
  } finally {
    clearTimeout(timeout);
  }
}

function Action({
  label,
  run,
  disabled,
  quiet,
}: {
  label: string;
  run: () => void;
  disabled?: boolean;
  quiet?: boolean;
}) {
  return <ActionButton label={label} onPress={run} disabled={disabled} quiet={quiet} />;
}
function displayCorrectionTime(value: string) {
  const [date = '', clock] = value.split('T');
  return date.split('-').reverse().join('.') + (clock ? ' ' + clock : '');
}

function parseCorrectionTime(value: string) {
  const parts = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2})$/.exec(value);
  if (!parts) throw new Error('Bitte Datum und Uhrzeit vollständig eingeben (TT.MM.JJJJ HH:MM).');
  return parts[3] + '-' + parts[2] + '-' + parts[1] + 'T' + parts[4];
}

function BackfillTimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const parts = value.split(/[. :]/);
  return (
    <View>
      <AppearanceText style={styles.label}>{label}</AppearanceText>
      <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
        {['Tag', 'Monat', 'Jahr', 'Stunde', 'Minute'].map((name, index) => (
          <AppearanceInput
            key={name}
            accessibilityLabel={label + ' – ' + name}
            style={[
              styles.input,
              {
                flex: index === 2 ? 1.55 : 1,
                minWidth: 0,
                paddingHorizontal: 4,
                textAlign: 'center',
              },
            ]}
            value={parts[index] ?? ''}
            onChangeText={(input) => {
              const next = Array.from({ length: 5 }, (_, i) => parts[i] ?? '');
              next[index] = input.replace(/\D/g, '');
              onChange(next[0] + '.' + next[1] + '.' + next[2] + ' ' + next[3] + ':' + next[4]);
            }}
            keyboardType="number-pad"
            maxLength={index === 2 ? 4 : 2}
            placeholder={['TT', 'MM', 'JJJJ', 'HH', 'MM'][index]}
            selectTextOnFocus
          />
        ))}
      </View>
    </View>
  );
}

function MobileBackfills({ token, state }: { token: string; state: State }) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize } = useInterfaceText();

  const [open, setOpen] = useState(false);
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [pauseStart, setPauseStart] = useState('');
  const [pauseEnd, setPauseEnd] = useState('');
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<
    {
      id: string;
      project: string | null;
      started_at: string;
      comment: string;
      decision_comment: string | null;
      status: string;
    }[]
  >([]);
  const timezone = state.timezone;
  async function load() {
    try {
      setItems(await request<typeof items>('/time/backfills', token));
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  async function submit() {
    setBusy(true);
    setNotice('');
    try {
      const at = (value: string) => timeInstant(parseCorrectionTime(value), timezone);
      await request('/time/backfills', token, {
        projectId: project,
        start: at(start),
        end: at(end),
        comment: reason.trim(),
        pauses: pauseStart || pauseEnd ? [{ start: at(pauseStart), end: at(pauseEnd) }] : [],
      });
      setReason('');
      setStart('');
      setEnd('');
      setPauseStart('');
      setPauseEnd('');
      setNotice('Ihr Nachtrag wurde gesendet und wird vom Firmenadmin geprüft.');
      await load();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.card}>
      <Action
        label={open ? 'Nachträge schließen' : 'Arbeitszeit nachtragen'}
        quiet
        run={() => {
          if (!open) void load();
          setOpen(!open);
        }}
      />
      {open && (
        <>
          <AppearanceText style={styles.text}>
            Ihr Firmenadmin prüft den Nachtrag. Geben Sie die Zeiten in der Zeitzone Ihrer Firma ein
            ({timezone}).
          </AppearanceText>
          <AppearanceInput
            accessibilityLabel={localize('Projekt suchen')}
            placeholder={localize('Projektname oder Projektnummer')}
            value={search}
            onChangeText={setSearch}
            style={styles.input}
          />
          {state.projects
            .filter((p) =>
              (p.name + ' ' + p.project_number).toLowerCase().includes(search.trim().toLowerCase()),
            )
            .slice(0, 8)
            .map((p) => (
              <Action
                key={p.id}
                label={p.name}
                quiet={project !== p.id}
                run={() => {
                  setProject(p.id);
                  setSearch(p.name);
                }}
              />
            ))}
          <BackfillTimeField label="Arbeitsbeginn" value={start} onChange={setStart} />
          <BackfillTimeField label="Arbeitsende" value={end} onChange={setEnd} />
          <BackfillTimeField
            label="Pause von (optional)"
            value={pauseStart}
            onChange={setPauseStart}
          />
          <BackfillTimeField label="Pause bis (optional)" value={pauseEnd} onChange={setPauseEnd} />
          <AppearanceText style={styles.label}>Grund für den Nachtrag *</AppearanceText>
          <AppearanceInput
            accessibilityLabel="Grund für den Nachtrag"
            placeholder={localize('Zum Beispiel: Einstempeln vergessen')}
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={1000}
          />
          <Action
            label="Nachtrag einreichen"
            disabled={busy || !project || !reason.trim() || !start || !end}
            run={() => void submit()}
          />
          {!!notice && (
            <AppearanceText accessibilityLiveRegion="polite" style={styles.text}>
              {notice}
            </AppearanceText>
          )}
          {items.map((item) => (
            <View key={item.id} style={styles.stack}>
              <AppearanceText style={styles.label}>
                {item.project ?? 'Projekt'} · {showTime(item.started_at, timezone, true)}
              </AppearanceText>
              <AppearanceText style={styles.text}>
                {item.status === 'pending'
                  ? 'In Prüfung'
                  : item.status === 'applied'
                    ? 'Übernommen'
                    : 'Abgelehnt'}{' '}
                · {item.comment}
              </AppearanceText>
              {!!item.decision_comment && (
                <AppearanceText style={styles.text}>
                  Rückmeldung: {item.decision_comment}
                </AppearanceText>
              )}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
function Correction({
  detail,
  token,
  done,
}: {
  detail: TimeDetail;
  token: string;
  done: (next: TimeDetail) => void;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { entry } = detail;
  const zone = entry.timezone;
  const proposed = detail.corrections.find((item) => item.status === 'pending')?.after_data;
  const [start, setStart] = useState(
    displayCorrectionTime(timeField(proposed?.start ?? entry.started_at, zone)),
  );
  const [end, setEnd] = useState(
    displayCorrectionTime(timeField(proposed?.end ?? entry.ended_at!, zone)),
  );
  const [reason, setReason] = useState('');
  const [pauses, setPauses] = useState(() =>
    (
      proposed?.pauses ??
      detail.pauses
        .filter((pause) => pause.state === 'confirmed' && pause.ended_at)
        .map((pause) => ({ start: pause.started_at, end: pause.ended_at! }))
    ).map((pause, index) => ({
      key: String(index),
      start: displayCorrectionTime(timeField(pause.start, zone)),
      end: displayCorrectionTime(timeField(pause.end, zone)),
      originalStart: pause.start,
      originalEnd: pause.end as string | null,
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true);
    setError('');
    try {
      const next = await request<TimeDetail>('/time/entries/' + entry.id + '/corrections', token, {
        version: entry.version,
        comment: reason,
        start: timeInstant(parseCorrectionTime(start), zone, entry.started_at),
        end: timeInstant(parseCorrectionTime(end), zone, entry.ended_at),
        pauses: pauses.map((p) => ({
          start: timeInstant(parseCorrectionTime(p.start), zone, p.originalStart),
          end: timeInstant(parseCorrectionTime(p.end), zone, p.originalEnd),
        })),
      });
      done(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const field = (label: string, value: string, onChange: (next: string) => void) => (
    <BackfillTimeField label={label} value={value} onChange={onChange} />
  );
  return (
    <View style={styles.stack}>
      <AppearanceText style={styles.heading}>Arbeitszeit bearbeiten</AppearanceText>
      <AppearanceText style={styles.text}>
        Beginn, Ende und erfasste Pausen sind vorausgefüllt. Ändern Sie nur, was falsch ist.
      </AppearanceText>
      {field('Arbeitsbeginn', start, setStart)}
      {field('Arbeitsende', end, setEnd)}
      {pauses.map((pause, index) => (
        <View key={pause.key} style={styles.stack}>
          {(['start', 'end'] as const).map((key) => (
            <View key={key}>
              {field(
                'Pause ' + (index + 1) + (key === 'start' ? ' von' : ' bis'),
                pause[key],
                (value) =>
                  setPauses((rows) =>
                    rows.map((p) => (p.key === pause.key ? { ...p, [key]: value } : p)),
                  ),
              )}
            </View>
          ))}
          <Action
            label={'Pause ' + (index + 1) + ' entfernen'}
            run={() => setPauses((rows) => rows.filter((p) => p.key !== pause.key))}
            quiet
          />
        </View>
      ))}
      <Action
        label="Tatsächliche Pause hinzufügen"
        disabled={pauses.length >= 30}
        run={() =>
          setPauses((rows) => [
            ...rows,
            {
              key: randomUUID(),
              start: displayCorrectionTime(entry.workday),
              end: displayCorrectionTime(entry.workday),
              originalStart: '',
              originalEnd: null,
            },
          ])
        }
        quiet
      />
      <AppearanceText style={styles.label}>Kommentar zur Änderung *</AppearanceText>
      <AppearanceInput
        accessibilityLabel="Kommentar zur Änderung"
        placeholder="Zum Beispiel: Ausstempeln vergessen"
        style={styles.input}
        value={reason}
        onChangeText={setReason}
        multiline
        maxLength={1000}
      />
      {error ? (
        <AppearanceText accessibilityRole="alert" style={styles.error}>
          {error}
        </AppearanceText>
      ) : null}
      <Action
        label="Korrekturantrag senden"
        run={() => void submit()}
        disabled={busy || !reason.trim()}
      />
    </View>
  );
}

function CollapsibleTimeSection({
  title,
  subtitle,
  initiallyExpanded = false,
  tone = 'neutral',
  children,
}: {
  title: string;
  subtitle?: string;
  initiallyExpanded?: boolean;
  tone?: 'neutral' | 'working' | 'ended';
  children: React.ReactNode;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const [expanded, setExpanded] = useState(initiallyExpanded);
  return (
    <View
      style={[
        styles.card,
        tone === 'working' && styles.workingCard,
        tone === 'ended' && styles.endedCard,
      ]}
    >
      <Pressable
        style={styles.sectionHeader}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={expanded ? 'Bereich zuklappen' : 'Bereich aufklappen'}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
      >
        <View style={styles.sectionTitle}>
          <AppearanceText style={styles.heading}>{title}</AppearanceText>
          {!!subtitle && <AppearanceText style={styles.text}>{subtitle}</AppearanceText>}
        </View>
        <View style={styles.sectionToggle}>
          <AppearanceText style={styles.sectionToggleText}>{expanded ? '−' : '+'}</AppearanceText>
        </View>
      </Pressable>
      {expanded && <View style={styles.sectionContent}>{children}</View>}
    </View>
  );
}

function bookingStatus(entry: TimeEntry) {
  return !entry.ended_at
    ? 'Läuft'
    : entry.approval_status === 'confirmed'
      ? 'Bestätigt'
      : 'Erfasst';
}

function PersonalReport({ token, history }: { token: string; history: TimeEntry[] }) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { language: interfaceLocale } = useInterfaceText();

  const [dates, setDates] = useState<{ from: string; to: string } | null>(null);
  const [report, setReport] = useState<TimeReport | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const url = '/time/report' + (dates ? '?' + new URLSearchParams(dates).toString() : '');
  useEffect(() => {
    let current = true;
    setReport(null);
    setError('');
    request<TimeReport>(url, token)
      .then((data) => {
        if (current) setReport(data);
      })
      .catch((e: Error) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [url, token, history, retry]);
  const month = (dates?.from ?? report?.from)?.slice(0, 7);
  return (
    <View style={styles.stack}>
      {month && (
        <AppearanceText style={styles.text}>
          {new Intl.DateTimeFormat(interfaceLocale, {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(new Date(month + '-01T00:00:00Z'))}
        </AppearanceText>
      )}
      <Action
        label="Vorheriger Monat"
        quiet
        disabled={!month}
        run={() => {
          if (month) setDates(timeReportMonth(month, -1));
        }}
      />
      <Action label="Aktueller Monat" quiet disabled={!dates} run={() => setDates(null)} />
      {error ? (
        <>
          <AppearanceText accessibilityRole="alert" style={styles.error}>
            {error}
          </AppearanceText>
          <Action label="Erneut laden" quiet run={() => setRetry((value) => value + 1)} />
        </>
      ) : !report ? (
        <AppearanceText accessibilityLiveRegion="polite" style={styles.text}>
          Auswertung wird geladen …
        </AppearanceText>
      ) : (
        <>
          <AppearanceText style={styles.text}>
            Arbeitszeit nach Pausen · {hours(report.workingMs)}
          </AppearanceText>
          {report.projects.map((project) => (
            <AppearanceText key={project.id} style={styles.text}>
              {project.name} · {hours(project.workingMs)}
            </AppearanceText>
          ))}
          {report.unassignedMs > 0 && (
            <AppearanceText style={styles.text}>
              Ohne Projekt · {hours(report.unassignedMs)}
            </AppearanceText>
          )}
          {report.bookings === 0 && (
            <AppearanceText style={styles.text}>
              Für diesen Monat sind noch keine abgeschlossenen Buchungen vorhanden.
            </AppearanceText>
          )}
          {report.open > 0 && (
            <AppearanceText style={styles.text}>
              Ihre laufende Arbeitszeit wird nach dem Beenden zur Summe hinzugefügt.
            </AppearanceText>
          )}
          {report.review > 0 && (
            <AppearanceText style={styles.text}>
              Bei einigen Buchungen müssen die Pausen noch geprüft werden. Die Summe kann sich
              dadurch ändern.
            </AppearanceText>
          )}
        </>
      )}
    </View>
  );
}

export default function TimeScreen({
  token,
  pending,
  preferredProject = '',
  locationAccount,
  notificationTarget,
  compact = false,
}: {
  token: string;
  pending: { current: Stamp | null };
  preferredProject?: string;
  locationAccount: string;
  notificationTarget?: NotificationTarget | undefined;
  compact?: boolean;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize, language: interfaceLocale } = useInterfaceText();

  const locationKey = 'reluvo.time.location.v1.' + locationAccount;
  const [locationChoice, setLocationChoice] = useState<'allow' | 'deny' | null>();
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  useEffect(() => {
    let current = true;
    setLocationChoice(undefined);
    setLocationMessage('');
    void SecureStore.getItemAsync(locationKey).then(
      (choice) => {
        if (current) setLocationChoice(choice === 'allow' || choice === 'deny' ? choice : null);
      },
      () => {
        if (current) setLocationChoice(null);
      },
    );
    return () => {
      current = false;
    };
  }, [locationKey]);

  async function chooseLocation(allow: boolean) {
    setLocationBusy(true);
    setLocationMessage('');
    if (!allow) setLocationChoice('deny');
    try {
      const permission = allow ? await Location.requestForegroundPermissionsAsync() : undefined;
      const decision = permission?.granted ? 'allow' : 'deny';
      await SecureStore.setItemAsync(locationKey, decision);
      setLocationChoice(decision);
      if (allow && !permission?.granted)
        setLocationMessage(
          'Standortzugriff ist am Gerät aus. Sie können weiterhin ohne Standort stempeln.',
        );
    } catch {
      setLocationMessage('Ihre Auswahl konnte auf diesem Gerät nicht gespeichert werden.');
    } finally {
      setLocationBusy(false);
    }
  }

  const [picker, setPicker] = useState(false);
  const [search, setSearch] = useState('');
  const [state, setState] = useState<State | null>(null);
  const [selected, setSelected] = useState(preferredProject);
  const [detail, setDetail] = useState<TimeDetail | null>(null);
  useEffect(() => {
    if (!notificationTarget || notificationTarget.backfill || notificationTarget.area !== 'time')
      return;
    let alive = true;
    request<TimeDetail>('/time/entries/' + notificationTarget.id, token)
      .then((data) => {
        if (alive) setDetail(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [notificationTarget?.id, token]);
  useEffect(() => {
    setDetail((current) => {
      if (!current) return current;
      const latest = state?.history.find((entry) => entry.id === current.entry.id);
      if (!latest?.approval_status || latest.approval_status === current.entry.approval_status)
        return current;
      return { ...current, entry: { ...current.entry, approval_status: latest.approval_status } };
    });
  }, [state?.history]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [endedFeedbackAt, setEndedFeedbackAt] = useState<number | null>(null);
  useEffect(() => {
    if (endedFeedbackAt === null) return;
    const timeout = setTimeout(
      () => setEndedFeedbackAt(null),
      Math.max(0, endedFeedbackAt + 5000 - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [endedFeedbackAt]);
  useEffect(() => {
    setEndedFeedbackAt(null);
  }, [token]);

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timeout);
  }, [notice]);

  const inFlight = useRef(false);
  const active = useRef(false);
  const sequence = useRef(0);

  async function refresh() {
    const revision = ++sequence.current;
    try {
      const next = await request<State>('/time', token);
      if (active.current && sequence.current === revision) {
        setState(next);
        setError('');
      }
    } catch (e) {
      if (active.current && sequence.current === revision) setError((e as Error).message);
    }
  }
  useEffect(() => {
    active.current = true;
    void refresh();
    const refreshTimer = setInterval(() => {
      if (AppState.currentState === 'active' && !inFlight.current) void refresh();
    }, 15000);
    const app = AppState.addEventListener('change', (status) => {
      if (status === 'active' && !inFlight.current) void refresh();
    });
    return () => {
      active.current = false;
      app.remove();
      clearInterval(refreshTimer);
    };
  }, [token]);

  async function stamp(command: Stamp, isRetry = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    pending.current = command;
    ++sequence.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const useLocation =
        !isRetry &&
        state?.settings.gps_enabled &&
        locationChoice === 'allow' &&
        !locationBusy &&
        (command.kind === 'start' || command.kind === 'end');
      const location = useLocation ? await locationPoint().catch(() => undefined) : undefined;
      const next = await request<State>('/time/actions', token, {
        ...command,
        ...(location ? { location, locationSharing: true } : {}),
      });
      if (pending.current === command) pending.current = null;
      if (active.current) {
        setState(next);
        if (command.kind === 'end' && !next.open) setEndedFeedbackAt(Date.now());
        if (command.kind === 'start') setEndedFeedbackAt(null);
        setNotice(
          useLocation && !location
            ? 'Zeit gebucht. Standort war nicht verfügbar.'
            : 'Buchung gespeichert.',
        );
      }
    } catch (e) {
      if (e instanceof MobileApiError && e.status < 500 && pending.current === command)
        pending.current = null;
      if (active.current) setError((e as Error).message);
    } finally {
      inFlight.current = false;
      if (active.current) setBusy(false);
    }
  }
  const send = (kind: string, fields: Omit<Stamp, 'requestId' | 'kind'> = {}) =>
    void stamp({ kind, requestId: randomUUID(), ...fields });
  async function inspect(id: string, correct = false) {
    if (inFlight.current) return;
    setBusy(true);
    setError('');
    try {
      const item = await request<TimeDetail>('/time/entries/' + id, token);
      if (active.current) {
        setDetail(item);
        setEditing(correct);
      }
    } catch (e) {
      if (active.current) setError((e as Error).message);
    } finally {
      if (active.current) setBusy(false);
    }
  }
  const current = state?.open;
  const liveProject = current?.segments.at(-1);
  const paused = current?.pauses.some((p) => p.state === 'open');
  const project = state?.projects.find((p) => p.id === selected);
  const confirmation = state?.confirmation;
  const locked = busy || !!pending.current;
  const [clockNow, setClockNow] = useState(Date.now);
  const startedAt = current?.entry.started_at;
  useEffect(() => {
    if (!startedAt) return;
    setClockNow(Date.now());
    const ticker = setInterval(() => setClockNow(Date.now()), 1000);
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') setClockNow(Date.now());
    });
    return () => {
      clearInterval(ticker);
      subscription.remove();
    };
  }, [startedAt]);
  const elapsedSeconds = startedAt
    ? Math.max(0, Math.floor((clockNow - Date.parse(startedAt)) / 1000))
    : 0;
  const elapsed = [
    Math.floor(elapsedSeconds / 3600),
    Math.floor(elapsedSeconds / 60) % 60,
    elapsedSeconds % 60,
  ]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');

  return (
    <View style={styles.stack}>
      {state?.settings.gps_enabled && locationChoice !== undefined && (
        <View style={styles.card}>
          <AppearanceText accessibilityRole="header" style={styles.heading}>
            Standort bei Zeitbuchungen
          </AppearanceText>
          <AppearanceText style={styles.text}>
            Ihre Firma bietet die Standorterfassung beim Ein- und Ausstempeln an. Sie können ohne
            Standort stempeln und Ihre Auswahl jederzeit hier ändern.
          </AppearanceText>
          {locationChoice !== 'deny' && (
            <AppearanceText style={styles.text}>
              Die Standortpunkte sind für Sie, die Firmenverwaltung und die Plattformverwaltung
              sichtbar. Sie werden nach sieben Tagen automatisch gelöscht.
            </AppearanceText>
          )}
          <AppearanceText style={styles.label}>
            {locationChoice === 'allow'
              ? 'Freigabe auf diesem Gerät aktiv'
              : 'Keine Standortfreigabe'}
          </AppearanceText>
          {locationChoice !== 'allow' && (
            <Action
              label="Standort freigeben"
              quiet
              disabled={locked || locationBusy}
              run={() => void chooseLocation(true)}
            />
          )}
          {locationChoice !== 'deny' && (
            <Action
              label={
                locationChoice === 'allow'
                  ? 'Standortfreigabe zurückziehen'
                  : 'Ohne Standort fortfahren'
              }
              quiet
              disabled={locked || locationBusy}
              run={() => void chooseLocation(false)}
            />
          )}
          {!!locationMessage && (
            <AppearanceText accessibilityLiveRegion="polite" style={styles.text}>
              {locationMessage}
            </AppearanceText>
          )}
        </View>
      )}
      {current && (
        <View style={styles.timerCard}>
          <View style={styles.timerTop}>
            <View style={styles.timerState}>
              <View style={[styles.timerDot, paused && styles.timerPausedDot]} />
              <AppearanceText style={styles.timerStatus}>
                {paused ? 'Pause läuft' : 'Arbeit läuft'}
              </AppearanceText>
            </View>
            <AppearanceText style={styles.timerStart}>
              Seit {showTime(current.entry.started_at, current.entry.timezone)}
            </AppearanceText>
          </View>
          <AppearanceText
            style={styles.timerValue}
            accessibilityLabel={'Zeit seit Arbeitsbeginn: ' + elapsed}
          >
            {elapsed}
          </AppearanceText>
          <AppearanceText style={styles.timerCaption}>
            Zeit seit Arbeitsbeginn · einschließlich Pausen
          </AppearanceText>
          {!!liveProject?.name && (
            <AppearanceText numberOfLines={2} style={styles.timerProject}>
              {liveProject.name}
            </AppearanceText>
          )}
        </View>
      )}

      {error ? (
        <AppearanceText accessibilityRole="alert" style={styles.error}>
          {error}
        </AppearanceText>
      ) : null}
      {notice ? (
        <AppearanceText accessibilityLiveRegion="polite" style={styles.text}>
          {notice}
        </AppearanceText>
      ) : null}
      {pending.current && !busy ? (
        <View style={styles.card}>
          <AppearanceText style={styles.heading}>Buchung noch nicht bestätigt</AppearanceText>
          <AppearanceText style={styles.text}>
            Die Bestätigung vom Server fehlt. Senden Sie die Buchung erneut, um den gespeicherten
            Stand zu prüfen.
          </AppearanceText>
          <Action
            label="Buchung erneut senden"
            run={() => {
              if (pending.current) void stamp(pending.current, true);
            }}
          />
        </View>
      ) : null}
      {!state ? (
        <Action label="Arbeitszeit laden" run={() => void refresh()} quiet />
      ) : (
        <>
          <CollapsibleTimeSection
            title={localize('Arbeitszeit')}
            tone={current ? 'working' : endedFeedbackAt !== null ? 'ended' : 'neutral'}
            subtitle={
              paused
                ? 'Pause läuft'
                : current
                  ? 'Arbeit läuft · ' + (liveProject?.name ?? 'Projekt')
                  : endedFeedbackAt !== null
                    ? 'Arbeitszeit gespeichert'
                    : 'Bereit für den Arbeitsbeginn'
            }
            initiallyExpanded
          >
            {current && (
              <AppearanceText style={styles.text}>
                {liveProject?.name ?? 'Projekt'} · Seit{' '}
                {showTime(current.entry.started_at, current.entry.timezone)}
              </AppearanceText>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={locked}
              style={styles.project}
              onPress={() => {
                setSearch('');
                setPicker(true);
              }}
            >
              <AppearanceText style={styles.label}>
                {project?.name ?? 'Projekt auswählen'}　⌄
              </AppearanceText>
              <AppearanceText style={styles.text}>
                {project
                  ? 'PRJ-' + project.project_number
                  : state.projects.length
                    ? 'Projekt für die Arbeitszeiterfassung wählen'
                    : 'Keine freigegebenen Projekte'}
              </AppearanceText>
            </Pressable>
            <Modal
              transparent
              animationType="slide"
              visible={picker && !locked}
              onRequestClose={() => setPicker(false)}
            >
              <View style={styles.backdrop}>
                <View style={styles.sheet} accessibilityViewIsModal>
                  <AppearanceText style={styles.label}>Projekt auswählen</AppearanceText>
                  <AppearanceInput
                    accessibilityLabel="Projekte suchen"
                    placeholder="Name oder Projektnummer"
                    value={search}
                    onChangeText={setSearch}
                    style={styles.search}
                  />
                  <FlatList
                    style={{ maxHeight: 420 }}
                    keyboardShouldPersistTaps="handled"
                    initialNumToRender={12}
                    data={state.projects.filter((item) =>
                      (item.name + ' PRJ-' + String(item.project_number).padStart(6, '0'))
                        .toLocaleLowerCase('de-DE')
                        .includes(search.trim().toLocaleLowerCase('de-DE')),
                    )}
                    keyExtractor={(item) => item.id}
                    ListEmptyComponent={
                      <AppearanceText style={styles.text}>
                        {state.projects.length
                          ? 'Kein passendes Projekt gefunden. Suchen Sie nach Name oder Projektnummer.'
                          : 'Für Sie ist aktuell kein Projekt freigegeben. Bitte wenden Sie sich an Ihren Firmenadmin.'}
                      </AppearanceText>
                    }
                    renderItem={({ item }) => (
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: project?.id === item.id }}
                        onPress={() => {
                          setSelected(item.id);
                          setPicker(false);
                        }}
                        style={[styles.project, project?.id === item.id && styles.projectSelected]}
                      >
                        <AppearanceText style={styles.label}>{item.name}</AppearanceText>
                        <AppearanceText style={styles.text}>
                          PRJ-{String(item.project_number).padStart(6, '0')}
                        </AppearanceText>
                      </Pressable>
                    )}
                  />
                  <Action label={localize('Schließen')} quiet run={() => setPicker(false)} />
                </View>
              </View>
            </Modal>
            {!current ? (
              <Action
                label="Arbeit starten"
                disabled={locked || !project}
                run={() => send('start', { projectId: selected })}
              />
            ) : (
              <>
                <Action
                  label="Zum ausgewählten Projekt wechseln"
                  quiet
                  disabled={locked || !project || paused || project.id === liveProject?.project_id}
                  run={() =>
                    send('project_switch', { entryId: current.entry.id, projectId: selected })
                  }
                />
                {current.entry.pause_mode === 'manual' ? (
                  <Action
                    label={paused ? 'Pause beenden' : 'Pause starten'}
                    quiet
                    disabled={locked}
                    run={() =>
                      send(paused ? 'pause_end' : 'pause_start', { entryId: current.entry.id })
                    }
                  />
                ) : (
                  <AppearanceText style={styles.text}>
                    Pausenabzug wird beim Arbeitsende automatisch berechnet.
                  </AppearanceText>
                )}
                {current.pauses.some(
                  (pause) => pause.state === 'confirmed' || pause.state === 'open',
                ) && (
                  <AppearanceText style={styles.label}>
                    Erfasste Pause ·{' '}
                    {hours(
                      current.pauses.reduce(
                        (sum, pause) =>
                          pause.state === 'confirmed' || pause.state === 'open'
                            ? sum +
                              Math.max(
                                0,
                                (pause.ended_at ? Date.parse(pause.ended_at) : clockNow) -
                                  Date.parse(pause.started_at),
                              )
                            : sum,
                        0,
                      ),
                    )}
                  </AppearanceText>
                )}
                <Action
                  label="Arbeit beenden"
                  disabled={locked}
                  run={() => send('end', { entryId: current.entry.id })}
                />
              </>
            )}
          </CollapsibleTimeSection>
          {confirmation && (
            <View style={styles.card}>
              <AppearanceText style={styles.heading}>
                Pausen der letzten Buchung prüfen
              </AppearanceText>
              <AppearanceText style={styles.text}>
                Für diese ältere Buchung steht die Pausenprüfung noch aus.
              </AppearanceText>
              <Action
                label="Arbeitszeit bearbeiten"
                quiet
                disabled={locked}
                run={() => void inspect(confirmation.entry.id, true)}
              />
            </View>
          )}
          {!compact && (
            <>
              <MobileBackfills token={token} state={state} />
              <CollapsibleTimeSection
                title="Meine Arbeitszeiten"
                subtitle="Monatsübersicht und Stunden je Projekt"
              >
                <PersonalReport token={token} history={state.history} />
              </CollapsibleTimeSection>
              <CollapsibleTimeSection
                title="Letzte Buchungen"
                subtitle="Zeiten, Status und Kommentare ansehen"
              >
                {!state.history.length && (
                  <AppearanceText style={styles.text}>
                    Sie haben noch keine Arbeitszeit erfasst.
                  </AppearanceText>
                )}
                {state.history.map((item) => (
                  <Pressable
                    key={item.id}
                    style={styles.bookingRow}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showTime(item.started_at, item.timezone, true) + ' · ' + bookingStatus(item)
                    }
                    disabled={locked}
                    onPress={() => void inspect(item.id)}
                  >
                    <View style={styles.sectionTitle}>
                      <AppearanceText style={styles.label}>
                        {new Intl.DateTimeFormat(interfaceLocale, {
                          day: '2-digit',
                          month: 'long',
                          year: 'numeric',
                          timeZone: item.timezone,
                        }).format(new Date(item.started_at))}
                      </AppearanceText>
                      <AppearanceText style={styles.text}>
                        {showTime(item.started_at, item.timezone)} –{' '}
                        {showTime(item.ended_at, item.timezone)}
                      </AppearanceText>
                      {item.ended_at && item.pause_ms !== undefined && (
                        <AppearanceText style={styles.text}>
                          Pause / Abzug · {hours(item.pause_ms)}
                        </AppearanceText>
                      )}
                    </View>
                    <AppearanceText style={styles.bookingStatus}>
                      {bookingStatus(item)}　›
                    </AppearanceText>
                  </Pressable>
                ))}
              </CollapsibleTimeSection>
            </>
          )}
        </>
      )}
      {detail && (
        <View style={styles.card}>
          <AppearanceText style={styles.heading}>
            {showTime(detail.entry.started_at, detail.entry.timezone, true)}–
            {showTime(detail.entry.ended_at, detail.entry.timezone)}
          </AppearanceText>
          <AppearanceText style={styles.label}>
            Status · {bookingStatus(detail.entry)}
          </AppearanceText>
          {detail.totals && (
            <AppearanceText style={styles.text}>
              <InterfaceLabel label={localize('Arbeitszeit')} /> {hours(detail.totals.workingMs)} ·
              Pause / Abzug {hours(detail.totals.actualBreakMs)}
            </AppearanceText>
          )}
          {!!detail.totals?.automaticBreakMs && (
            <AppearanceText style={styles.text}>
              Automatischer Pausenabzug · {hours(detail.totals.automaticBreakMs)}
            </AppearanceText>
          )}
          {detail.segments.map((segment) => (
            <AppearanceText style={styles.text} key={segment.id}>
              {segment.name ?? 'Projekt'} · {showTime(segment.started_at, detail.entry.timezone)}–
              {showTime(segment.ended_at, detail.entry.timezone)}
              {segment.workingMs === undefined ? '' : ' · ' + hours(segment.workingMs)}
            </AppearanceText>
          ))}
          {detail.locations.map((point) => (
            <AppearanceText key={point.kind} style={styles.text}>
              {point.kind === 'start' ? 'Start' : 'Ende'}: {point.latitude.toFixed(5)},{' '}
              {point.longitude.toFixed(5)} · ±{Math.round(point.accuracy_m)} m ·{' '}
              {showTime(point.captured_at, detail.entry.timezone, true)}
            </AppearanceText>
          ))}
          {detail.corrections.length > 0 && (
            <View style={styles.stack}>
              <AppearanceText style={styles.heading}>Kommentare zur Buchung</AppearanceText>
              {detail.corrections.slice(0, 1).map((item) => (
                <View key={item.id}>
                  <AppearanceText style={styles.label}>
                    {item.author_role === 'employee'
                      ? 'Mitarbeiter'
                      : item.author_role === 'platform_admin'
                        ? 'Superadmin'
                        : 'Firmenadmin'}{' '}
                    ·{' '}
                    {item.status === 'pending'
                      ? 'In Prüfung'
                      : item.status === 'applied'
                        ? 'Übernommen'
                        : 'Abgelehnt'}
                  </AppearanceText>
                  <AppearanceText style={styles.text}>{item.comment}</AppearanceText>
                  {!!item.decision_comment && item.decision_comment !== item.comment && (
                    <AppearanceText style={styles.text}>
                      Rückmeldung: {item.decision_comment}
                    </AppearanceText>
                  )}
                </View>
              ))}
            </View>
          )}
          {detail.entry.ended_at &&
            (editing ? (
              <Correction
                key={detail.entry.id + ':' + detail.entry.version}
                token={token}
                detail={detail}
                done={(next) => {
                  setDetail(next);
                  setEditing(false);
                  void refresh();
                }}
              />
            ) : (
              <Action label="Arbeitszeit bearbeiten" quiet run={() => setEditing(true)} />
            ))}
          <Action
            label="Buchungsdetails schließen"
            quiet
            run={() => {
              setEditing(false);
              setDetail(null);
            }}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#24163366' },
  sheet: {
    height: '70%',
    backgroundColor: '#fff',
    padding: 20,
    paddingBottom: 32,
    gap: 12,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  search: {
    minHeight: 46,
    backgroundColor: '#f4eefb',
    color: '#30203e',
    paddingHorizontal: 12,
    borderRadius: 12,
  },

  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  sectionTitle: { flex: 1, minWidth: 0, gap: 4 },
  sectionToggle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f3edf9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionToggleText: { color: '#542d86', fontSize: 22, fontWeight: '500' },
  sectionContent: { gap: 14, borderTopWidth: 1, borderTopColor: '#eee7f3', paddingTop: 16 },
  bookingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee7f3',
    minHeight: 64,
  },
  bookingStatus: { color: '#542d86', fontSize: 13, fontWeight: '600', maxWidth: '40%' },
  stack: { gap: 16 },
  card: { ...mobileCard, gap: 10 },
  timerCard: {
    backgroundColor: '#edf8f1',
    borderWidth: 1,
    borderColor: '#8fc6a3',
    borderRadius: 20,
    padding: 20,
    gap: 10,
  },
  timerTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  timerState: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  timerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#257348' },
  timerPausedDot: { backgroundColor: '#a26812' },
  timerStatus: { color: '#215639', fontSize: 14, fontWeight: '700' },
  timerStart: { color: '#42654f', fontSize: 13 },
  timerValue: {
    color: '#17472d',
    fontSize: 44,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 1,
  },
  timerCaption: { color: '#42654f', fontSize: 12, lineHeight: 18 },
  timerProject: { color: '#215639', fontSize: 15, fontWeight: '600' },
  workingCard: { backgroundColor: '#edf8f1', borderColor: '#8fc6a3' },
  endedCard: { backgroundColor: '#fff0f0', borderColor: '#e6a3a3' },
  heading: { fontSize: 19, fontWeight: '700', color: '#281a39' },
  text: { fontSize: 14, lineHeight: 21, color: '#51475e' },
  label: { fontSize: 14, fontWeight: '600', color: '#38224f' },
  error: { color: '#a12b43', fontSize: 14 },
  project: { borderWidth: 1, borderColor: '#e8e1ef', borderRadius: 9, padding: 10 },
  projectSelected: { backgroundColor: '#f3edf9', borderColor: '#6935a8' },
  input: {
    minHeight: 44,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d8cae5',
    color: '#281a39',
    padding: 9,
  },
});

const baseAppearanceStyles = styles;
