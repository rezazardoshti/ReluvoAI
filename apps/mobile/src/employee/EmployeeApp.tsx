import { watchIdleSession } from '../../../../packages/api-client/idle-session';
import { AppearanceText, AppearanceInput } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { AppearanceProvider, AppearanceMenu, useMobileAppearance } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { InterfaceLabel, InterfaceLanguage } from '../InterfaceLanguage';
import * as languageStore from 'expo-secure-store';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import {
  languages,
  isLanguage,
  translate,
  type Language,
} from '../../../../packages/api-client/languages';
import type { Entitlements } from '../../../../packages/api-client/billing';
import { FinishTime } from './FinishTime';
import PayrollScreen from './PayrollScreen';
import { MobileNotificationBridge, MobileNotificationSettings } from './Notifications';

import type { NotificationTarget } from '../../../../packages/api-client/notifications';

import AbsencesScreen from './AbsencesScreen';

import { ActionButton } from './ActionButton';

import { AppIcon } from './AppIcon';

import { mobileCard, mobileColors } from './mobileTheme';

import { countries, countryName } from '../../../../packages/api-client/countries';

import { useEffect, useRef, useState, type ComponentRef } from 'react';

import {
  AppState,
  Alert,
  Keyboard,
  BackHandler,
  Image,
  Linking,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
} from 'react-native';

import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import logo from '../../../../assets/branding/ReluvoAI.jpeg';

import TimeScreen, { type Stamp } from './TimeScreen';

import DocumentsScreen from './DocumentsScreen';

import WorkScheduleScreen from './WorkScheduleScreen';

import {
  MobileApiError,
  readCompany,
  readToken,
  removeToken,
  request,
  saveCompany,
  saveToken,
} from './api';

function EmployeePhoto({ token, initials }: { token: string; initials: string }) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const [image, setImage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    request<{ image: string | null }>('/profile/photo', token)
      .then((data) => {
        if (active) setImage(data.image);
      })

      .catch(() => {
        if (active) setImage(null);
      });

    return () => {
      active = false;
    };
  }, [token]);

  return image ? (
    <Image
      source={{ uri: image }}

      style={styles.profilePhoto}

      accessibilityLabel="Mein Mitarbeiterfoto"

      onError={() => setImage(null)}
    />
  ) : (
    <View
      accessible

      accessibilityLabel="Kein Mitarbeiterfoto hinterlegt"

      style={[styles.profilePhoto, styles.photoPlaceholder]}
    >
      <AppearanceText style={styles.photoInitials}>{initials}</AppearanceText>
    </View>
  );
}

interface Me {
  employee: {
    personnel_number: string;

    first_name: string;

    last_name: string;

    date_of_birth: string | null;

    version: number;

    contact_email: string | null;

    phone: string | null;

    address_line_1: string | null;

    address_line_2: string | null;

    postal_code: string | null;

    city: string | null;

    country_code: string | null;
  };

  company: { name: string; code: string; timezone: string };

  contracts: {
    id: string;

    valid_from: string;

    valid_until: string | null;

    employment_type: string;

    job_title: string | null;

    department: string | null;

    hours_basis: string;

    target_minutes: number;
  }[];
}

interface Session {
  id: string;

  device_label: string | null;

  current: boolean;

  created_at: string;

  expires_at: string;

  last_seen_at: string | null;
}

const types: Record<string, string> = {
  full_time: 'Vollzeit',

  part_time: 'Teilzeit',

  minijob: 'Minijob',

  internship: 'Praktikum',

  apprenticeship: 'Ausbildung',

  working_student: 'Werkstudent',

  other: 'Sonstige',
};

const contactFields = [
  ['contact_email', 'E-Mail', 'email-address', 254],

  ['phone', 'Telefon', 'phone-pad', 50],

  ['address_line_1', 'Straße und Hausnummer', 'default', 200],

  ['address_line_2', 'Adresszusatz', 'default', 200],

  ['postal_code', 'Postleitzahl', 'default', 20],

  ['city', 'Ort', 'default', 120],

  ['country_code', 'Land', 'default', 2],
] as const;

function Button({
  title,

  onPress,

  disabled = false,

  secondary = false,
}: {
  title: string;

  onPress: () => void;

  disabled?: boolean;

  secondary?: boolean;
}) {
  return (
    <ActionButton
      label={title}

      onPress={onPress}

      disabled={disabled}

      quiet={secondary}

      style={{ marginTop: 5 }}
    />
  );
}

