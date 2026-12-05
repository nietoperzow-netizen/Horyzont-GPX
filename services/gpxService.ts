import { DrawingSegment, RouteShapeType, Waypoint } from "../types";

export const parseGpx = (gpxContent: string): Waypoint[] => {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(gpxContent, "text/xml");

  const trkpts = xmlDoc.getElementsByTagName("trkpt");
  const waypoints: Waypoint[] = [];

  for (let i = 0; i < trkpts.length; i++) {
    const pt = trkpts[i];
    const lat = parseFloat(pt.getAttribute("lat") || "0");
    const lon = parseFloat(pt.getAttribute("lon") || "0");
    const eleNode = pt.getElementsByTagName("ele")[0];
    const ele = eleNode ? parseFloat(eleNode.textContent || "0") : 0;

    const timeNode = pt.getElementsByTagName("time")[0];
    const time = timeNode ? timeNode.textContent || undefined : undefined;

    if (!isNaN(lat) && !isNaN(lon)) {
      waypoints.push({ lat, lon, ele, time });
    }
  }

  return waypoints;
};

const EARTH_RADIUS_M = 6371000;

export const haversineDistanceMeters = (a: Waypoint, b: Waypoint): number => {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
};

export const calculateRouteDistanceKm = (waypoints: Waypoint[]): number => {
  if (waypoints.length < 2) return 0;
  let totalM = 0;
  for (let i = 1; i < waypoints.length; i++) {
    totalM += haversineDistanceMeters(waypoints[i - 1], waypoints[i]);
  }
  return totalM / 1000;
};

/**
 * Maps slider density level [1..100] to spacing in meters [150m .. 4m].
 * Higher densityLevel = smaller spacing = more GPX points.
 */
export const densityLevelToSpacingMeters = (densityLevel: number): number => {
  const clamped = Math.min(100, Math.max(1, densityLevel));
  const spacing = 150 * Math.pow(4 / 150, (clamped - 1) / 99);
  return Math.max(4, Math.round(spacing));
};

export const resampleOpenPolyline = (
  points: Waypoint[],
  spacingMeters: number,
  preserveVertices: boolean
): Waypoint[] => {
  if (points.length === 0) return [];
  if (points.length === 1) return [{ lat: points[0].lat, lon: points[0].lon, ele: points[0].ele ?? 75 }];

  const safeSpacing = Math.max(3, spacingMeters);
  const result: Waypoint[] = [{ lat: points[0].lat, lon: points[0].lon, ele: points[0].ele ?? 75 }];

  if (preserveVertices) {
    // Subdivide each straight segment uniformly while strictly preserving vertices
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const segLen = haversineDistanceMeters(prev, curr);
      if (segLen < 0.2) continue;
      const steps = Math.max(1, Math.min(250, Math.ceil(segLen / safeSpacing)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        result.push({
          lat: prev.lat + (curr.lat - prev.lat) * t,
          lon: prev.lon + (curr.lon - prev.lon) * t,
          ele: 75
        });
      }
      if (result.length >= 1200) break;
    }
    return result;
  }

  // Smooth arc-length resampling along freehand curve
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const segLen = haversineDistanceMeters(prev, curr);
    if (segLen < 0.2) continue;

    let distAlongSeg = safeSpacing - carry;
    while (distAlongSeg <= segLen && result.length < 1200) {
      const t = distAlongSeg / segLen;
      result.push({
        lat: prev.lat + (curr.lat - prev.lat) * t,
        lon: prev.lon + (curr.lon - prev.lon) * t,
        ele: 75
      });
      distAlongSeg += safeSpacing;
    }

    const lastPlacedOffset = distAlongSeg - safeSpacing;
    carry = lastPlacedOffset > 0 ? segLen - lastPlacedOffset : carry + segLen;
  }

  const lastInput = points[points.length - 1];
  const lastOut = result[result.length - 1];
  if (haversineDistanceMeters(lastOut, lastInput) > 0.5) {
    result.push({ lat: lastInput.lat, lon: lastInput.lon, ele: lastInput.ele ?? 75 });
  }

  return result;
};

