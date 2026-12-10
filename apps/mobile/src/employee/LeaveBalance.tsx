import { AppearanceText } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { StyleSheet, Text, View } from 'react-native';
import {
  leaveDaysLabel,
  leaveRemainingLabel,
  leaveBalanceAdjustments,
  type LeaveYearSummary,
} from '../../../../packages/api-client/absences';
export default function LeaveBalance({ summary }: { summary: LeaveYearSummary }) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  return (
    <View style={styles.panel}>
      <AppearanceText style={styles.title}>Mein Urlaub · {summary.year}</AppearanceText>
      <View style={styles.row}>
        {[
          ['Anspruch', summary.entitlement],
          ['Genehmigt', summary.approved],
          ['Resturlaub', summary.remaining],
        ].map(([label, value]) => (
          <View
            key={String(label)}
            style={[styles.metric, label === 'Resturlaub' && styles.remaining]}
          >
            <AppearanceText style={styles.label}>{label}</AppearanceText>
            <AppearanceText style={styles.value}>
              {label === 'Resturlaub'
                ? leaveRemainingLabel(summary)
                : leaveDaysLabel(value as number | null)}
            </AppearanceText>
          </View>
        ))}
      </View>
      {summary.pending !== null && summary.pending > 0 && (
        <AppearanceText style={styles.text}>
          Noch offen: {leaveDaysLabel(summary.pending)} · noch nicht abgezogen.
        </AppearanceText>
      )}
      {leaveBalanceAdjustments(summary).map((x) => (
        <AppearanceText key={x} style={styles.text}>
          {x}
        </AppearanceText>
      ))}
      {summary.notes.map((x) => (
        <AppearanceText key={x} style={styles.note}>
          {x}
        </AppearanceText>
      ))}
      {summary.ready && (
        <AppearanceText style={styles.small}>
          Ganzes Jahr · {summary.basis} · Feiertage berücksichtigt
        </AppearanceText>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  panel: { gap: 12 },
  title: { color: '#30203e', fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metric: {
    flex: 1,
    minWidth: 78,
    borderRadius: 12,
    backgroundColor: '#faf7fd',
    padding: 10,
    gap: 8,
  },
  remaining: { backgroundColor: '#f0e8fa' },
  label: { fontSize: 12, lineHeight: 18, color: '#665974' },
  value: { fontSize: 18, lineHeight: 26, fontWeight: '700', color: '#542d86' },
  text: { color: '#51475e', fontSize: 13, lineHeight: 20 },
  small: { color: '#665974', fontSize: 12, lineHeight: 18 },
  note: {
    padding: 10,
    borderRadius: 10,
    color: '#665974',
    backgroundColor: '#f6f0fc',
    fontSize: 13,
    lineHeight: 20,
  },
});

const baseAppearanceStyles = styles;
