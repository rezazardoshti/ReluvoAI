import { AttachmentPreview } from '../../AttachmentPreview';
import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  documentDate,
  documentMessage,
  documentMessageParts,
  documentDirection,
  fileLimit,
  fileSize,
  type DocumentEntry,
  type DocumentList,
  type DocumentTransfer,
} from '../../../../../packages/api-client/documents';
import { useCompanyId, useCompanyManagement, useManagementApi } from '../../CompanyContext';
import './documents.css';

type Recipient = Pick<DocumentEntry, 'first_name' | 'last_name' | 'personnel_number'> & {
  id: string;
};
const personName = (person: Recipient) =>
  person.first_name + ' ' + person.last_name + ' · ' + person.personnel_number;

function MailDialog({
  open,
  title,
  busy = false,
  close,
  children,
}: {
  open: boolean;
  title: string;
  busy?: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const { localize } = useInterfaceText();

  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const opener = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    if (element && !element.open) element.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      element?.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);
  return createPortal(
    <div className="documents-module">
      <dialog
        ref={dialog}
        className="documents-dialog"
        aria-labelledby={titleId}
        aria-busy={busy}
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) close();
        }}
      >
        <header className="documents-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button className="button" type="button" disabled={busy} onClick={close}>
            <InterfaceLabel label={localize('Schließen')} />
          </button>
        </header>
        <div className="documents-dialog-content documents-stack">{children}</div>
      </dialog>
    </div>,
    document.body,
  );
}

