import assert from 'node:assert/strict';
import test from 'node:test';

test('HTTP-Healthcheck und OpenAPI-Vertrag stimmen überein', async () => {
  process.env.NODE_ENV = 'test';
  process.env.API_HOST = '127.0.0.1';
  process.env.API_PORT = '3000';
  process.env.API_DOCS_ENABLED = 'true';
  const { createApplication } = await import('../dist/app.js');
  const app = await createApplication({ logger: false });
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const response = await fetch(base + '/v1/health');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok', service: 'reluvoai-api' });

    const contractResponse = await fetch(base + '/openapi.json');
    assert.equal(contractResponse.status, 200);
    const contract = await contractResponse.json();
    assert.ok(contract.paths['/v1/health']);
    assert.ok(contract.paths['/v1/platform/auth/login']);
    assert.equal(
      contract.paths['/v1/health'].get.responses['200'].content['application/json'].schema.$ref,
      '#/components/schemas/HealthResponseDto',
    );
    assert.deepEqual(contract.components.schemas.HealthResponseDto.required.sort(), [
      'service',
      'status',
    ]);

    const docs = await fetch(base + '/docs');
    assert.equal(docs.status, 200);
    assert.match(await docs.text(), /swagger-ui/i);
    const missing = await fetch(base + '/v1/companies');
    assert.equal(missing.status, 404);
  } finally {
    await app.close();
  }
});
