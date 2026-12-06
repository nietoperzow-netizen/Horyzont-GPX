import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { RoadProfile, Waypoint } from '../types';
import { haversineDistanceMeters } from './gpxService';

export interface RoadBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface RoadWay {
  id: string;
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
  source: 'valhalla' | 'osrm' | 'local_graph' | 'fallback';
}

const OPENFREEMAP_TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const OPENFREEMAP_FALLBACK_TILE_TEMPLATE =
  'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf';
const VECTOR_TILE_ZOOM = 14;
const MAX_TILES_PER_FETCH = 16;

const VALHALLA_BASE_URL = 'https://valhalla1.openstreetmap.de';
const OSRM_FALLBACK_URL = 'https://router.project-osrm.org';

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
  'elevator',
  'rail',
  'transit',
  'ferry',
  'pier',
  'aerialway',
  'raceway'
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
  'minor',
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
  'minor',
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
  'minor',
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

// In-memory vector road cache (shared across tool switches)
const cachedWaysMap = new Map<string, RoadWay>();
const loadedTileKeys = new Set<string>();
const coveredOverpassAreas: RoadBounds[] = [];
let resolvedTileTemplate: string | null = null;
let tileTemplatePromise: Promise<string> | null = null;

const clampLat = (lat: number): number => Math.max(-85.05112878, Math.min(85.05112878, lat));

const latLonToTile = (lat: number, lon: number, z: number): { x: number; y: number } => {
  const n = Math.pow(2, z);
  const clampedLat = clampLat(lat);
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
  const y = Math.max(
    0,
    Math.min(
      n - 1,
      Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
    )
  );
  return { x, y };
};

const getTileCoordsForBounds = (
  bounds: RoadBounds,
  z = VECTOR_TILE_ZOOM
): Array<{ x: number; y: number; key: string }> => {
  const topLeft = latLonToTile(bounds.north, bounds.west, z);
  const bottomRight = latLonToTile(bounds.south, bounds.east, z);
  const minX = Math.min(topLeft.x, bottomRight.x);
  const maxX = Math.max(topLeft.x, bottomRight.x);
  const minY = Math.min(topLeft.y, bottomRight.y);
  const maxY = Math.max(topLeft.y, bottomRight.y);

  const tiles: Array<{ x: number; y: number; key: string }> = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      tiles.push({ x, y, key: `${z}/${x}/${y}` });
      if (tiles.length >= MAX_TILES_PER_FETCH) {
        return tiles;
      }
    }
  }
  return tiles;
};

const boundsContains = (outer: RoadBounds, inner: RoadBounds): boolean =>
  outer.south <= inner.south &&
  outer.west <= inner.west &&
  outer.north >= inner.north &&
  outer.east >= inner.east;

export const isRoadBoundsCached = (bounds: RoadBounds): boolean => {
  if (coveredOverpassAreas.some((area) => boundsContains(area, bounds))) {
    return true;
  }
  const tiles = getTileCoordsForBounds(bounds, VECTOR_TILE_ZOOM);
  return tiles.length > 0 && tiles.every((t) => loadedTileKeys.has(t.key));
};

export const getCachedRoadWays = (): RoadWay[] => Array.from(cachedWaysMap.values());

const resolveOpenFreeMapTemplate = async (signal?: AbortSignal): Promise<string> => {
  if (resolvedTileTemplate) return resolvedTileTemplate;
  if (!tileTemplatePromise) {
    tileTemplatePromise = fetch(OPENFREEMAP_TILEJSON_URL, { signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const tmpl =
          data && Array.isArray(data.tiles) && typeof data.tiles[0] === 'string'
            ? data.tiles[0]
            : OPENFREEMAP_FALLBACK_TILE_TEMPLATE;
        resolvedTileTemplate = tmpl;
        return tmpl;
      })
      .catch(() => {
        resolvedTileTemplate = OPENFREEMAP_FALLBACK_TILE_TEMPLATE;
        return OPENFREEMAP_FALLBACK_TILE_TEMPLATE;
      });
  }
  return tileTemplatePromise;
};

const normalizeTileHighwayTag = (props: Record<string, unknown>): string => {
  const cls = typeof props.class === 'string' ? props.class : '';
  const sub = typeof props.subclass === 'string' ? props.subclass : '';
  if (!cls || EXCLUDED_HIGHWAYS.has(cls) || EXCLUDED_HIGHWAYS.has(sub)) return '';
  if (cls === 'path') {
    if (sub === 'cycleway') return 'cycleway';
    if (sub === 'footway') return 'footway';
    if (sub === 'pedestrian') return 'pedestrian';
    if (sub === 'steps') return 'steps';
    if (sub === 'bridleway') return 'bridleway';
    return 'path';
  }
  if (cls === 'minor') return 'residential';
  return cls;
};

const addCoordinateSequence = (
  wayId: string,
  highway: string,
  name: string | undefined,
  coords: number[][]
): void => {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  const points: Waypoint[] = [];

  for (const c of coords) {
    if (!Array.isArray(c) || c.length < 2) continue;
    const lon = c[0];
    const lat = c[1];
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    points.push({ lat, lon, ele: 75 });
  }

  if (points.length >= 2) {
    cachedWaysMap.set(wayId, {
      id: wayId,
      highway,
      name,
      points,
      minLat,
      maxLat,
      minLon,
      maxLon
    });
  }
};

