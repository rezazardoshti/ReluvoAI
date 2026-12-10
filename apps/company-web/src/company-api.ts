export interface CompanyIdentity {
  user: { id: string; email: string; firstName: string | null; lastName: string | null };
  companies: Array<{ id: string; name: string; role: 'ADMIN'; status: string }>;
}
export class CompanyApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function companyApi<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  const multipart = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch('/v1/company' + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined || multipart ? {} : { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new CompanyApiError(
      'Der Firmenzugang ist gerade nicht erreichbar. Bitte erneut versuchen.',
      503,
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && /^\/companies\/[^/]+\/notifications(?:[/?]|$)/.test(path))
      window.location.replace('/anmelden');
    throw new CompanyApiError(
      typeof data?.message === 'string'
        ? data.message
        : 'Die Anfrage konnte nicht verarbeitet werden.',
      response.status,
    );
  }
  return data as T;
}
