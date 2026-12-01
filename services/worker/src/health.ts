import { createServer, type Server } from 'node:http';

/** /health for Railway's healthcheck; reports runner + scoring state. */
export function startHealthServer(port: number, snapshot: () => Record<string, unknown>): Promise<Server> {
  const started = Date.now();
  const server = createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
      const body = JSON.stringify({ ok: true, uptime_s: Math.round((Date.now() - started) / 1000), ...snapshot() });
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(body);
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"ok":false,"error":"not_found"}');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve(server));
  });
}
