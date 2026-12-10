export class FinanceApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export function financeBase(company: string) {
  return '/v1/company/companies/' + encodeURIComponent(company) + '/finance';
}
export async function financeRequest<T>(
  company: string,
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  key?: string,
): Promise<T> {
  const multipart = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(financeBase(company) + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...(body === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new FinanceApiError(
      'Keine Verbindung. Ihre Eingaben bleiben geöffnet. Bitte erneut versuchen.',
      503,
    );
  }
  const data = (await response.json().catch(() => null)) as { message?: unknown } | null;
  if (!response.ok)
    throw new FinanceApiError(
      typeof data?.message === 'string'
        ? data.message
        : 'Der Vorgang konnte nicht abgeschlossen werden.',
      response.status,
    );
  return data as T;
}