function Field({
  label,

  value,

  onChange,

  secure = false,

  keyboard = 'default',

  max = 128,
}: {
  label: string;

  value: string;

  onChange: (v: string) => void;

  secure?: boolean;

  keyboard?: KeyboardTypeOptions;

  max?: number;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const [visible, setVisible] = useState(false);

  return (
    <View style={styles.field}>
      <AppearanceText style={styles.label}>
        <InterfaceLabel label={label} />
      </AppearanceText>

      <View style={styles.inputRow}>
        <AppearanceInput
          accessibilityLabel={label}

          style={styles.input}

          value={value}

          onChangeText={onChange}

          secureTextEntry={secure && !visible}

          autoCapitalize="none"

          autoCorrect={false}

          keyboardType={keyboard}

          maxLength={max}
        />

        {secure && (
          <Pressable
            accessibilityRole="button"

            accessibilityLabel={visible ? 'Passwort verbergen' : 'Passwort anzeigen'}

            onPress={() => setVisible((v) => !v)}

            style={styles.eye}
          >
            <AppearanceText style={styles.eyeText}>
              {visible ? 'Verbergen' : 'Anzeigen'}
            </AppearanceText>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function MobileRecovery({
  initialCompany,

  setup,

  initialCode,
  initialIdentity,

  close,
  openReset,
}: {
  initialCompany: string;

  setup: boolean;

  initialCode: string;
  initialIdentity: string;

  close: (credentials?: { companyCode: string; identity: string }) => void;
  openReset: (companyCode: string, identity: string) => void;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize } = useInterfaceText();

  const [companyCode, setCompanyCode] = useState(initialCompany);

  const [identity, setIdentity] = useState(initialIdentity);

  const [code, setCode] = useState(initialCode.slice(-6));

  const [challenge, setChallenge] = useState(initialCode.slice(0, -6));

  const [password, setPassword] = useState('');

  const [repeat, setRepeat] = useState('');

  const [stage, setStage] = useState<'request' | 'reset'>(initialCode ? 'reset' : 'request');

  const [requestedAt, setRequestedAt] = useState(initialCode ? Date.now() : 0);
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState('');

  async function setupRequestKey() {
    const identityKey = companyCode.trim().toUpperCase() + ':' + identity.trim();
    const fingerprint = await digestStringAsync(CryptoDigestAlgorithm.SHA256, identityKey);
    return 'reluvo.setup-request.' + fingerprint;
  }

  async function requestCode(confirmRepeat = false) {
    if (busy) return;

    setBusy(true);
    setError('');
    try {
      if (setup && !confirmRepeat) {
        const previous = await languageStore
          .getItemAsync(await setupRequestKey())
          .then((raw) =>
            raw ? (JSON.parse(raw) as { challenge: string; requestedAt: number }) : null,
          )
          .catch(() => null);
        const saved = stage === 'reset' ? { challenge, requestedAt } : previous;
        if (saved) {
          const age = Date.now() - saved.requestedAt;
          const usable = /^[a-f0-9]{64}$/.test(saved.challenge) && age < 30 * 60_000;
          Alert.alert(
            'Code bereits angefordert',
            'Wenn der Code noch gültig ist, können Sie ihn aus Ihrer E-Mail eingeben. Haben Sie bereits ein Passwort festgelegt, wählen Sie „Passwort vergessen?“. Bei Fragen hilft Ihnen Ihre Firmenverwaltung.',
            [
              { text: 'Passwort vergessen?', onPress: () => openReset(companyCode, identity) },
              {
                text: usable ? 'Zur Code-Eingabe' : 'Abbrechen',
                style: 'cancel',
                onPress: () => {
                  if (!usable) return;
                  setChallenge(saved.challenge);
                  setRequestedAt(saved.requestedAt);
                  setStage('reset');
                },
              },
              ...(age >= 60_000
                ? [
                    {
                      text: 'Neuen Code anfordern',
                      onPress: () => void requestCode(true),
                    },
                  ]
                : []),
            ],
          );
          return;
        }
      }

      const result = await request<{ challenge: string }>('/auth/recovery/request', null, {
        companyCode,
        identity,
        setup,
      });
      if (!/^[a-f0-9]{64}$/.test(result.challenge ?? ''))
        throw Error(
          'Die Code-Anfrage konnte nicht zugeordnet werden. Bitte laden Sie die App neu.',
        );

      const now = Date.now();
      if (setup) {
        await setupRequestKey()
          .then((key) =>
            languageStore.setItemAsync(
              key,
              JSON.stringify({ challenge: result.challenge, requestedAt: now }),
            ),
          )
          .catch(() => {});
      }
      setRequestedAt(now);
      setCode('');
      setChallenge(result.challenge);
      setStage('reset');
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (stage === 'request') return requestCode();
    if (busy) return;

    setBusy(true);
    setError('');
    try {
      if (password !== repeat) throw Error('Die neuen Passwörter stimmen nicht überein.');
      if (!/^\d{6}$/.test(code))
        throw Error('Bitte alle sechs Ziffern eingeben, auch eine Null am Anfang.');
      if (!challenge) throw Error('Bitte in diesem Formular einen neuen Code anfordern.');

      await request('/auth/recovery/reset', null, { code, challenge, password });
      if (setup) {
        await setupRequestKey()
          .then((key) =>
            languageStore.setItemAsync(
              key,
              JSON.stringify({ challenge: '', requestedAt: Date.now() }),
            ),
          )
          .catch(() => {});
      }
      close({ companyCode: companyCode.trim().toUpperCase(), identity: identity.trim() });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <AppearanceText style={styles.cardTitle}>
        {stage === 'request'
          ? setup
            ? 'Ersten Zugang einrichten'
            : 'Passwort vergessen?'
          : 'Neues Passwort festlegen'}
      </AppearanceText>

      {!!error && (
        <AppearanceText accessibilityRole="alert" style={styles.error}>
          {error}
        </AppearanceText>
      )}

      {stage === 'request' ? (
        <>
          <AppearanceText style={styles.text}>
            {setup
              ? 'Schritt 1 von 2. Firmencode und Personal-ID erhalten Sie von Ihrer Firma.'
              : 'Geben Sie Ihre Zugangsdaten ein, um einen Code anzufordern.'}
          </AppearanceText>
          <Field
            label={localize('Firmencode')}
            value={companyCode}
            onChange={setCompanyCode}
            max={12}
          />

          <Field
            label={setup ? 'Personal-ID' : 'Personal-ID oder E-Mail'}

            value={identity}

            onChange={setIdentity}

            max={254}
          />
        </>
      ) : (
        <>
          <AppearanceText style={styles.text}>
            {setup ? 'Schritt 2 von 2. ' : ''}Öffnen Sie die E-Mail von ReluvoAI. Kopieren Sie den
            sechsstelligen Code und wählen Sie ein Passwort.
          </AppearanceText>

          <Field
            label="Sechsstelliger Code aus der E-Mail"

            value={code}

            onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}

            keyboard="number-pad"

            max={12}
          />

          <Field
            label="Neues Passwort (12–128 Zeichen)"

            value={password}

            onChange={setPassword}

            max={128}

            secure
          />

          <Field
            label="Neues Passwort wiederholen"

            value={repeat}

            onChange={setRepeat}

            max={128}

            secure
          />
        </>
      )}

      <Button
        title={stage === 'request' ? 'Code anfordern' : 'Passwort speichern'}

        disabled={busy}

        onPress={() => void submit()}
      />

      {stage === 'reset' && (
        <Button
          title="Neuen Code anfordern"

          secondary

          disabled={busy}

          onPress={() => (setup ? void requestCode() : setStage('request'))}
        />
      )}

      <Button title="Zur Anmeldung" secondary disabled={busy} onPress={() => close()} />
    </View>
  );
}

function RecoveryEmail({ auth, email }: { auth: string; email: string | null }) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const [verified, setVerified] = useState(false);

  const [code, setCode] = useState('');

  const [sent, setSent] = useState(false);

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;

    setVerified(false);

    setSent(false);

    setCode('');

    setError('');

    if (email)
      request<{ verified: boolean }>('/auth/recovery/email', auth)
        .then((data) => {
          if (current) setVerified(data.verified);
        })

        .catch((error: Error) => {
          if (current) setError(error.message);
        });

    return () => {
      current = false;
    };
  }, [auth, email]);

  async function act(confirm: boolean) {
    if (busy) return;

    setBusy(true);

    setError('');

    try {
      await request(
        confirm ? '/auth/recovery/email/confirm' : '/auth/recovery/email/request',

        auth,

        confirm ? { code } : {},
      );

      if (confirm) {
        setVerified(true);

        setCode('');
      } else setSent(true);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <AppearanceText style={styles.cardTitle}>E-Mail für Passwort-Reset</AppearanceText>

      {!!error && (
        <AppearanceText accessibilityRole="alert" style={styles.error}>
          {error}
        </AppearanceText>
      )}

      {email ? (
        <>
          <AppearanceText style={styles.text}>
            {email}

            {verified ? ' · Bestätigt' : ''}
          </AppearanceText>

          {!verified && (
            <>
              <Button
                title={sent ? 'Code erneut anfordern' : 'Bestätigungscode anfordern'}

                secondary

                disabled={busy}

                onPress={() => void act(false)}
              />

              <Field
                label="Bestätigungscode aus der E-Mail"

                value={code}

                onChange={setCode}

                max={64}
              />

              <Button
                title="E-Mail bestätigen"

                disabled={busy || !code.trim()}

                onPress={() => void act(true)}
              />
            </>
          )}
        </>
      ) : (
        <AppearanceText style={styles.text}>
          Speichern Sie zuerst Ihre E-Mail-Adresse unter „Mein Profil“.
        </AppearanceText>
      )}
    </View>
  );
}

function Shell() {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { dark } = useMobileAppearance();
  const { localize, language: interfaceLocale } = useInterfaceText();

  const [lang, setLang] = useState<Language>('de');
  const [loaded, setLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [returning, setReturning] = useState(false);
  const [showLoginHelp, setShowLoginHelp] = useState(false);
  useEffect(() => {
    void languageStore
      .getItemAsync('reluvo.mobile.account-ready')
      .then((value) => {
        if (value === 'yes') setReturning(true);
      })
      .catch(() => {});
  }, []);

  function rememberAccountReady() {
    setReturning(true);
    setShowLoginHelp(false);
    void languageStore.setItemAsync('reluvo.mobile.account-ready', 'yes').catch(() => {});
  }
  useEffect(() => {
    void languageStore
      .getItemAsync('reluvo.language')
      .then((v) => {
        if (isLanguage(v)) setLang(v);
        else if (v) return languageStore.setItemAsync('reluvo.language', 'de');
      })
      .finally(() => setLoaded(true));
  }, []);
  const t = (key: string) => translate(lang, key);
  const [auth, setAuth] = useState<string | null>(null),
    [me, setMe] = useState<Me | null>(null),
    [company, setCompany] = useState(''),
    [recover, setRecover] = useState<'setup' | 'reset' | null>(null),
    [recoveryCode, setRecoveryCode] = useState(''),
    [number, setNumber] = useState(''),
    [password, setPassword] = useState(''),
    [current, setCurrent] = useState(''),
    [next, setNext] = useState(''),
    [repeat, setRepeat] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [checking, setChecking] = useState(true),
    [tab, setTab] = useState<
      'today' | 'time' | 'schedule' | 'documents' | 'absences' | 'profile' | 'access' | 'payroll'
    >('today'),
    [menuOpen, setMenuOpen] = useState(false),
    [countryPicker, setCountryPicker] = useState(false),
    [countrySearch, setCountrySearch] = useState(''),
    [editingProfile, setEditingProfile] = useState(false),
    [showHistory, setShowHistory] = useState(false),
    [stampProject, setStampProject] = useState(''),
    [contacts, setContacts] = useState<Record<string, string>>({}),
    [sessions, setSessions] = useState<Session[]>([]),
    [history, setHistory] = useState<{ action: string; created_at: string }[]>([]);

  const [license, setLicense] = useState<Entitlements | null>(null);
  const [licenseError, setLicenseError] = useState('');
  const tabModule: Record<string, string> = {
    time: 'zeiten',
    schedule: 'arbeitsplan',
    documents: 'dokumente',
    absences: 'abwesenheiten',
    payroll: 'rechnungen',
  };
  const tabAllowed = (id: string) =>
    !tabModule[id] ||
    !!license?.modules.includes(tabModule[id]!) ||
    (id === 'time' && license?.closingTime === true);
  const [notificationTarget, setNotificationTarget] = useState<NotificationTarget | null>(null);

  const [notificationSettings, setNotificationSettings] = useState(false);

  function openNotification(target: NotificationTarget) {
    const nextTab =
      target.area === 'project' ? 'time' : target.area === 'profile' ? 'profile' : target.area;
    if (!tabAllowed(nextTab)) {
      Alert.alert('Bereich nicht verfügbar', 'Bitte wenden Sie sich an den Firmenadmin.');
      return;
    }
    setNotificationTarget(target);
    setMenuOpen(false);

    setTab(
      target.area === 'project' ? 'time' : target.area === 'profile' ? 'profile' : target.area,
    );
  }

  const mainScroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (!auth || !loaded) return;
    const record = () => {
      if (AppState.currentState === 'active')
        void request('/language', auth, { language: lang }).catch(() => {});
    };
    record();
    const sub = AppState.addEventListener('change', record);
    const timer = setInterval(record, 3600000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [auth, loaded, lang]);
  useEffect(() => {
    mainScroll.current?.scrollTo({ y: 0, animated: false });
  }, [tab]);

  const alive = useRef(true),
    generation = useRef(0),
    authRef = useRef<string | null>(null),
    pendingTime = useRef<Stamp | null>(null);

  useEffect(() => {
    if (!notice) return;

    const timeout = setTimeout(() => setNotice(''), 5000);

    return () => clearTimeout(timeout);
  }, [notice]);

  function show(data: Me) {
    setMe(data);

    setContacts(Object.fromEntries(contactFields.map(([k]) => [k, data.employee[k] ?? ''])));
  }

  async function clear() {
    generation.current++;

    setEditingProfile(false);

    setShowHistory(false);

    setMenuOpen(false);

    setNotificationTarget(null);

    setNotificationSettings(false);

    authRef.current = null;

    pendingTime.current = null;

    setStampProject('');

    setAuth(null);

    setMe(null);
    setLicense(null);
    setLicenseError('');

    setContacts({});

    setSessions([]);

    setHistory([]);

    setPassword('');

    setCurrent('');

    setNext('');

    setRepeat('');

    setTab('today');

    await removeToken();
  }

  const idleSession = useRef<ReturnType<typeof watchIdleSession> | null>(null);
  useEffect(() => {
    if (!auth) return;
    const session = watchIdleSession({
      request: (active) =>
        request<{ idleMs: number }>('/auth/activity', auth, active ? {} : undefined),
      isExpired: (error) => error instanceof MobileApiError && error.status === 401,
      onExpired: () => {
        if (authRef.current === auth) {
          setError('');
          setNotice('');
          void clear().catch(() => {});
        }
      },
      visible: () => AppState.currentState === 'active',
      refresh: () => {
        void request<Me>('/auth/me', auth)
          .then((data) => {
            if (authRef.current === auth) setMe(data);
          })
          .catch(() => {});
      },
    });
    idleSession.current = session;
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') session.resume();
    });
    return () => {
      idleSession.current = null;
      foreground.remove();
      session.stop();
    };
  }, [auth]);

  async function load(value: string) {
    const g = ++generation.current;

    setChecking(true);

    setMe(null);

    try {
      const data = await request<Me>('/auth/me', value);
      let entitlement: Entitlements | null = null;
      try {
        entitlement = await request<Entitlements>('/billing/entitlements', value);
      } catch (e) {
        if (alive.current && g === generation.current) setLicenseError((e as Error).message);
      }

      if (alive.current && g === generation.current) {
        show(data);
        setLicense(entitlement);
        if (entitlement) setLicenseError('');
        if (
          entitlement &&
          tabModule[tab] &&
          !entitlement.modules.includes(tabModule[tab]!) &&
          !(tab === 'time' && entitlement.closingTime)
        )
          setTab('today');

        setError('');
      }
    } catch (e) {
      if (alive.current && g === generation.current) {
        setError((e as Error).message);

        if (e instanceof MobileApiError && e.status === 401) await clear();
      }
    } finally {
      if (alive.current) setChecking(false);
    }
  }

  useEffect(() => {
    let active = true;

    function openPasswordLink(url: string | null | undefined) {
      const match = /^reluvoai:\/\/employee-password\?code=([a-f0-9]{64}\d{6})(&setup=1)?$/.exec(
        url ?? '',
      );

      if (!active || !match) return;

      setRecoveryCode(match[1]!);

      setRecover(match[2] ? 'setup' : 'reset');
    }

    const subscription = Linking.addEventListener('url', ({ url }) => openPasswordLink(url));

    void Linking.getInitialURL()

      .then(openPasswordLink)

      .catch(() => {});

    return () => {
      active = false;

      subscription.remove();
    };
  }, []);

  useEffect(() => {
    alive.current = true;

    (async () => {
      try {
        const [savedCode, saved] = await Promise.all([readCompany(), readToken()]);

        if (!alive.current) return;

        if (savedCode) setCompany(savedCode);

        if (saved) {
          authRef.current = saved;

          setAuth(saved);

          await load(saved);
        } else setChecking(false);
      } catch {
        if (alive.current) {
          setError(
            'Der geschützte Gerätespeicher konnte nicht geöffnet werden. Bitte erneut starten.',
          );

          setChecking(false);
        }
      }
    })();

    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active' && authRef.current) void load(authRef.current);
      else if (state !== 'active' && authRef.current) {
        generation.current++;

        setMe(null);

        setChecking(true);
      }
    });

    return () => {
      alive.current = false;

      listener.remove();

      generation.current++;
    };
  }, []);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab !== 'today') {
        setTab('today');

        return true;
      }

      return false;
    });

    return () => listener.remove();
  }, [tab]);

  async function work(task: () => Promise<void>) {
    if (busy) return;

    setBusy(true);

    setError('');

    setNotice('');

    try {
      await task();
    } catch (e) {
      setError((e as Error).message);

      if (e instanceof MobileApiError && e.status === 401) await clear();
    } finally {
      setBusy(false);
    }
  }

  async function adopt(value: string) {
    try {
      await saveToken(value);
    } catch {
      await request('/auth/logout', value, {}).catch(() => {});

      await clear();

      throw new Error(
        'Die Sitzung konnte nicht sicher auf diesem Gerät gespeichert werden. Bitte erneut anmelden.',
      );
    }

    authRef.current = value;

    setAuth(value);

    await load(value);
  }

  function openPrivacyPolicy() {
    void Linking.openURL('https://reluvoai.com/datenschutz.html#relutm').catch(() =>
      setError(
        lang === 'en'
          ? 'The privacy policy could not be opened.'
          : 'Die Datenschutzerklärung konnte nicht geöffnet werden.',
      ),
    );
  }

  async function login() {
    await work(async () => {
      if (!/^[1-9]\d{5,18}$/.test(number))
        throw new Error('Bitte geben Sie die Personal-ID Ihrer Firma ein.');

      if (!password) throw new Error('Bitte das Passwort eingeben.');

      const supplied = password;

      setPassword('');

      const result = await request<{ token: string }>('/auth/login', null, {
        companyCode: company.trim().toUpperCase(),

        personnelNumber: number,

        password: supplied,

        deviceLabel: Platform.OS === 'ios' ? 'iPhone / iPad' : 'Android',
      });

      await saveCompany(company.trim().toUpperCase());

      await adopt(result.token);
      rememberAccountReady();
    });
  }

  async function logout() {
    await work(async () => {
      let offline = false;

      try {
        if (auth) await request('/auth/logout', auth, {});
      } catch {
        offline = true;
      }

      await clear();

      setNotice(
        offline
          ? 'Auf diesem Gerät abgemeldet. Der Server war nicht erreichbar; weitere Sitzungen können über den Admin widerrufen werden.'
          : 'Sie sind abgemeldet.',
      );
    });
  }

  async function security() {
    setTab('access');

    await work(async () => {
      const [s, h] = await Promise.all([
        request<Session[]>('/sessions', auth),

        request<{ action: string; created_at: string }[]>('/security-history', auth),
      ]);

      setSessions(s);

      setHistory(h);
    });
  }

  if (Platform.OS === 'web')
    return (
      <View style={styles.card}>
        <AppearanceText>Bitte die ReluvoAI-App auf Android oder iOS verwenden.</AppearanceText>
      </View>
    );

  return (
    <InterfaceLanguage.Provider value={lang}>
      <SafeAreaView
        style={[styles.safe, { direction: 'ltr' }]}
        onTouchStart={() => idleSession.current?.activity()}
        onTouchMove={() => idleSession.current?.activity()}
      >
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}

          style={styles.flex}
        >
          <View style={styles.header}>
            {auth && me && !checking ? (
              <Pressable
                accessibilityRole="button"

                accessibilityLabel={localize('Menü öffnen')}

                accessibilityState={{ expanded: menuOpen }}

                hitSlop={4}

                onPress={() => {
                  Keyboard.dismiss();

                  setMenuOpen(true);
                }}

                style={({ pressed }) => [styles.menuToggle, pressed && styles.rowPressed]}
              >
                <AppIcon name="menu" />
              </Pressable>
            ) : (
              <View style={styles.headerSpacer} />
            )}

            <View style={styles.logoFrame}>
              <Image
                source={logo}
                style={styles.logo}
                resizeMode="cover"
                accessibilityLabel="ReluvoAI"
              />
            </View>
          </View>

          {auth && (
            <MobileNotificationBridge
              token={auth}
              onOpen={openNotification}
              visible={!!me && !checking}
            />
          )}

          <Modal
            visible={!!auth && !!me && !checking && menuOpen}

            transparent

            animationType="fade"

            presentationStyle="overFullScreen"

            onRequestClose={() => setMenuOpen(false)}
          >
            <View style={styles.drawerBackdrop}>
              <Pressable
                style={StyleSheet.absoluteFill}

                accessibilityRole="button"

                accessibilityLabel={localize('Menü schließen')}

                onPress={() => setMenuOpen(false)}
              />

              <SafeAreaView
                style={styles.drawer}

                edges={['top', 'bottom', 'left']}

                accessibilityViewIsModal
              >
                <View style={styles.drawerHeader}>
                  <AppearanceText style={styles.drawerTitle}>{t('Menü')}</AppearanceText>

                  <Pressable
                    accessibilityRole="button"

                    accessibilityLabel={localize('Menü schließen')}

                    onPress={() => setMenuOpen(false)}

                    style={styles.menuToggle}
                  >
                    <AppIcon name="close" />
                  </Pressable>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('Mein Konto')}
                  accessibilityState={{
                    disabled: busy,
                    selected: tab === 'profile' || tab === 'access',
                  }}
                  disabled={busy}
                  onPress={() => {
                    setTab('profile');
                    setMenuOpen(false);
                  }}
                  style={({ pressed }) => [styles.drawerIdentity, pressed && styles.rowPressed]}
                >
                  <View style={styles.drawerAvatar}>
                    <AppearanceText style={styles.drawerInitials}>
                      {me?.employee.first_name.slice(0, 1)}

                      {me?.employee.last_name.slice(0, 1)}
                    </AppearanceText>
                  </View>

                  <View style={styles.identityCopy}>
                    <AppearanceText style={styles.drawerName}>
                      {me?.employee.first_name} {me?.employee.last_name}
                    </AppearanceText>

                    <AppearanceText style={styles.drawerCompany}>{me?.company.name}</AppearanceText>
                    <AppearanceText style={styles.drawerProfileLink}>
                      {t('Mein Konto')}
                    </AppearanceText>
                  </View>
                  <AppIcon name="arrow" />
                </Pressable>

                <ScrollView
                  style={styles.flex}

                  contentContainerStyle={styles.drawerItems}

                  showsVerticalScrollIndicator={false}
                >
                  <AppearanceText style={styles.drawerGroup}>{t('Mein Arbeitstag')}</AppearanceText>

                  {(
                    [
                      ['today', 'Heute'],

                      ['time', 'Arbeitszeit'],

                      ['schedule', 'Arbeitsplan'],

                      ['documents', 'Postfach'],
                      ['payroll', 'Abrechnungen'],

                      ['absences', 'Abwesenheiten'],
                    ] as const
                  )
                    .filter(([id]) => tabAllowed(id))
                    .map(([id, label]) => {
                      const active = tab === id;

                      return (
                        <Pressable
                          key={id}

                          accessibilityRole="button"

                          accessibilityState={{ selected: active, disabled: busy }}

                          disabled={busy}

                          style={({ pressed }) => [
                            styles.drawerItem,

                            active && styles.drawerItemActive,

                            pressed && styles.rowPressed,

                            busy && styles.disabled,
                          ]}

                          onPress={() => {
                            if (id === 'time' && tab !== 'time') setStampProject('');

                            setTab(id);

                            setMenuOpen(false);
                          }}
                        >
                          <View style={[styles.drawerIcon, active && styles.drawerIconActive]}>
                            <AppIcon
                              name={id === 'payroll' ? 'documents' : id}
                              color={active ? '#542d86' : '#79648b'}
                            />
                          </View>

                          <AppearanceText
                            style={[styles.drawerItemText, active && styles.drawerItemTextActive]}
                          >
                            {t(label)}
                          </AppearanceText>

                          {active && <View style={styles.activeDot} />}
                        </Pressable>
                      );
                    })}
                  <View style={styles.drawerPreferences}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: settingsOpen }}
                      style={({ pressed }) => [
                        styles.drawerSettingsToggle,
                        pressed && styles.rowPressed,
                      ]}
                      onPress={() => setSettingsOpen((value) => !value)}
                    >
                      <AppearanceText style={styles.drawerName}>
                        {t('Einstellungen')}
                      </AppearanceText>
                      <AppearanceText style={styles.drawerCompany}>
                        {settingsOpen ? '−' : '+'}
                      </AppearanceText>
                    </Pressable>
                    {settingsOpen && (
                      <View style={styles.drawerSettingsBody}>
                        <AppearanceText style={styles.label}>{t('Sprache')}</AppearanceText>
                        <View style={styles.languageChoices}>
                          {Object.entries(languages).map(([id, name]) => {
                            const active = lang === id;
                            return (
                              <Pressable
                                key={id}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: active }}
                                style={[
                                  styles.languageChoice,
                                  active && styles.languageChoiceActive,
                                ]}
                                onPress={() => {
                                  if (!isLanguage(id)) return;
                                  setLang(id);
                                  void languageStore
                                    .setItemAsync('reluvo.language', id)
                                    .catch(() => {});
                                }}
                              >
                                <AppearanceText
                                  style={active ? styles.drawerItemTextActive : styles.drawerName}
                                >
                                  {name}
                                </AppearanceText>
                              </Pressable>
                            );
                          })}
                        </View>
                        <AppearanceMenu english={lang === 'en'} />
                        <Button
                          title={lang === 'en' ? 'Privacy policy' : 'Datenschutzerklärung'}
                          secondary
                          onPress={openPrivacyPolicy}
                        />
                      </View>
                    )}
                  </View>
                </ScrollView>

                <View style={styles.drawerFooter}>
                  <Pressable
                    accessibilityRole="button"

                    accessibilityState={{ disabled: busy }}

                    disabled={busy}

                    style={({ pressed }) => [
                      styles.drawerItem,

                      pressed && styles.rowPressed,

                      busy && styles.disabled,
                    ]}

                    onPress={() =>
                      Alert.alert('Abmelden?', 'Möchten Sie sich auf diesem Gerät abmelden?', [
                        { text: 'Abbrechen', style: 'cancel' },

                        {
                          text: 'Abmelden',

                          style: 'destructive',

                          onPress: () => {
                            setMenuOpen(false);

                            void logout();
                          },
                        },
                      ])
                    }
                  >
                    <View style={styles.logoutIcon}>
                      <AppIcon name="logout" color="#a22b46" />
                    </View>

                    <AppearanceText style={styles.logoutText}>{t('Abmelden')}</AppearanceText>
                  </Pressable>
                </View>
              </SafeAreaView>
            </View>
          </Modal>

          <Modal
            visible={countryPicker && editingProfile && !!me}

            animationType="slide"

            onRequestClose={() => setCountryPicker(false)}
          >
            <SafeAreaView style={styles.safe}>
              <View style={styles.content}>
                <AppearanceText style={styles.cardTitle}>Land auswählen</AppearanceText>

                <Field label="Land suchen" value={countrySearch} onChange={setCountrySearch} />

                <Button
                  title={localize('Schließen')}
                  secondary
                  onPress={() => setCountryPicker(false)}
                />
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"

                contentContainerStyle={{ paddingHorizontal: 22 }}
              >
                <Button
                  title="Keine Angabe"

                  secondary

                  onPress={() => {
                    setContacts((values) => ({ ...values, country_code: '' }));

                    setCountryPicker(false);
                  }}
                />

                {countries

                  .filter(([, name]) =>
                    name

                      .toLocaleLowerCase('de-DE')

                      .includes(countrySearch.trim().toLocaleLowerCase('de-DE')),
                  )

                  .map(([code, name]) => (
                    <Pressable
                      key={code}

                      accessibilityRole="radio"

                      accessibilityState={{ checked: contacts.country_code === code }}

                      style={[styles.tab, styles.profileRow]}

                      onPress={() => {
                        setContacts((values) => ({ ...values, country_code: code }));

                        setCountryPicker(false);
                      }}
                    >
                      <AppearanceText style={styles.label}>{name}</AppearanceText>
                    </Pressable>
                  ))}
              </ScrollView>
            </SafeAreaView>
          </Modal>

          <ScrollView
            ref={mainScroll}

            keyboardShouldPersistTaps="handled"

            keyboardDismissMode="on-drag"

            showsVerticalScrollIndicator={false}

            contentContainerStyle={styles.content}
          >
            <View accessibilityLiveRegion="polite">
              {!!error && (
                <AppearanceText accessibilityRole="alert" style={styles.error}>
                  {error}
                </AppearanceText>
              )}

              {!!notice && <AppearanceText style={styles.notice}>{notice}</AppearanceText>}
            </View>

            {checking ? (
              <AppearanceText style={styles.text}>Zugang wird geprüft …</AppearanceText>
            ) : !auth ? (
              recover ? (
                <MobileRecovery
                  key={recover + ':' + recoveryCode}

                  initialCompany={company}
                  initialIdentity={number}

                  setup={recover === 'setup'}

                  initialCode={recoveryCode}

                  openReset={(firm, personnelId) => {
                    setCompany(firm.trim().toUpperCase());
                    if (/^\d+$/.test(personnelId.trim())) setNumber(personnelId.trim());
                    setRecoveryCode('');
                    setRecover('reset');
                  }}

                  close={(credentials) => {
                    setRecover(null);
                    setRecoveryCode('');
                    if (!credentials) return;
                    rememberAccountReady();
                    if (credentials.companyCode) setCompany(credentials.companyCode);
                    if (/^\d+$/.test(credentials.identity)) setNumber(credentials.identity);
                    setPassword('');
                    setNotice('Passwort gespeichert. Melden Sie sich mit Ihrem neuen Passwort an.');
                  }}
                />
              ) : (
                <>
                  <AppearanceText style={styles.title}>Anmelden</AppearanceText>
                  <AppearanceText style={styles.text}>
                    Mit Ihrem Firmenkonto anmelden.
                  </AppearanceText>
                  {!returning && (
                    <View style={styles.firstAccess}>
                      <AppearanceText style={styles.label}>Zum ersten Mal hier?</AppearanceText>
                      <Button
                        title="Ersten Zugang einrichten"
                        secondary
                        disabled={busy}
                        onPress={() => {
                          setError('');
                          setNotice('');
                          setRecover('setup');
                        }}
                      />
                    </View>
                  )}

                  <View style={styles.card}>
                    <Field label="Firmencode *" value={company} onChange={setCompany} max={12} />

                    <Field
                      label="Personal-ID *"

                      value={number}

                      onChange={(v) => setNumber(v.replace(/\D/g, ''))}

                      keyboard="number-pad"

                      max={19}
                    />

                    <Field label="Passwort *" value={password} onChange={setPassword} secure />

                    <Button
                      title={busy ? 'Wird angemeldet …' : 'Anmelden'}

                      disabled={busy}

                      onPress={() => void login()}
                    />

                    <Button
                      title="Passwort vergessen?"

                      secondary

                      disabled={busy}

                      onPress={() => {
                        setError('');

                        setNotice('');

                        setRecover('reset');
                      }}
                    />
                  </View>
                  {returning && (
                    <View>
                      <Button
                        title="Hilfe zur Anmeldung"
                        secondary
                        disabled={busy}
                        onPress={() => setShowLoginHelp((value) => !value)}
                      />
                      {showLoginHelp && (
                        <Button
                          title="Weiteres Konto einrichten"
                          secondary
                          disabled={busy}
                          onPress={() => {
                            setError('');
                            setNotice('');
                            setRecover('setup');
                          }}
                        />
                      )}
                    </View>
                  )}
                  <Button
                    title={lang === 'en' ? 'Privacy policy' : 'Datenschutzerklärung'}
                    secondary
                    onPress={openPrivacyPolicy}
                  />
                </>
              )
            ) : !me ? (
              <View style={styles.card}>
                <AppearanceText style={styles.text}>
                  Ihre Daten werden erst nach einer erfolgreichen Zugangsprüfung angezeigt.
                </AppearanceText>

                <Button
                  title="Erneut verbinden"

                  disabled={busy}

                  onPress={() => {
                    if (auth) void load(auth);
                  }}
                />

                <Button
                  title="Auf diesem Gerät abmelden"

                  secondary

                  disabled={busy}

                  onPress={() => void logout()}
                />
              </View>
            ) : (
              <>
                <View style={styles.pageHeading}>
                  <AppearanceText style={styles.eyebrow}>{me.company.name}</AppearanceText>

                  <AppearanceText style={styles.title}>
                    {tab === 'today'
                      ? 'Hallo, ' + me.employee.first_name
                      : tab === 'time'
                        ? 'Arbeitszeit'
                        : tab === 'schedule'
                          ? 'Arbeitsplan'
                          : tab === 'payroll'
                            ? 'Abrechnungen'
                            : tab === 'documents'
                              ? 'Postfach'
                              : tab === 'absences'
                                ? 'Abwesenheiten'
                                : tab === 'profile'
                                  ? 'Mein Konto'
                                  : 'Mein Konto'}
                  </AppearanceText>
                </View>

                {(tab === 'profile' || tab === 'access') && (
                  <View style={styles.accountTabs}>
                    <Button
                      title={localize('Profil')}

                      secondary={tab !== 'profile'}

                      onPress={() => setTab('profile')}

                      disabled={busy}
                    />

                    <Button
                      title="Passwort ändern"

                      secondary={tab !== 'access'}

                      onPress={() => void security()}

                      disabled={busy}
                    />
                  </View>
                )}

                {tab === 'today' ? (
                  <>
                    {auth && me && license?.modules.includes('zeiten') ? (
                      <TimeScreen
                        key={auth + ':today'}
                        token={auth}
                        pending={pendingTime}
                        locationAccount={me.company.code + '.' + me.employee.personnel_number}
                        compact
                      />
                    ) : (
                      tabAllowed('time') && (
                        <View style={styles.hero}>
                          <AppearanceText style={styles.heroTitle}>
                            <InterfaceLabel label={localize('Arbeitszeit')} />
                          </AppearanceText>

                          <AppearanceText style={styles.heroText}>
                            Projekt wählen und Arbeitszeit erfassen.
                          </AppearanceText>

                          <Pressable
                            accessibilityRole="button"

                            style={styles.heroAction}

                            onPress={() => {
                              setStampProject('');

                              setTab('time');
                            }}
                          >
                            <AppearanceText style={styles.heroActionText}>
                              Arbeitszeit öffnen
                            </AppearanceText>
                          </Pressable>
                        </View>
                      )
                    )}
                    {licenseError && (
                      <View style={styles.card}>
                        <AppearanceText style={styles.text}>
                          Ihre Arbeitsbereiche konnten noch nicht geladen werden.
                        </AppearanceText>
                        <Button
                          title="Erneut laden"
                          onPress={() => {
                            if (auth) void load(auth);
                          }}
                        />
                      </View>
                    )}
                    {license && license.modules.length === 0 && !license.closingTime && (
                      <View style={styles.card}>
                        <AppearanceText style={styles.text}>
                          Ihr Konto ist bereit. Sobald der Firmenadmin Apps freischaltet, finden Sie
                          diese hier.
                        </AppearanceText>
                      </View>
                    )}

                    <View style={styles.quickSection}>
                      <AppearanceText style={styles.sectionLabel}>Schnellzugriff</AppearanceText>

                      <View style={styles.quickList}>
                        {(
                          [
                            ['schedule', 'Arbeitsplan', 'Ihre nächsten Einsätze'],

                            ['documents', 'Postfach', 'Nachrichten und Anhänge'],
                            ['payroll', 'Abrechnungen', 'Ihre freigegebenen Gehaltsunterlagen'],

                            ['absences', 'Abwesenheiten', 'Urlaub und Krankmeldung'],

                            ['profile', 'Mein Konto', 'Profil und Passwort'],
                          ] as const
                        )
                          .filter(([id]) => tabAllowed(id))
                          .map(([id, title, hint]) => (
                            <Pressable
                              key={id}

                              accessibilityRole="button"

                              onPress={() => setTab(id)}

                              style={({ pressed }) => [
                                styles.quickRow,
                                pressed && styles.rowPressed,
                              ]}
                            >
                              <View style={styles.quickTop}>
                                <View style={styles.quickIcon}>
                                  <AppIcon name={id === 'payroll' ? 'documents' : id} />
                                </View>
                                <AppIcon name="arrow" />
                              </View>

                              <View style={styles.quickCopy}>
                                <AppearanceText style={styles.quickTitle}>{title}</AppearanceText>

                                <AppearanceText style={styles.quickHint}>{hint}</AppearanceText>
                              </View>
                            </Pressable>
                          ))}
                      </View>
                    </View>
                  </>
                ) : !tabAllowed(tab) ? (
                  <View style={styles.card}>
                    <AppearanceText style={styles.text}>
                      Dieser Bereich ist derzeit nicht verfügbar. Bitte wenden Sie sich an den
                      Firmenadmin.
                    </AppearanceText>
                    <Button title="Zur Übersicht" onPress={() => setTab('today')} />
                  </View>
                ) : tab === 'time' && auth && !license?.modules.includes('zeiten') ? (
                  <FinishTime
                    token={auth}
                    onDone={() => {
                      setTab('today');
                      void load(auth);
                    }}
                  />
                ) : tab === 'time' && auth && me ? (
                  <TimeScreen
                    key={auth + ':' + stampProject}

                    token={auth}

                    pending={pendingTime}
                    locationAccount={me.company.code + '.' + me.employee.personnel_number}

                    preferredProject={stampProject}

                    notificationTarget={notificationTarget ?? undefined}
                  />
                ) : tab === 'schedule' && auth ? (
                  <WorkScheduleScreen
                    key={auth}

                    token={auth}

                    initialWeek={
                      notificationTarget?.area === 'schedule' ? notificationTarget.week : undefined
                    }

                    onStamp={(project) => {
                      if (!license?.modules.includes('zeiten')) {
                        Alert.alert(
                          'Arbeitszeit nicht verfügbar',
                          'Bitte wenden Sie sich an den Firmenadmin.',
                        );
                        return;
                      }
                      setStampProject(project);

                      setTab('time');
                    }}
                  />
                ) : tab === 'payroll' && auth ? (
                  <PayrollScreen
                    key={auth + String(notificationTarget?.id)}
                    token={auth}
                    selectedDocument={
                      notificationTarget?.area === 'payroll' ? notificationTarget.id : undefined
                    }
                  />
                ) : tab === 'documents' && auth ? (
                  <DocumentsScreen
                    key={auth + String(notificationTarget?.id)}
                    token={auth}
                    notificationTarget={
                      notificationTarget?.area === 'documents' ? notificationTarget : undefined
                    }
                  />
                ) : tab === 'absences' && auth ? (
                  <AbsencesScreen
                    key={auth + String(notificationTarget?.id)}
                    token={auth}
                    notificationTarget={
                      notificationTarget?.area === 'absences' ? notificationTarget : undefined
                    }
                  />
                ) : tab === 'profile' ? (
                  <>
                    <Button
                      title={
                        notificationSettings
                          ? 'Mitteilungseinstellungen schließen'
                          : 'Mitteilungseinstellungen'
                      }
                      secondary
                      onPress={() => setNotificationSettings((v) => !v)}
                    />

                    {notificationSettings && auth && <MobileNotificationSettings token={auth} />}

                    <View style={styles.profileSection}>
                      <View style={styles.profileIdentity}>
                        {auth && (
                          <EmployeePhoto
                            key={auth}

                            token={auth}

                            initials={(
                              me.employee.first_name.slice(0, 1) + me.employee.last_name.slice(0, 1)
                            ).toLocaleUpperCase('de-DE')}
                          />
                        )}

                        <View style={styles.profileIdentityText}>
                          <AppearanceText style={styles.cardTitle}>
                            {me.employee.first_name} {me.employee.last_name}
                          </AppearanceText>

                          <AppearanceText style={styles.text}>
                            <InterfaceLabel label={localize('Personal-ID')} />{' '}
                            {me.employee.personnel_number}
                          </AppearanceText>
                        </View>
                      </View>

                      <AppearanceText style={styles.text}>
                        Die Personal-ID bleibt unverändert. Namensänderungen übernimmt Ihr
                        Firmenadmin.
                      </AppearanceText>

                      <View style={styles.profileRow}>
                        <AppearanceText style={styles.label}>
                          <InterfaceLabel label={localize('Geburtsdatum')} />
                        </AppearanceText>

                        <AppearanceText selectable style={styles.text}>
                          {me.employee.date_of_birth?.split('-').reverse().join('.') || '–'}
                        </AppearanceText>
                      </View>

                      {!editingProfile &&
                        contactFields.map(([key, label]) => (
                          <View key={key} style={styles.profileRow}>
                            <AppearanceText style={styles.label}>
                              <InterfaceLabel label={label} />
                            </AppearanceText>

                            <AppearanceText selectable style={styles.text}>
                              {(key === 'country_code'
                                ? countryName(me.employee[key])
                                : me.employee[key]) || '–'}
                            </AppearanceText>
                          </View>
                        ))}

                      {!editingProfile && (
                        <Button
                          title="Kontaktangaben bearbeiten"

                          secondary

                          onPress={() => setEditingProfile(true)}
                        />
                      )}

                      {editingProfile &&
                        contactFields.map(([key, label, keyboard, max]) =>
                          key === 'country_code' ? (
                            <View key={key} style={styles.field}>
                              <AppearanceText style={styles.label}>
                                <InterfaceLabel label={localize('Land')} />
                              </AppearanceText>

                              <Button
                                title={countryName(contacts.country_code) || 'Land auswählen'}

                                secondary

                                onPress={() => {
                                  setCountrySearch('');

                                  setCountryPicker(true);
                                }}
                              />
                            </View>
                          ) : (
                            <Field
                              key={key}

                              label={label}

                              value={contacts[key] ?? ''}

                              keyboard={keyboard}

                              max={max}

                              onChange={(v) => setContacts((c) => ({ ...c, [key]: v }))}
                            />
                          ),
                        )}

                      {editingProfile && (
                        <Button
                          title="Kontaktangaben speichern"

                          disabled={busy}

                          onPress={() =>
                            void work(async () => {
                              await request(
                                '/profile',

                                auth,

                                { ...contacts, version: me.employee.version },

                                'PATCH',
                              );

                              await load(auth!);

                              setEditingProfile(false);

                              setNotice('Kontaktangaben gespeichert.');
                            })
                          }
                        />
                      )}

                      {editingProfile && (
                        <Button
                          title={localize('Abbrechen')}

                          secondary

                          disabled={busy}

                          onPress={() => {
                            show(me);

                            setEditingProfile(false);
                          }}
                        />
                      )}
                    </View>

                    <View style={styles.profileSection}>
                      <AppearanceText style={styles.cardTitle}>Meine Beschäftigung</AppearanceText>

                      {!me.contracts.length ? (
                        <AppearanceText style={styles.text}>
                          Ihre Firma hat noch keine Beschäftigungsdaten hinterlegt.
                        </AppearanceText>
                      ) : (
                        me.contracts.map((c) => (
                          <View key={c.id} style={styles.contract}>
                            <AppearanceText style={styles.label}>
                              {types[c.employment_type]}
                            </AppearanceText>

                            <AppearanceText style={styles.text}>
                              Beginn: {c.valid_from.split('-').reverse().join('.')} ·{' '}
                              {c.valid_until
                                ? 'Ende: ' + c.valid_until.split('-').reverse().join('.')
                                : 'Unbefristet'}
                            </AppearanceText>

                            <AppearanceText style={styles.text}>
                              {Math.floor(c.target_minutes / 60)} Std. {c.target_minutes % 60} Min.
                              pro {c.hours_basis === 'week' ? 'Woche' : 'Monat'}
                            </AppearanceText>

                            {!!c.job_title && (
                              <AppearanceText style={styles.text}>{c.job_title}</AppearanceText>
                            )}

                            {!!c.department && (
                              <AppearanceText style={styles.text}>{c.department}</AppearanceText>
                            )}
                          </View>
                        ))
                      )}
                    </View>
                  </>
                ) : (
                  <>
                    <RecoveryEmail auth={auth} email={me.employee.contact_email} />

                    <View style={styles.card}>
                      <AppearanceText style={styles.cardTitle}>
                        Passwort freiwillig ändern
                      </AppearanceText>

                      <AppearanceText style={styles.text}>
                        Sie können Ihr bisheriges Passwort weiterverwenden oder hier ein
                        persönliches Passwort wählen.
                      </AppearanceText>

                      <Field
                        label="Bisheriges Passwort"

                        value={current}

                        onChange={setCurrent}

                        secure
                      />

                      <Field
                        label="Neues Passwort (12–128 Zeichen)"

                        value={next}

                        onChange={setNext}

                        secure
                      />

                      <Field
                        label="Neues Passwort wiederholen"

                        value={repeat}

                        onChange={setRepeat}

                        secure
                      />

                      <Button
                        title="Passwort ändern"

                        disabled={busy}

                        onPress={() =>
                          void work(async () => {
                            if (next !== repeat)
                              throw new Error('Die neuen Passwörter stimmen nicht überein.');

                            if (next.length < 12)
                              throw new Error(
                                'Das neue Passwort benötigt mindestens zwölf Zeichen.',
                              );

                            const data = { currentPassword: current, newPassword: next };

                            setCurrent('');

                            setNext('');

                            setRepeat('');

                            const r = await request<{ token: string }>(
                              '/auth/password',
                              auth,
                              data,
                            );

                            await adopt(r.token);

                            setSessions([]);

                            setNotice('Passwort geändert. Andere Geräte wurden abgemeldet.');
                          })
                        }
                      />
                    </View>

                    <View style={styles.card}>
                      <AppearanceText style={styles.cardTitle}>Angemeldete Geräte</AppearanceText>

                      <Button
                        title="Sitzungen aktualisieren"

                        secondary

                        disabled={busy}

                        onPress={() => void security()}
                      />

                      {sessions.map((s) => (
                        <View style={styles.contract} key={s.id}>
                          <AppearanceText style={styles.label}>
                            {s.device_label ?? 'Gerät'}

                            {s.current ? ' · dieses Gerät' : ''}
                          </AppearanceText>

                          <AppearanceText style={styles.small}>
                            Angemeldet: {new Date(s.created_at).toLocaleString(interfaceLocale)}
                          </AppearanceText>

                          <Button
                            title={s.current ? 'Dieses Gerät abmelden' : 'Gerät abmelden'}

                            secondary

                            disabled={busy}

                            onPress={() =>
                              void work(async () => {
                                const r = await request<{ current: boolean }>(
                                  '/sessions/' + s.id + '/revoke',

                                  auth,

                                  {},
                                );

                                if (r.current) await clear();
                                else setSessions(sessions.filter((x) => x.id !== s.id));
                              })
                            }
                          />
                        </View>
                      ))}
                    </View>

                    <View style={styles.card}>
                      <AppearanceText style={styles.cardTitle}>Zugangsverlauf</AppearanceText>

                      {!history.length && (
                        <AppearanceText style={styles.text}>
                          Keine Einträge vorhanden.
                        </AppearanceText>
                      )}

                      {!!history.length && (
                        <ScrollView nestedScrollEnabled style={styles.historyList}>
                          {(showHistory ? history : history.slice(0, 5)).map((h, i) => (
                            <AppearanceText style={styles.small} key={i}>
                              {h.action === 'credentials.changed'
                                ? 'Passwort geändert'
                                : h.action === 'credentials.reset'
                                  ? 'Passwort zurückgesetzt'
                                  : h.action === 'credentials.issued'
                                    ? 'Zugang ausgegeben'
                                    : 'Sitzung beendet'}{' '}
                              · {new Date(h.created_at).toLocaleString(interfaceLocale)}
                            </AppearanceText>
                          ))}
                        </ScrollView>
                      )}

                      {history.length > 5 && (
                        <Button
                          title={showHistory ? 'Weniger anzeigen' : 'Mehr anzeigen'}

                          secondary

                          onPress={() => setShowHistory((open) => !open)}
                        />
                      )}
                    </View>
                  </>
                )}
              </>
            )}
          </ScrollView>
          {auth && me && !checking && (
            <View style={styles.bottomNavigation}>
              {(
                [
                  ['today', 'Heute'],
                  ['schedule', 'Plan'],
                  ['documents', 'Postfach'],
                ] as const
              )
                .filter(([id]) => tabAllowed(id))
                .map(([id, label]) => (
                  <Pressable
                    key={id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: tab === id }}
                    onPress={() => {
                      Keyboard.dismiss();
                      setTab(id);
                    }}
                    style={[styles.bottomItem, tab === id && styles.bottomItemActive]}
                  >
                    <AppIcon name={id} />
                    <AppearanceText style={styles.bottomLabel}>{t(label)}</AppearanceText>
                  </Pressable>
                ))}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: menuOpen }}
                onPress={() => {
                  Keyboard.dismiss();
                  setMenuOpen(true);
                }}
                style={styles.bottomItem}
              >
                <AppIcon name="menu" />
                <AppearanceText style={styles.bottomLabel}>{t('Mehr')}</AppearanceText>
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </InterfaceLanguage.Provider>
  );
}

