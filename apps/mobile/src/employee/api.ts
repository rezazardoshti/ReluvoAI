import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';
declare const process: { env: { EXPO_PUBLIC_API_URL?: string } };
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? '';
export class MobileApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function mobileRequest<T>(
  path: string,
  token: string | null,
  body: unknown,
  method: string,
  read: (response: Pick<Response, 'json' | 'arrayBuffer'>) => Promise<T>,
): Promise<T> {
  if (!apiUrl)
    throw new MobileApiError(
      'Die Verbindung ist noch nicht eingerichtet. Bitte wenden Sie sich an Ihren Admin.',
      503,
    );
  let url: URL;
  try {
    url = new URL(apiUrl);
  } catch {
    throw new MobileApiError('Die Verbindungseinstellung ist ungültig.', 503);
  }
  if (url.protocol !== 'https:' && (!__DEV__ || url.protocol !== 'http:'))
    throw new MobileApiError('Eine sichere Verbindung ist erforderlich.', 503);
  const controller = new AbortController(),
    multipart = body instanceof FormData,
    timer = setTimeout(() => controller.abort(), multipart ? 60000 : 20000);
  try {
    const r = await fetch(apiUrl.replace(/\/$/, '') + '/v1/mobile' + path, {
      method,
      signal: controller.signal,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
    });
    if (!r.ok) {
      const data = await r.json().catch(() => null);
      throw new MobileApiError(
        typeof data?.message === 'string'
          ? data.message
          : 'Die Anfrage konnte nicht verarbeitet werden.',
        r.status,
      );
    }
    return await read(r);
  } catch (e) {
    if (e instanceof MobileApiError) throw e;
    throw new MobileApiError(
      multipart
        ? 'Die Datei konnte nicht übertragen werden. Bitte versuchen Sie den Versand erneut.'
        : 'Keine Verbindung. Bitte prüfen Sie das Internet und versuchen Sie es erneut.',
      503,
    );
  } finally {
    clearTimeout(timer);
  }
}
export function request<T>(
  path: string,
  token: string | null,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) {
  return mobileRequest<T>(path, token, body, method, (response) =>
    response.json().catch(() => null),
  );
}
export async function uploadDocument(
  token: string,
  uri: string,
  parameters: Record<string, string>,
  mimeType?: string,
) {
  const url = new URL(apiUrl);
  if (url.protocol !== 'https:' && (!__DEV__ || url.protocol !== 'http:'))
    throw new MobileApiError('Eine sichere Verbindung ist erforderlich.', 503);
  const response = await uploadAsync(apiUrl.replace(/\/$/, '') + '/v1/mobile/documents', uri, {
    httpMethod: 'POST',
    uploadType: FileSystemUploadType.MULTIPART,
    fieldName: 'file',
    mimeType,
    headers: { Authorization: 'Bearer ' + token },
    parameters,
  }).catch(() => {
    throw new MobileApiError(
      'Die Datei konnte nicht übertragen werden. Bitte erneut versuchen.',
      503,
    );
  });
  if (response.status < 200 || response.status >= 300) {
    let message = 'Die Datei konnte nicht gesendet werden.';
    try {
      const data = JSON.parse(response.body);
      if (typeof data?.message === 'string') message = data.message;
    } catch {
      // Keep the fallback for responses without JSON.
    }
    throw new MobileApiError(message, response.status);
  }
}
export function requestBytes(path: string, token: string) {
  return mobileRequest(path, token, undefined, 'GET', (response) => response.arrayBuffer());
}
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
export const readToken = () => SecureStore.getItemAsync('reluvo.employee.session', options);
export const saveToken = (value: string) =>
  SecureStore.setItemAsync('reluvo.employee.session', value, options);
export const removeToken = () => SecureStore.deleteItemAsync('reluvo.employee.session', options);
export const readCompany = () => SecureStore.getItemAsync('reluvo.employee.company', options);
export const saveCompany = (value: string) =>
  SecureStore.setItemAsync('reluvo.employee.company', value, options);
