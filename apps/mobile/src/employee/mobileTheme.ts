import type { ViewStyle } from 'react-native';
import { colors } from '@reluvoai/design-tokens/native';

export const mobileColors = colors;
export const mobileCard = {
  backgroundColor: colors.surface,
  borderWidth: 1,
  borderColor: '#e8e1ef',
  padding: 18,
  borderRadius: 20,
} satisfies ViewStyle;
