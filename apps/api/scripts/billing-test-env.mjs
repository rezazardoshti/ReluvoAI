export function restartTestEnvironment(settings, inherited) {
  for (const field of ['DATABASE_URL', 'MIGRATION_DATABASE_URL']) {
    const u = new URL(settings[field] ?? '');
    if (
      !['postgres:', 'postgresql:'].includes(u.protocol) ||
      u.hostname !== '127.0.0.1' ||
      u.port !== '55432'
    )
      throw Error('Nur die lokale Entwicklungsdatenbank verwenden.');
  }
  const env = { ...inherited };
  for (const key of Object.keys(env)) {
    const normalized = key.toUpperCase();
    if (
      normalized.startsWith('BILLING_') ||
      ['STRIPE_API_KEY', 'DATABASE_URL', 'MIGRATION_DATABASE_URL', 'NODE_ENV'].includes(normalized)
    )
      delete env[key];
  }
  env.DATABASE_URL = settings.DATABASE_URL;
  env.MIGRATION_DATABASE_URL = settings.MIGRATION_DATABASE_URL;
  env.NODE_ENV = 'development';
  return env;
}
