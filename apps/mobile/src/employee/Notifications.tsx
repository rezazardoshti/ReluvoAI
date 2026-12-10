import { AppearanceText } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { ActionButton } from './ActionButton';
import { mobileCard } from './mobileTheme';
import { request } from './api';
import {
  notificationCategories,
  type NotificationItem,
  type NotificationList,
  type NotificationPreferences,
  type NotificationTarget,
} from '../../../../packages/api-client/notifications';

function nativeProject() {
  return Constants.executionEnvironment !== 'storeClient'
    ? (Constants.easConfig?.projectId ??
        (Constants.expoConfig?.extra?.eas?.projectId as string | undefined))
    : undefined;
}
export function MobileNotificationSettings({ token }: { token: string }) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const [value, setValue] = useState<NotificationPreferences | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request<NotificationPreferences>('/notifications/preferences', token)
      .then((v) => {
        if (active) setValue(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [token]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  async function enablePush() {
    if (!value || busy) return;
    setBusy(true);
    setError('');
    try {
      const projectId = nativeProject();
      if (!projectId)
        throw Error(
          'Push-Mitteilungen benötigen die eigene ReluvoAI-Test-App. Hinweise in der geöffneten App funktionieren bereits.',
        );
      const n = await import('expo-notifications');
      if (Platform.OS === 'android') {
        await n.setNotificationChannelAsync('updates', {
          name: 'Mitteilungen',
          importance: n.AndroidImportance.DEFAULT,
          sound: 'default',
        });
        await n.setNotificationChannelAsync('updates-quiet', {
          name: 'Mitteilungen ohne Ton',
          importance: n.AndroidImportance.DEFAULT,
          sound: null,
        });
      }
      const current = await n.getPermissionsAsync();
      const permission = current.granted ? current : await n.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Mitteilungen sind ausgeschaltet',
          'Sie können die Erlaubnis in den Systemeinstellungen ändern.',
          [
            { text: 'Schließen', style: 'cancel' },
            { text: 'Einstellungen öffnen', onPress: () => void Linking.openSettings() },
          ],
        );
        return;
      }
      let installationId = await SecureStore.getItemAsync('reluvo.notification.installation');
      if (!installationId) {
        installationId = randomUUID();
        await SecureStore.setItemAsync('reluvo.notification.installation', installationId);
      }
      const push = await n.getExpoPushTokenAsync({ projectId });
      await request('/notifications/devices', token, {
        installationId,
        token: push.data,
        platform: Platform.OS,
      });
      setValue({ ...value, push_enabled: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.card}>
      <View style={styles.heading}>
        <AppearanceText style={styles.title}>Mitteilungen</AppearanceText>
        <AppearanceText style={styles.hint}>
          Wählen Sie, worüber Sie informiert werden möchten.
        </AppearanceText>
      </View>
      {error !== '' && (
        <AppearanceText accessibilityRole="alert" style={styles.error}>
          {error}
        </AppearanceText>
      )}
      {!value && !error && <AppearanceText>Einstellungen werden geladen …</AppearanceText>}
      {value && (
        <>
          {Object.entries(notificationCategories).map(([key, label]) => (
            <View style={styles.setting} key={key}>
              <AppearanceText style={styles.settingLabel}>{label}</AppearanceText>
              <Switch
                accessibilityLabel={label}
                value={value[(key + '_enabled') as keyof NotificationPreferences] === true}
                disabled={busy}
                trackColor={{ false: '#e1dce7', true: '#c1a6dc' }}
                thumbColor="#fff"
                onValueChange={(enabled) => setValue({ ...value, [key + '_enabled']: enabled })}
              />
            </View>
          ))}
          <View style={styles.setting}>
            <View style={styles.copy}>
              <AppearanceText style={styles.settingLabel}>
                Auch bei geschlossener App
              </AppearanceText>
              <AppearanceText style={styles.hint}>Für Ihre angemeldeten Geräte</AppearanceText>
            </View>
            <Switch
              accessibilityLabel="Push-Mitteilungen"
              disabled={busy || (!nativeProject() && !value.push_enabled)}
              value={value.push_enabled}
              trackColor={{ false: '#e1dce7', true: '#c1a6dc' }}
              onValueChange={(enabled) =>
                enabled ? void enablePush() : setValue({ ...value, push_enabled: false })
              }
            />
          </View>
          {!nativeProject() && (
            <AppearanceText style={styles.hint}>
              In Expo Go sind Hinweise bei geöffneter App verfügbar. Für Push wird die eigene
              ReluvoAI-Test-App benötigt.
            </AppearanceText>
          )}
          <View style={styles.setting}>
            <AppearanceText style={styles.settingLabel}>Ton bei Push-Mitteilungen</AppearanceText>
            <Switch
              accessibilityLabel="Ton bei Mitteilungen"
              value={value.sound_enabled}
              disabled={busy || !value.push_enabled}
              trackColor={{ false: '#e1dce7', true: '#c1a6dc' }}
              onValueChange={(enabled) => setValue({ ...value, sound_enabled: enabled })}
            />
          </View>
          <AppearanceText style={styles.hint}>
            Die Ton-Einstellungen Ihres Handys gelten zusätzlich.
          </AppearanceText>
          {!!notice && (
            <AppearanceText accessibilityLiveRegion="polite" style={styles.success}>
              {notice}
            </AppearanceText>
          )}
          <ActionButton
            label={busy ? 'Wird gespeichert …' : 'Einstellungen speichern'}
            disabled={busy}
            onPress={() => {
              setBusy(true);
              setError('');
              setNotice('');
              request<NotificationPreferences>('/notifications/preferences', token, value, 'PATCH')
                .then((v) => {
                  setValue(v);
                  setNotice('Mitteilungen gespeichert.');
                })
                .catch((e) => setError(e.message))
                .finally(() => setBusy(false));
            }}
          />
        </>
      )}
    </View>
  );
}
export function MobileNotificationBridge({
  token,
  onOpen,
  visible = true,
}: {
  token: string;
  visible?: boolean;
  onOpen: (target: NotificationTarget) => void;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const [banner, setBanner] = useState<NotificationItem | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const seen = useRef(new Set<string>()),
    initialized = useRef(false),
    onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  useEffect(() => {
    let active = true;
    let inFlight = false;
    let received: { remove(): void } | undefined;
    let response: { remove(): void } | undefined;
    async function open(id: string) {
      try {
        const target = await request<NotificationTarget>(
          '/notifications/' + id + '/open',
          token,
          {},
        );
        if (active) {
          setBanner(null);
          onOpenRef.current(target);
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    async function read() {
      if (inFlight || AppState.currentState !== 'active') return;
      inFlight = true;
      try {
        const data = await request<NotificationList>('/notifications?unread=true', token);
        if (!active) return;
        const fresh = data.items.find((n) => !seen.current.has(n.id));
        if (initialized.current && fresh) setBanner(fresh);
        for (const n of data.items) seen.current.add(n.id);
        initialized.current = true;
      } catch {
        /* Foreground hints must never block the working screen. */
      } finally {
        inFlight = false;
      }
    }
    void read();
    const timer = setInterval(() => void read(), 5000);
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') void read();
    });
    if (nativeProject())
      void import('expo-notifications')
        .then(async (n) => {
          if (!active) return;
          n.setNotificationHandler({
            handleNotification: async () => ({
              shouldShowBanner: false,
              shouldShowList: false,
              shouldPlaySound: false,
              shouldSetBadge: false,
            }),
          });
          received = n.addNotificationReceivedListener(() => void read());
          response = n.addNotificationResponseReceivedListener((event) => {
            const id = event.notification.request.content.data?.notificationId;
            if (typeof id === 'string') void open(id);
          });
          const last = await n.getLastNotificationResponseAsync();
          if (!active) return;
          const id = last?.notification.request.content.data?.notificationId;
          if (typeof id === 'string') {
            await n.clearLastNotificationResponseAsync();
            await open(id);
          }
        })
        .catch(() => {});
    return () => {
      active = false;
      clearInterval(timer);
      app.remove();
      received?.remove();
      response?.remove();
    };
  }, [token]);
  if (!visible || (!banner && !error)) return null;
  return (
    <View accessibilityLiveRegion="polite" style={styles.banner}>
      {banner && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={styles.copy}
          onPress={() => {
            setBusy(true);
            request<NotificationTarget>('/notifications/' + banner.id + '/open', token, {})
              .then((t) => {
                setBanner(null);
                onOpenRef.current(t);
              })
              .catch((e) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          <AppearanceText style={styles.bannerLabel}>NEUE MITTEILUNG</AppearanceText>
          <AppearanceText style={styles.bannerTitle}>{banner.title}</AppearanceText>
          <AppearanceText style={styles.hint}>Antippen zum Öffnen</AppearanceText>
        </Pressable>
      )}
      {!!error && (
        <AppearanceText accessibilityRole="alert" style={styles.error}>
          {error}
        </AppearanceText>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mitteilung schließen"
        hitSlop={8}
        onPress={() => {
          setBanner(null);
          setError('');
        }}
        style={styles.close}
      >
        <AppearanceText style={styles.closeText}>×</AppearanceText>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  card: { ...mobileCard, gap: 14 },
  heading: { gap: 6 },
  title: { fontSize: 19, fontWeight: '700', color: '#38234b' },
  hint: { fontSize: 12, lineHeight: 19, color: '#7b6888' },
  setting: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 58,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee7f3',
    paddingVertical: 8,
  },
  settingLabel: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 22,
    fontWeight: '500',
    color: '#4b365c',
  },
  copy: { flex: 1, minWidth: 0, gap: 5 },
  error: { color: '#a22b46', fontSize: 13, lineHeight: 20 },
  success: { color: '#23654c', fontSize: 13, lineHeight: 20 },
  banner: {
    marginHorizontal: 18,
    marginTop: 12,
    padding: 15,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#d9c5e9',
    backgroundColor: '#f6efff',
    flexDirection: 'row',
    gap: 10,
  },
  bannerLabel: { color: '#85639e', fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  bannerTitle: { color: '#47265f', fontSize: 15, fontWeight: '700', lineHeight: 22 },
  close: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 27, color: '#795b8f' },
});

const baseAppearanceStyles = styles;
