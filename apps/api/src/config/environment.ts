import { isIP } from 'node:net';

export interface ApiEnvironment {
  NODE_ENV: 'development' | 'test' | 'production';
  API_HOST: string;
  API_PORT: number;
  API_DOCS_ENABLED: boolean;
}

export function validateEnvironment(environment: Record<string, unknown>): ApiEnvironment {
  const mode = environment.NODE_ENV ?? 'development';
  if (mode !== 'development' && mode !== 'test' && mode !== 'production') {
    throw new Error('NODE_ENV muss development, test oder production sein.');
  }

  const rawPort = environment.API_PORT ?? '3000';
  if (typeof rawPort !== 'string' || !/^\d+$/.test(rawPort)) {
    throw new Error('API_PORT muss eine ganze Zahl zwischen 1 und 65535 sein.');
  }
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('API_PORT muss eine ganze Zahl zwischen 1 und 65535 sein.');
  }

  const host = environment.API_HOST ?? '127.0.0.1';
  if (typeof host !== 'string' || isIP(host) === 0) {
    throw new Error('API_HOST muss eine gültige IPv4- oder IPv6-Adresse sein.');
  }

  const rawDocs = environment.API_DOCS_ENABLED ?? 'true';
  if (rawDocs !== 'true' && rawDocs !== 'false') {
    throw new Error('API_DOCS_ENABLED muss true oder false sein.');
  }

  return {
    NODE_ENV: mode,
    API_HOST: host,
    API_PORT: port,
    API_DOCS_ENABLED: mode !== 'production' && rawDocs === 'true',
  };
}
