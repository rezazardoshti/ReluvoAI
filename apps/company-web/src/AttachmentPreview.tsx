import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import './attachment-preview.css';

type Loaded = { kind: 'pdf'; bytes: ArrayBuffer } | { kind: 'image'; src: string };
export function AttachmentPreview({
  url,
  name,
  onClose,
}: {
  url: string;
  name: string;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [file, setFile] = useState<Loaded>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!panel.current?.open) panel.current?.showModal();
  }, []);
  useEffect(() => {
    function closeFromViewer(event: MessageEvent) {
      if (
        event.origin === window.location.origin &&
        frame.current?.contentWindow === event.source &&
        event.data === 'reluvo:pdf-close'
      ) {
        panel.current?.close();
      }
    }
    window.addEventListener('message', closeFromViewer);
    return () => window.removeEventListener('message', closeFromViewer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let imageUrl: string | undefined;
    async function load() {
      const response = await fetch(url, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) throw Error('Die Datei konnte nicht geladen werden.');
      const mimeType = response.headers.get('content-type')?.split(';')[0];
      if (mimeType === 'application/pdf') {
        const bytes = await response.arrayBuffer();
        if (!controller.signal.aborted) setFile({ kind: 'pdf', bytes });
      } else if (mimeType === 'image/png' || mimeType === 'image/jpeg') {
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        imageUrl = URL.createObjectURL(blob);
        setFile({ kind: 'image', src: imageUrl });
      } else {
        throw Error('Für diesen Dateityp ist keine Vorschau verfügbar.');
      }
    }
    void load().catch((issue: unknown) => {
      if (!controller.signal.aborted)
        setError(
          issue instanceof Error ? issue.message : 'Die Vorschau konnte nicht geladen werden.',
        );
    });
    return () => {
      controller.abort();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [url]);

  return (
    <dialog
      ref={panel}
      className="attachment-preview"
      aria-label={name}
      onCancel={(event) => event.stopPropagation()}
      onClose={onClose}
    >
      <header className="attachment-preview-header">
        <h2>{name}</h2>
        <div>
          <a className="button secondary" href={url} download>
            Herunterladen
          </a>
          <button type="button" className="button secondary" onClick={() => panel.current?.close()}>
            Schließen
          </button>
        </div>
      </header>
      <div className="attachment-preview-body">
        {error ? (
          <p role="alert">{error}</p>
        ) : !file ? (
          <p role="status">Vorschau wird geladen …</p>
        ) : file.kind === 'image' ? (
          <img alt={name} src={file.src} />
        ) : (
          <iframe
            ref={frame}
            title={name}
            src="/attachment-viewer.html"
            onLoad={(event) => {
              event.currentTarget.contentWindow?.postMessage(
                { type: 'reluvo:pdf', bytes: file.bytes },
                window.location.origin,
              );
            }}
          />
        )}
      </div>
    </dialog>
  );
}

export function AttachmentPreviewButton({
  url,
  name,
  label = 'Vorschau',
  className = 'button secondary',
}: {
  url: string;
  name: string;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Icon name="documents" />
        <span>{label}</span>
      </button>
      {open && <AttachmentPreview url={url} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}
