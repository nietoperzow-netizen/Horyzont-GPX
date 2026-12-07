import { OsmAndHttpMethod, Waypoint } from "../types";

export interface TraccarSendResult {
  ok: boolean;
  status?: number;
  method?: OsmAndHttpMethod;
  error?: string;
}

export const normalizeTraccarServerUrl = (serverUrl: string): string => {
  const trimmed = serverUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('://')) {
    return trimmed;
  }
  return `http://${trimmed}`;
};

export const testConnection = async (
  serverUrl: string,
  deviceId: string = 'device_01',
  method: OsmAndHttpMethod = 'GET'
): Promise<TraccarSendResult> => {
  const cleanUrl = normalizeTraccarServerUrl(serverUrl);
  const timestamp = Math.floor(Date.now() / 1000);

  try {
    const response = await fetch('/api/traccar/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        serverUrl: cleanUrl,
        method,
        deviceId: deviceId.trim() || 'device_01',
        lat: 54.607866,
        lon: 18.032646,
        timestamp,
        speed: 0,
        bearing: 0,
        altitude: 75,
        batt: 100
      })
    });

    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.ok) {
      return { ok: true, status: payload.status ?? 200, method };
    }
    return {
      ok: false,
      status: payload?.status ?? response.status,
      method,
      error: payload?.error || `HTTP ${response.status}`
    };
  } catch (err: any) {
    return {
      ok: false,
      method,
      error: err?.message || 'Błąd połączenia sieciowego'
    };
  }
};

export const sendLocationUpdate = async (
  serverUrl: string,
  deviceId: string,
  point: Waypoint,
  speed: number = 0,
  bearing: number = 0,
  battery: number = 100,
  method: OsmAndHttpMethod = 'GET'
): Promise<boolean> => {
  const cleanUrl = normalizeTraccarServerUrl(serverUrl);
  const timestamp = Math.floor(Date.now() / 1000);

  const response = await fetch('/api/traccar/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      serverUrl: cleanUrl,
      method,
      deviceId,
      lat: point.lat,
      lon: point.lon,
      timestamp,
      speed,
      bearing,
      altitude: point.ele || 0,
      batt: battery
    })
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || `HTTP ${response.status}`);
  }

  return true;
};

export const calculateBearing = (startLat: number, startLon: number, destLat: number, destLon: number): number => {
  const startLatRad = toRadians(startLat);
  const startLonRad = toRadians(startLon);
  const destLatRad = toRadians(destLat);
  const destLonRad = toRadians(destLon);

  const y = Math.sin(destLonRad - startLonRad) * Math.cos(destLatRad);
  const x = Math.cos(startLatRad) * Math.sin(destLatRad) -
            Math.sin(startLatRad) * Math.cos(destLatRad) * Math.cos(destLonRad - startLonRad);
  
  let brng = Math.atan2(y, x);
  brng = toDegrees(brng);
  return (brng + 360) % 360;
};

const toRadians = (degrees: number) => degrees * Math.PI / 180;
const toDegrees = (radians: number) => radians * 180 / Math.PI;