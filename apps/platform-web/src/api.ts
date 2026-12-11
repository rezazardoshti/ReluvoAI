export interface User {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  mustChangePassword: boolean;
}
export interface Admin {
  id: string;
  email: string;
  status: 'active' | 'blocked';
  created_at: string;
  granted_at: string;
  revoked_at: string | null;
}
export interface Invitation {
  id: string;
  email: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  invited_by_email: string;
}
export interface AuditEvent {
  id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  deletion_reason: string | null;
  outcome: string;
  created_at: string;
  actor_email: string | null;
}
export interface Overview {
  languages?: { surface: string; language: string; uses: number }[];
  monthly?: { label: string; registrations: number; notices: number; receipts: number }[];
  teams?: { label: string; value: number }[];
  referrals?: { label: string; value: number }[];
  reasons?: { label: string; value: number }[];
  packages?: { label: string; value: number }[];
  history?: { day: string; paying: number; trials: number; ending: number }[];
  daily?: { day: string; paying: number; trials: number; ending: number };
  admins: number;
  invitations: number;
  sessions: number;
  database: string;
}
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  signal?: AbortSignal,
): Promise<T> {
  const multipart = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch('/v1/platform' + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
      headers: body === undefined || multipart ? {} : { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new Error('Die Plattform ist gerade nicht erreichbar. Bitte erneut versuchen.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('platform-session-ended'));
    throw new ApiError(
      typeof data?.message === 'string'
        ? data.message
        : 'Die Anfrage konnte nicht verarbeitet werden.',
      response.status,
    );
  }
  return data as T;
}
