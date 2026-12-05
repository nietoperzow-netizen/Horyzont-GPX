import { RoadProfile, Waypoint } from '../types';
import { haversineDistanceMeters } from './gpxService';

export interface RoadBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface RoadWay {
  id: number;
  highway: string;
  name?: string;
  points: Waypoint[];
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface RoadSnapHit {
  way: RoadWay;
  snappedPoint: Waypoint;
  distanceMeters: number;
}

export interface RoadRouteResult {
  points: Waypoint[];
  source: 'osrm' | 'local_graph' | 'fallback';
}

const OSRM_BASE_URLS: Record<RoadProfile, string> = {
  car: 'https://routing.openstreetmap.de/routed-car',
  bike: 'https://routing.openstreetmap.de/routed-bike',
  foot: 'https://routing.openstreetmap.de/routed-foot'
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

const EXCLUDED_HIGHWAYS = new Set([
  'proposed',
  'construction',
  'abandoned',
  'razed',
  'platform',
  'corridor',
  'elevator'
]);

const CAR_HIGHWAYS = new Set([
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
  'service',
  'road',
  'track'
]);

const BIKE_HIGHWAYS = new Set([
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
  'service',
  'road',
  'track',
  'cycleway',
  'path',
  'bridleway',
  'pedestrian'
]);

const FOOT_HIGHWAYS = new Set([
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
  'service',
  'road',
  'track',
  'footway',
  'pedestrian',
  'path',
  'steps',
  'cycleway'
]);

export const isHighwayAllowedForProfile = (highway: string, profile: RoadProfile): boolean => {
  if (!highway || EXCLUDED_HIGHWAYS.has(highway)) return false;
  if (profile === 'car') return CAR_HIGHWAYS.has(highway);
  if (profile === 'bike') return BIKE_HIGHWAYS.has(highway);
  return FOOT_HIGHWAYS.has(highway);
};

// In-memory spatial cache for Overpass vector ways (shared across tool switches)
const cachedWaysMap = new Map<number, RoadWay>();
const coveredAreas: RoadBounds[] = [];

const boundsContains = (outer: RoadBounds, inner: RoadBounds): boolean =>
  outer.south <= inner.south &&
  outer.west <= inner.west &&
  outer.north >= inner.north &&
  outer.east >= inner.east;

export const isRoadBoundsCached = (bounds: RoadBounds): boolean =>
  coveredAreas.some((area) => boundsContains(area, bounds));

export const getCachedRoadWays = (): RoadWay[] => Array.from(cachedWaysMap.values());

export const fetchOverpassRoads = async (
  bounds: RoadBounds,
  signal?: AbortSignal
): Promise<RoadWay[]> => {
  if (isRoadBoundsCached(bounds)) {
    return getCachedRoadWays();
  }

  const latSpan = Math.max(0.002, bounds.north - bounds.south);
  const lonSpan = Math.max(0.002, bounds.east - bounds.west);
  // Pad requested bounds by ~35% so small pans stay within cache
  const padded: RoadBounds = {
    south: bounds.south - latSpan * 0.35,
    west: bounds.west - lonSpan * 0.35,
    north: bounds.north + latSpan * 0.35,
    east: bounds.east + lonSpan * 0.35
  };

  const bboxStr = `${padded.south.toFixed(5)},${padded.west.toFixed(5)},${padded.north.toFixed(5)},${padded.east.toFixed(5)}`;
  const query = `[out:json][timeout:12];way["highway"]["highway"!~"proposed|construction|abandoned|razed|platform"](${bboxStr});out geom;`;

  let parsedElements: any[] | null = null;
  let lastError: unknown = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
        },
        body: `data=${encodeURIComponent(query)}`,
        signal
      });
      if (!response.ok) {
        lastError = new Error(`Overpass HTTP ${response.status}`);
        continue;
      }
      const data = await response.json();
      if (data && Array.isArray(data.elements)) {
        parsedElements = data.elements;
        break;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastError = err;
    }
  }

  if (!parsedElements) {
    if (cachedWaysMap.size > 0) {
      return getCachedRoadWays();
    }
    throw lastError instanceof Error ? lastError : new Error('Failed to fetch road grid');
  }

  for (const el of parsedElements) {
    if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
    const highway = typeof el.tags?.highway === 'string' ? el.tags.highway : '';
    if (!highway || EXCLUDED_HIGHWAYS.has(highway)) continue;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    const points: Waypoint[] = [];

    for (const g of el.geometry) {
      if (typeof g?.lat !== 'number' || typeof g?.lon !== 'number') continue;
      if (g.lat < minLat) minLat = g.lat;
      if (g.lat > maxLat) maxLat = g.lat;
      if (g.lon < minLon) minLon = g.lon;
      if (g.lon > maxLon) maxLon = g.lon;
      points.push({ lat: g.lat, lon: g.lon, ele: 75 });
    }

    if (points.length >= 2) {
      cachedWaysMap.set(el.id, {
        id: el.id,
        highway,
        name: typeof el.tags?.name === 'string' ? el.tags.name : undefined,
        points,
        minLat,
        maxLat,
        minLon,
        maxLon
      });
    }
  }

  coveredAreas.push(padded);
  if (coveredAreas.length > 24) {
    coveredAreas.shift();
  }

  return getCachedRoadWays();
};