function SendForm({
  base,
  onSent,
  onBusyChange,
}: {
  base: string;
  onSent: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const [search, setSearch] = useState('');
  const [employees, setEmployees] = useState<Recipient[]>([]);
  const [selected, setSelected] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState('');
  const messageLimit = 1000 - (subject.trim() ? subject.trim().length + 11 : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searchError, setSearchError] = useState('');
  const requestId = useRef('');
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api<{ items: Recipient[] }>(base + '/recipients?' + new URLSearchParams({ q: search }))
        .then((data) => {
          if (active) {
            setEmployees(data.items);
            setSearchError('');
          }
        })
        .catch((e: Error) => {
          if (active) setSearchError(e.message);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, base, search]);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy || !selected || (!file && !subject.trim() && !note.trim())) return;
    const messageText = documentMessage(subject, note);
    if (messageText.length > 1000) {
      setError('Bitte Betreff oder Nachricht kürzen (zusammen höchstens 1.000 Zeichen).');
      return;
    }
    if (file && (!file.size || file.size > fileLimit || !/\.(pdf|jpe?g|png)$/i.test(file.name))) {
      setError('Bitte eine PDF-, JPG- oder PNG-Datei bis 10 MB auswählen.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const data = new FormData();
      data.set('employeeId', selected);
      if (file) data.set('filename', file.name);
      data.set('note', messageText);
      data.set('requestId', requestId.current);
      if (file) data.set('file', file);
      await api(base, data);
      requestId.current = '';
      setFile(null);
      setSubject('');
      setNote('');
      if (picker.current) picker.current.value = '';
      onSent();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="documents-stack" onSubmit={(event) => void send(event)}>
      <div className="documents-recipient-fields">
        <label>
          <InterfaceLabel label={localize('Mitarbeiter suchen')} />
          <input
            type="search"
            placeholder={localize('Name oder Personal-ID')}
            value={search}
            maxLength={180}
            disabled={busy}
            onChange={(e) => {
              requestId.current = '';
              setSelected('');
              setEmployees([]);
              setSearch(e.target.value);
            }}
          />
        </label>
        <label>
          Empfänger *
          <select
            value={selected}
            required
            disabled={busy}
            onChange={(e) => {
              requestId.current = '';
              setSelected(e.target.value);
            }}
          >
            <option value="">Aktiven Mitarbeiter wählen</option>
            {employees.map((person) => (
              <option value={person.id} key={person.id}>
                {personName(person)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {searchError && (
        <p className="documents-error" role="alert">
          {searchError}
        </p>
      )}
      <label>
        <InterfaceLabel label={localize('Betreff')} />
        <input
          value={subject}
          maxLength={160}
          placeholder={localize('Betreff eingeben')}
          disabled={busy}
          onChange={(e) => {
            requestId.current = '';
            setSubject(e.target.value);
          }}
        />
      </label>
      <label>
        <InterfaceLabel label={localize('Nachricht')} />
        <textarea
          value={note}
          maxLength={messageLimit}
          rows={6}
          placeholder={localize('Nachricht schreiben …')}
          disabled={busy}
          onChange={(e) => {
            requestId.current = '';
            setNote(e.target.value);
          }}
        />
      </label>
      <div className="documents-compose-attachment">
        <label className="documents-sr-only">
          Anhang
          <input
            ref={picker}
            type="file"
            hidden
            aria-label="Anhang auswählen"
            accept=".pdf,.jpg,.jpeg,.png"
            disabled={busy}
            onChange={(e) => {
              requestId.current = '';
              setFile(e.target.files?.[0] ?? null);
            }}
          />
        </label>
        <div className="documents-row">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            Datei auswählen
          </button>
          {file && (
            <span className="documents-muted">
              {file.name} · {fileSize(file.size)}
            </span>
          )}
        </div>
        {file && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => {
              requestId.current = '';
              setFile(null);
              if (picker.current) picker.current.value = '';
            }}
          >
            Anhang entfernen
          </button>
        )}
        <p className="documents-muted">PDF, JPG und PNG bis 10 MB.</p>
      </div>
      {error && (
        <p className="documents-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="button primary"
        disabled={busy || !selected || (!file && !subject.trim() && !note.trim())}
      >
        {busy ? 'Wird gesendet …' : 'Senden'}
      </button>
    </form>
  );
}

function RemoveForm({
  item,
  cancel,
  remove,
}: {
  item: DocumentEntry;
  cancel: () => void;
  remove: (body: unknown) => Promise<void>;
}) {
  const { localize } = useInterfaceText();

  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim() || !password || busy) return;
    setBusy(true);
    setError('');
    try {
      await remove({ reason, password, revision: item.revision });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPassword('');
      setBusy(false);
    }
  }
  return (
    <form className="panel panel-body documents-stack" onSubmit={(event) => void submit(event)}>
      <h2>Nachricht endgültig löschen</h2>
      <p>
        <strong>{item.company_name}</strong> · Firmencode {item.company_code}
      </p>
      <p className="documents-muted">
        Sendungs-ID <code>{item.public_number}</code>
      </p>
      <p>
        {personName(item)} · {documentDate(item.sent_at, item.timezone)}
      </p>
      <p className="documents-muted">
        Die Nachricht und ihr Anhang werden dauerhaft bei der Firma und dem Mitarbeiter gelöscht.
        Diese Aktion kann nicht rückgängig gemacht werden.
      </p>
      <label>
        Löschgrund *
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          maxLength={500}
          disabled={busy}
        />
      </label>
      <div className="documents-row">
        <label>
          Superadmin-Passwort *
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type={visible ? 'text' : 'password'}
            required
            maxLength={128}
            autoComplete="current-password"
            disabled={busy}
          />
        </label>
        <button
          className="button"
          type="button"
          aria-label={visible ? 'Passwort verbergen' : 'Passwort anzeigen'}
          onClick={() => setVisible(!visible)}
        >
          {visible ? 'Verbergen' : 'Anzeigen'}
        </button>
      </div>
      {error && (
        <p className="documents-error" role="alert">
          {error}
        </p>
      )}
      <div className="documents-row">
        <button className="button documents-danger" disabled={busy || !reason.trim() || !password}>
          {busy ? 'Wird gelöscht …' : 'Für alle endgültig löschen'}
        </button>
        <button type="button" className="button" onClick={cancel} disabled={busy}>
          <InterfaceLabel label={localize('Abbrechen')} />
        </button>
      </div>
    </form>
  );
}

const emptyFilters = { q: '', from: '', to: '', direction: '', companyStatus: '' };

function Directory({ company }: { company: string }) {
  const { localize } = useInterfaceText();

  const api = useManagementApi();
  const platform = !!useCompanyManagement();
  const base = '/companies/' + company + '/documents';
  const [focusId, setFocusId] = useState(
    () => new URLSearchParams(window.location.search).get('mitteilung') ?? '',
  );
  const focusOpened = useRef(false);
  const [folder, setFolder] = useState<'inbox' | 'sent' | 'trash'>(() =>
    new URLSearchParams(window.location.search).get('papierkorb') === '1' ? 'trash' : 'inbox',
  );
  const archived = folder === 'trash';
  const folders = [
    {
      id: 'inbox',
      label: platform ? 'Alle Nachrichten' : 'Posteingang',
      description: platform
        ? 'Gesendete und empfangene Nachrichten'
        : 'Nachrichten von Mitarbeitern',
    },
    ...(!platform
      ? [{ id: 'sent' as const, label: 'Gesendet', description: 'Nachrichten an Mitarbeiter' }]
      : []),
    {
      id: 'trash',
      label: platform ? 'Papierkorb der Firma' : 'Papierkorb',
      description: platform ? 'Ablage der Firma einsehen' : 'Wiederherstellen oder löschen',
    },
  ] as const;
  const folderLabel = folders.find((item) => item.id === folder)?.label;
  const [filters, setFilters] = useState(emptyFilters);
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [directory, setDirectory] = useState<DocumentList<DocumentEntry> | null>(null);
  const [selected, setSelected] = useState<DocumentEntry | null>(null);
  const [opened, setOpened] = useState<DocumentTransfer | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [composeBusy, setComposeBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const query = new URLSearchParams({
    ...applied,
    direction:
      platform || archived
        ? applied.direction
        : focusId
          ? ''
          : folder === 'sent'
            ? 'admin_to_employee'
            : 'employee_to_admin',
    id: focusId,
    archived: String(archived),
    page: String(page),
  }).toString();
  useEffect(() => {
    let active = true;
    setDirectory(null);
    setError('');
    api<DocumentList<DocumentEntry>>(base + '?' + query)
      .then((data) => {
        if (!active) return;
        if (!data.items.length && page > 1) setPage(page - 1);
        else setDirectory(data);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, base, query, refresh, page]);
  useEffect(() => {
    if (focusOpened.current || !focusId || !directory) return;
    const row = directory.items.find((item) => item.id === focusId);
    if (row) {
      focusOpened.current = true;
      setOpened(row as DocumentTransfer);
    }
  }, [directory, focusId]);
  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(''), 5000);
    return () => clearTimeout(timeout);
  }, [message]);

  async function deleteFromMailbox(item: DocumentEntry) {
    if (
      !window.confirm(
        'Diese Nachricht endgültig aus dem Firmenpostfach löschen? Beim Mitarbeiter und Superadmin bleibt sie erhalten.',
      )
    )
      return;
    setError('');
    try {
      await api(base + '/' + item.id + '/mailbox', { revision: item.revision }, 'DELETE');
      setMessage('Sendung aus dem Firmenpostfach gelöscht.');
      setRefresh((value) => value + 1);
    } catch (error) {
      setError((error as Error).message);
    }
  }

  async function archive(item: DocumentEntry) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api(
        base + '/' + item.id + '/archive',
        { archive: !item.archived_at, revision: item.revision },
        'PATCH',
      );
      setMessage(
        item.archived_at ? 'Sendung wiederhergestellt.' : 'Sendung in den Papierkorb verschoben.',
      );
      setRefresh((value) => value + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(item: DocumentEntry, body: unknown) {
    await api(base + '/' + item.id, body, 'DELETE');
    setSelected(null);
    setMessage('Nachricht und Anhang für alle Beteiligten endgültig gelöscht.');
    setRefresh((value) => value + 1);
  }
  return (
    <div className="documents-module documents-stack">
      <div className="documents-toolbar">
        <div className="documents-heading">
          <h2>{folderLabel}</h2>
          <p>
            {platform
              ? 'Firmenkommunikation einsehen und unterstützen.'
              : 'Nachrichten und Anhänge mit Mitarbeitern austauschen.'}
          </p>
        </div>
        {!platform && (
          <button className="button primary" type="button" onClick={() => setComposing(true)}>
            <InterfaceLabel label={localize('Neue Nachricht')} />
          </button>
        )}
      </div>
      {!platform && (
        <MailDialog
          open={composing}
          title={localize('Neue Nachricht')}
          busy={composeBusy}
          close={() => setComposing(false)}
        >
          <SendForm
            base={base}
            onBusyChange={setComposeBusy}
            onSent={() => {
              setComposing(false);
              setMessage('Nachricht gesendet.');
              setFolder('sent');
              setFocusId('');
              setFilters(emptyFilters);
              setApplied(emptyFilters);
              setPage(1);
              setRefresh((value) => value + 1);
            }}
          />
        </MailDialog>
      )}
      {opened && (
        <MailDialog
          open
          title={localize('Nachricht')}
          close={() => {
            setPreviewOpen(false);
            setOpened(null);
          }}
        >
          <div className="documents-message-heading">
            <h3>
              {documentMessageParts(opened.note).subject ||
                opened.original_filename ||
                'Ohne Betreff'}
            </h3>
            <p className="documents-muted">
              {opened.sender_name} · {documentDate(opened.sent_at, opened.timezone)}
            </p>
          </div>
          <dl className="documents-message-meta">
            {platform && (
              <div>
                <dt>
                  <InterfaceLabel label={localize('Firma')} />
                </dt>
                <dd>
                  {opened.company_name} · {opened.company_code}
                </dd>
              </div>
            )}
            <div>
              <dt>
                <InterfaceLabel label={localize('Mitarbeiter')} />
              </dt>
              <dd>
                {opened.first_name} {opened.last_name}
              </dd>
            </div>
            <div>
              <dt>Richtung</dt>
              <dd>{documentDirection[opened.direction]}</dd>
            </div>
          </dl>
          {documentMessageParts(opened.note).body && (
            <p className="documents-message-body">{documentMessageParts(opened.note).body}</p>
          )}
          {opened.original_filename && (
            <div className="documents-file-card">
              <span className="documents-file-type">
                {opened.media_type === 'application/pdf' ? 'PDF' : 'Bild'}
              </span>
              {platform ? (
                <div>
                  <strong>{opened.original_filename}</strong>
                  <small>{opened.byte_size ? fileSize(opened.byte_size) : ''}</small>
                </div>
              ) : (
                <button
                  type="button"
                  className="documents-preview-button"
                  onClick={() => setPreviewOpen(true)}
                >
                  <strong>{opened.original_filename}</strong>
                  <small>
                    {opened.byte_size ? fileSize(opened.byte_size) + ' · ' : ''}Vorschau
                  </small>
                </button>
              )}
              {!platform && (
                <a
                  className="button documents-attachment"
                  href={'/v1/company' + base + '/' + opened.id + '/file'}
                  download
                >
                  Herunterladen
                </a>
              )}
            </div>
          )}
          {previewOpen && !platform && opened.original_filename && (
            <AttachmentPreview
              name={opened.original_filename}
              url={'/v1/company' + base + '/' + opened.id + '/file'}
              onClose={() => setPreviewOpen(false)}
            />
          )}
          <details className="documents-message-info">
            <summary>Weitere Angaben</summary>
            <p className="documents-muted">Sendungs-ID {opened.public_number}</p>
          </details>
        </MailDialog>
      )}
      {selected ? (
        <RemoveForm
          key={selected.id}
          item={selected}
          cancel={() => setSelected(null)}
          remove={(body) => remove(selected, body)}
        />
      ) : (
        <section className="panel panel-body documents-stack">
          <div
            className={'documents-view-nav' + (platform ? '' : ' documents-view-nav-company')}
            role="group"
            aria-label="Ansicht"
          >
            {folders.map((item) => (
              <button
                key={item.id}
                type="button"
                className="button documents-view-button"
                aria-pressed={folder === item.id}
                onClick={() => {
                  setFolder(item.id);
                  setFocusId('');
                  setPage(1);
                }}
              >
                <strong>{item.label}</strong>
                <span>{item.description}</span>
              </button>
            ))}
          </div>
          <p className="documents-current-view documents-sr-only" aria-live="polite">
            Aktive Ansicht: <strong>{folderLabel}</strong>
          </p>
          {platform && (
            <details className="documents-support-note">
              <summary>Hinweis zur Aufbewahrung</summary>
              <p className="documents-muted">
                Bei der Firma oder beim Mitarbeiter gelöschte Nachrichten bleiben hier erhalten, bis
                Sie diese selbst endgültig löschen.
              </p>
            </details>
          )}
          {focusId && (
            <button className="button" onClick={() => setFocusId('')}>
              Alle Nachrichten anzeigen
            </button>
          )}
          <form
            className="documents-filter"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setFocusId('');
              setApplied({ ...filters });
            }}
          >
            <label>
              <InterfaceLabel label={localize('Suche')} />
              <input
                type="search"
                maxLength={180}
                placeholder={localize('Betreff, Nachricht oder Mitarbeiter')}
                value={filters.q}
                onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              />
            </label>
            <label>
              <InterfaceLabel label={localize('Von')} />
              <input
                type="date"
                value={filters.from}
                onChange={(e) => setFilters({ ...filters, from: e.target.value })}
              />
            </label>
            <label>
              <InterfaceLabel label={localize('Bis')} />
              <input
                type="date"
                value={filters.to}
                onChange={(e) => setFilters({ ...filters, to: e.target.value })}
              />
            </label>
            {(platform || archived) && (
              <label>
                Richtung
                <select
                  value={filters.direction}
                  onChange={(e) => setFilters({ ...filters, direction: e.target.value })}
                >
                  <option value="">
                    <InterfaceLabel label={localize('Alle')} />
                  </option>
                  {Object.entries(documentDirection).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {platform && (
              <label>
                Status bei der Firma
                <select
                  value={filters.companyStatus}
                  onChange={(e) => setFilters({ ...filters, companyStatus: e.target.value })}
                >
                  <option value="">
                    <InterfaceLabel label={localize('Alle')} />
                  </option>
                  <option value="deleted">Bei der Firma gelöscht</option>
                  <option value="trash">Im Firmenpapierkorb</option>
                </select>
              </label>
            )}
            <div className="documents-row documents-filter-actions">
              <button className="button primary">
                <InterfaceLabel label={localize('Filtern')} />
              </button>
              <button
                className="button"
                type="button"
                onClick={() => {
                  setFocusId('');
                  setFilters(emptyFilters);
                  setApplied(emptyFilters);
                  setPage(1);
                }}
              >
                <InterfaceLabel label={localize('Zurücksetzen')} />
              </button>
              <button
                className="button"
                type="button"
                onClick={() => setRefresh((value) => value + 1)}
              >
                <InterfaceLabel label={localize('Aktualisieren')} />
              </button>
            </div>
          </form>
          {message && (
            <p className="documents-success" role="status">
              {message}
            </p>
          )}
          {error && (
            <p className="documents-error" role="alert">
              {error}
            </p>
          )}
          {!directory && !error && <p role="status">Sendungen werden geladen …</p>}
          {directory && !directory.items.length && (
            <p className="documents-muted">Für diese Auswahl gibt es keine Sendungen.</p>
          )}
          {!!directory?.items.length && (
            <div className="documents-overflow">
              <table>
                <thead>
                  <tr>
                    <th>
                      <InterfaceLabel label={localize('Nachricht')} />
                    </th>
                    {platform && (
                      <th>
                        <InterfaceLabel label={localize('Firma')} />
                      </th>
                    )}
                    <th>
                      <InterfaceLabel label={localize('Mitarbeiter')} />
                    </th>
                    <th>
                      <InterfaceLabel label={localize('Versanddatum')} />
                    </th>
                    {platform && <th>Status bei der Firma</th>}
                    {archived && <th>Im Papierkorb seit</th>}
                    <th>
                      <InterfaceLabel label={localize('Aktion')} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {directory.items.map((item) => {
                    const transfer = item as DocumentTransfer;
                    const content = documentMessageParts(transfer.note);
                    return (
                      <tr key={item.id}>
                        <td>
                          {transfer ? (
                            <>
                              <button
                                className="documents-message-link"
                                type="button"
                                onClick={() => setOpened(transfer)}
                              >
                                <strong className="documents-subject">
                                  {content.subject || transfer.original_filename || 'Nachricht'}
                                </strong>
                                {content.body && (
                                  <span className="documents-snippet">{content.body}</span>
                                )}
                              </button>
                              <small>{transfer.sender_name}</small>
                              {transfer.original_filename && (
                                <span className="documents-file-chip">
                                  {transfer.media_type === 'application/pdf' ? 'PDF' : 'Bild'} ·{' '}
                                  {transfer.original_filename}
                                </span>
                              )}
                            </>
                          ) : (
                            <code>{item.public_number}</code>
                          )}
                        </td>
                        {platform && (
                          <td>
                            <strong>{item.company_name}</strong>
                            <small>
                              <InterfaceLabel label={localize('Firmencode')} /> {item.company_code}
                            </small>
                          </td>
                        )}
                        <td>
                          <strong>
                            {item.first_name} {item.last_name}
                          </strong>
                          <small>
                            <InterfaceLabel label={localize('Personal-ID')} />{' '}
                            {item.personnel_number}
                          </small>
                          <small>{documentDirection[item.direction]}</small>
                        </td>
                        <td>
                          <time dateTime={item.sent_at}>
                            {documentDate(item.sent_at, item.timezone)}
                          </time>
                        </td>
                        {platform && (
                          <td>
                            <span
                              className={
                                'documents-mailbox-status' +
                                (item.company_deleted_at ? ' deleted' : '')
                              }
                            >
                              {item.company_deleted_at
                                ? 'Bei der Firma gelöscht'
                                : item.archived_at
                                  ? 'Im Firmenpapierkorb'
                                  : 'Im Firmenpostfach'}
                            </span>
                            {item.company_deleted_at && (
                              <small>
                                Endgültig gelöscht am{' '}
                                {documentDate(item.company_deleted_at, item.timezone)}
                              </small>
                            )}
                            {item.employee_deleted_at && (
                              <small>
                                Beim Mitarbeiter gelöscht am{' '}
                                {documentDate(item.employee_deleted_at, item.timezone)}
                              </small>
                            )}
                          </td>
                        )}
                        {archived && (
                          <td>
                            {item.archived_at ? documentDate(item.archived_at, item.timezone) : '–'}
                          </td>
                        )}
                        <td>
                          <div className="documents-row-actions">
                            <button
                              className="button"
                              type="button"
                              onClick={() => setOpened(transfer)}
                            >
                              <InterfaceLabel label={localize('Öffnen')} />
                            </button>
                            {!platform && item.archived_at && (
                              <button
                                className="button documents-danger"
                                onClick={() => void deleteFromMailbox(item)}
                              >
                                Endgültig löschen
                              </button>
                            )}
                            {(!platform || item.can_purge) && (
                              <button
                                className={platform ? 'button documents-danger' : 'button'}
                                disabled={busy}
                                onClick={() => (platform ? setSelected(item) : void archive(item))}
                              >
                                {platform
                                  ? 'Endgültig löschen'
                                  : archived
                                    ? 'Wiederherstellen'
                                    : 'In den Papierkorb'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {directory && (directory.hasNext || page > 1) && (
            <div className="documents-row">
              <button className="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
                <InterfaceLabel label={localize('Zurück')} />
              </button>
              <span>Seite {page}</span>
              <button
                className="button"
                disabled={!directory.hasNext}
                onClick={() => setPage(page + 1)}
              >
                <InterfaceLabel label={localize('Weiter')} />
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default function Screen() {
  const company = useCompanyId();
  return <Directory key={company} company={company} />;
}
