import { AppearanceText, AppearanceInput } from './AppearanceText';
import { useAppearanceStyles } from './MobileAppearance';
import { useInterfaceText } from '../InterfaceLanguage';
import { InterfaceLabel } from '../InterfaceLanguage';
import type { NotificationTarget } from '../../../../packages/api-client/notifications';
import { mobileCard } from './mobileTheme';
import * as ImagePicker from 'expo-image-picker';
import { preparePhotoAttachment } from './photo-attachment';
import { ActionButton } from './ActionButton';
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { getDocumentAsync, type DocumentPickerAsset } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import {
  documentDate,
  documentMessage,
  documentMessageParts,
  fileLimit,
  fileSize,
  fileTypes,
  type DocumentList,
  type DocumentTransfer,
} from '../../../../packages/api-client/documents';
import { request, requestBytes, uploadDocument } from './api';

function Action({
  label,
  run,
  disabled,
  quiet,
}: {
  label: string;
  run: () => void;
  disabled?: boolean;
  quiet?: boolean;
}) {
  return <ActionButton label={label} onPress={run} disabled={disabled} quiet={quiet} />;
}
export default function DocumentsScreen({
  token,
  notificationTarget,
}: {
  token: string;
  notificationTarget?: NotificationTarget | undefined;
}) {
  const styles = useAppearanceStyles(baseAppearanceStyles);
  const { localize } = useInterfaceText();

  const [direction, setDirection] = useState(notificationTarget ? '' : 'admin_to_employee');
  const [archived, setArchived] = useState(notificationTarget?.archived ?? false);
  const [compose, setCompose] = useState(false);
  const [preview, setPreview] = useState<{ id: string; uri: string } | null>(null);
  const [opened, setOpened] = useState<string | null>(notificationTarget?.id ?? null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [list, setList] = useState<DocumentList | null>(null);
  const [file, setFile] = useState<DocumentPickerAsset | null>(null);
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState('');
  const subjectPrefix = subject.trim() ? `Betreff: ${subject.trim()}\n\n` : '';
  const messageLimit = 1000 - subjectPrefix.length;
  const [busy, setBusy] = useState(false);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const pending = useRef('');
  const working = useRef(false);
  const mounted = useRef(false);
  const selectedFile = useRef<DocumentPickerAsset | null>(null);

  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(''), 5000);
    return () => clearTimeout(timeout);
  }, [message]);

  useEffect(() => {
    return () => {
      if (!preview) return;
      try {
        new File(preview.uri).delete();
      } catch {
        /* Cache may already be empty. */
      }
    };
  }, [preview]);

  function removeAttachment() {
    releaseFile(selectedFile.current);
    selectedFile.current = null;
    setFile(null);
    pending.current = '';
  }

  function releaseFile(item: Pick<DocumentPickerAsset, 'uri'> | null, keepUri?: string) {
    if (!item || item.uri === keepUri || !item.uri.startsWith(Paths.cache.uri)) return;
    try {
      const cached = new File(item.uri);
      if (cached.exists) cached.delete();
    } catch {
      /* Das Betriebssystem kann den Cache bereits geleert haben. */
    }
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!working.current) releaseFile(selectedFile.current);
    };
  }, []);
  useEffect(() => {
    let current = true;
    setList(null);
    setListError('');
    const query = new URLSearchParams({
      ...(notificationTarget ? { id: notificationTarget.id } : {}),
      page: String(page),
      direction,
      archived: String(archived),
    });
    request<DocumentList>('/documents?' + query, token)
      .then((data) => {
        if (current) setList(data);
      })
      .catch((e: Error) => {
        if (current) setListError(e.message);
      });
    return () => {
      current = false;
    };
  }, [direction, page, revision, token, archived]);

  async function perform(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
      else releaseFile(selectedFile.current);
    }
  }
  function acceptAttachment(item: DocumentPickerAsset) {
    if (!mounted.current) {
      releaseFile(item);
      return;
    }
    if (selectedFile.current?.uri !== item.uri) releaseFile(selectedFile.current);
    selectedFile.current = item;
    setFile(item);
    pending.current = '';
  }
  function selectPhoto() {
    return perform(async () => {
      let chosen: ImagePicker.ImagePickerResult;
      try {
        chosen = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          allowsMultipleSelection: false,
          preferredAssetRepresentationMode:
            ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
          quality: 1,
          exif: false,
          base64: false,
        });
      } catch {
        throw new Error('Die Fotogalerie konnte nicht geöffnet werden. Bitte versuche es erneut.');
      }
      if (chosen.canceled) return;
      const photo = chosen.assets[0];
      if (!photo) throw new Error('Bitte ein Foto auswählen.');
      if (!mounted.current) {
        releaseFile(photo, selectedFile.current?.uri);
        return;
      }
      setPreparingPhoto(true);
      try {
        const attachment = await preparePhotoAttachment(photo);
        acceptAttachment(attachment);
      } finally {
        releaseFile(photo, selectedFile.current?.uri);
        if (mounted.current) setPreparingPhoto(false);
      }
    });
  }
  function selectFile() {
    return perform(async () => {
      const chosen = await getDocumentAsync({
        type: fileTypes,
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (chosen.canceled) return;
      const item = chosen.assets[0];
      if (
        !item ||
        (item.size !== undefined && (item.size < 1 || item.size > fileLimit)) ||
        !/\.(pdf|jpe?g|png)$/i.test(item.name)
      ) {
        releaseFile(item ?? null, selectedFile.current?.uri);
        throw new Error('Bitte eine PDF-, JPG- oder PNG-Datei bis 10 MB auswählen.');
      }
      const local = new File(item.uri);
      if (!local.exists || local.size < 1 || local.size > fileLimit) {
        releaseFile(item, selectedFile.current?.uri);
        throw new Error('Bitte eine PDF-, JPG- oder PNG-Datei bis 10 MB auswählen.');
      }
      acceptAttachment({
        ...item,
        size: local.size,
        mimeType: /\.pdf$/i.test(item.name)
          ? 'application/pdf'
          : /\.png$/i.test(item.name)
            ? 'image/png'
            : 'image/jpeg',
      });
    });
  }
  function send() {
    return perform(async () => {
      const messageText = documentMessage(subject, note);
      if (!file && !messageText.trim()) return;
      if (messageText.length > 1000)
        throw new Error('Bitte Betreff oder Nachricht kürzen (zusammen höchstens 1.000 Zeichen).');
      if (!pending.current) pending.current = randomUUID();
      if (file) {
        const attachment = new File(file.uri);
        if (!attachment.exists)
          throw new Error(
            'Die ausgewählte Datei ist nicht mehr verfügbar. Bitte erneut auswählen.',
          );
        await uploadDocument(
          token,
          attachment.uri,
          {
            requestId: pending.current,
            filename: file.name,
            note: messageText,
          },
          file.mimeType,
        );
      } else {
        await request('/documents', token, { requestId: pending.current, note: messageText });
      }
      removeAttachment();
      setSubject('');
      setNote('');
      pending.current = '';
      setMessage('Nachricht an die Firmenadministration gesendet.');
      setCompose(false);
      setArchived(false);
      setDirection('employee_to_admin');
      setPage(1);
      setRevision((value) => value + 1);
    });
  }
  async function openDocument(item: DocumentTransfer) {
    setOpened(item.id);
    if (!item.media_type?.startsWith('image/') || item.byte_size === null) return;
    await perform(async () => {
      const bytes = await requestBytes('/documents/' + item.id + '/file', token);
      if (bytes.byteLength !== item.byte_size || bytes.byteLength > fileLimit)
        throw new Error('Das Bild konnte nicht vollständig geladen werden.');
      const local = new File(
        Paths.cache,
        'reluvo-preview-' + randomUUID() + (item.media_type === 'image/png' ? '.png' : '.jpg'),
      );
      local.create();
      await local.write(new Uint8Array(bytes));
      const uri = local.uri;
      setPreview({ id: item.id, uri });
    });
  }

  function download(item: DocumentTransfer) {
    const { original_filename, media_type, byte_size } = item;
    if (!original_filename || !media_type || byte_size === null) return;
    return perform(async () => {
      if (!(await isAvailableAsync()))
        throw new Error('Dateien können auf diesem Gerät gerade nicht geöffnet werden.');
      const buffer = await requestBytes('/documents/' + item.id + '/file', token);
      if (buffer.byteLength !== item.byte_size || buffer.byteLength > fileLimit)
        throw new Error('Die Datei konnte nicht vollständig geladen werden.');
      const folder = new Directory(Paths.cache, 'reluvo-document-' + randomUUID());
      try {
        folder.create();
        const local = new File(folder, original_filename);
        local.create();
        await local.write(new Uint8Array(buffer));
        await shareAsync(local.uri, {
          mimeType: media_type,
          dialogTitle: 'Dokument öffnen oder speichern',
        });
      } finally {
        if (folder.exists) folder.delete();
      }
    });
  }
  return (
    <View style={styles.stack}>
      {error ? (
        <AppearanceText style={styles.error} accessibilityRole="alert">
          {error}
        </AppearanceText>
      ) : null}
      {message ? (
        <AppearanceText style={styles.text} accessibilityLiveRegion="polite">
          {message}
        </AppearanceText>
      ) : null}
      <Action
        label={compose ? 'Verfassen schließen' : 'Neue Sendung'}
        quiet={compose}
        disabled={busy}
        run={() => setCompose((open) => !open)}
      />
      {compose && (
        <View style={styles.card}>
          <AppearanceText style={styles.heading}>Nachricht an die Firma</AppearanceText>
          <AppearanceText style={styles.label}>
            <InterfaceLabel label={localize('Betreff')} />
          </AppearanceText>
          <AppearanceInput
            value={subject}
            onChangeText={(value) => {
              setSubject(value);
              pending.current = '';
            }}
            style={styles.input}
            editable={!busy}
            accessibilityLabel={localize('Betreff')}
            placeholder={localize('Betreff eingeben')}
            maxLength={160}
          />
          <AppearanceText style={styles.text}>PDF, JPG und PNG bis 10 MB.</AppearanceText>
          <AppearanceText style={styles.label}>Anhang</AppearanceText>
          <View style={styles.attachmentSources}>
            <View style={styles.attachmentSource}>
              <Action label="Dateien" disabled={busy} quiet run={() => void selectFile()} />
            </View>
            <View style={styles.attachmentSource}>
              <Action label="Galerie" disabled={busy} quiet run={() => void selectPhoto()} />
            </View>
          </View>
          {preparingPhoto && (
            <AppearanceText style={styles.text} accessibilityLiveRegion="polite">
              Foto wird vorbereitet …
            </AppearanceText>
          )}
          {file && (
            <AppearanceText style={styles.text}>
              {file.name}
              {file.size ? ' · ' + fileSize(file.size) : ''}
            </AppearanceText>
          )}
          {file && /\.(jpe?g|png)$/i.test(file.name) && (
            <Image
              source={{ uri: file.uri }}
              style={styles.attachmentPreview}
              resizeMode="contain"
              resizeMethod="resize"
              accessibilityLabel="Ausgewählter Bildanhang"
            />
          )}
          {file && <Action label="Anhang entfernen" quiet disabled={busy} run={removeAttachment} />}
          <AppearanceText style={styles.label}>
            <InterfaceLabel label={localize('Nachricht')} />
          </AppearanceText>
          <AppearanceInput
            value={note}
            onChangeText={(value) => {
              setNote(value);
              pending.current = '';
            }}
            style={[styles.input, styles.messageInput]}
            editable={!busy}
            accessibilityLabel={localize('Nachricht')}
            placeholder={localize('Nachricht schreiben …')}
            scrollEnabled
            multiline
            maxLength={messageLimit}
          />
          <Action
            label="Senden"
            disabled={busy || (!file && !subject.trim() && !note.trim())}
            run={() => void send()}
          />
        </View>
      )}
      <View style={styles.mailbox}>
        <Action
          label={archived ? 'Zum Postfach' : 'Papierkorb öffnen'}
          quiet
          disabled={busy}
          run={() => {
            setOpened(null);
            setPreview(null);
            setPage(1);
            setArchived((value) => !value);
          }}
        />
        <View style={styles.filters}>
          {(
            [
              ['admin_to_employee', 'Posteingang'],
              ['employee_to_admin', 'Gesendet'],
              ['', 'Alle'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityState={{ selected: direction === key }}
              onPress={() => {
                setOpened(null);
                setDirection(key);
                setPage(1);
              }}
              style={[styles.chip, direction === key && styles.selected]}
            >
              <AppearanceText style={styles.quietText}>{label}</AppearanceText>
            </Pressable>
          ))}
        </View>
        {listError ? (
          <AppearanceText style={styles.error} accessibilityRole="alert">
            {listError}
          </AppearanceText>
        ) : null}
        {!list && !listError && (
          <AppearanceText style={styles.text}>Sendungen werden geladen …</AppearanceText>
        )}
        {list && !list.items.length && (
          <AppearanceText style={styles.text}>
            Für diese Auswahl gibt es keine Sendungen.
          </AppearanceText>
        )}
        {list?.items.map((item) => {
          const content = documentMessageParts(item.note);
          return (
            <View style={styles.record} key={item.id}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: opened === item.id }}
                style={styles.mailRow}
                disabled={busy}
                onPress={() => {
                  if (opened === item.id) {
                    setOpened(null);
                    setPreview(null);
                  } else void openDocument(item);
                }}
              >
                <AppearanceText style={styles.label} numberOfLines={1}>
                  {item.sender_name}
                </AppearanceText>
                <AppearanceText style={styles.subject} numberOfLines={1}>
                  {content.subject || item.original_filename || 'Nachricht'}
                </AppearanceText>
                <AppearanceText style={styles.text}>
                  {documentDate(item.sent_at, item.timezone)}
                  {item.byte_size ? ' · ' + fileSize(item.byte_size) : ''}
                </AppearanceText>
                {content.body && opened !== item.id && (
                  <AppearanceText style={styles.text} numberOfLines={1}>
                    {content.body}
                  </AppearanceText>
                )}
              </Pressable>
              {opened === item.id && (
                <View style={styles.mailDetail}>
                  {preview?.id === item.id && (
                    <Image
                      source={{ uri: preview.uri }}
                      style={styles.imagePreview}
                      resizeMode="contain"
                      accessibilityLabel={item.original_filename ?? 'Bildanhang'}
                    />
                  )}
                  {archived && (
                    <Action
                      label="Endgültig löschen"
                      quiet
                      disabled={busy}
                      run={() =>
                        Alert.alert(
                          'Endgültig löschen?',
                          'Die Sendung wird aus Ihrem Postfach gelöscht.',
                          [
                            { text: 'Abbrechen', style: 'cancel' },
                            {
                              text: 'Löschen',
                              style: 'destructive',
                              onPress: () =>
                                void perform(async () => {
                                  await request(
                                    '/documents/' + item.id + '/mailbox',
                                    token,
                                    { revision: item.revision },
                                    'DELETE',
                                  );
                                  setOpened(null);
                                  setPreview(null);
                                  setPage(1);
                                  setRevision((value) => value + 1);
                                  setMessage('Sendung aus Ihrem Postfach gelöscht.');
                                }),
                            },
                          ],
                        )
                      }
                    />
                  )}
                  <Action
                    label={archived ? 'Wiederherstellen' : 'In den Papierkorb'}
                    quiet
                    disabled={busy}
                    run={() =>
                      void perform(async () => {
                        await request(
                          '/documents/' + item.id + '/archive',
                          token,
                          { archive: !archived, revision: item.revision },
                          'PATCH',
                        );
                        setOpened(null);
                        setPreview(null);
                        setPage(1);
                        setRevision((value) => value + 1);
                        setMessage(
                          archived
                            ? 'Sendung wiederhergestellt.'
                            : 'Sendung in den Papierkorb verschoben.',
                        );
                      })
                    }
                  />
                  {content.body && (
                    <AppearanceText style={styles.text}>{content.body}</AppearanceText>
                  )}
                  {item.original_filename && (
                    <View style={styles.fileCard}>
                      <View style={styles.fileBadge}>
                        <AppearanceText style={styles.fileBadgeText}>
                          {item.media_type === 'application/pdf' ? 'PDF' : 'BILD'}
                        </AppearanceText>
                      </View>
                      <View style={styles.fileInfo}>
                        <AppearanceText style={styles.label} numberOfLines={2}>
                          {item.original_filename}
                        </AppearanceText>
                        <AppearanceText style={styles.fileHint}>
                          {item.byte_size ? fileSize(item.byte_size) + ' · ' : ''}Öffnen oder
                          speichern
                        </AppearanceText>
                      </View>
                      <Action
                        label={localize('Öffnen')}
                        quiet
                        disabled={busy}
                        run={() => void download(item)}
                      />
                    </View>
                  )}
                </View>
              )}
            </View>
          );
        })}
        {list && (page > 1 || list.hasNext) && (
          <View style={styles.filters}>
            <Action
              label={localize('Zurück')}
              quiet
              disabled={page <= 1}
              run={() => setPage(page - 1)}
            />
            <Action
              label={localize('Weiter')}
              quiet
              disabled={!list.hasNext}
              run={() => setPage(page + 1)}
            />
          </View>
        )}
        <Action
          label={localize('Aktualisieren')}
          quiet
          disabled={busy}
          run={() => setRevision((value) => value + 1)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  attachmentSources: { flexDirection: 'row', gap: 8 },
  attachmentSource: { flex: 1 },
  attachmentPreview: { width: '100%', height: 160, borderRadius: 10, backgroundColor: '#f3edf9' },
  card: { ...mobileCard, gap: 10 },
  heading: { fontSize: 19, fontWeight: '700', color: '#281a39' },
  label: { fontSize: 14, fontWeight: '700', color: '#38224f' },
  text: { fontSize: 14, lineHeight: 20, color: '#51475e' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#dacde5',
    borderRadius: 9,
    padding: 10,
    color: '#281a39',
    textAlignVertical: 'top',
  },
  messageInput: { minHeight: 180, maxHeight: 280, lineHeight: 22 },
  quietText: { color: '#542d86' },
  error: { color: '#a12b43' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 8, padding: 9, borderWidth: 1, borderColor: '#e8e1ef' },
  selected: { backgroundColor: '#f3edf9', borderColor: '#6935a8' },
  mailbox: { gap: 10 },
  mailRow: { minHeight: 72, paddingVertical: 10, gap: 3 },
  imagePreview: { width: '100%', height: 160, borderRadius: 10, backgroundColor: '#f3edf9' },
  mailDetail: { paddingBottom: 12, gap: 10 },
  fileCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e8e1ef',
    borderRadius: 12,
    backgroundColor: '#faf7fd',
    minHeight: 76,
  },
  fileBadge: {
    width: 42,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#eee4f7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileBadgeText: { color: '#542d86', fontSize: 11, fontWeight: '700' },
  fileInfo: { flex: 1, minWidth: 100, gap: 4 },
  fileHint: { color: '#665974', fontSize: 12, lineHeight: 18 },
  subject: { color: '#30203e', fontSize: 16, fontWeight: '600' },
  record: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#eee6f4', gap: 4 },
});

const baseAppearanceStyles = styles;
