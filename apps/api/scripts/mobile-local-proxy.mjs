import http from 'node:http';
import { networkInterfaces } from 'node:os';

// Lokaler Gerätetest: ausschließlich mobile Endpunkte weiterleiten.
const server = http.createServer((req, res) => {
  if (!req.url?.startsWith('/v1/mobile/')) {
    res.writeHead(404);
    res.end();
    return;
  }
  const upstream = http.request(
    {
      hostname: '127.0.0.1',
      port: 3000,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: '127.0.0.1:3000' },
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    },
  );
  upstream.setTimeout(30000, () => upstream.destroy());
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Die lokale API ist nicht erreichbar.' }));
  });
  req.on('aborted', () => upstream.destroy());
  req.pipe(upstream);
});
server.on('error', (error) => {
  console.error('Mobile Geräteverbindung konnte nicht gestartet werden:', error.code);
  process.exitCode = 1;
});
server.listen(3001, '0.0.0.0', () => {
  console.log(
    'Mobile Testverbindung auf Port 3001. Nur im vertrauenswürdigen lokalen Netzwerk verwenden.',
  );
  for (const entries of Object.values(networkInterfaces()))
    for (const entry of entries ?? [])
      if (entry.family === 'IPv4' && !entry.internal)
        console.log('Mögliche EXPO_PUBLIC_API_URL: http://' + entry.address + ':3001');
});
