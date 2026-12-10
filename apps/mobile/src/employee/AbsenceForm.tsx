import { AppearanceText, AppearanceInput } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ActionButton } from './ActionButton';
import { AbsenceDateField, AbsenceClockField } from './AbsenceDateField';
import {
  absenceKinds,
  absenceDraftDuration,
  absenceDurationLabel,
  type AbsenceDuration,
  type AbsenceDraft,
  type AbsenceRecord,
  type DayPart,
} from '../../../../packages/api-client/absences';
export type AbsenceSend = <T = unknown>(path: string, body: unknown, method?: string) => Promise<T>;
const parts = { full: 'Ganzer Tag', am: 'Erste Hälfte', pm: 'Zweite Hälfte' } as const;
export function AbsenceForm({
  today,
  send,
  preview,
  busy,
  editing,
  onDone,
  initialKind,
}: {
  initialKind?: AbsenceDraft['kind'];
  today: string;
  send: AbsenceSend;
  preview: (input: unknown) => Promise<AbsenceDuration | null>;
  busy: boolean;
  editing: AbsenceRecord | null;
  onDone: (year?: string) => void;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize } = useInterfaceText();

  const [draft, setDraft] = useState<AbsenceDraft>({
    kind: editing?.kind ?? initialKind ?? 'leave',
    start_date: editing?.start_date ?? today,
    end_date: editing?.end_date ?? today,
    note: editing?.note ?? '',
    firstPart: editing?.firstPart ?? 'full',
    lastPart: editing?.lastPart ?? 'full',
    start_time: editing?.start_time?.slice(0, 5) ?? '',
    end_time: editing?.end_time?.slice(0, 5) ?? '',
  });
  const durationQuery = JSON.stringify({
    durationOnly: true,
    kind: draft.kind,
    start_date: draft.start_date,
    end_date: draft.end_date,
    firstPart: draft.firstPart,
    lastPart: draft.lastPart,
    selectedDays: draft.selectedDays,
  });
  const [durationResult, setDurationResult] = useState<{
    query: string;
    value: AbsenceDuration | null;
  }>();
  const estimate = absenceDraftDuration(draft, today);
  const duration =
    durationResult?.query === durationQuery ? (durationResult.value ?? estimate) : estimate;
  useEffect(() => {
    if (!estimate || draft.kind !== 'leave') return;
    let active = true;
    const timer = setTimeout(() => {
      void preview(JSON.parse(durationQuery))
        .then((value) => {
          if (active) setDurationResult({ query: durationQuery, value });
        })
        .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [durationQuery, preview]);
  const [reason, setReason] = useState('');
  const pending = useRef('');
  const [formError, setFormError] = useState('');
  const [halfDays, setHalfDays] = useState(
    (editing?.firstPart !== undefined && editing.firstPart !== 'full') ||
      (editing?.lastPart !== undefined && editing.lastPart !== 'full'),
  );
  function update(next: Partial<AbsenceDraft>) {
    if (Object.entries(next).every(([key, value]) => draft[key as keyof AbsenceDraft] === value))
      return;
    const changedKind = next.kind !== undefined && next.kind !== draft.kind;
    setDraft({
      ...draft,
      ...next,
      ...(changedKind
        ? {
            start_time: '',
            end_time: '',
            firstPart: 'full' as DayPart,
            lastPart: 'full' as DayPart,
          }
        : {}),
      ...(next.start_date && draft.end_date && next.start_date > draft.end_date
        ? { end_date: next.start_date }
        : {}),
      ...(changedKind && next.kind !== 'sick' && !draft.end_date
        ? { end_date: draft.start_date }
        : {}),
    });
    if (changedKind) setHalfDays(false);
    setFormError('');
    pending.current = '';
  }
  const body = {
    ...draft,
    ...(editing ? { editId: editing.id, version: editing.version, reason } : {}),
  };
  async function save() {
    if (!pending.current) pending.current = randomUUID();
    await send(
      '/absences' + (editing ? '/' + editing.id : ''),
      { ...body, requestId: pending.current },
      editing ? 'PATCH' : 'POST',
    );
    onDone(draft.start_date.slice(0, 4));
  }
  return (
    <View style={styles.card}>
      {!initialKind && (
        <View style={styles.row}>
          {Object.entries(absenceKinds).map(([key, value]) => (
            <ActionButton
              key={key}
              label={value}
              quiet={draft.kind !== key}
              disabled={busy || (!!editing && draft.kind !== key)}
              onPress={() => update({ kind: key as AbsenceDraft['kind'] })}
            />
          ))}
        </View>
      )}
      <AbsenceDateField
        label={localize('Von')}
        value={draft.start_date}
        onChange={(v) => update({ start_date: v })}
        disabled={busy}
      />
      <AbsenceDateField
        label={draft.kind === 'sick' ? 'Voraussichtlich bis' : 'Bis'}
        value={draft.end_date}
        onChange={(v) => update({ end_date: v })}
        disabled={busy}
      />
      {duration && (
        <AppearanceText accessibilityLiveRegion="polite" style={styles.text}>
          {absenceDurationLabel(duration, draft.kind)}
        </AppearanceText>
      )}
      {draft.kind === 'sick' && (
        <>
          <ActionButton
            label="Ende noch unbekannt"
            quiet
            disabled={busy}
            onPress={() => update({ end_date: '' })}
          />
          <AppearanceText style={styles.text}>
            Melden Sie eine Verlängerung über „Angaben ändern“. Bitte keine Diagnosen oder
            medizinischen Unterlagen eintragen.
          </AppearanceText>
        </>
      )}
      {draft.kind === 'other' && (
        <>
          <AbsenceClockField
            label="Beginn um"
            value={draft.start_time ?? ''}
            onChange={(v) => update({ start_time: v })}
            disabled={busy}
          />
          <AbsenceClockField
            label="Ende um"
            value={draft.end_time ?? ''}
            onChange={(v) => update({ end_time: v })}
            disabled={busy}
          />
          <AppearanceText style={styles.text}>
            Für eine ganztägige Abwesenheit bleiben die Uhrzeiten leer.
          </AppearanceText>
        </>
      )}
      {draft.kind === 'leave' && (
        <ActionButton
          label={halfDays ? 'Ganze Tage beantragen' : 'Halben Tag beantragen'}
          quiet
          disabled={busy}
          onPress={() => {
            if (halfDays) update({ firstPart: 'full', lastPart: 'full' });
            setHalfDays(!halfDays);
          }}
        />
      )}
      {draft.kind === 'leave' && halfDays && (
        <>
          <AppearanceText style={styles.label}>
            {draft.start_date === draft.end_date ? 'Urlaubstag' : 'Erster Tag'}
          </AppearanceText>
          <View style={styles.row}>
            {Object.entries(parts).map(([key, value]) => (
              <ActionButton
                key={key}
                label={value}
                quiet={draft.firstPart !== key}
                disabled={busy}
                onPress={() => update({ firstPart: key as DayPart })}
              />
            ))}
          </View>
          {draft.start_date !== draft.end_date && (
            <>
              <AppearanceText style={styles.label}>Letzter Tag</AppearanceText>
              <View style={styles.row}>
                {Object.entries(parts).map(([key, value]) => (
                  <ActionButton
                    key={key}
                    label={value}
                    quiet={draft.lastPart !== key}
                    disabled={busy}
                    onPress={() => update({ lastPart: key as DayPart })}
                  />
                ))}
              </View>
            </>
          )}
        </>
      )}
      <AppearanceText style={styles.label}>
        {draft.kind === 'other' ? 'Grund' : 'Nachricht'}
      </AppearanceText>
      <AppearanceInput
        style={styles.input}
        multiline
        maxLength={1000}
        textAlignVertical="top"
        accessibilityLabel={draft.kind === 'other' ? 'Grund' : 'Nachricht'}
        value={draft.note}
        editable={!busy}
        onChangeText={(v) => update({ note: v })}
      />
      {editing && (
        <>
          <AppearanceText style={styles.label}>Grund der Änderung</AppearanceText>
          <AppearanceInput
            style={styles.input}
            multiline
            maxLength={1000}
            textAlignVertical="top"
            accessibilityLabel={localize('Grund der Änderung')}
            value={reason}
            editable={!busy}
            onChangeText={(v) => {
              setReason(v);
              pending.current = '';
            }}
          />
        </>
      )}
      {draft.kind === 'leave' && (
        <AppearanceText style={styles.text}>
          Ihre Firma erhält den Antrag und entscheidet darüber.
        </AppearanceText>
      )}
      {formError ? (
        <AppearanceText style={styles.formError} accessibilityRole="alert">
          {formError}
        </AppearanceText>
      ) : null}
      <ActionButton
        label={
          busy
            ? 'Bitte warten …'
            : editing
              ? 'Änderung speichern'
              : draft.kind === 'sick'
                ? 'Krankmeldung senden'
                : 'Antrag senden'
        }
        disabled={busy}
        onPress={() => {
          setFormError('');
          void save().catch((e) => setFormError((e as Error).message));
        }}
      />
      <ActionButton
        label={editing ? 'Zurück zu den Details' : 'Abbrechen'}
        quiet
        disabled={busy}
        onPress={() => onDone()}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  formError: {
    backgroundColor: '#fff0f3',
    color: '#9f2440',
    padding: 12,
    borderRadius: 10,
    fontSize: 14,
    lineHeight: 21,
  },
  card: {
    gap: 14,
  },
  title: { fontSize: 18, fontWeight: '700', color: '#30203e' },
  label: { fontSize: 14, fontWeight: '700', color: '#38224f' },
  text: { fontSize: 14, lineHeight: 21, color: '#51475e' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  input: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: '#dacde5',
    borderRadius: 10,
    padding: 12,
    color: '#281a39',
    fontSize: 15,
  },
  dayPicker: { maxHeight: 220, flexGrow: 0 },
  summary: { padding: 12, borderRadius: 12, backgroundColor: '#f3edf9', gap: 8 },
});

const baseAppearanceStyles = styles;
