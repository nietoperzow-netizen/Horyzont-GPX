import { SimulationConfig, Waypoint } from "./types";

export const DEFAULT_CONFIG: SimulationConfig = {
  serverUrl: 'http://srv47.mikr.us:40255',
  httpMethod: 'GET',
  deviceId: '123456789',
  interval: 2000,
  speedMultiplier: 1.0,
  isLooping: true,
};

export const TRACCAR_OSMAND_PATH = '/'; 

export const DEFAULT_CENTER: [number, number] = [54.607866, 18.032646]; // Zielnowo, Poland

// Points for Diagnostic Burst Mode
export const DIAGNOSTIC_POINTS: Waypoint[] = [
  { lat: 54.607866, lon: 18.032646, ele: 74.87, time: 'Diagnostic: Start' },
  { lat: 54.609576, lon: 18.023646, ele: 85.96, time: 'Diagnostic: Mid' },
  { lat: 54.611517, lon: 18.035425, ele: 62.81, time: 'Diagnostic: End' },
];