import { AppearanceText } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { mobileCard } from './mobileTheme';
import { TeamPlanTable } from './TeamPlanTable';
import { ActionButton } from './ActionButton';
import { useCallback, useEffect, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { hours, showTime } from '../../../../packages/api-client/time';
import {
  dayLabel,
  moveDay,
  plannedNet,
  shiftDays,
  shiftTime,
  weekDays,
  weekTitle,
  type ScheduleView,
} from '../../../../packages/api-client/work-schedule';
import { MobileApiError, request } from './api';

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return <ActionButton label={label} onPress={onPress} />;
}
export default function WorkScheduleScreen({
  token,
  onStamp,
  initialWeek,
}: {
  token: string;
  initialWeek?: string | undefined;
  onStamp: (project: string) => void;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize } = useInterfaceText();

  const [mode, setMode] = useState<'own' | 'team'>('own');
  const [week, setWeek] = useState(initialWeek ?? '');
  useEffect(() => {
    if (initialWeek) setWeek(initialWeek);
  }, [initialWeek]);
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<ScheduleView | null>(null);
  const [error, setError] = useState('');
  const [archive, setArchive] = useState(false);
  const [weekRowHeight, setWeekRowHeight] = useState(48);
  const hideTeam = useCallback(() => {
    setMode('own');
    setRefresh((value) => value + 1);
  }, []);
  useEffect(() => {
    if (view?.teamPlanHidden) setMode('own');
  }, [view?.teamPlanHidden]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setRefresh((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    let current = true,
      pending = false;
    setView(null);
    setError('');
    async function load(initial = false) {
      if (pending) return;
      pending = true;
      try {
        const result = await request<ScheduleView>(
          '/work-schedule' + (week ? '?week=' + encodeURIComponent(week) : ''),
          token,
        );
        if (current) {
          setView(result);
          setError('');
        }
      } catch (e) {
        if (current && (initial || (e instanceof MobileApiError && e.status === 401))) {
          setView(null);
          setError((e as Error).message);
        }
      } finally {
        pending = false;
      }
    }
    void load(true);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, 15000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [token, week, refresh]);
  if (!view)
    return (
      <View style={styles.card}>
        <AppearanceText style={error ? styles.error : styles.text}>
          {error || 'Arbeitsplan wird geladen …'}
        </AppearanceText>
        {error ? (
          <Action label="Erneut laden" onPress={() => setRefresh((value) => value + 1)} />
        ) : null}
      </View>
    );
  const publishedWeeks = view.weeks
    .filter((item) => item.state === 'published')
    .slice()
    .sort((a, b) => b.week_start.localeCompare(a.week_start));
  const visibleWeekCount = Math.min(3, publishedWeeks.length);
  const weekListHeight = visibleWeekCount * weekRowHeight + Math.max(0, visibleWeekCount - 1) * 7;
  const days = weekDays(view.week);
  const shifts = view.shifts.map((shift) => ({
    shift,
    days: shiftDays(shift, days, view.timezone),
  }));
  const total = shifts.reduce((sum, item) => sum + plannedNet(item.shift, view.bounds), 0);
  return (
    <View style={styles.stack}>
      <View style={styles.tabs} accessibilityRole="tablist">
        <View style={styles.tab}>
          <ActionButton
            label="Mein Plan"
            selected={mode === 'own'}
            quiet={mode !== 'own'}
            onPress={() => setMode('own')}
          />
        </View>
        {view.teamPlanHidden === false && (
          <View style={styles.tab}>
            <ActionButton
              label="Teamplan"
              selected={mode === 'team'}
              quiet={mode !== 'team'}
              onPress={() => setMode('team')}
            />
          </View>
        )}
      </View>
      <View style={styles.card}>
        <AppearanceText style={styles.title}>{weekTitle(view.week)}</AppearanceText>
        <AppearanceText style={styles.text}>
          {dayLabel(days[0]!)} bis {dayLabel(days[6]!)}
        </AppearanceText>
        {view.version ? (
          <AppearanceText style={styles.text}>
            Veröffentlicht · Version {view.version.revision} · {hours(total)} Sollzeit
          </AppearanceText>
        ) : (
          <AppearanceText style={styles.text}>
            Für diese KW liegt noch kein veröffentlichter Plan vor.
          </AppearanceText>
        )}
        <View style={styles.actions}>
          <Action label="‹ Vorherige KW" onPress={() => setWeek(moveDay(view.week, -7))} />
          <Action label="Aktuelle KW" onPress={() => setWeek(view.currentWeek)} />
          <Action label="Nächste KW ›" onPress={() => setWeek(moveDay(view.week, 7))} />
        </View>
        <Action
          label={archive ? 'Wochenübersicht schließen' : 'Veröffentlichte Wochen'}
          onPress={() => setArchive(!archive)}
        />
        {archive && (
          <View style={styles.weekArchive}>
            {publishedWeeks.length ? (
              <>
                <ScrollView
                  style={[styles.weekList, { maxHeight: weekListHeight }]}
                  contentContainerStyle={styles.weekListContent}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={publishedWeeks.length > 3}
                  keyboardShouldPersistTaps="handled"
                  accessibilityLabel={localize('Veröffentlichte Wochen')}
                >
                  {publishedWeeks.map((item, index) => (
                    <View
                      key={item.week_start}
                      onLayout={
                        index === 0
                          ? (event) => setWeekRowHeight(event.nativeEvent.layout.height)
                          : undefined
                      }
                    >
                      <Action
                        label={weekTitle(item.week_start)}
                        onPress={() => setWeek(item.week_start)}
                      />
                    </View>
                  ))}
                </ScrollView>
                {publishedWeeks.length > 3 && (
                  <AppearanceText style={styles.weekListHint}>
                    Weitere Wochen durch Wischen in der Liste anzeigen.
                  </AppearanceText>
                )}
              </>
            ) : (
              <AppearanceText style={styles.text}>
                Für dieses Jahr sind noch keine Wochen veröffentlicht.
              </AppearanceText>
            )}
          </View>
        )}
        <Action
          label={localize('Aktualisieren')}
          onPress={() => setRefresh((value) => value + 1)}
        />
      </View>
      {mode === 'team' && view.teamPlanHidden === false && (
        <TeamPlanTable key={view.week} token={token} week={view.week} onHidden={hideTeam} />
      )}
      {mode === 'own' &&
        (view.version || shifts.length > 0) &&
        days.map((day) => {
          const items = shifts.filter((item) => item.days.includes(day));
          return (
            <View style={styles.card} key={day}>
              <AppearanceText style={styles.heading}>{dayLabel(day, 'long')}</AppearanceText>
              {!items.length && (
                <AppearanceText style={styles.text}>Keine Schicht geplant.</AppearanceText>
              )}
              {items.map(({ shift, days: appearances }) => (
                <View style={styles.shift} key={shift.id}>
                  <AppearanceText style={styles.label}>
                    {shift.carry_over || appearances[0] !== day ? 'Fortsetzung · ' : ''}
                    {shiftTime(shift, view.timezone)}
                  </AppearanceText>
                  {shift.project_name && (
                    <AppearanceText style={styles.text}>
                      Projekt · {shift.project_name}
                    </AppearanceText>
                  )}
                  {shift.location_label && (
                    <AppearanceText style={styles.text}>
                      Einsatzort · {shift.location_label}
                    </AppearanceText>
                  )}
                  {shift.planned_breaks.map((pause) => (
                    <AppearanceText style={styles.text} key={pause.start}>
                      Geplante Pause · {showTime(pause.start, view.timezone)}–
                      {showTime(pause.end, view.timezone)}
                    </AppearanceText>
                  ))}
                  {shift.note && <AppearanceText style={styles.text}>{shift.note}</AppearanceText>}
                  {shift.can_stamp && shift.project_id && (
                    <Action label="Zur Zeiterfassung" onPress={() => onStamp(shift.project_id!)} />
                  )}
                </View>
              ))}
            </View>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: { flex: 1 },
  card: { ...mobileCard, gap: 8 },
  title: { fontSize: 23, fontWeight: '700', color: '#281a39' },
  heading: { fontSize: 16, fontWeight: '700', color: '#281a39' },
  label: { fontSize: 15, fontWeight: '700', color: '#44256a' },
  text: { fontSize: 14, lineHeight: 22, color: '#65576f' },
  error: { color: '#a12b43' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  weekArchive: { gap: 7 },
  weekList: { flexGrow: 0 },
  weekListContent: { gap: 7, paddingRight: 8 },
  weekListHint: { color: '#665974', fontSize: 13, lineHeight: 18 },
  shift: { borderRadius: 9, padding: 10, gap: 5, backgroundColor: '#f8f2fc' },
});

const baseAppearanceStyles = styles;