export function App() {
  return (
    <SafeAreaProvider>
      <AppearanceProvider>
        <Shell />
      </AppearanceProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  profileIdentity: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 8 },

  profileIdentityText: { flex: 1 },

  profilePhoto: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#eee5f7' },

  photoPlaceholder: { alignItems: 'center', justifyContent: 'center' },

  photoInitials: { color: '#542d86', fontSize: 30, fontWeight: '700' },

  flex: { flex: 1 },

  safe: { flex: 1, backgroundColor: mobileColors.canvas },

  header: {
    paddingHorizontal: 20,

    paddingVertical: 10,

    flexDirection: 'row',

    alignItems: 'center',

    justifyContent: 'space-between',

    backgroundColor: '#fff',

    borderBottomWidth: 1,

    borderBottomColor: '#ebe4f2',
  },

  bottomNavigation: {
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: mobileColors.border,
    backgroundColor: mobileColors.surface,
  },
  bottomItem: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingHorizontal: 3,
    paddingVertical: 4,
    gap: 3,
  },
  bottomItemActive: { backgroundColor: mobileColors.brandSoft },
  bottomLabel: { color: mobileColors.text, fontSize: 12, fontWeight: '600', textAlign: 'center' },

  logoFrame: { width: 80, height: 44, borderRadius: 12, overflow: 'hidden' },
  logo: { width: '100%', height: '100%' },
  firstAccess: {
    gap: 8,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#f3edf9',
  },
  drawerPreferences: { marginTop: 12, gap: 8 },
  drawerSettingsBody: { padding: 12, gap: 10, borderRadius: 14, backgroundColor: '#f6f1fb' },
  languageChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  languageChoice: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#ded2e8',
    backgroundColor: '#ffffff',
  },
  languageChoiceActive: { backgroundColor: '#eee6f6', borderColor: '#64358d' },

  content: { padding: 16, gap: 16, paddingBottom: 32, flexGrow: 1 },

  title: {
    fontSize: 29,
    lineHeight: 35,
    fontWeight: '700',
    letterSpacing: -0.7,
    color: mobileColors.text,
  },

  eyebrow: { fontSize: 13, color: mobileColors.muted, fontWeight: '600' },

  text: { fontSize: 15, lineHeight: 22, color: mobileColors.muted },

  small: { fontSize: 13, lineHeight: 21, color: '#756783', marginTop: 10 },

  card: { ...mobileCard, gap: 14 },

  cardTitle: { fontSize: 20, fontWeight: '700', color: '#392449' },

  accountTabs: {
    gap: 8,

    padding: 10,

    borderRadius: 18,

    backgroundColor: '#fff',

    borderWidth: 1,

    borderColor: '#e8e1ef',
  },

  profileSection: { gap: 12, paddingVertical: 8 },

  profileRow: {
    paddingVertical: 9,

    borderBottomWidth: StyleSheet.hairlineWidth,

    borderBottomColor: '#dcd2e7',
  },

  historyList: { height: 160 },

  heroAction: {
    minHeight: 48,

    backgroundColor: '#fff',

    borderRadius: 12,

    alignItems: 'center',

    justifyContent: 'center',

    paddingHorizontal: 12,
  },

  heroActionText: { color: '#542d86', fontSize: 16, fontWeight: '700' },

  hero: { backgroundColor: mobileColors.brandDark, borderRadius: 20, padding: 22, gap: 14 },

  heroTitle: { color: '#fff', fontSize: 23, lineHeight: 29, fontWeight: '700' },

  heroText: { color: '#eee5f9', fontSize: 14, lineHeight: 20 },

  field: { gap: 8, marginBottom: 10 },

  label: { fontSize: 15, fontWeight: '600', color: '#40304d' },

  inputRow: {
    flexDirection: 'row',

    alignItems: 'center',

    borderWidth: 1,

    borderColor: '#d9cde6',

    borderRadius: 10,

    backgroundColor: '#fff',
  },

  input: {
    minWidth: 0,

    flex: 1,

    minHeight: 48,

    paddingHorizontal: 12,

    paddingVertical: 10,

    fontSize: 16,

    color: '#30203e',
  },

  eye: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 10 },

  eyeText: { fontSize: 12, color: '#542d86', fontWeight: '600' },

  error: {
    backgroundColor: '#fff0f0',

    color: '#882c34',

    padding: 16,

    borderRadius: 10,

    lineHeight: 22,
  },

  notice: {
    backgroundColor: '#eaf6ed',

    color: '#285b38',

    padding: 16,

    borderRadius: 10,

    lineHeight: 22,
  },

  menuToggle: {
    minWidth: 48,

    minHeight: 48,

    alignItems: 'center',

    justifyContent: 'center',

    borderRadius: 12,

    backgroundColor: '#f3edf9',
  },

  headerSpacer: { width: 48 },

  pageHeading: { gap: 4, paddingHorizontal: 2, paddingVertical: 5 },

  drawerBackdrop: { flex: 1, backgroundColor: '#21152b83' },

  drawer: {
    width: '90%',

    maxWidth: 380,

    flex: 1,

    backgroundColor: '#fff',

    borderTopRightRadius: 24,

    borderBottomRightRadius: 24,

    overflow: 'hidden',
  },

  drawerHeader: {
    flexDirection: 'row',

    alignItems: 'center',

    justifyContent: 'space-between',

    paddingHorizontal: 20,

    paddingTop: 12,

    paddingBottom: 16,
  },

  drawerTitle: { fontSize: 24, fontWeight: '700', letterSpacing: -0.4, color: '#30203e' },

  drawerIdentity: {
    flexDirection: 'row',

    alignItems: 'center',

    gap: 12,

    padding: 16,

    marginHorizontal: 16,

    marginBottom: 12,

    borderRadius: 16,

    backgroundColor: '#f6f1fb',
  },

  drawerAvatar: {
    width: 46,

    height: 46,

    borderRadius: 14,

    backgroundColor: '#e8dcf3',

    justifyContent: 'center',

    alignItems: 'center',
  },

  drawerInitials: { color: '#542d86', fontSize: 18, fontWeight: '700' },

  identityCopy: { flex: 1, minWidth: 0, gap: 5 },

  drawerName: { fontSize: 15, fontWeight: '700', color: '#38234b', flexShrink: 1 },

  drawerCompany: { fontSize: 12, lineHeight: 18, color: mobileColors.muted },
  drawerProfileLink: { fontSize: 12, lineHeight: 18, color: mobileColors.brand, fontWeight: '700' },
  drawerSettingsToggle: {
    minHeight: 48,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: mobileColors.border,
    borderRadius: 12,
    backgroundColor: '#f6f1fb',
  },

  drawerItems: { paddingHorizontal: 14, paddingBottom: 16, gap: 5 },

  drawerGroup: {
    fontSize: 10,

    fontWeight: '700',

    letterSpacing: 1.3,

    color: mobileColors.muted,

    paddingHorizontal: 12,

    paddingTop: 16,

    paddingBottom: 8,
  },

  drawerItem: {
    minHeight: 52,

    paddingHorizontal: 12,

    paddingVertical: 10,

    flexDirection: 'row',

    alignItems: 'center',

    gap: 13,

    borderRadius: 14,
  },

  drawerItemActive: {
    backgroundColor: '#eee6f6',
    borderStartWidth: 3,
    borderStartColor: '#64358d',
    paddingStart: 9,
  },

  drawerIcon: {
    width: 38,

    height: 38,

    alignItems: 'center',

    justifyContent: 'center',

    borderRadius: 11,

    backgroundColor: '#faf7fd',
  },

  drawerIconActive: { backgroundColor: '#e4d6f2' },

  drawerItemText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    color: mobileColors.text,
    flexShrink: 1,
  },

  drawerItemTextActive: { color: '#542d86', fontWeight: '700' },

  activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#8055ac' },

  drawerFooter: {
    marginHorizontal: 16,

    paddingVertical: 10,

    borderTopWidth: 1,

    borderTopColor: '#eee7f3',
  },

  logoutIcon: {
    width: 38,

    height: 38,

    alignItems: 'center',

    justifyContent: 'center',

    borderRadius: 11,

    backgroundColor: '#fff2f5',
  },

  logoutText: { fontSize: 15, fontWeight: '600', color: '#a22b46' },

  rowPressed: { opacity: 0.65 },

  disabled: { opacity: 0.45 },

  quickSection: { gap: 12 },

  sectionLabel: { fontSize: 16, fontWeight: '700', color: '#42304f', paddingHorizontal: 3 },

  quickList: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  quickRow: {
    ...mobileCard,
    flexBasis: '46%',
    flexGrow: 1,
    minWidth: 130,
    minHeight: 116,
    padding: 12,
    gap: 10,
  },
  quickTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  quickIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: mobileColors.brandSoft,
  },
  quickCopy: { minWidth: 0, gap: 4 },
  quickTitle: { fontSize: 15, fontWeight: '700', color: mobileColors.text },
  quickHint: { fontSize: 12, lineHeight: 17, color: mobileColors.muted },

  tabs: {
    paddingHorizontal: 16,

    paddingVertical: 6,

    backgroundColor: '#fff',

    borderBottomWidth: StyleSheet.hairlineWidth,

    borderBottomColor: '#ded2e8',
  },

  tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10 },

  tabActive: { backgroundColor: '#eee4f7' },

  tabText: { color: '#542d86', fontWeight: '600' },

  contract: { paddingVertical: 14, borderTopWidth: 1, borderTopColor: '#eee7f4', gap: 5 },
});

const baseAppearanceStyles = styles;
