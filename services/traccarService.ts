import { Waypoint } from "../types";

export const testConnection = async (serverUrl: string): Promise<boolean> => {
  try {
    await sendLocationUpdate(
      serverUrl,
      'connection_probe',
      { lat: 52.2297, lon: 21.0122, ele: 100 },
      0,
      0,
      100
    );
    return true;
  } catch {
    return false;
  }
};

export const sendLocationUpdate = async (
  serverUrl: string,
  deviceId: string,
  point: Waypoint,
  speed: number = 0,
  bearing: number = 0,
  battery: number = 100
): Promise<boolean> => {
  const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
  const timestamp = Math.floor(Date.now() / 1000);

  const response = await fetch('/api/traccar/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      serverUrl: cleanUrl,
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