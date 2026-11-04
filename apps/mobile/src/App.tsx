import { useEffect, useState } from 'react';
import {
  BackHandler,
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@reluvoai/design-tokens/native';
import logo from '../../../assets/branding/ReluvoAI.jpeg';

const tabs = [
  { id: 'today', label: 'Heute' },
  { id: 'time', label: 'Zeiten' },
  { id: 'profile', label: 'Profil' },
] as const;
type Tab = (typeof tabs)[number]['id'];

function PreviewNote() {
  return (
    <View style={styles.note}>
      <Text style={styles.noteTitle}>Dein Arbeitsraum entsteht.</Text>
      <Text style={styles.noteText}>
        Diese Vorschau lädt und speichert noch keine persönlichen Daten. Anmeldung und
        Fachfunktionen folgen schrittweise.
      </Text>
    </View>
  );
}

function MobileShell() {
  const [tab, setTab] = useState<Tab>('today');
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'today') return false;
      setTab('today');
      return true;
    });
    return () => subscription.remove();
  }, [tab]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.app}>
        <View style={styles.header}>
          <View style={styles.logoPanel}>
            <Image
              source={logo}
              style={styles.logo}
              accessibilityLabel="ReluvoAI"
              resizeMode="contain"
            />
          </View>
          <View style={styles.previewBadge}>
            <Text style={styles.previewText}>Mobile-Vorschau</Text>
          </View>
        </View>
        <ScrollView
          key={tab}
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.eyebrow}>DEIN PERSÖNLICHER ARBEITSRAUM</Text>
          <Text style={styles.title} accessibilityRole="header">
            {tab === 'today'
              ? 'Dein Arbeitstag.\nEinfach im Blick.'
              : tab === 'time'
                ? 'Meine Zeiten'
                : 'Mein Profil'}
          </Text>
          <Text style={styles.subtitle}>
            {tab === 'today'
              ? 'Ein guter Start für alles, was heute ansteht.'
              : tab === 'time'
                ? 'Deine Arbeitszeiten an einem Ort.'
                : 'Deine Angaben und dein Zugang.'}
          </Text>

          {tab === 'today' ? (
            <>
              <View style={styles.hero}>
                <Text style={styles.heroEyebrow}>GEMEINSAM EINFACHER ARBEITEN</Text>
                <Text style={styles.heroTitle}>Mehr Raum für deinen Tag.</Text>
                <Text style={styles.heroText}>
                  Zeiten erfassen und Wichtiges im Blick behalten. Dein Team begleitet dich – im
                  passenden Arbeitsraum.
                </Text>
              </View>
              <View style={styles.card}>
                <View style={styles.cardHeading}>
                  <Text style={styles.cardTitle} accessibilityRole="header">
                    Deine Zeiterfassung
                  </Text>
                  <View style={styles.softBadge}>
                    <Text style={styles.softBadgeText}>Pflichtmodul</Text>
                  </View>
                </View>
                <Text style={styles.cardText}>
                  Nach der Aktivierung startest und beendest du hier deine Arbeitszeit. Aktuell ist
                  noch kein Konto verbunden.
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                  onPress={() => setTab('time')}
                >
                  <Text style={styles.outlineButtonText}>Zu meinen Zeiten</Text>
                </Pressable>
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle} accessibilityRole="header">
                  So geht es später los
                </Text>
                {[
                  ['1', 'Zugang aktivieren', 'Deine Firma stellt dir den Zugang bereit.'],
                  ['2', 'Persönlich anmelden', 'Du verwendest dein eigenes Konto.'],
                  ['3', 'Arbeitszeit erfassen', 'Start, Pause und Ende gehören zusammen.'],
                ].map(([number, title, description]) => (
                  <View key={number} style={styles.step}>
                    <View style={styles.stepNumber}>
                      <Text style={styles.stepNumberText}>{number}</Text>
                    </View>
                    <View style={styles.stepContent}>
                      <Text style={styles.stepTitle}>{title}</Text>
                      <Text style={styles.stepText}>{description}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : tab === 'time' ? (
            <View style={[styles.card, styles.emptyCard]}>
              <View style={styles.emptyMark}>
                <Text style={styles.emptyMarkText}>ZEIT</Text>
              </View>
              <Text style={styles.emptyTitle} accessibilityRole="header">
                Noch keine Arbeitszeit verbunden
              </Text>
              <Text style={styles.emptyText}>
                Hier erscheinen später deine Buchungen. In dieser Vorschau läuft kein Timer und es
                werden keine Arbeitszeiten gespeichert.
              </Text>
              <Pressable
                style={styles.disabledButton}
                disabled
                accessibilityRole="button"
                accessibilityState={{ disabled: true }}
              >
                <Text style={styles.disabledButtonText}>Zeit starten</Text>
              </Pressable>
              <Text style={styles.unavailable}>Nach Anmeldung und Anbindung verfügbar.</Text>
            </View>
          ) : (
            <View style={[styles.card, styles.emptyCard]}>
              <View style={styles.emptyMark}>
                <Text style={styles.emptyMarkText}>PROFIL</Text>
              </View>
              <Text style={styles.emptyTitle} accessibilityRole="header">
                Dein Konto kommt hier an.
              </Text>
              <Text style={styles.emptyText}>
                Nach der Anmeldung siehst du hier dein persönliches Profil und deine
                Firmenzuordnung. Es ist noch kein Konto verbunden.
              </Text>
              <Pressable
                style={styles.disabledButton}
                disabled
                accessibilityRole="button"
                accessibilityState={{ disabled: true }}
              >
                <Text style={styles.disabledButtonText}>Profil öffnen</Text>
              </Pressable>
              <Text style={styles.unavailable}>Die Anmeldung folgt in einem eigenen Schritt.</Text>
            </View>
          )}
          <PreviewNote />
          <Text style={styles.footer}>ReluvoAI · Gemeinsam einfacher arbeiten.</Text>
        </ScrollView>
        <View
          style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 10) }]}
          accessibilityLabel="Hauptnavigation"
        >
          {tabs.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === item.id }}
              style={({ pressed }) => [
                styles.tab,
                tab === item.id && styles.activeTab,
                pressed && styles.pressed,
              ]}
              onPress={() => setTab(item.id)}
            >
              <View style={[styles.tabIndicator, tab === item.id && styles.activeIndicator]} />
              <Text style={[styles.tabText, tab === item.id && styles.activeTabText]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}

