export interface Waypoint {
  lat: number;
  lon: number;
  ele?: number;
  time?: string;
}

export interface SimulationConfig {
  serverUrl: string;
  deviceId: string;
  interval: number; // in milliseconds
  speedMultiplier: number; // 1x, 2x, etc.
  isLooping: boolean;
}

export type DrawingTool = 'cursor' | 'freehand' | 'road' | 'polyline' | 'ellipse' | 'eraser';
export type RoadProfile = 'car' | 'bike' | 'foot';
export type RouteShapeType = 'freehand' | 'polyline' | 'ellipse' | 'road' | 'mixed' | 'imported';
export type RouteSourceOrigin = 'drawn' | 'local_file' | 'github';

export type DrawingSegment =
  | {
      id: string;
      type: 'freehand';
      points: Waypoint[];
      isFinished?: boolean;
      mode?: 'drag' | 'click';
      densityFactor?: number;
    }
  | {
      id: string;
      type: 'road';
      anchors: Waypoint[];
      points: Waypoint[];
      anchorPointCounts?: number[];
      profile: RoadProfile;
      isFinished: boolean;
      mode?: 'click' | 'drag';
      densityFactor?: number;
    }
  | {
      id: string;
      type: 'polyline';
      vertices: Waypoint[];
      isFinished: boolean;
      densityFactor?: number;
    }
  | {
      id: string;
      type: 'ellipse';
      center: Waypoint;
      radiusLatDeg: number;
      radiusLonDeg: number;
      startAngleRad: number;
      densityFactor?: number;
    };

export interface SavedRoute {
  id: string;
  name: string;
  route: Waypoint[];
  shapeType: RouteShapeType;
  distanceKm: number;
  createdAt: string;
  segments?: DrawingSegment[];
  densityLevel?: number;
  sourceOrigin?: RouteSourceOrigin;
  sourceRepo?: string;
  sourcePath?: string;
  gpxFileName?: string;
}

export interface TrackerInstance {
  uid: string; // Stable internal key for React/Leaflet layers
  id: string; // Device ID for Traccar (OsmAnd protocol)
  name: string; // Display name
  route: Waypoint[];
  presetId?: string;
  savedRouteId?: string;
  gpxFileName?: string;
  currentIndex: number;
  isRunning: boolean;
  isWaitingToLoop?: boolean;
  lastSentTime: Date | null;
  color: string;
  speedMultiplier: number;
  battery: number;
  isCollapsed?: boolean;
}

export type TrackerConfig = TrackerInstance;
export type TrackerStatus = TrackerInstance;

export interface ExportedTrackerSettings {
  id: string;
  name: string;
  color: string;
  speedMultiplier: number;
  battery: number;
  presetId?: string;
  savedRouteId?: string;
  gpxFileName?: string;
  route?: Waypoint[];
  isCollapsed?: boolean;
}

export interface ExportedSettings {
  version: number;
  exportedAt: string;
  config: SimulationConfig;
  globalPrefix: string;
  globalSuffix: string;
  trackers: ExportedTrackerSettings[];
  savedRoutes?: SavedRoute[];
}

export interface SimulationStatus {
  isRunning: boolean;
  currentIndex: number;
  totalPoints: number;
  lastSentTime: Date | null;
  isWaitingToLoop?: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: Date;
  message: string;
  type: 'info' | 'success' | 'error';
}

export interface PresetRoute {
  id: string;
  name: {
    pl: string;
    en: string;
  };
  gpx: string;
}

export enum AppMode {
  MANUAL_GPX = 'MANUAL_GPX',
  AI_GENERATED = 'AI_GENERATED'
}