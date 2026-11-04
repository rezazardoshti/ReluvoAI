import assert from 'node:assert/strict';
import test from 'node:test';
import { validateEnvironment } from '../dist/config/environment.js';

test('Lokale Vorgaben und explizite Einstellungen werden geprüft', () => {
  assert.deepEqual(validateEnvironment({}), {
    NODE_ENV: 'development',
    API_HOST: '127.0.0.1',
    API_PORT: 3000,
    API_DOCS_ENABLED: true,
  });
  assert.equal(validateEnvironment({ API_DOCS_ENABLED: 'false' }).API_DOCS_ENABLED, false);
  assert.equal(
    validateEnvironment({ NODE_ENV: 'production', API_DOCS_ENABLED: 'true' }).API_DOCS_ENABLED,
    false,
  );
  assert.equal(validateEnvironment({ API_PORT: '65535', API_HOST: '::1' }).API_PORT, 65535);
});

test('Fehlerhafte Startkonfiguration wird nicht stillschweigend übernommen', () => {
  for (const port of ['0', '-1', '65536', '3000abc', '3000.5', '']) {
    assert.throws(() => validateEnvironment({ API_PORT: port }), /API_PORT/);
  }
  assert.throws(() => validateEnvironment({ API_HOST: 'kein-host' }), /API_HOST/);
  assert.throws(() => validateEnvironment({ NODE_ENV: 'prod' }), /NODE_ENV/);
  assert.throws(() => validateEnvironment({ API_DOCS_ENABLED: 'yes' }), /API_DOCS_ENABLED/);
});
