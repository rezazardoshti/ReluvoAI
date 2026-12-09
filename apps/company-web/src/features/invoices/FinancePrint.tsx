import { useInterfaceText } from '../../InterfaceLanguage';
import { InterfaceLabel } from '../../InterfaceLanguage';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../Icon';
import { financeRequest } from './finance-api';
import { printHtml, type PrintCompany, type PrintReport } from './finance-print';
export function FinancePrintButton({
  company,
  label = 'Drucken',
  build,
  disabled = false,
}: {
  company: string;
  label?: string;
  build: () => PrintReport | Promise<PrintReport>;
  disabled?: boolean;
}) {
  const { localize } = useInterfaceText();

  const [open, setOpen] = useState(false),
    [html, setHtml] = useState(''),
    [error, setError] = useState(''),
    [ready, setReady] = useState(false),
    [loading, setLoading] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    frame = useRef<HTMLIFrameElement>(null),
    generation = useRef(0),
    title = useId();
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function close() {
    generation.current++;
    setOpen(false);
    setHtml('');
    setReady(false);
    setError('');
  }
  async function prepare() {
    const run = ++generation.current;
    setOpen(true);
    setHtml('');
    setReady(false);
    setLoading(true);
    setError('');
    try {
      const [report, profile, logo] = await Promise.all([
        build(),
        financeRequest<{ company: PrintCompany }>(company, '/profile'),
        fetch('/v1/company/companies/' + encodeURIComponent(company) + '/logo', {
          credentials: 'same-origin',
          cache: 'no-store',
        }).then(async (r) => {
          if (!r.ok)
            throw Error('Das Firmenlogo konnte nicht geladen werden. Bitte erneut versuchen.');
          return r.json() as Promise<{ image: string | null }>;
        }),
      ]);
      if (run === generation.current) setHtml(printHtml(report, profile.company, logo.image));
    } catch (e) {
      if (run === generation.current)
        setError(
          e instanceof Error ? e.message : 'Die Druckvorschau konnte nicht erstellt werden.',
        );
    } finally {
      if (run === generation.current) setLoading(false);
    }
  }
  async function frameLoaded() {
    const run = generation.current,
      doc = frame.current?.contentDocument;
    if (!doc) return;
    await Promise.all(
      Array.from(doc.images).map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            }),
      ),
    );
    if (run === generation.current) setReady(true);
  }
  return (
    <>
      <button
        type="button"
        className="button secondary finance-print-button"
        disabled={disabled || (loading && open)}
        onClick={() => void prepare()}
      >
        <Icon name="print" />
        {label}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="finance-dialog finance-print-dialog"
          aria-labelledby={title}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <header className="finance-dialog-head">
            <div>
              <h2 id={title}>Druckvorschau</h2>
              <p>Gespeicherte Angaben prüfen und drucken.</p>
            </div>
            <button
              type="button"
              className="finance-icon-button"
              aria-label="Druckvorschau schließen"
              onClick={close}
            >
              <Icon name="close" />
            </button>
          </header>
          <div className="finance-print-preview">
            {error ? (
              <div className="finance-dialog-body">
                <p className="finance-error" role="alert">
                  {error}
                </p>
                <button className="button secondary" onClick={() => void prepare()}>
                  Erneut versuchen
                </button>
              </div>
            ) : html ? (
              <iframe
                ref={frame}
                title="Druckfertiger Finanzbericht"
                srcDoc={html}
                sandbox="allow-same-origin allow-modals"
                onLoad={() => void frameLoaded()}
              />
            ) : (
              <p role="status" className="finance-dialog-body">
                Vollständige Druckansicht wird vorbereitet …
              </p>
            )}
          </div>
          <footer className="finance-dialog-footer">
            <span>Im Druckfenster können Sie auch „Als PDF speichern“ wählen.</span>
            <div className="finance-actions">
              <button type="button" className="button secondary" onClick={close}>
                <InterfaceLabel label={localize("Schließen")} />
              </button>
              <button
                type="button"
                className="button primary finance-print-button"
                disabled={!ready || !!error}
                onClick={() => {
                  try {
                    frame.current?.contentWindow?.focus();
                    frame.current?.contentWindow?.print();
                  } catch {
                    setError(
                      'Das Druckfenster konnte nicht geöffnet werden. Bitte erneut versuchen.',
                    );
                  }
                }}
              >
                <Icon name="print" />
                Drucken / als PDF speichern
              </button>
            </div>
          </footer>
        </dialog>
      )}
    </>
  );
}
export function FinancePdfButton({
  url,
  label = 'PDF öffnen / drucken',
}: {
  url: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function open() {
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
      setError('Bitte das Öffnen eines neuen Fensters für diese Seite erlauben.');
      return;
    }
    tab.opener = null;
    tab.document.title = 'PDF wird geladen';
    tab.document.body.textContent = 'Geschütztes PDF wird geladen …';
    setBusy(true);
    setError('');
    try {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok)
        throw Error('Das PDF konnte nicht geöffnet werden. Bitte die Ansicht aktualisieren.');
      const blob = await response.blob();
      if (!blob.type.startsWith('application/pdf')) throw Error('Diese Datei ist kein PDF.');
      const blobUrl = URL.createObjectURL(blob);
      if (tab.closed) {
        URL.revokeObjectURL(blobUrl);
        return;
      }
      tab.location.replace(blobUrl);
      const timer = window.setInterval(() => {
        if (tab.closed) {
          URL.revokeObjectURL(blobUrl);
          window.clearInterval(timer);
        }
      }, 3000);
      window.setTimeout(
        () => {
          URL.revokeObjectURL(blobUrl);
          window.clearInterval(timer);
        },
        30 * 60 * 1000,
      );
    } catch (e) {
      tab.close();
      setError(e instanceof Error ? e.message : 'Das PDF konnte nicht geöffnet werden.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="finance-pdf-action">
      <button
        type="button"
        className="button secondary finance-print-button"
        disabled={busy}
        onClick={() => void open()}
      >
        <Icon name="print" />
        {busy ? 'PDF wird geladen …' : label}
      </button>
      {error && (
        <span className="finance-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
