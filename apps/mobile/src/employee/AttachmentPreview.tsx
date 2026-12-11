import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { WebView } from 'react-native-webview';
import { AppearanceText } from './AppearanceText';
import { ActionButton } from './ActionButton';
import { requestBytes } from './api';
import { mobileColors } from './mobileTheme';
import { useAppearanceStyles } from './MobileAppearance';

type PreviewMime = 'application/pdf' | 'image/png' | 'image/jpeg';
export type MobileAttachment = {
  name: string;
  path: string;
  mimeType: PreviewMime;
  byteSize?: number;
};
const viewerUrl = 'https://team.reluvoai.com/attachment-viewer.html';
const extensions: Record<PreviewMime, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

export function AttachmentPreview({
  token,
  file,
  onClose,
}: {
  token: string;
  file: MobileAttachment;
  onClose: () => void;
}) {
  const s = useAppearanceStyles(styles);
  const viewer = useRef<WebView<unknown>>(null);
  const [ready, setReady] = useState(false);
  const [revision, retry] = useState(0);
  const [loaded, setLoaded] = useState<{ uri: string; base64: string | null }>();
  const [error, setError] = useState('');
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let active = true;
    let folder: Directory | undefined;
    setLoaded(undefined);
    setReady(false);
    setError('');
    async function load() {
      const bytes = await requestBytes(file.path, token);
      if (!active) return;
      if (!bytes.byteLength || (file.byteSize !== undefined && file.byteSize !== bytes.byteLength))
        throw Error('Die Datei konnte nicht vollständig geladen werden.');
      folder = new Directory(Paths.cache, 'reluvo-preview-' + randomUUID());
      folder.create();
      const extension = '.' + extensions[file.mimeType];
      const name = file.name.replace(/[^\p{L}\p{N}_. -]/gu, '_').slice(0, 100);
      const local = new File(
        folder,
        name.toLowerCase().endsWith(extension) && name.length > extension.length
          ? name
          : 'Anhang' + extension,
      );
      local.create();
      local.write(new Uint8Array(bytes));
      const base64 = file.mimeType === 'application/pdf' ? await local.base64() : null;
      if (active) setLoaded({ uri: local.uri, base64 });
    }
    void load().catch((issue: unknown) => {
      if (active)
        setError(
          issue instanceof Error ? issue.message : 'Die Datei konnte nicht geöffnet werden.',
        );
    });
    return () => {
      active = false;
      try {
        if (folder?.exists) folder.delete();
      } catch {
        // The operating system may already have cleared the cache.
      }
    };
  }, [file, token, revision]);

  useEffect(() => {
    if (ready && loaded?.base64)
      viewer.current?.injectJavaScript(
        'window.reluvoShowPdf && window.reluvoShowPdf(' +
          JSON.stringify(loaded.base64) +
          '); true;',
      );
  }, [loaded, ready]);

  async function share() {
    if (!loaded || sharing) return;
    setSharing(true);
    try {
      if (!(await isAvailableAsync())) throw Error('Teilen ist auf diesem Gerät nicht verfügbar.');
      await shareAsync(loaded.uri, { mimeType: file.mimeType, dialogTitle: file.name });
    } catch (issue) {
      Alert.alert(
        'Datei teilen',
        issue instanceof Error ? issue.message : 'Die Datei konnte nicht geteilt werden.',
      );
    } finally {
      setSharing(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.screen}>
        <View style={s.header}>
          <AppearanceText accessibilityRole="header" numberOfLines={2} style={s.title}>
            {file.name}
          </AppearanceText>
          <View style={s.actions}>
            <ActionButton label="Schließen" quiet onPress={onClose} />
            <ActionButton
              label="Teilen"
              quiet
              disabled={!loaded || sharing}
              onPress={() => void share()}
            />
          </View>
        </View>
        {error ? (
          <View style={s.message}>
            <AppearanceText accessibilityRole="alert" style={s.text}>
              {error}
            </AppearanceText>
            <ActionButton
              label="Erneut versuchen"
              quiet
              onPress={() => retry((value) => value + 1)}
            />
          </View>
        ) : !loaded ? (
          <View style={s.message}>
            <AppearanceText accessibilityLiveRegion="polite" style={s.text}>
              Vorschau wird geladen …
            </AppearanceText>
          </View>
        ) : file.mimeType === 'application/pdf' ? (
          <WebView<unknown>
            ref={viewer}
            source={{ uri: viewerUrl }}
            originWhitelist={['https://team.reluvoai.com']}
            onShouldStartLoadWithRequest={(navigation) => navigation.url === viewerUrl}
            onMessage={({ nativeEvent }) => {
              if (nativeEvent.data === 'reluvo:pdf-ready') setReady(true);
            }}
            onError={() => setError('Die PDF-Vorschau konnte nicht geladen werden.')}
            onHttpError={() => setError('Die PDF-Vorschau ist momentan nicht verfügbar.')}
            allowFileAccess={false}
            setSupportMultipleWindows={false}
            style={s.viewer}
          />
        ) : (
          <Image
            accessibilityLabel={file.name}
            source={{ uri: loaded.uri }}
            resizeMode="contain"
            style={s.image}
            onError={() => setError('Das Bild konnte nicht angezeigt werden.')}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: mobileColors.canvas },
  header: {
    gap: 8,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: mobileColors.border,
    backgroundColor: mobileColors.surface,
  },
  title: { color: mobileColors.text, fontSize: 16, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  message: { padding: 16, gap: 12 },
  text: { color: mobileColors.text },
  viewer: { flex: 1, backgroundColor: mobileColors.canvas },
  image: { flex: 1, width: '100%' },
});