const fetchOpenFreeMapVectorRoads = async (
  bounds: RoadBounds,
  signal?: AbortSignal
): Promise<boolean> => {
  const tiles = getTileCoordsForBounds(bounds, VECTOR_TILE_ZOOM);
  const missingTiles = tiles.filter((t) => !loadedTileKeys.has(t.key));
  if (missingTiles.length === 0) return true;

  const template = await resolveOpenFreeMapTemplate(signal);
  let loadedCount = 0;

  await Promise.all(
    missingTiles.map(async (tile) => {
      if (signal?.aborted) return;
      const url = template
        .replace('{z}', String(VECTOR_TILE_ZOOM))
        .replace('{x}', String(tile.x))
        .replace('{y}', String(tile.y));

      const response = await fetch(url, { signal });
      if (!response.ok) return;

      const buf = await response.arrayBuffer();
      const vt = new VectorTile(new PbfReader(new Uint8Array(buf)));
      const layer = vt.layers.transportation;
      if (layer) {
        for (let i = 0; i < layer.length; i++) {
          const feature = layer.feature(i);
          if (feature.type !== 2) continue; // LineString / MultiLineString
          const highway = normalizeTileHighwayTag(feature.properties);
          if (!highway) continue;

          const geo = feature.toGeoJSON(tile.x, tile.y, VECTOR_TILE_ZOOM);
          const geom = geo?.geometry;
          if (!geom) continue;
          const name =
            typeof feature.properties.name === 'string' ? feature.properties.name : undefined;

          if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
            addCoordinateSequence(`${tile.key}:${i}:0`, highway, name, geom.coordinates as number[][]);
          } else if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
            (geom.coordinates as number[][][]).forEach((line, partIdx) => {
              addCoordinateSequence(`${tile.key}:${i}:${partIdx}`, highway, name, line);
            });
          }
        }
      }

      loadedTileKeys.add(tile.key);
      if (loadedTileKeys.size > 120) {
        const oldest = loadedTileKeys.values().next().value;
        if (oldest) loadedTileKeys.delete(oldest);
      }
      loadedCount++;
    })
  );

  return loadedCount > 0;
};

/**
 * Fetches & caches vector road geometries for the visible map area.
 * Primary: OpenFreeMap CDN MVT vector tiles (~50ms, CORS *).
 * Fallback: Overpass API if vector tiles fail.
 */
