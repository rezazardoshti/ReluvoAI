import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { contactServer } from './server.mjs';

test('Website and contact relay', async () => {
  const origin = 'http://127.0.0.1';
  const messages = [];
  const server = contactServer({
    publicOrigin: origin,
    deliver: async (message) => messages.push(message),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = origin + ':' + server.address().port;
  const data = {
    name: 'Testperson',
    email: 'test@example.test',
    subject: 'Anfrage',
    message: 'Test',
  };
  try {
    for (const page of [
      '/',
      '/produkte.html',
      '/produkt-team.html',
      '/kontakt.html',
      '/impressum.html',
      '/datenschutz.html',
    ]) {
      const result = await fetch(base + page);
      assert.equal(result.status, 200);
      await result.text();
    }
    assert.equal((await fetch(base + '/server.mjs')).status, 404);
    const post = (body, headersOrigin = origin) =>
      fetch(base + '/kontakt/senden', {
        method: 'POST',
        headers: { Origin: headersOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    assert.equal((await post({ ...data, email: 'test@example.test\nCc: somebody' })).status, 400);
    assert.equal((await post(data, 'https://example.test')).status, 403);
    assert.equal((await post({ ...data, website: 'bot.example' })).status, 200);
    assert.equal(messages.length, 0);
    assert.equal((await post(data)).status, 200);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].to, 'reluvoai@gmail.com');
    assert.equal(messages[0].replyTo, data.email);
  } finally {
    server.close();
    await once(server, 'close');
  }
});
