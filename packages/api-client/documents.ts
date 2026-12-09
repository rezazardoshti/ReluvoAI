export interface DocumentEntry {
  id: string;
  public_number: string;
  company_id: string;
  company_name: string;
  company_code: string;
  direction: 'admin_to_employee' | 'employee_to_admin';
  sent_at: string;
  archived_at: string | null;
  revision: string | null;
  can_purge?: boolean;
  company_deleted_at?: string | null;
  employee_deleted_at?: string | null;
  first_name: string;
  last_name: string;
  personnel_number: string;
  timezone: string;
}

export interface DocumentTransfer extends DocumentEntry {
  original_filename: string | null;
  media_type: 'application/pdf' | 'image/jpeg' | 'image/png' | null;
  byte_size: number | null;
  note: string | null;
  sender_name: string;
}

export interface DocumentList<T extends DocumentEntry = DocumentTransfer> {
  items: T[];
  hasNext: boolean;
}

export const fileTypes = ['application/pdf', 'image/jpeg', 'image/png'];
export const fileLimit = 10 * 1024 * 1024;

export function fileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
    : (bytes / (1024 * 1024)).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB';
}

export const documentDirection = {
  admin_to_employee: 'Firma an Mitarbeiter',
  employee_to_admin: 'Mitarbeiter an Firma',
};

export function documentDate(value: string, timeZone: string) {
  return new Date(value).toLocaleString('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  });
}

// Keep subject and body compatible with messages already stored in the mailbox.
export function documentMessage(subject: string, body: string) {
  const title = subject.replace(/[\r\n]+/g, ' ').trim();
  return title ? `Betreff: ${title}\n\n${body.trim()}`.trim() : body.trim();
}

export function documentMessageParts(note: string | null) {
  const text = note ?? '';
  const match = /^Betreff: ([^\r\n]+)(?:\r?\n\r?\n|$)/.exec(text);
  return match
    ? { subject: match[1]!, body: text.slice(match[0].length) }
    : { subject: '', body: text };
}