export const fetchOverpassRoads = async (
  bounds: RoadBounds,
  signal?: AbortSignal
): Promise<RoadWay[]> => {
  if (isRoadBoundsCached(bounds)) {
    return getCachedRoadWays();
  }

  try {
    const ok = await fetchOpenFreeMapVectorRoads(bounds, signal);
    if (ok) {
      return getCachedRoadWays();
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }

  // Fallback: Overpass QL
  const latSpan = Math.max(0.002, bounds.north - bounds.south);
  const lonSpan = Math.max(0.002, bounds.east - bounds.west);
  const padded: RoadBounds = {
    south: bounds.south - latSpan * 0.35,
    west: bounds.west - lonSpan * 0.35,
    north: bounds.north + latSpan * 0.35,
    east: bounds.east + lonSpan * 0.35
  };

  const bboxStr = `${padded.south.toFixed(5)},${padded.west.toFixed(5)},${padded.north.toFixed(5)},${padded.east.toFixed(5)}`;
  const query = `[out:json][timeout:10];way["highway"]["highway"!~"proposed|construction|abandoned|razed|platform"](${bboxStr});out geom;`;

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
      if (!response.ok) continue;
      const data = await response.json();
      if (data && Array.isArray(data.elements)) {
        for (const el of data.elements) {
          if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
          const highway = typeof el.tags?.highway === 'string' ? el.tags.highway : '';
          if (!highway || EXCLUDED_HIGHWAYS.has(highway)) continue;
          const coords = el.geometry
            .filter((g: any) => typeof g?.lat === 'number' && typeof g?.lon === 'number')
            .map((g: any) => [g.lon, g.lat]);
          addCoordinateSequence(
            `osm:${el.id}`,
            highway,
            typeof el.tags?.name === 'string' ? el.tags.name : undefined,
            coords
          );
        }
        coveredOverpassAreas.push(padded);
        if (coveredOverpassAreas.length > 24) {
          coveredOverpassAreas.shift();
        }
        break;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
    }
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
 * Projects a cursor point onto the closest road polyline in the cached vector road network.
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
 * Local client-side A* pathfinding fallback over cached vector road geometry.
 */
export const findLocalRoadPath = (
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

  // ~1.1m quantization merges shared vertices across vector tile edges cleanly
  const keyFor = (pt: Waypoint) => `${pt.lat.toFixed(5)},${pt.lon.toFixed(5)}`;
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

  while (open.size > 0 && iterations < 4000) {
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

const decodePolyline6 = (encoded: string): Waypoint[] => {
  const points: Waypoint[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e6, lon: lng / 1e6, ele: 75 });
  }
  return points;
};

const valhallaCostingForProfile = (profile: RoadProfile): string => {
  if (profile === 'bike') return 'bicycle';
  if (profile === 'foot') return 'pedestrian';
  return 'auto';
};

const extractValhallaTripPoints = (data: any): Waypoint[] => {
  const legs = data?.trip?.legs;
  if (!Array.isArray(legs) || legs.length === 0) return [];
  const merged: Waypoint[] = [];
  for (const leg of legs) {
    if (typeof leg?.shape !== 'string') continue;
    const pts = decodePolyline6(leg.shape);
    for (const pt of pts) {
      if (
        merged.length === 0 ||
        haversineDistanceMeters(merged[merged.length - 1], pt) >= 0.8
      ) {
        merged.push(pt);
      }
    }
  }
  return merged;
};

/**
 * Queries Valhalla (primary, profile-aware) and OSRM (backup) for road-following geometry,
 * falling back to the local OpenFreeMap vector graph.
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

  // 1. Valhalla /route (supports car/bike/foot natively)
  try {
    const response = await fetch(`${VALHALLA_BASE_URL}/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [
          { lat: from.lat, lon: from.lon },
          { lat: to.lat, lon: to.lon }
        ],
        costing: valhallaCostingForProfile(profile)
      }),
      signal
    });
    if (response.ok) {
      const data = await response.json();
      const pts = extractValhallaTripPoints(data);
      if (pts.length >= 2) {
        return { points: pts, source: 'valhalla' };
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }

  // 2. OSRM fallback
  const osrmUrl = `${OSRM_FALLBACK_URL}/route/v1/driving/${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson`;
  try {
    const response = await fetch(osrmUrl, { signal });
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

  // 3. Local OpenFreeMap A* graph fallback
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
 * Matches a dragged freehand trail onto actual street geometry via Valhalla trace_route (map_snap),
 * OSRM match/route fallback, and local OpenFreeMap vector projection.
 */
export const matchRoadTrail = async (
  rawTrail: Waypoint[],
  profile: RoadProfile,
  cachedWays: RoadWay[],
  signal?: AbortSignal
): Promise<RoadRouteResult> => {
  const downsampled = downsampleTrail(rawTrail, 20, 75);
  if (downsampled.length < 2) {
    return { points: downsampled, source: 'fallback' };
  }

  // Pre-snap dragged trail vertices onto nearby vector roads for clean map-matching
  const trail =
    cachedWays.length > 0
      ? downsampled.map((pt) => {
          const hit = findNearestRoadPoint(pt, cachedWays, profile, 90);
          return hit ? hit.snappedPoint : pt;
        })
      : downsampled;

  // 1. Valhalla /trace_route (profile-aware map matching)
  try {
    const response = await fetch(`${VALHALLA_BASE_URL}/trace_route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: trail.map((pt) => ({ lat: pt.lat, lon: pt.lon })),
        costing: valhallaCostingForProfile(profile),
        shape_match: 'map_snap',
        trace_options: { search_radius: 75 }
      }),
      signal
    });
    if (response.ok) {
      const data = await response.json();
      const pts = extractValhallaTripPoints(data);
      if (pts.length >= 2) {
        return { points: pts, source: 'valhalla' };
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }

  // 2. OSRM /match fallback
  const coordsParam = trail.map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`).join(';');
  const radiusesParam = trail.map(() => '45').join(';');
  const matchUrl = `${OSRM_FALLBACK_URL}/match/v1/driving/${coordsParam}?overview=full&geometries=geojson&tidy=true&gaps=ignore&radiuses=${radiusesParam}`;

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

  // 3. Sparse multi-waypoint route (Valhalla -> OSRM)
  const sparse = downsampleTrail(trail, 60, 6);
  if (sparse.length >= 2) {
    try {
      const response = await fetch(`${VALHALLA_BASE_URL}/route`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locations: sparse.map((pt) => ({ lat: pt.lat, lon: pt.lon })),
          costing: valhallaCostingForProfile(profile)
        }),
        signal
      });
      if (response.ok) {
        const data = await response.json();
        const pts = extractValhallaTripPoints(data);
        if (pts.length >= 2) {
          return { points: pts, source: 'valhalla' };
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
    }

    const routeCoords = sparse.map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)}`).join(';');
    const routeUrl = `${OSRM_FALLBACK_URL}/route/v1/driving/${routeCoords}?overview=full&geometries=geojson`;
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

  // 4. Local OpenFreeMap path or point-by-point road snap
  if (cachedWays.length > 0) {
    const localPath = findLocalRoadPath(trail[0], trail[trail.length - 1], cachedWays, profile);
    if (localPath && localPath.length >= 2) {
      return { points: localPath, source: 'local_graph' };
    }

    const snapped = trail.map((pt) => {
      const hit = findNearestRoadPoint(pt, cachedWays, profile, 90);
      return hit ? hit.snappedPoint : pt;
    });
    return { points: snapped, source: 'local_graph' };
  }

  return { points: trail, source: 'fallback' };
};
