import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';

const recipient = 'reluvoai@gmail.com';
const types = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

async function readForm(request) {
  let payload = '';
  let size = 0;
  request.setEncoding('utf8');
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += Buffer.byteLength(chunk);
    if (size > 32_768) {
      request.resume();
      return null;
    }
    payload += chunk;
  }
  return JSON.parse(payload);
}

function contactValues(data) {
  const values = {};
  for (const [field, limit] of Object.entries({
    name: 100,
    email: 254,
    subject: 120,
    message: 3000,
  })) {
    const value = typeof data?.[field] === 'string' ? data[field].trim() : '';
    if (!value || value.length > limit || (field !== 'message' && /[\r\n]/.test(value)))
      return null;
    values[field] = value;
  }
  return /^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[^\s@<>(),;:]+$/u.test(values.email) ? values : null;
}

export function contactServer({ publicOrigin, deliver }) {
  // A bound on requests for this small site, including when it sits behind a reverse proxy.
  let sent = 0;
  let windowEnds = 0;
  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    let path;
    try {
      path = new URL(request.url, publicOrigin).pathname;
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (path === '/kontakt/senden') {
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      const reply = (code, ok = false) => {
        response.writeHead(code);
        response.end(JSON.stringify({ ok }));
      };
      if (request.method !== 'POST') return reply(405);
      if (request.headers.origin !== publicOrigin) return reply(403);
      if (!request.headers['content-type']?.startsWith('application/json')) return reply(415);
      const now = Date.now();
      if (now >= windowEnds) {
        sent = 0;
        windowEnds = now + 60_000;
      }
      if (++sent > 12) return reply(429);
      let data;
      try {
        data = await readForm(request);
      } catch {
        return reply(400);
      }
      if (data?.website) return reply(200, true);
      const fields = contactValues(data);
      if (!fields) return reply(400);
      if (!deliver) return reply(503);
      try {
        await deliver({
          to: recipient,
          replyTo: fields.email,
          subject: 'ReluvoAI Kontakt · ' + fields.subject,
          text: 'Name: ' + fields.name + '\nE-Mail: ' + fields.email + '\n\n' + fields.message,
        });
        return reply(200, true);
      } catch {
        return reply(502);
      }
    }

    const file = path === '/' ? 'index.html' : path.slice(1);
    const allowed =
      /^(?:index|produkte|produkt-[a-z0-9-]+|ueber-uns|kontakt|impressum|datenschutz)\.html$|^(?:(?:design|home)\.css|(?:home|kontakt)\.js|social-links\.js)$|^assets\/[a-z0-9-]+\.(?:jpeg|png)$|^assets\/home-sculpture\.webp$/;
    if (request.method !== 'GET' || !allowed.test(file)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const content = await readFile(new URL(file, import.meta.url));
      response.setHeader('Content-Type', types[file.split('.').at(-1)]);
      response.end(content);
    } catch {
      response.writeHead(404).end();
    }
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.RELUVOSITE_PORT ?? 8090);
  const publicOrigin = new URL(process.env.RELUVOSITE_ORIGIN ?? 'http://127.0.0.1:' + port).origin;
  const { RELUVOSITE_SMTP_HOST, RELUVOSITE_SMTP_USER, CREDENTIALS_DIRECTORY } = process.env;
  const password = CREDENTIALS_DIRECTORY
    ? await readFile(join(CREDENTIALS_DIRECTORY, 'smtp-password'), 'utf8')
    : process.env.RELUVOSITE_SMTP_PASSWORD;
  let deliver;
  if (RELUVOSITE_SMTP_HOST && RELUVOSITE_SMTP_USER && password) {
    const { default: nodemailer } = await import('nodemailer');
    const smtpPort = Number(process.env.RELUVOSITE_SMTP_PORT ?? 465);
    const transport = nodemailer.createTransport({
      host: RELUVOSITE_SMTP_HOST,
      port: smtpPort,
      secure: smtpPort === 465,
      requireTLS: true,
      auth: { user: RELUVOSITE_SMTP_USER, pass: password },
    });
    if (process.env.RELUVOSITE_VERIFY_SMTP === 'true') {
      try {
        await transport.verify();
      } catch {
        throw new Error('Das SMTP-Postfach konnte nicht authentifiziert werden.');
      }
    }
    deliver = async (message) => {
      const result = await transport.sendMail({ from: RELUVOSITE_SMTP_USER, ...message });
      if (!result.accepted.includes(recipient)) throw new Error('Recipient rejected');
    };
  }
  contactServer({ publicOrigin, deliver }).listen(port, '127.0.0.1', () => {
    console.log('ReluvoAI website:', publicOrigin);
  });
}