export const getEllipseDimensionsMeters = (
  center: Waypoint,
  radiusLatDeg: number,
  radiusLonDeg: number
): { widthMeters: number; heightMeters: number; rxMeters: number; ryMeters: number } => {
  const cosLat = Math.max(0.1, Math.cos((center.lat * Math.PI) / 180));
  const rxMeters = Math.abs(radiusLonDeg) * 111320 * cosLat;
  const ryMeters = Math.abs(radiusLatDeg) * 111320;
  return {
    widthMeters: Math.round(rxMeters * 2),
    heightMeters: Math.round(ryMeters * 2),
    rxMeters,
    ryMeters
  };
};

export const dimensionsMetersToEllipseRadii = (
  center: Waypoint,
  widthMeters: number,
  heightMeters: number
): { radiusLonDeg: number; radiusLatDeg: number } => {
  const cosLat = Math.max(0.1, Math.cos((center.lat * Math.PI) / 180));
  const rxMeters = Math.max(5, widthMeters / 2);
  const ryMeters = Math.max(5, heightMeters / 2);
  return {
    radiusLonDeg: rxMeters / (111320 * cosLat),
    radiusLatDeg: ryMeters / 111320
  };
};

export const sampleEllipse = (
  center: Waypoint,
  radiusLatDeg: number,
  radiusLonDeg: number,
  startAngleRad: number,
  spacingMeters: number
): Waypoint[] => {
  const { rxMeters, ryMeters } = getEllipseDimensionsMeters(center, radiusLatDeg, radiusLonDeg);
  if (rxMeters < 1 && ryMeters < 1) return [];

  // Ramanujan approximation for ellipse perimeter
  const a = Math.max(rxMeters, ryMeters);
  const b = Math.min(rxMeters, ryMeters);
  const h = Math.pow(a - b, 2) / Math.pow(a + b || 1, 2);
  const perimeter = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));

  const safeSpacing = Math.max(3, spacingMeters);
  const count = Math.max(12, Math.min(600, Math.round(perimeter / safeSpacing)));

  const points: Waypoint[] = [];
  for (let i = 0; i <= count; i++) {
    const angle = startAngleRad + (i / count) * 2 * Math.PI;
    points.push({
      lat: center.lat + Math.abs(radiusLatDeg) * Math.sin(angle),
      lon: center.lon + Math.abs(radiusLonDeg) * Math.cos(angle),
      ele: 75
    });
  }
  return points;
};

export const getEllipseAnchorPoint = (
  center: Waypoint,
  radiusLatDeg: number,
  radiusLonDeg: number,
  startAngleRad: number
): Waypoint => ({
  lat: center.lat + Math.abs(radiusLatDeg) * Math.sin(startAngleRad),
  lon: center.lon + Math.abs(radiusLonDeg) * Math.cos(startAngleRad),
  ele: 75
});

export interface SegmentEndpoint {
  segmentId: string;
  kind: 'start' | 'end';
  point: Waypoint;
}

export const getSegmentEndpoints = (segments: DrawingSegment[]): SegmentEndpoint[] => {
  const anchors: SegmentEndpoint[] = [];
  segments.forEach(seg => {
    if (seg.type === 'freehand') {
      if (seg.points.length >= 1) {
        anchors.push({ segmentId: seg.id, kind: 'start', point: seg.points[0] });
        if (seg.points.length >= 2) {
          anchors.push({ segmentId: seg.id, kind: 'end', point: seg.points[seg.points.length - 1] });
        }
      }
    } else if (seg.type === 'polyline') {
      if (seg.vertices.length >= 1) {
        anchors.push({ segmentId: seg.id, kind: 'start', point: seg.vertices[0] });
        if (seg.vertices.length >= 2) {
          anchors.push({ segmentId: seg.id, kind: 'end', point: seg.vertices[seg.vertices.length - 1] });
        }
      }
    } else if (seg.type === 'ellipse') {
      if (seg.radiusLatDeg > 0 || seg.radiusLonDeg > 0) {
        anchors.push({
          segmentId: seg.id,
          kind: 'end',
          point: getEllipseAnchorPoint(seg.center, seg.radiusLatDeg, seg.radiusLonDeg, seg.startAngleRad)
        });
      }
    }
  });
  return anchors;
};