const projectPointOntoSegment = (
  target: Waypoint,
  a: Waypoint,
  b: Waypoint,
  cosLat: number
): Waypoint => {
  const ax = a.lon * cosLat;
  const ay = a.lat;
  const bx = b.lon * cosLat;
  const by = b.lat;
  const px = target.lon * cosLat;
  const py = target.lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-16) {
    return { lat: a.lat, lon: a.lon, ele: a.ele ?? 75 };
  }

  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return {
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    ele: 75
  };
};

/**
 * Projects a cursor point onto the closest road polyline in the cached Overpass network.
 */
export const findNearestRoadPoint = (
  target: Waypoint,
  ways: RoadWay[],
  profile: RoadProfile,
  maxDistanceMeters: number
): RoadSnapHit | null => {
  if (!ways || ways.length === 0) return null;

  const cosLat = Math.max(0.1, Math.cos((target.lat * Math.PI) / 180));
  const padLat = maxDistanceMeters / 111000;
  const padLon = maxDistanceMeters / (111000 * cosLat);

  let bestHit: RoadSnapHit | null = null;
  let bestDist = maxDistanceMeters;

  for (const way of ways) {
    if (!isHighwayAllowedForProfile(way.highway, profile)) continue;
    if (
      target.lat < way.minLat - padLat ||
      target.lat > way.maxLat + padLat ||
      target.lon < way.minLon - padLon ||
      target.lon > way.maxLon + padLon
    ) {
      continue;
    }

    const pts = way.points;
    for (let i = 1; i < pts.length; i++) {
      const proj = projectPointOntoSegment(target, pts[i - 1], pts[i], cosLat);
      const dist = haversineDistanceMeters(target, proj);
      if (dist <= bestDist) {
        bestDist = dist;
        bestHit = {
          way,
          snappedPoint: proj,
          distanceMeters: dist
        };
      }
    }
  }

  return bestHit;
};

/**
 * Local client-side A* pathfinding fallback over cached Overpass vector road geometry.
 */
