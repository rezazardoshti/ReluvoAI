import { useState } from 'react';
import {
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useInterfaceText } from '../InterfaceLanguage';
import { ActionButton } from './ActionButton';
import { AppearanceText } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';

type Option = { value: number; label: string };

export function ChoiceField({
  label,
  title,
  context,
  value,
  initialValue,
  display,
  placeholder,
  options,
  onSelect,
  disabled = false,
}: {
  label: string;
  title: string;
  context?: string;
  value: number | undefined;
  initialValue: number;
  display?: string | undefined;
  placeholder: string;
  options: Option[];
  onSelect: (v: number) => void;
  disabled?: boolean;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize } = useInterfaceText();

  const [open, setOpen] = useState(false);
  const { height, fontScale } = useWindowDimensions();
  const rowHeight = Math.max(56, Math.ceil(20 * fontScale) * 2 + 16);
  const selectedIndex = options.findIndex((x) => x.value === (value ?? initialValue));
  return (
    <View style={styles.field}>
      <AppearanceText style={styles.fieldLabel}>{label}</AppearanceText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          title + ': ' + (display ?? options.find((x) => x.value === value)?.label ?? placeholder)
        }
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={({ pressed }) => [
          styles.select,
          disabled && styles.disabled,
          pressed && !disabled && styles.pressed,
        ]}
      >
        <AppearanceText style={[styles.value, value === undefined && styles.placeholder]}>
          {display ?? options.find((x) => x.value === value)?.label ?? placeholder}
        </AppearanceText>
        <AppearanceText style={styles.chevron} accessibilityElementsHidden>
          ▾
        </AppearanceText>
      </Pressable>
      {open && (
        <Modal transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <View style={styles.overlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel={localize('Auswahl schließen')}
              onPress={() => setOpen(false)}
            />
            <View style={[styles.panel, { maxHeight: height * 0.85 }]} accessibilityViewIsModal>
              <AppearanceText style={styles.title} accessibilityRole="header">
                {title}
              </AppearanceText>
              {context && <AppearanceText style={styles.context}>{context}</AppearanceText>}
              <FlatList
                style={{
                  height: Math.min(options.length * rowHeight, Math.max(180, height * 0.5)),
                  flexGrow: 0,
                }}
                data={options}
                keyExtractor={(x) => String(x.value)}
                initialScrollIndex={Math.max(0, selectedIndex - 2)}
                getItemLayout={(_, index) => ({
                  length: rowHeight,
                  offset: rowHeight * index,
                  index,
                })}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
                renderItem={({ item }) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: item.value === value }}
                    onPress={() => {
                      onSelect(item.value);
                      setOpen(false);
                    }}
                    style={[
                      styles.option,
                      { height: rowHeight },
                      item.value === value && styles.selected,
                    ]}
                  >
                    <AppearanceText
                      style={[styles.optionText, item.value === value && styles.selectedText]}
                    >
                      {item.label}
                    </AppearanceText>
                    {item.value === value && (
                      <AppearanceText style={styles.check} accessibilityElementsHidden>
                        ✓
                      </AppearanceText>
                    )}
                  </Pressable>
                )}
              />
              <ActionButton label={localize('Schließen')} quiet onPress={() => setOpen(false)} />
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  field: { flex: 1, minWidth: 0, gap: 5 },
  fieldLabel: { fontSize: 12, color: '#665974' },
  select: {
    minHeight: 48,
    paddingVertical: 11,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: '#dacde5',
    borderRadius: 10,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  value: { fontSize: 15, color: '#281a39', flex: 1, flexShrink: 1 },
  placeholder: { color: '#807589' },
  chevron: { fontSize: 14, color: '#542d86' },
  disabled: { opacity: 0.55 },
  pressed: { backgroundColor: '#f3edf9' },
  overlay: { flex: 1, backgroundColor: '#20172d80', justifyContent: 'center', padding: 20 },
  panel: { backgroundColor: '#fff', borderRadius: 18, padding: 16, gap: 12 },
  title: { fontSize: 19, fontWeight: '700', color: '#30203e' },
  context: { fontSize: 14, color: '#665974' },
  option: {
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee7f3',
  },
  optionText: { fontSize: 16, color: '#30203e', flex: 1 },
  selected: { backgroundColor: '#f3edf9', borderRadius: 9 },
  selectedText: { color: '#542d86', fontWeight: '700' },
  check: { fontSize: 18, color: '#542d86' },
});

const baseAppearanceStyles = styles;
