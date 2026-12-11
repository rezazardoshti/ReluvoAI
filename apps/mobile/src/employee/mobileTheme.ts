import type { ViewStyle } from 'react-native';
import { colors } from '@reluvoai/design-tokens/native';

export const mobileColors = colors;
export const mobileCard = {
  backgroundColor: colors.surface,
  borderWidth: 1,
  borderColor: colors.border,
  padding: 17,
  borderRadius: 17,
} satisfies ViewStyle;