export const segmentsToWaypoints = (segments: DrawingSegment[], spacingMeters: number): Waypoint[] => {
  const combined: Waypoint[] = [];

  segments.forEach(seg => {
    let sampled: Waypoint[] = [];
    if (seg.type === 'freehand') {
      sampled = resampleOpenPolyline(seg.points, spacingMeters, false);
    } else if (seg.type === 'polyline') {
      sampled = resampleOpenPolyline(seg.vertices, spacingMeters, true);
    } else if (seg.type === 'ellipse') {
      sampled = sampleEllipse(seg.center, seg.radiusLatDeg, seg.radiusLonDeg, seg.startAngleRad, spacingMeters);
    }

    sampled.forEach((pt, idx) => {
      if (idx === 0 && combined.length > 0) {
        const prev = combined[combined.length - 1];
        if (haversineDistanceMeters(prev, pt) < 0.8) {
          return; // Skip duplicate snapped join point
        }
      }
      combined.push(pt);
    });
  });

  return combined;
};

export const inferShapeType = (segments: DrawingSegment[]): RouteShapeType => {
  const types = new Set(segments.map(s => s.type));
  if (types.size === 1) {
    const only = Array.from(types)[0];
    if (only === 'freehand' || only === 'polyline' || only === 'ellipse') return only;
  }
  return 'mixed';
};

const escapeXml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const serializeGpx = (name: string, waypoints: Waypoint[]): string => {
  const safeName = escapeXml(name || 'Horyzont GPX Route');
  const trkpts = waypoints
    .map(
      pt =>
        `            <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}"><ele>${(pt.ele ?? 75).toFixed(2)}</ele></trkpt>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="Horyzont GPX" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
    <metadata>
        <name>${safeName}</name>
    </metadata>
    <trk>
        <name>${safeName}</name>
        <trkseg>
${trkpts}
        </trkseg>
    </trk>
</gpx>`;
};

export interface SilhouetteGeometry {
  pathD: string;
  startPoint: { x: number; y: number } | null;
  endPoint: { x: number; y: number } | null;
}

export const buildSvgSilhouette = (
  waypoints: Waypoint[],
  width = 220,
  height = 96,
  padding = 12
): SilhouetteGeometry => {
  if (!waypoints || waypoints.length === 0) {
    return { pathD: '', startPoint: null, endPoint: null };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  waypoints.forEach(pt => {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
  });

  const avgLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(0.1, Math.cos((avgLat * Math.PI) / 180));

  const spanX = (maxLon - minLon) * cosLat;
  const spanY = maxLat - minLat;

  const innerW = Math.max(10, width - padding * 2);
  const innerH = Math.max(10, height - padding * 2);

  const scale =
    spanX === 0 && spanY === 0
      ? 1
      : Math.min(spanX > 0 ? innerW / spanX : innerW, spanY > 0 ? innerH / spanY : innerH);

  const drawnW = spanX * scale;
  const drawnH = spanY * scale;
  const offsetX = padding + (innerW - drawnW) / 2;
  const offsetY = padding + (innerH - drawnH) / 2;

  const project = (pt: Waypoint) => ({
    x: Number((offsetX + (pt.lon - minLon) * cosLat * scale).toFixed(2)),
    y: Number((offsetY + (maxLat - pt.lat) * scale).toFixed(2))
  });

  const projected = waypoints.map(project);
  const pathD = projected
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x} ${p.y}`)
    .join(' ');

  return {
    pathD,
    startPoint: projected[0] || null,
    endPoint: projected[projected.length - 1] || null
  };
};