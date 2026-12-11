import { AppearanceText } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { StyleSheet, View } from 'react-native';
import { ActionButton } from './ActionButton';
import { ChoiceField } from './ChoiceField';
const months = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];
function years(selected: number) {
  const current = new Date().getFullYear(),
    last = Math.min(9998, Math.max(current + 10, selected + 5));
  return Array.from({ length: last - 1899 }, (_, i) => ({
    value: 1900 + i,
    label: String(1900 + i),
  }));
}
export function AbsenceDateField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { language: interfaceLocale, localize } = useInterfaceText();

  const now = new Date(),
    raw = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const valid =
    !!raw &&
    Number(raw[2]) >= 1 &&
    Number(raw[2]) <= 12 &&
    Number(raw[3]) >= 1 &&
    Number(raw[3]) <= new Date(Number(raw[1]), Number(raw[2]), 0).getDate();
  const year = valid ? Number(raw![1]) : now.getFullYear(),
    month = valid ? Number(raw![2]) : now.getMonth() + 1,
    day = valid ? Number(raw![3]) : now.getDate();
  function select(next: { year?: number; month?: number; day?: number }) {
    const y = next.year ?? year,
      m = next.month ?? month,
      d = Math.min(next.day ?? day, new Date(y, m, 0).getDate());
    const iso =
      String(y).padStart(4, '0') +
      '-' +
      String(m).padStart(2, '0') +
      '-' +
      String(d).padStart(2, '0');
    if (iso !== value) onChange(iso);
  }
  const dates = Array.from({ length: new Date(year, month, 0).getDate() }, (_, i) => ({
    value: i + 1,
    label:
      String(i + 1).padStart(2, '0') +
      ' · ' +
      new Date(year, month - 1, i + 1).toLocaleDateString(interfaceLocale, { weekday: 'short' }),
  }));
  return (
    <View style={styles.stack}>
      <AppearanceText style={styles.label}>{label}</AppearanceText>
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ChoiceField
            label="Tag"
            title={'Tag wählen · ' + label}
            context={months[month - 1] + ' ' + year}
            value={valid ? day : undefined}
            initialValue={day}
            display={valid ? String(day).padStart(2, '0') : undefined}
            placeholder="TT"
            options={dates}
            disabled={disabled}
            onSelect={(day) => select({ day })}
          />
        </View>
        <View style={{ flex: 2, minWidth: 0 }}>
          <ChoiceField
            label={localize('Monat')}
            title={'Monat wählen · ' + label}
            context={String(year)}
            value={valid ? month : undefined}
            initialValue={month}
            placeholder={localize('Monat')}
            options={months.map((label, i) => ({ value: i + 1, label }))}
            disabled={disabled}
            onSelect={(month) => select({ month })}
          />
        </View>
        <View style={{ flex: 1.3, minWidth: 0 }}>
          <ChoiceField
            label={localize('Jahr')}
            title={'Jahr wählen · ' + label}
            value={valid ? year : undefined}
            initialValue={year}
            placeholder="JJJJ"
            options={years(year)}
            disabled={disabled}
            onSelect={(year) => select({ year })}
          />
        </View>
      </View>
    </View>
  );
}
export function AbsenceMonthField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const { localize } = useInterfaceText();

  return (
    <ChoiceField
      label={label}
      title="Monat wählen"
      value={value}
      initialValue={value}
      placeholder={localize('Monat')}
      options={[
        { value: 0, label: 'Alle Monate' },
        ...months.map((label, index) => ({ value: index + 1, label })),
      ]}
      disabled={disabled}
      onSelect={onChange}
    />
  );
}
export function AbsenceYearField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const { localize } = useInterfaceText();

  const y = Number(value) || new Date().getFullYear();
  return (
    <ChoiceField
      label={label}
      title="Jahr wählen"
      value={/^\d{4}$/.test(value) ? y : undefined}
      initialValue={y}
      placeholder={localize('Jahr')}
      options={years(y)}
      onSelect={(v) => onChange(String(v))}
      disabled={disabled}
    />
  );
}
export function AbsenceClockField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const parts = value.split(':'),
    hour = Number(parts[0] || 0),
    minute = Number(parts[1] || 0),
    valid = !!value;
  function select(h: number, m: number) {
    const next = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    if (next !== value) onChange(next);
  }
  return (
    <View style={styles.stack}>
      <AppearanceText style={styles.label}>{label}</AppearanceText>
      <View style={styles.row}>
        <ChoiceField
          label="Stunde"
          title={'Stunde wählen · ' + label}
          value={valid ? hour : undefined}
          initialValue={hour}
          placeholder="HH"
          options={Array.from({ length: 24 }, (_, i) => ({
            value: i,
            label: String(i).padStart(2, '0'),
          }))}
          disabled={disabled}
          onSelect={(h) => select(h, minute)}
        />
        <ChoiceField
          label="Minute"
          title={'Minute wählen · ' + label}
          value={valid ? minute : undefined}
          initialValue={minute}
          placeholder="MM"
          options={Array.from({ length: 60 }, (_, i) => ({
            value: i,
            label: String(i).padStart(2, '0'),
          }))}
          disabled={disabled}
          onSelect={(m) => select(hour, m)}
        />
      </View>
      {value && (
        <ActionButton
          label="Uhrzeit entfernen"
          quiet
          disabled={disabled}
          onPress={() => onChange('')}
        />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  stack: { gap: 7 },
  row: { flexDirection: 'row', gap: 7, alignItems: 'flex-start' },
  label: { fontSize: 14, fontWeight: '700', color: '#38224f' },
});

const baseAppearanceStyles = styles;
