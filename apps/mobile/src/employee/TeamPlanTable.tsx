import { AppearanceText, AppearanceInput } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { InterfaceLabel } from '../InterfaceLanguage';
import { useEffect, useState } from 'react';
import {
  AppState,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { showTime, timeField } from '../../../../packages/api-client/time';
import {
  dayLabel,
  shiftDays,
  weekDays,
  type TeamScheduleView,
} from '../../../../packages/api-client/work-schedule';
import { ActionButton } from './ActionButton';
import { MobileApiError, request } from './api';

type SelectedShift = TeamScheduleView['shifts'][number] & { name: string; own: boolean };

export function TeamPlanTable({
  token,
  week,
  onHidden,
}: {
  token: string;
  week: string;
  onHidden: () => void;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize } = useInterfaceText();

  const [data, setData] = useState<TeamScheduleView | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<SelectedShift | null>(null);
  function openShift(shift: SelectedShift) {
    Keyboard.dismiss();
    setSelected(shift);
  }
  useEffect(() => {
    let live = true,
      pending = false;
    setData(null);
    setSelected(null);
    setError('');
    async function load() {
      if (pending) return;
      pending = true;
      try {
        const result = await request<TeamScheduleView>(
          '/work-schedule/team?' + new URLSearchParams({ week }),
          token,
        );
        if (live) {
          setData(result);
          setError('');
        }
      } catch (e) {
        if (live) {
          setData(null);
          setSelected(null);
          setError((e as Error).message);
          if (e instanceof MobileApiError && e.status === 403) onHidden();
        }
      } finally {
        pending = false;
      }
    }
    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [token, week, retry, onHidden]);
  if (!data)
    return (
      <View style={styles.intro}>
        <AppearanceText style={styles.text} accessibilityLiveRegion="polite">
          {error || 'Teamplan wird geladen …'}
        </AppearanceText>
        {error && <ActionButton label="Erneut laden" onPress={() => setRetry((v) => v + 1)} />}
      </View>
    );
  const days = weekDays(data.week);
  const shifts = data.shifts.map((shift) => ({
    ...shift,
    days: shiftDays(shift, days, data.timezone),
  }));
  const people = data.people
    .filter((person) =>
      (person.first_name + ' ' + person.last_name)
        .toLocaleLowerCase('de-DE')
        .includes(search.trim().toLocaleLowerCase('de-DE')),
    )
    .sort(
      (a, b) =>
        Number(b.id === data.selfEmployeeId) - Number(a.id === data.selfEmployeeId) ||
        a.last_name.localeCompare(b.last_name, 'de') ||
        a.first_name.localeCompare(b.first_name, 'de') ||
        a.id.localeCompare(b.id),
    );
  const count = people.length,
    pages = Math.max(1, Math.ceil(count / 10)),
    current = Math.min(page, pages - 1);
  const rows = people.slice(current * 10, current * 10 + 10).map((person) => {
    const entries = shifts
      .filter((shift) => shift.employee_id === person.id)
      .sort((a, b) => a.start_at.localeCompare(b.start_at));
    const cells = days.map((day) => entries.filter((shift) => shift.days.includes(day)));
    return {
      person,
      cells,
      name: person.first_name + ' ' + person.last_name,
      own: person.id === data.selfEmployeeId,
      height: Math.max(128, ...cells.map((items) => items.length * 112 + 16)),
    };
  });
  return (
    <View style={styles.section}>
      <AppearanceText style={styles.title}>Teamplan</AppearanceText>
      <AppearanceText style={styles.text}>
        Veröffentlichte Einsätze deiner Firma. Deine Zeile ist hervorgehoben.
      </AppearanceText>
      <AppearanceInput
        style={styles.search}
        accessibilityLabel="Mitarbeiter im Teamplan suchen"
        placeholder={localize('Mitarbeiter suchen')}
        value={search}
        onChangeText={(value) => {
          setSearch(value);
          setPage(0);
        }}
      />
      {search.length > 0 && (
        <ActionButton
          label={localize('Zurücksetzen')}
          quiet
          onPress={() => {
            setSearch('');
            setPage(0);
          }}
        />
      )}
      <AppearanceText style={styles.hint}>
        Seitlich wischen für weitere Tage. Tippe auf einen Einsatz für Details.
      </AppearanceText>
      {!count ? (
        <AppearanceText style={styles.text}>
          Keine Mitarbeiter für diesen Suchbegriff gefunden.
        </AppearanceText>
      ) : (
        <View style={styles.table}>
          <View style={styles.names}>
            <View style={styles.nameHeader}>
              <AppearanceText style={styles.columnTitle}>
                <InterfaceLabel label={localize('Mitarbeiter')} />
              </AppearanceText>
            </View>
            {rows.map((row) => (
              <View
                key={row.person.id}
                style={[styles.nameCell, { height: row.height }, row.own && styles.own]}
              >
                <AppearanceText style={styles.name} numberOfLines={4} accessibilityLabel={row.name}>
                  {row.name}
                </AppearanceText>
                {row.own && <AppearanceText style={styles.self}>Du</AppearanceText>}
              </View>
            ))}
          </View>
          <ScrollView
            horizontal
            style={styles.days}
            showsHorizontalScrollIndicator
            accessibilityLabel="Wochentabelle, seitlich scrollbar"
          >
            <View>
              <View style={styles.row}>
                {days.map((day) => (
                  <View style={styles.dayHeader} key={day}>
                    <AppearanceText style={styles.columnTitle}>{dayLabel(day)}</AppearanceText>
                  </View>
                ))}
              </View>
              {rows.map((row) => (
                <View style={styles.row} key={row.person.id}>
                  {days.map((day, index) => (
                    <View
                      style={[styles.dayCell, { height: row.height }, row.own && styles.ownDay]}
                      key={day}
                    >
                      {row.cells[index]!.length ? (
                        row.cells[index]!.map((shift) => {
                          const continued = shift.carry_over || shift.days[0] !== day;
                          const overnight =
                            timeField(shift.start_at, data.timezone).slice(0, 10) !==
                            timeField(shift.end_at, data.timezone).slice(0, 10);
                          return (
                            <Pressable
                              key={shift.id}
                              accessibilityRole="button"
                              accessibilityLabel={
                                'Einsatz anzeigen, ' +
                                row.name +
                                ', ' +
                                dayLabel(day) +
                                ', ' +
                                (shift.project_name ?? shift.location_label ?? 'ohne Projekt')
                              }
                              onPress={() => openShift({ ...shift, name: row.name, own: row.own })}
                              style={({ pressed }) => [
                                styles.shift,
                                row.own && styles.ownShift,
                                pressed && styles.pressed,
                              ]}
                            >
                              <AppearanceText style={styles.time} numberOfLines={1}>
                                {showTime(shift.start_at, data.timezone)}–
                                {showTime(shift.end_at, data.timezone)}
                              </AppearanceText>
                              <AppearanceText style={styles.project} numberOfLines={2}>
                                {shift.project_name ?? shift.location_label ?? 'Ohne Projekt'}
                              </AppearanceText>
                              {continued ? (
                                <AppearanceText style={styles.continued}>
                                  Fortsetzung
                                </AppearanceText>
                              ) : overnight ? (
                                <AppearanceText style={styles.continued}>Über Nacht</AppearanceText>
                              ) : null}
                            </Pressable>
                          );
                        })
                      ) : (
                        <AppearanceText style={styles.empty}>—</AppearanceText>
                      )}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      )}
      {pages > 1 && (
        <View style={styles.paging}>
          <ActionButton
            label={localize('Zurück')}
            quiet
            disabled={current === 0}
            onPress={() => setPage(current - 1)}
          />
          <AppearanceText style={styles.muted}>
            {current * 10 + 1}–{Math.min(count, current * 10 + 10)} von {count}
          </AppearanceText>
          <ActionButton
            label={localize('Weiter')}
            quiet
            disabled={current === pages - 1}
            onPress={() => setPage(current + 1)}
          />
        </View>
      )}
      <AppearanceText style={styles.muted}>
        — Keine Schicht geplant · Persönliche Hinweise bleiben privat.
      </AppearanceText>
      <Modal
        visible={selected !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelected(null)}
      >
        <View style={styles.backdrop}>
          <View style={styles.modal} accessibilityViewIsModal>
            <ScrollView contentContainerStyle={styles.detail}>
              <AppearanceText accessibilityRole="header" style={styles.title}>
                Einsatzdetails
              </AppearanceText>
              {selected && (
                <>
                  <AppearanceText style={styles.name}>
                    {selected.name}
                    {selected.own ? ' · Du' : ''}
                  </AppearanceText>
                  <View style={styles.field}>
                    <AppearanceText style={styles.label}>Beginn</AppearanceText>
                    <AppearanceText style={styles.text}>
                      {showTime(selected.start_at, data.timezone, true)}
                    </AppearanceText>
                  </View>
                  <View style={styles.field}>
                    <AppearanceText style={styles.label}>
                      <InterfaceLabel label={localize('Ende')} />
                    </AppearanceText>
                    <AppearanceText style={styles.text}>
                      {showTime(selected.end_at, data.timezone, true)}
                    </AppearanceText>
                  </View>
                  <View style={styles.field}>
                    <AppearanceText style={styles.label}>
                      <InterfaceLabel label={localize('Projekt')} />
                    </AppearanceText>
                    <AppearanceText style={styles.text}>
                      {selected.project_name ?? 'Ohne Projekt'}
                    </AppearanceText>
                  </View>
                  {selected.location_label && (
                    <View style={styles.field}>
                      <AppearanceText style={styles.label}>Einsatzort</AppearanceText>
                      <AppearanceText style={styles.text}>{selected.location_label}</AppearanceText>
                    </View>
                  )}
                  <AppearanceText style={styles.muted}>
                    Alle Uhrzeiten in {data.timezone}.
                  </AppearanceText>
                </>
              )}
              <ActionButton label={localize('Schließen')} onPress={() => setSelected(null)} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  intro: {
    backgroundColor: '#f3edf9',
    borderColor: '#e3d7ee',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  title: { color: '#281a39', fontSize: 19, fontWeight: '700' },
  text: { color: '#51475e', fontSize: 14, lineHeight: 21 },
  muted: { color: '#73637e', fontSize: 12, lineHeight: 18 },
  hint: { color: '#665276', fontSize: 12, lineHeight: 18 },
  search: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#d8cae5',
    borderRadius: 10,
    padding: 12,
    backgroundColor: '#fff',
    color: '#281a39',
  },
  table: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: '#ded2e8',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#fff',
  },
  names: { width: 108, flexShrink: 0, borderRightWidth: 1, borderColor: '#ded2e8' },
  nameHeader: { minHeight: 48, padding: 8, justifyContent: 'center', backgroundColor: '#eee4f7' },
  columnTitle: { color: '#542d86', fontSize: 12, fontWeight: '700' },
  nameCell: {
    padding: 10,
    gap: 8,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#e4d9ed',
  },
  name: { color: '#38204f', fontWeight: '700', fontSize: 14 },
  self: { color: '#542d86', fontSize: 12, fontWeight: '600' },
  own: { backgroundColor: '#f1e7fa' },
  ownDay: { backgroundColor: '#fcf9ff' },
  days: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row' },
  dayHeader: {
    width: 150,
    minHeight: 48,
    justifyContent: 'center',
    padding: 10,
    backgroundColor: '#f4eef9',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: '#ded2e8',
  },
  dayCell: {
    width: 150,
    padding: 8,
    gap: 8,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#e4d9ed',
    backgroundColor: '#fff',
  },
  shift: {
    height: 104,
    borderRadius: 9,
    backgroundColor: '#f6f2fa',
    borderWidth: 1,
    borderColor: '#e4d9ed',
    padding: 8,
    gap: 3,
    justifyContent: 'center',
  },
  ownShift: { backgroundColor: '#eee4f7', borderColor: '#c9afe1' },
  pressed: { opacity: 0.75 },
  time: { color: '#492868', fontSize: 13, fontWeight: '700' },
  project: { color: '#5c4271', fontSize: 12, lineHeight: 15 },
  continued: { color: '#715984', fontSize: 10 },
  empty: { color: '#9b8aa7', textAlign: 'center', paddingTop: 20 },
  paging: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  backdrop: { flex: 1, backgroundColor: '#20142c88', padding: 20, justifyContent: 'center' },
  modal: { maxHeight: '85%', backgroundColor: '#fff', borderRadius: 18, overflow: 'hidden' },
  detail: { padding: 20, gap: 16 },
  field: { gap: 5 },
  label: { color: '#73637e', fontSize: 12, fontWeight: '600' },
});

const baseAppearanceStyles = styles;