export function App() {
  return (
    <SafeAreaProvider>
      <MobileShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.surface },
  app: {
    flex: 1,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    backgroundColor: colors.canvas,
  },
  header: {
    backgroundColor: colors.surface,
    paddingHorizontal: 24,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  logoPanel: {
    width: 112,
    height: 70,
    borderRadius: 12,
    backgroundColor: colors.brand,
    overflow: 'hidden',
  },
  logo: { width: '100%', height: '100%' },
  previewBadge: {
    backgroundColor: colors.notice,
    borderRadius: 20,
    paddingHorizontal: 11,
    paddingVertical: 8,
    flexShrink: 1,
  },
  previewText: { color: colors.noticeText, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  scroll: { flex: 1 },
  content: { padding: 24, paddingBottom: 28, gap: 20 },
  eyebrow: {
    color: colors.brand,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.3,
    marginTop: 8,
  },
  title: {
    fontSize: 32,
    lineHeight: 39,
    fontWeight: '700',
    letterSpacing: -0.8,
    color: colors.text,
    marginTop: -8,
  },
  subtitle: { fontSize: 15, lineHeight: 23, color: colors.muted, marginTop: -10 },
  hero: { borderRadius: 18, backgroundColor: colors.brand, padding: 24, gap: 12 },
  heroEyebrow: { fontSize: 9, letterSpacing: 1.2, fontWeight: '600', color: '#e4d9f1' },
  heroTitle: {
    color: colors.surface,
    fontSize: 23,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  heroText: { color: '#e4d9f1', fontSize: 14, lineHeight: 23 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: 22,
    gap: 16,
  },
  cardHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitle: { fontSize: 17, lineHeight: 25, color: colors.text, fontWeight: '600' },
  cardText: { color: colors.muted, fontSize: 14, lineHeight: 23 },
  softBadge: {
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  softBadgeText: { color: colors.brand, fontSize: 10, fontWeight: '600' },
  outlineButton: {
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.brand,
    borderRadius: 10,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineButtonText: { color: colors.brand, fontWeight: '600', fontSize: 14 },
  pressed: { opacity: 0.65 },
  step: { flexDirection: 'row', gap: 13, alignItems: 'flex-start' },
  stepNumber: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
  },
  stepNumberText: { fontSize: 12, color: colors.muted },
  stepContent: { flex: 1, gap: 3 },
  stepTitle: { fontSize: 14, fontWeight: '600', color: colors.text, lineHeight: 22 },
  stepText: { fontSize: 13, lineHeight: 21, color: colors.muted },
  note: { padding: 20, borderWidth: 1, borderColor: colors.border, borderRadius: 14, gap: 8 },
  noteTitle: { fontSize: 13, fontWeight: '600', color: colors.brand },
  noteText: { fontSize: 12, lineHeight: 20, color: colors.muted },
  footer: { fontSize: 11, lineHeight: 18, color: colors.muted, textAlign: 'center' },
  tabBar: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingTop: 10,
    paddingHorizontal: 20,
    flexDirection: 'row',
    gap: 8,
  },
  tab: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
  },
  activeTab: { backgroundColor: colors.brandSoft },
  tabIndicator: { width: 16, height: 3, borderRadius: 2, backgroundColor: colors.border },
  activeIndicator: { backgroundColor: colors.brand },
  tabText: { fontSize: 13, color: colors.muted, fontWeight: '500' },
  activeTabText: { color: colors.brand, fontWeight: '700' },
  emptyCard: { paddingVertical: 32, alignItems: 'center', gap: 18 },
  emptyMark: {
    width: 68,
    height: 68,
    borderRadius: 20,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMarkText: { color: colors.brand, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  emptyTitle: {
    fontSize: 21,
    lineHeight: 29,
    color: colors.text,
    fontWeight: '600',
    textAlign: 'center',
  },
  emptyText: { fontSize: 14, lineHeight: 23, color: colors.muted, textAlign: 'center' },
  disabledButton: {
    alignSelf: 'stretch',
    minHeight: 48,
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#eeecf2',
  },
  disabledButtonText: { color: '#757080', fontSize: 14, fontWeight: '600' },
  unavailable: { fontSize: 12, lineHeight: 19, textAlign: 'center', color: colors.muted },
});
