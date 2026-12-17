import type { PreviewServer, ViteDevServer } from 'vite';
import { WebSocketServer } from 'ws';
import { Lobby, MAX_MESSAGE, validVersion } from './Lobby';

/** Local two-browser play uses the exact same room rules as the Worker, without a cloud account. */
export function attach(server: ViteDevServer | PreviewServer): void {
  const http = server.httpServer;
  if (!http) return;
  const hub = new Lobby();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  const timer = setInterval(() => hub.sweep(), 1000);
  timer.unref();
  http.on('close', () => {
    clearInterval(timer);
    for (const ws of sockets.clients) ws.terminate();
    sockets.close();
  });
  http.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/multiplayer') return; // Leave the Vite HMR socket alone.
    const origin = req.headers.origin;
    if (!validVersion(url) || (origin && origin !== 'http://' + req.headers.host && origin !== 'https://' + req.headers.host)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, ws => {
      const id = crypto.randomUUID();
      const ip = req.socket.remoteAddress ?? 'local';
      hub.connect(id, { ip, send: msg => ws.send(JSON.stringify(msg)), close: () => ws.close() });
      ws.on('message', (data, binary) => {
        if (binary) ws.close(1003);
        else void hub.receive(id, data.toString());
      });
      ws.on('error', () => ws.terminate());
      ws.on('close', () => hub.disconnect(id));
    });
  });
}