const findLocalRoadPath = (
  from: Waypoint,
  to: Waypoint,
  ways: RoadWay[],
  profile: RoadProfile
): Waypoint[] | null => {
  const allowedWays = ways.filter((w) => isHighwayAllowedForProfile(w.highway, profile));
  if (allowedWays.length === 0) return null;

  const startHit = findNearestRoadPoint(from, allowedWays, profile, 180);
  const endHit = findNearestRoadPoint(to, allowedWays, profile, 180);
  if (!startHit || !endHit) return null;

  // Quick same-way trace when start and end sit on the same road polyline
  if (startHit.way.id === endHit.way.id) {
    const pts = startHit.way.points;
    let sIdx = 0;
    let eIdx = 0;
    let minSDist = Infinity;
    let minEDist = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const ds = haversineDistanceMeters(startHit.snappedPoint, pts[i]);
      if (ds < minSDist) {
        minSDist = ds;
        sIdx = i;
      }
      const de = haversineDistanceMeters(endHit.snappedPoint, pts[i]);
      if (de < minEDist) {
        minEDist = de;
        eIdx = i;
      }
    }
    const slice: Waypoint[] = [startHit.snappedPoint];
    if (sIdx <= eIdx) {
      for (let i = sIdx; i <= eIdx; i++) slice.push(pts[i]);
    } else {
      for (let i = sIdx; i >= eIdx; i--) slice.push(pts[i]);
    }
    slice.push(endHit.snappedPoint);
    return slice;
  }

  const minLat = Math.min(from.lat, to.lat) - 0.025;
  const maxLat = Math.max(from.lat, to.lat) + 0.025;
  const minLon = Math.min(from.lon, to.lon) - 0.035;
  const maxLon = Math.max(from.lon, to.lon) + 0.035;

  const keyFor = (pt: Waypoint) => `${pt.lat.toFixed(6)},${pt.lon.toFixed(6)}`;
  const nodes = new Map<string, Waypoint>();
  const adj = new Map<string, Array<{ to: string; cost: number }>>();

  const addEdge = (a: Waypoint, b: Waypoint) => {
    const ka = keyFor(a);
    const kb = keyFor(b);
    if (ka === kb) return;
    if (!nodes.has(ka)) nodes.set(ka, a);
    if (!nodes.has(kb)) nodes.set(kb, b);
    const dist = haversineDistanceMeters(a, b);
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka)!.push({ to: kb, cost: dist });
    adj.get(kb)!.push({ to: ka, cost: dist });
  };

  for (const w of allowedWays) {
    if (w.maxLat < minLat || w.minLat > maxLat || w.maxLon < minLon || w.minLon > maxLon) continue;
    for (let i = 1; i < w.points.length; i++) {
      addEdge(w.points[i - 1], w.points[i]);
    }
  }

  // Connect snapped start/end points onto the nearest vertices of their respective ways
  const findClosestVertex = (pt: Waypoint, way: RoadWay): Waypoint => {
    let best = way.points[0];
    let bestD = Infinity;
    for (const wp of way.points) {
      const d = haversineDistanceMeters(pt, wp);
      if (d < bestD) {
        bestD = d;
        best = wp;
      }
    }
    return best;
  };

  const startVertex = findClosestVertex(startHit.snappedPoint, startHit.way);
  const endVertex = findClosestVertex(endHit.snappedPoint, endHit.way);
  const startKey = keyFor(startVertex);
  const goalKey = keyFor(endVertex);

  if (!nodes.has(startKey) || !nodes.has(goalKey)) return null;

  const gScore = new Map<string, number>([[startKey, 0]]);
  const fScore = new Map<string, number>([
    [startKey, haversineDistanceMeters(startVertex, endVertex)]
  ]);
  const cameFrom = new Map<string, string>();
  const open = new Set<string>([startKey]);
  let iterations = 0;

  while (open.size > 0 && iterations < 3500) {
    iterations++;
    let current = '';
    let bestF = Infinity;
    for (const k of open) {
      const f = fScore.get(k) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = k;
      }
    }
    if (!current) break;
    if (current === goalKey) {
      const path: Waypoint[] = [];
      let cur: string | undefined = current;
      while (cur) {
        const pt = nodes.get(cur);
        if (pt) path.push(pt);
        cur = cameFrom.get(cur);
      }
      path.reverse();
      return [startHit.snappedPoint, ...path, endHit.snappedPoint];
    }

    open.delete(current);
    const currentG = gScore.get(current) ?? Infinity;
    const neighbors = adj.get(current) || [];

    for (const edge of neighbors) {
      const tentativeG = currentG + edge.cost;
      if (tentativeG < (gScore.get(edge.to) ?? Infinity)) {
        cameFrom.set(edge.to, current);
        gScore.set(edge.to, tentativeG);
        const neighborPt = nodes.get(edge.to)!;
        fScore.set(edge.to, tentativeG + haversineDistanceMeters(neighborPt, endVertex));
        open.add(edge.to);
      }
    }
  }

  return null;
};

const parseGeoJsonCoords = (coords: unknown): Waypoint[] => {
  if (!Array.isArray(coords)) return [];
  const points: Waypoint[] = [];
  for (const c of coords) {
    if (Array.isArray(c) && c.length >= 2 && typeof c[0] === 'number' && typeof c[1] === 'number') {
      points.push({ lat: c[1], lon: c[0], ele: 75 });
    }
  }
  return points;
};

/**
 * Queries OSRM for road-following geometry between two points, falling back to local Overpass graph.
 */
