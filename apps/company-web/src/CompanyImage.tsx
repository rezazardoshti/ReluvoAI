import { useEffect, useId, useState } from 'react';
import { useManagementApi } from './CompanyContext';

export interface CompanyImage {
  image: string | null;
}

export function imageForm(file: File) {
  const form = new FormData();
  form.set('image', file);
  return form;
}

export function ImagePicker({
  file,
  onChange,
  label,
  disabled = false,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  label: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="company-image-picker">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled}
        aria-describedby={id + '-hint'}
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!picked) return;
          if (
            !['image/jpeg', 'image/png', 'image/webp'].includes(picked.type) ||
            picked.size > 5 * 1024 * 1024
          ) {
            setError('Bitte JPEG, PNG oder WebP mit höchstens 5 MB wählen.');
            return;
          }
          setError('');
          onChange(picked);
        }}
      />
      <small id={id + '-hint'}>JPEG, PNG oder WebP, maximal 5 MB.</small>
      {error && (
        <p role="alert" className="registration-error">
          {error}
        </p>
      )}
      {file && (
        <div className="company-image-selection">
          {preview && <img src={preview} alt="Vorschau der ausgewählten Datei" />}
          <span>{file.name}</span>
          <button
            type="button"
            className="company-public-secondary"
            disabled={disabled}
            onClick={() => {
              setError('');
              onChange(null);
            }}
          >
            Auswahl entfernen
          </button>
        </div>
      )}
    </div>
  );
}

export function ImageEditor({
  path,
  label,
  image,
  onChange,
  allowUpload = true,
}: {
  path: string;
  label: string;
  image: string | null;
  onChange: (image: string | null) => void;
  allowUpload?: boolean;
}) {
  const companyApi = useManagementApi();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function save(remove = false) {
    if (!remove && !file) return;
    if (remove && !window.confirm(label + ' dauerhaft entfernen?')) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = remove
        ? await companyApi<CompanyImage>(path, undefined, 'DELETE')
        : await companyApi<CompanyImage>(path, imageForm(file!), 'POST');
      onChange(result.image);
      window.dispatchEvent(new Event('company-image-updated'));
      setFile(null);
      setNotice(label + (remove ? ' entfernt.' : ' gespeichert.'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Das Bild konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="company-image-editor">
      {error && (
        <p role="alert" className="registration-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {allowUpload && (
        <>
          <ImagePicker
            label={label + ' auswählen'}
            file={file}
            onChange={setFile}
            disabled={busy}
          />
          <button
            type="button"
            className="button primary"
            disabled={busy || !file}
            onClick={() => void save()}
          >
            {label} speichern
          </button>
        </>
      )}
      {image && (
        <button type="button" className="button" disabled={busy} onClick={() => void save(true)}>
          {label} entfernen
        </button>
      )}
    </div>
  );
}
