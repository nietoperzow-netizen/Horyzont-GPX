import express from 'express';
import type { Request, Response } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const REQUEST_TIMEOUT_MS = 8000;

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // Multicast & reserved

  return false;
}

function isPrivateOrBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    return isPrivateOrBlockedIpv4(ip);
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) {
        return isPrivateOrBlockedIpv4(mapped);
      }
    }
    // fc00::/7 (Unique Local Addresses)
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    // fe80::/10 (Link-local)
    if (/^fe[89ab]/.test(ip)) return true;
    // ff00::/8 (Multicast)
    if (ip.startsWith('ff')) return true;
    return false;
  }

  return true;
}

async function validateTraccarServerUrl(rawServerUrl: unknown): Promise<URL> {
  if (typeof rawServerUrl !== 'string') {
    throw new Error('Brak adresu serwera.');
  }

  const trimmed = rawServerUrl.trim();
  if (!trimmed || trimmed.length > 512) {
    throw new Error('Nieprawidłowy adres serwera.');
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('://')
      ? trimmed
      : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Nieprawidłowy format adresu URL serwera.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Dozwolone są wyłącznie protokoły HTTP oraz HTTPS.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Adres serwera nie może zawierać danych logowania.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Niedozwolony host docelowy.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Adresy prywatne i lokalne są zablokowane.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(hostname, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error('Nie udało się rozwiązać nazwy domeny serwera.');
  }

  for (const record of resolved) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error('Docelowy adres IP serwera jest zablokowany.');
    }
  }

  return parsed;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.post('/api/traccar/send', async (req: Request, res: Response) => {
    try {
      const {
        serverUrl,
        method,
        deviceId,
        lat,
        lon,
        timestamp,
        speed,
        bearing,
        altitude,
        batt
      } = req.body ?? {};

      const upstreamMethod = method === undefined
        ? 'GET'
        : typeof method === 'string'
          ? method.trim().toUpperCase()
          : '';
      if (upstreamMethod !== 'GET' && upstreamMethod !== 'POST') {
        return res.status(400).json({ ok: false, error: 'Dozwolone są wyłącznie metody HTTP GET oraz POST.' });
      }

      if (typeof deviceId !== 'string' || !deviceId.trim() || deviceId.trim().length > 128) {
        return res.status(400).json({ ok: false, error: 'Nieprawidłowy identyfikator urządzenia (Device ID).' });
      }

      const numLat = Number(lat);
      const numLon = Number(lon);
      if (!Number.isFinite(numLat) || numLat < -90 || numLat > 90 || !Number.isFinite(numLon) || numLon < -180 || numLon > 180) {
        return res.status(400).json({ ok: false, error: 'Nieprawidłowe współrzędne geograficzne.' });
      }

      const numTimestamp = Number.isFinite(Number(timestamp)) && Number(timestamp) > 0
        ? Math.floor(Number(timestamp))
        : Math.floor(Date.now() / 1000);
      const numSpeed = Number.isFinite(Number(speed)) && Number(speed) >= 0 ? Number(speed) : 0;
      const numBearing = Number.isFinite(Number(bearing)) ? Number(bearing) : 0;
      const numAltitude = Number.isFinite(Number(altitude)) ? Number(altitude) : 0;
      const numBatt = Number.isFinite(Number(batt)) ? Math.min(100, Math.max(0, Number(batt))) : 100;

      const parsedUrl = await validateTraccarServerUrl(serverUrl);
      const cleanPath = parsedUrl.pathname && parsedUrl.pathname !== '/'
        ? parsedUrl.pathname.replace(/\/+$/, '')
        : '';

      const params = new URLSearchParams({
        id: deviceId.trim(),
        lat: String(numLat),
        lon: String(numLon),
        timestamp: String(numTimestamp),
        speed: String(numSpeed),
        bearing: String(numBearing),
        altitude: String(numAltitude),
        batt: String(numBatt)
      });

      const targetEndpoint = `${parsedUrl.origin}${cleanPath}/?${params.toString()}`;

      const upstreamRes = await fetch(targetEndpoint, {
        method: upstreamMethod,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });

      if (upstreamRes.ok) {
        return res.json({ ok: true, status: upstreamRes.status, method: upstreamMethod });
      }

      return res.status(502).json({
        ok: false,
        status: upstreamRes.status,
        method: upstreamMethod,
        error: `Serwer Traccar zwrócił status HTTP ${upstreamRes.status}`
      });
    } catch (error: any) {
      const message = error?.name === 'TimeoutError'
        ? 'Przekroczono czas oczekiwania na odpowiedź serwera Traccar.'
        : (error?.message || 'Nie udało się połączyć z serwerem Traccar.');
      return res.status(400).json({ ok: false, error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Horyzont GPX server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
