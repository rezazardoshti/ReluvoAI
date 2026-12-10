import { forwardRef, type ComponentRef } from 'react';
import { Text, TextInput, type TextProps, type TextInputProps } from 'react-native';
import { useMobileAppearance } from './MobileAppearance';

export function AppearanceText({ style, ...props }: TextProps) {
  const { dark } = useMobileAppearance();
  return <Text {...props} style={[dark && { color: '#eeeaf2' }, style]} />;
}

export const AppearanceInput = forwardRef<ComponentRef<typeof TextInput>, TextInputProps>(
  function AppearanceInput({ style, ...props }, ref) {
    const { dark } = useMobileAppearance();
    return (
      <TextInput
        ref={ref}
        keyboardAppearance={dark ? 'dark' : 'light'}
        placeholderTextColor={dark ? '#a9a2b3' : '#746d7e'}
        {...props}
        style={[dark && { color: '#eeeaf2' }, style]}
      />
    );
  },
);
