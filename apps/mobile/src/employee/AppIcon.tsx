import { useAppearanceStyles } from './MobileAppearance';
import { View, StyleSheet } from 'react-native';

export type AppIconName =
  | 'menu'
  | 'close'
  | 'today'
  | 'time'
  | 'schedule'
  | 'documents'
  | 'absences'
  | 'profile'
  | 'logout'
  | 'arrow';

export function AppIcon({ name, color = '#542d86' }: { name: AppIconName; color?: string }) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const line = { backgroundColor: color };
  const border = { borderColor: color };
  return (
    <View style={styles.canvas} accessible={false} importantForAccessibility="no-hide-descendants">
      {name === 'menu' && (
        <>
          {[5, 11, 17].map((top) => (
            <View key={top} style={[styles.horizontal, line, { top, left: 2, width: 20 }]} />
          ))}
        </>
      )}
      {name === 'close' && (
        <>
          <View style={[styles.horizontal, line, styles.closeForward]} />
          <View style={[styles.horizontal, line, styles.closeBack]} />
        </>
      )}
      {name === 'today' && (
        <>
          <View style={[styles.roof, border]} />
          <View style={[styles.house, border]} />
          <View style={[styles.door, border]} />
        </>
      )}
      {name === 'time' && (
        <>
          <View style={[styles.clock, border]} />
          <View style={[styles.hand, line]} />
          <View style={[styles.minute, line]} />
        </>
      )}
      {(name === 'schedule' || name === 'absences') && (
        <>
          <View style={[styles.calendar, border]} />
          <View style={[styles.horizontal, line, { top: 8, left: 3, width: 18 }]} />
          <View style={[styles.pin, line, { left: 7 }]} />
          <View style={[styles.pin, line, { left: 15 }]} />
          {name === 'schedule' ? (
            <>
              <View style={[styles.day, line, { left: 7 }]} />
              <View style={[styles.day, line, { left: 14 }]} />
            </>
          ) : (
            <View style={[styles.tick, border]} />
          )}
        </>
      )}
      {name === 'documents' && (
        <>
          <View style={[styles.envelope, border]} />
          <View style={[styles.flap, border]} />
        </>
      )}
      {name === 'profile' && (
        <>
          <View style={[styles.head, border]} />
          <View style={[styles.shoulders, border]} />
        </>
      )}
      {name === 'logout' && (
        <>
          <View style={[styles.exitDoor, border]} />
          <View style={[styles.horizontal, line, { top: 11, left: 10, width: 12 }]} />
          <View style={[styles.chevron, border, { left: 16 }]} />
        </>
      )}
      {name === 'arrow' && <View style={[styles.chevron, border, { left: 8 }]} />}
    </View>
  );
}
const styles = StyleSheet.create({
  canvas: { width: 24, height: 24 },
  horizontal: { position: 'absolute', height: 2, borderRadius: 1 },
  closeForward: { left: 2, top: 11, width: 20, transform: [{ rotate: '45deg' }] },
  closeBack: { left: 2, top: 11, width: 20, transform: [{ rotate: '-45deg' }] },
  roof: {
    position: 'absolute',
    width: 13,
    height: 13,
    left: 5.5,
    top: 3,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    transform: [{ rotate: '45deg' }],
  },
  house: {
    position: 'absolute',
    left: 5,
    top: 10,
    width: 14,
    height: 11,
    borderWidth: 2,
    borderTopWidth: 0,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  door: {
    position: 'absolute',
    left: 10,
    top: 14,
    width: 4,
    height: 7,
    borderWidth: 1.5,
    borderBottomWidth: 0,
  },
  clock: {
    position: 'absolute',
    left: 2,
    top: 2,
    width: 20,
    height: 20,
    borderWidth: 2,
    borderRadius: 10,
  },
  hand: { position: 'absolute', left: 11, top: 6, width: 2, height: 7, borderRadius: 1 },
  minute: {
    position: 'absolute',
    left: 11,
    top: 11,
    width: 6,
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: '25deg' }],
  },
  calendar: {
    position: 'absolute',
    left: 2,
    top: 4,
    width: 20,
    height: 18,
    borderWidth: 2,
    borderRadius: 4,
  },
  pin: { position: 'absolute', top: 1, width: 2, height: 6, borderRadius: 1 },
  day: { position: 'absolute', top: 13, width: 3, height: 3, borderRadius: 1 },
  tick: {
    position: 'absolute',
    left: 8,
    top: 12,
    width: 9,
    height: 5,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '-45deg' }],
  },
  envelope: {
    position: 'absolute',
    left: 2,
    top: 5,
    width: 20,
    height: 15,
    borderWidth: 2,
    borderRadius: 4,
  },
  flap: {
    position: 'absolute',
    left: 6,
    top: 4,
    width: 12,
    height: 9,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    transform: [{ rotate: '45deg' }],
  },
  head: {
    position: 'absolute',
    left: 8,
    top: 2,
    width: 8,
    height: 8,
    borderWidth: 2,
    borderRadius: 4,
  },
  shoulders: {
    position: 'absolute',
    left: 4,
    top: 13,
    width: 16,
    height: 9,
    borderWidth: 2,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  exitDoor: {
    position: 'absolute',
    left: 3,
    top: 3,
    width: 12,
    height: 18,
    borderWidth: 2,
    borderRightWidth: 0,
    borderRadius: 2,
  },
  chevron: {
    position: 'absolute',
    top: 8,
    width: 8,
    height: 8,
    borderTopWidth: 2,
    borderRightWidth: 2,
    transform: [{ rotate: '45deg' }],
  },
});

const baseAppearanceStyles = styles;
