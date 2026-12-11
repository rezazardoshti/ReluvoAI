import { AppearanceText } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { mobileColors } from './mobileTheme';
import { InterfaceLabel } from '../InterfaceLanguage';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

export function ActionButton({
  label,
  onPress,
  disabled = false,
  quiet = false,
  selected,
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean | undefined;
  quiet?: boolean | undefined;
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'tab'}
      accessibilityState={{ disabled, ...(selected === undefined ? {} : { selected }) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        quiet && styles.quiet,
        selected && styles.selected,
        style,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <AppearanceText
        style={[
          styles.text,
          quiet && styles.quietText,
          selected && styles.selectedText,
          disabled && styles.disabledText,
        ]}
      >
        <InterfaceLabel label={label} />
      </AppearanceText>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 11,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: mobileColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: '#fff',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  quiet: { backgroundColor: mobileColors.brandSoft, borderColor: mobileColors.border },
  quietText: { color: '#542d86' },
  selected: { backgroundColor: '#482572', borderColor: '#482572' },
  selectedText: { color: '#ffffff' },
  pressed: { opacity: 0.84 },
  disabled: { backgroundColor: '#eeecf2', borderColor: 'transparent' },
  disabledText: { color: '#757080' },
});

const baseAppearanceStyles = styles;
