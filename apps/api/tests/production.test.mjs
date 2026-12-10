import assert from 'node:assert/strict';
import test from 'node:test';

test('Produktionsmodus gibt keine interaktive API-Dokumentation frei', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PLATFORM_URL = 'https://platform.example.test';
  process.env.COMPANY_URL = 'https://company.example.test';
  process.env.API_HOST = '127.0.0.1';
  process.env.API_PORT = '3000';
  process.env.API_DOCS_ENABLED = 'true';
  const { createApplication } = await import('../dist/app.js');
  const app = await createApplication({ logger: false });
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    assert.equal((await fetch(base + '/v1/health')).status, 200);
    for (const route of ['/docs', '/openapi.json', '/docs-json', '/docs-yaml']) {
      assert.equal((await fetch(base + route)).status, 404, route);
    }
  } finally {
    await app.close();
  }
});