export const fetchRoadRouteSegment = async (
  from: Waypoint,
  to: Waypoint,
  profile: RoadProfile,
  cachedWays: RoadWay[],
  signal?: AbortSignal
): Promise<RoadRouteResult> => {
  const dist = haversineDistanceMeters(from, to);
  if (dist < 1.5) {
    return { points: [from, to], source: 'fallback' };
  }

  const baseUrl = OSRM_BASE_URLS[profile];
  const url = `${baseUrl}/route/v1/driving/${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson`;

  try {
    const response = await fetch(url, { signal });
    if (response.ok) {
      const data = await response.json();
      if (data?.code === 'Ok' && Array.isArray(data.routes) && data.routes.length > 0) {
        const pts = parseGeoJsonCoords(data.routes[0]?.geometry?.coordinates);
        if (pts.length >= 2) {
          return { points: pts, source: 'osrm' };
        }
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }

  const localPath = findLocalRoadPath(from, to, cachedWays, profile);
  if (localPath && localPath.length >= 2) {
    return { points: localPath, source: 'local_graph' };
  }

  return { points: [from, to], source: 'fallback' };
};

const downsampleTrail = (trail: Waypoint[], minStepMeters = 25, maxPoints = 70): Waypoint[] => {
  if (trail.length <= 2) return trail;
  const sampled: Waypoint[] = [trail[0]];
  for (let i = 1; i < trail.length - 1; i++) {
    const prev = sampled[sampled.length - 1];
    if (haversineDistanceMeters(prev, trail[i]) >= minStepMeters) {
      sampled.push(trail[i]);
    }
  }
  sampled.push(trail[trail.length - 1]);

  if (sampled.length <= maxPoints) return sampled;

  const stride = (sampled.length - 1) / (maxPoints - 1);
  const reduced: Waypoint[] = [];
  for (let i = 0; i < maxPoints - 1; i++) {
    reduced.push(sampled[Math.round(i * stride)]);
  }
  reduced.push(sampled[sampled.length - 1]);
  return reduced;
};

/**
 * Matches a dragged freehand trail onto actual street geometry via OSRM Match/Route
 * with local Overpass road projection fallback.
 */
export const matchRoadTrail = async (
  rawTrail: Waypoint[],
  profile: RoadProfile,
  cachedWays: RoadWay[],
  signal?: AbortSignal
): Promise<RoadRouteResult> => {
  const trail = downsampleTrail(rawTrail, 25, 70);
  if (trail.length < 2) {
    return { points: trail, source: 'fallback' };
  }

  const baseUrl = OSRM_BASE_URLS[profile];
  const coordsParam = trail.map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`).join(';');
  const radiusesParam = trail.map(() => '40').join(';');
  const matchUrl = `${baseUrl}/match/v1/driving/${coordsParam}?overview=full&geometries=geojson&tidy=true&gaps=ignore&radiuses=${radiusesParam}`;

  try {
    const response = await fetch(matchUrl, { signal });
    if (response.ok) {
      const data = await response.json();
      if (data?.code === 'Ok' && Array.isArray(data.matchings) && data.matchings.length > 0) {
        const merged: Waypoint[] = [];
        for (const matching of data.matchings) {
          const pts = parseGeoJsonCoords(matching?.geometry?.coordinates);
          for (let i = 0; i < pts.length; i++) {
            if (
              merged.length === 0 ||
              haversineDistanceMeters(merged[merged.length - 1], pts[i]) >= 0.8
            ) {
              merged.push(pts[i]);
            }
          }
        }
        if (merged.length >= 2) {
          return { points: merged, source: 'osrm' };
        }
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }

  // Fallback 1: Route through up to 6 evenly spaced key points along the dragged trail
  const sparse = downsampleTrail(trail, 80, 6);
  if (sparse.length >= 2) {
    const routeCoords = sparse.map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`).join(';');
    const routeUrl = `${baseUrl}/route/v1/driving/${routeCoords}?overview=full&geometries=geojson`;
    try {
      const response = await fetch(routeUrl, { signal });
      if (response.ok) {
        const data = await response.json();
        if (data?.code === 'Ok' && Array.isArray(data.routes) && data.routes.length > 0) {
          const pts = parseGeoJsonCoords(data.routes[0]?.geometry?.coordinates);
          if (pts.length >= 2) {
            return { points: pts, source: 'osrm' };
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
    }
  }

  // Fallback 2: Local Overpass path or point-by-point road snap
  if (cachedWays.length > 0) {
    const localPath = findLocalRoadPath(trail[0], trail[trail.length - 1], cachedWays, profile);
    if (localPath && localPath.length >= 2) {
      return { points: localPath, source: 'local_graph' };
    }

    const snapped = trail.map((pt) => {
      const hit = findNearestRoadPoint(pt, cachedWays, profile, 60);
      return hit ? hit.snappedPoint : pt;
    });
    return { points: snapped, source: 'local_graph' };
  }

  return { points: trail, source: 'fallback' };
};
