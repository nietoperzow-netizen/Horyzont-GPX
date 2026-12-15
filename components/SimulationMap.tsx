import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { DrawingSegment, DrawingTool, RoadProfile, TrackerInstance, Waypoint } from '../types';
import {
  getEllipseAnchorPoint,
  getSegmentEndpoints,
  haversineDistanceMeters,
  sampleSegment
} from '../services/gpxService';
import {
  fetchOverpassRoads,
  fetchRoadRouteSegment,
  findLocalRoadPath,
  findNearestRoadPoint,
  getCachedRoadWays,
  isRoadBoundsCached,
  matchRoadTrail,
  RoadSnapHit,
  RoadWay
} from '../services/roadSnapService';
import { MAP_INTERACTION_TOKENS } from './ui/tokens';

export type RoadToolStatus = 'idle' | 'loading_grid' | 'routing' | 'zoom_too_low' | 'no_match';

interface SimulationMapProps {
  trackers: TrackerInstance[];
  globalSpeedMultiplier?: number;
  focusedTrackerId?: string | null;
  onClearFocus?: () => void;
  onSelectTracker?: (trackerUid: string) => void;
  // Drawing mode props
  isDrawingMode?: boolean;
  drawingTool?: DrawingTool;
  onSelectDrawingTool?: (tool: DrawingTool) => void;
  roadProfile?: RoadProfile;
  drawingSegments?: DrawingSegment[];
  drawingSpacingMeters?: number;
  drawingColor?: string;
  selectedSegmentId?: string | null;
  onSelectSegment?: (segmentId: string) => void;
  onChangeDrawingSegments?: React.Dispatch<React.SetStateAction<DrawingSegment[]>>;
  onChangeSegmentDensityFactor?: (segmentId: string, factor: number) => void;
  onDeleteSegment?: (segmentId: string) => void;
  onRoadStatusChange?: (status: RoadToolStatus) => void;
  drawingFitNonce?: number;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createSegmentId = (): string =>
  `seg_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;

const SNAP_THRESHOLD_PX = MAP_INTERACTION_TOKENS.snapThresholdPx;
const RING_MIN_RADIUS_PX = MAP_INTERACTION_TOKENS.ringMinDiameterPx / 2; // 35px -> 70px diameter
const RING_MAX_RADIUS_PX = MAP_INTERACTION_TOKENS.ringMaxDiameterPx / 2; // 75px -> 150px diameter
const RING_RIM_HIT_TOLERANCE_PX = MAP_INTERACTION_TOKENS.ringRimHitTolerancePx;
const RING_MIN_INTERACTIVE_PX = MAP_INTERACTION_TOKENS.ringMinInteractivePx;
const DEFAULT_RING_HANDLE_ANGLE = MAP_INTERACTION_TOKENS.ringDefaultHandleAngleRad;

const clampFactor = (factor: number): number =>
  Math.max(0.25, Math.min(3, Math.round(factor * 20) / 20));

const getEffectiveSpacingMeters = (baseSpacingMeters: number, factor: number): number => {
  const safeFactor = Math.max(0.25, Math.min(3, factor));
  return Math.max(3, baseSpacingMeters / safeFactor);
};

const getRingRadiusPx = (factor: number): number => {
  const safeFactor = Math.max(0.25, Math.min(3, factor));
  const t = (3 - safeFactor) / 2.75; // 0 at factor=3 (70px diameter), 1 at factor=0.25 (150px diameter)
  return RING_MIN_RADIUS_PX + t * (RING_MAX_RADIUS_PX - RING_MIN_RADIUS_PX);
};

const ringPxToFactor = (distPx: number): number => {
  const span = Math.max(1, RING_MAX_RADIUS_PX - RING_MIN_RADIUS_PX);
  const t = Math.max(0, Math.min(1, (distPx - RING_MIN_RADIUS_PX) / span));
  return clampFactor(3 - t * 2.75);
};

const getSegmentEndAnchor = (seg: DrawingSegment): Waypoint | null => {
  if ((seg.type === 'freehand' || seg.type === 'road') && seg.points.length >= 2) {
    return seg.points[seg.points.length - 1];
  }
  if (seg.type === 'polyline' && seg.vertices.length >= 2) {
    return seg.vertices[seg.vertices.length - 1];
  }
  if (seg.type === 'ellipse' && (seg.radiusLatDeg > 0.00003 || seg.radiusLonDeg > 0.00003)) {
    return getEllipseAnchorPoint(seg.center, seg.radiusLatDeg, seg.radiusLonDeg, seg.startAngleRad);
  }
  return null;
};

const getResizeCursorForAngle = (angleRad: number): string => {
  const c = Math.abs(Math.cos(angleRad));
  const s = Math.abs(Math.sin(angleRad));
  if (c > 0.9) return 'ew-resize';
  if (s > 0.9) return 'ns-resize';
  return Math.cos(angleRad) * Math.sin(angleRad) > 0 ? 'nwse-resize' : 'nesw-resize';
};

const splitSegmentsAtPoint = (
  segments: DrawingSegment[],
  targetPt: Waypoint,
  spacingMeters: number
): DrawingSegment[] => {
  const updatedSegments: DrawingSegment[] = [];

  for (const seg of segments) {
    const pts = sampleSegment(seg, spacingMeters);
    const ptIdx = pts.findIndex(p => haversineDistanceMeters(p, targetPt) < 1.5);
    if (ptIdx === -1) {
      updatedSegments.push(seg);
      continue;
    }

    const leftPts = pts.slice(0, ptIdx);
    const rightPts = pts.slice(ptIdx + 1);

    if (seg.type === 'freehand') {
      if (leftPts.length >= 1) {
        updatedSegments.push({
          ...seg,
          id: `${seg.id}_l_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          points: leftPts
        });
      }
      if (rightPts.length >= 1) {
        updatedSegments.push({
          ...seg,
          id: `${seg.id}_r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          points: rightPts
        });
      }
    } else if (seg.type === 'road') {
      const anchorsList = seg.anchors || [];
      const leftInnerAnchors = anchorsList.filter(a => leftPts.some(p => haversineDistanceMeters(p, a) < 3));
      const rightInnerAnchors = anchorsList.filter(a => rightPts.some(p => haversineDistanceMeters(p, a) < 3));

      const buildSplitAnchors = (ptsSlice: Waypoint[], inner: Waypoint[]): Waypoint[] => {
        if (ptsSlice.length === 0) return [];
        if (ptsSlice.length === 1) return [ptsSlice[0]];
        const res: Waypoint[] = [ptsSlice[0]];
        inner.forEach((a) => {
          if (
            haversineDistanceMeters(res[res.length - 1], a) >= 1.5 &&
            haversineDistanceMeters(ptsSlice[ptsSlice.length - 1], a) >= 1.5
          ) {
            res.push(a);
          }
        });
        res.push(ptsSlice[ptsSlice.length - 1]);
        return res;
      };

      if (leftPts.length >= 1) {
        updatedSegments.push({
          ...seg,
          id: `${seg.id}_l_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          anchors: buildSplitAnchors(leftPts, leftInnerAnchors),
          points: leftPts,
          anchorPointCounts: undefined
        });
      }
      if (rightPts.length >= 1) {
        updatedSegments.push({
          ...seg,
          id: `${seg.id}_r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          anchors: buildSplitAnchors(rightPts, rightInnerAnchors),
          points: rightPts,
          anchorPointCounts: undefined
        });
      }
    } else if (seg.type === 'polyline') {
      const verts = seg.vertices || [];
      const vIdx = verts.findIndex(v => haversineDistanceMeters(v, targetPt) < 1.5);
      if (vIdx !== -1) {
        const leftVerts = verts.slice(0, vIdx);
        const rightVerts = verts.slice(vIdx + 1);
        if (leftVerts.length >= 1) {
          updatedSegments.push({
            ...seg,
            id: `${seg.id}_l_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            vertices: leftVerts
          });
        }
        if (rightVerts.length >= 1) {
          updatedSegments.push({
            ...seg,
            id: `${seg.id}_r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            vertices: rightVerts
          });
        }
      } else {
        if (leftPts.length >= 1) {
          updatedSegments.push({
            ...seg,
            id: `${seg.id}_l_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            vertices: leftPts
          });
        }
        if (rightPts.length >= 1) {
          updatedSegments.push({
            ...seg,
            id: `${seg.id}_r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            vertices: rightPts
          });
        }
      }
    } else if (seg.type === 'ellipse') {
      if (leftPts.length >= 1) {
        updatedSegments.push({
          id: `seg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'freehand',
          densityFactor: seg.densityFactor,
          isFinished: true,
          mode: 'drag',
          points: leftPts
        });
      }
      if (rightPts.length >= 1) {
        updatedSegments.push({
          id: `seg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'freehand',
          densityFactor: seg.densityFactor,
          isFinished: true,
          mode: 'drag',
          points: rightPts
        });
      }
    } else {
      updatedSegments.push(seg);
    }
  }

  return updatedSegments;
};

type RoadSegmentType = Extract<DrawingSegment, { type: 'road' }>;

interface RoadDragContext {
  segmentId: string;
  profile: RoadProfile;
  prevAnchor: Waypoint;
  nextAnchor: Waypoint;
  prevAnchorIdx: number;
  nextAnchorIdx: number;
  isExistingAnchor: boolean;
  targetAnchorIdx: number;
  normalizedAnchors: Waypoint[];
  normalizedCounts: number[];
}

const distancePointToSegmentMeters = (p: Waypoint, a: Waypoint, b: Waypoint): { dist: number; t: number } => {
  const cosLat = Math.max(0.1, Math.cos((p.lat * Math.PI) / 180));
  const ax = a.lon * cosLat;
  const ay = a.lat;
  const bx = b.lon * cosLat;
  const by = b.lat;
  const px = p.lon * cosLat;
  const py = p.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 1e-16 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
  const proj: Waypoint = {
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    ele: 75
  };
  return { dist: haversineDistanceMeters(p, proj), t };
};

const getPolylineMidpoint = (pts: Waypoint[]): Waypoint | null => {
  if (pts.length < 2) return null;
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const len = haversineDistanceMeters(pts[i - 1], pts[i]);
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen < 1) {
    return {
      lat: (pts[0].lat + pts[pts.length - 1].lat) / 2,
      lon: (pts[0].lon + pts[pts.length - 1].lon) / 2,
      ele: 75
    };
  }
  const half = totalLen / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (acc + len >= half) {
      const t = len > 0 ? (half - acc) / len : 0;
      const a = pts[i];
      const b = pts[i + 1];
      return {
        lat: a.lat + (b.lat - a.lat) * t,
        lon: a.lon + (b.lon - a.lon) * t,
        ele: 75
      };
    }
    acc += len;
  }
  return pts[Math.floor(pts.length / 2)];
};

const resolveRoadDragContext = (seg: RoadSegmentType, grabbedPt: Waypoint): RoadDragContext | null => {
  const pts = seg.points;
  if (!pts || pts.length < 2) return null;

  const baseAnchors: Waypoint[] =
    seg.anchors && seg.anchors.length >= 2
      ? seg.anchors
      : [pts[0], pts[pts.length - 1]];

  let normalizedCounts: number[] = [];
  const rawCounts = seg.anchorPointCounts;
  const countsValid =
    Boolean(rawCounts) &&
    rawCounts!.length === baseAnchors.length &&
    rawCounts![0] === 1 &&
    rawCounts![rawCounts!.length - 1] === pts.length &&
    rawCounts!.every((c, idx) => idx === 0 || c >= rawCounts![idx - 1]);

  if (countsValid && rawCounts) {
    normalizedCounts = [...rawCounts];
  } else {
    normalizedCounts = [1];
    let searchFrom = 1;
    for (let k = 1; k < baseAnchors.length - 1; k++) {
      let bestIdx = Math.min(searchFrom, pts.length - 2);
      let bestDist = Infinity;
      for (let i = searchFrom; i < pts.length - 1; i++) {
        const d = haversineDistanceMeters(pts[i], baseAnchors[k]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      searchFrom = Math.min(pts.length - 2, bestIdx + 1);
      normalizedCounts.push(bestIdx + 1);
    }
    normalizedCounts.push(pts.length);
  }

  // 1. Check if user grabbed an existing interior anchor key node
  let matchedAnchorIdx = -1;
  let matchedAnchorDist = 2.5;
  for (let i = 1; i < baseAnchors.length - 1; i++) {
    const d = haversineDistanceMeters(baseAnchors[i], grabbedPt);
    if (d < matchedAnchorDist) {
      matchedAnchorDist = d;
      matchedAnchorIdx = i;
    }
  }

  if (matchedAnchorIdx !== -1) {
    return {
      segmentId: seg.id,
      profile: seg.profile,
      prevAnchor: baseAnchors[matchedAnchorIdx - 1],
      nextAnchor: baseAnchors[matchedAnchorIdx + 1],
      prevAnchorIdx: matchedAnchorIdx - 1,
      nextAnchorIdx: matchedAnchorIdx + 1,
      isExistingAnchor: true,
      targetAnchorIdx: matchedAnchorIdx,
      normalizedAnchors: baseAnchors,
      normalizedCounts
    };
  }

  // 2. Grabbed an interior GPX point: locate its leg using closest point-to-segment projection
  let bestPos = 0.5;
  let bestSegDist = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const { dist, t } = distancePointToSegmentMeters(grabbedPt, pts[i], pts[i + 1]);
    if (dist < bestSegDist) {
      bestSegDist = dist;
      bestPos = i + t;
    }
  }

  let legIdx = 0;
  for (let k = 0; k < normalizedCounts.length - 1; k++) {
    const startPos = normalizedCounts[k] - 1;
    const endPos = normalizedCounts[k + 1] - 1;
    if (bestPos >= startPos - 0.01 && bestPos <= endPos + 0.01) {
      legIdx = k;
      break;
    }
    if (bestPos > endPos) {
      legIdx = Math.min(k + 1, normalizedCounts.length - 2);
    }
  }

  return {
    segmentId: seg.id,
    profile: seg.profile,
    prevAnchor: baseAnchors[legIdx],
    nextAnchor: baseAnchors[legIdx + 1],
    prevAnchorIdx: legIdx,
    nextAnchorIdx: legIdx + 1,
    isExistingAnchor: false,
    targetAnchorIdx: legIdx + 1,
    normalizedAnchors: baseAnchors,
    normalizedCounts
  };
};

const buildSplicedRoadSegment = (
  seg: RoadSegmentType,
  ctx: RoadDragContext,
  targetMidPt: Waypoint,
  leg1Points: Waypoint[],
  leg2Points: Waypoint[]
): RoadSegmentType => {
  const pts = seg.points;
  const counts = ctx.normalizedCounts;
  const anchors = ctx.normalizedAnchors;
  const prevAnchor = anchors[ctx.prevAnchorIdx];
  const nextAnchor = anchors[ctx.nextAnchorIdx];

  const prefix = pts.slice(0, counts[ctx.prevAnchorIdx]);
  const suffix = pts.slice(counts[ctx.nextAnchorIdx] - 1);

  const leg1 = leg1Points.length >= 2 ? leg1Points : [prevAnchor, targetMidPt];
  const leg2 = leg2Points.length >= 2 ? leg2Points : [targetMidPt, nextAnchor];

  const midAnchor = leg1[leg1.length - 1];
  const leg1Body =
    haversineDistanceMeters(prevAnchor, leg1[0]) > 35 ? leg1 : leg1.slice(1);

  const endTrimmed =
    haversineDistanceMeters(nextAnchor, leg2[leg2.length - 1]) > 35
      ? leg2
      : leg2.slice(0, -1);
  const leg2Body =
    endTrimmed.length > 0 && haversineDistanceMeters(midAnchor, endTrimmed[0]) > 10
      ? endTrimmed
      : endTrimmed.slice(1);

  const nextPoints = [...prefix, ...leg1Body, ...leg2Body, ...suffix];
  const midCount = prefix.length + leg1Body.length;
  const oldSpan = counts[ctx.nextAnchorIdx] - counts[ctx.prevAnchorIdx];
  const newSpan = leg1Body.length + leg2Body.length + 1;
  const delta = newSpan - oldSpan;

  if (ctx.isExistingAnchor) {
    const nextAnchors = anchors.map((a, idx) => (idx === ctx.targetAnchorIdx ? midAnchor : a));
    const nextCounts = counts.map((c, idx) => {
      if (idx < ctx.targetAnchorIdx) return c;
      if (idx === ctx.targetAnchorIdx) return midCount;
      return c + delta;
    });
    return {
      ...seg,
      anchors: nextAnchors,
      points: nextPoints,
      anchorPointCounts: nextCounts
    };
  }

  const nextAnchors = [
    ...anchors.slice(0, ctx.targetAnchorIdx),
    midAnchor,
    ...anchors.slice(ctx.targetAnchorIdx)
  ];
  const nextCounts = [
    ...counts.slice(0, ctx.targetAnchorIdx),
    midCount,
    ...counts.slice(ctx.nextAnchorIdx).map((c) => c + delta)
  ];
  return {
    ...seg,
    anchors: nextAnchors,
    points: nextPoints,
    anchorPointCounts: nextCounts
  };
};

const SimulationMap: React.FC<SimulationMapProps> = ({
  trackers,
  globalSpeedMultiplier = 1,
  focusedTrackerId,
  onClearFocus,
  onSelectTracker,
  isDrawingMode = false,
  drawingTool = 'cursor',
  onSelectDrawingTool,
  roadProfile = 'car' as RoadProfile,
  drawingSegments = [],
  drawingSpacingMeters = 25,
  drawingColor = '#0070f3',
  selectedSegmentId = null,
  onSelectSegment,
  onChangeDrawingSegments,
  onChangeSegmentDensityFactor,
  onDeleteSegment,
  onRoadStatusChange,
  drawingFitNonce = 0
}) => {
  const mapRef = useRef<L.Map | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onClearFocusRef = useRef(onClearFocus);
  const onSelectTrackerRef = useRef(onSelectTracker);
  const onSelectDrawingToolRef = useRef(onSelectDrawingTool);
  const onSelectSegmentRef = useRef(onSelectSegment);
  const onChangeDrawingSegmentsRef = useRef(onChangeDrawingSegments);
  const onChangeSegmentDensityFactorRef = useRef(onChangeSegmentDensityFactor);
  const onDeleteSegmentRef = useRef(onDeleteSegment);
  const onRoadStatusChangeRef = useRef(onRoadStatusChange);
  const prevFocusedIdRef = useRef<string | null | undefined>(null);
  const lastFollowedPointRef = useRef<string | null>(null);

  const routeLayersRef = useRef<Map<string, L.Polyline>>(new Map());
  const markerLayersRef = useRef<Map<string, L.Marker>>(new Map());
  const drawingLayerGroupRef = useRef<L.LayerGroup | null>(null);

  // Live transient drawing state for smooth dragging & rubber-band preview
  const [liveDraftSegment, setLiveDraftSegment] = useState<DrawingSegment | null>(null);
  const [cursorWaypoint, setCursorWaypoint] = useState<Waypoint | null>(null);
  const [snappedEndpoint, setSnappedEndpoint] = useState<Waypoint | null>(null);
  const [hoveredRoadHit, setHoveredRoadHit] = useState<RoadSnapHit | null>(null);
  const [hoveredRingSegmentId, setHoveredRingSegmentId] = useState<string | null>(null);
  const [resizingRingSegmentId, setResizingRingSegmentId] = useState<string | null>(null);
  const [hoveredEraseSegmentId, setHoveredEraseSegmentId] = useState<string | null>(null);
  const [roadDragPreview, setRoadDragPreview] = useState<{
    segmentId: string;
    previewSegment: RoadSegmentType;
    draggedPoint: Waypoint;
  } | null>(null);
  const [ringVisualTick, setRingVisualTick] = useState<number>(0);
  const [viewportVersion, setViewportVersion] = useState<number>(0);

  const liveDraftRef = useRef<DrawingSegment | null>(null);
  const freehandPressRef = useRef<{
    startPt: Waypoint;
    startPx: L.Point;
    hasDragged: boolean;
  } | null>(null);
  const roadPressRef = useRef<{
    startPt: Waypoint;
    startPx: L.Point;
    hasDragged: boolean;
  } | null>(null);
  const roadPointDragRef = useRef<{
    segmentId: string;
    baseSegment: RoadSegmentType;
    dragContext: RoadDragContext;
    startPx: L.Point;
    currentPt: Waypoint;
    hasDragged: boolean;
    debounceTimer: ReturnType<typeof setTimeout> | null;
    previewController: AbortController | null;
    lastAsyncLegs: { targetPt: Waypoint; leg1: Waypoint[]; leg2: Waypoint[] } | null;
  } | null>(null);
  const hoveredRoadHitRef = useRef<RoadSnapHit | null>(null);
  const roadWaysRef = useRef<RoadWay[]>(getCachedRoadWays());
  const activeRoadControllersRef = useRef<Set<AbortController>>(new Set());
  const rightPanRef = useRef<{
    isPanning: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    hasMoved: boolean;
  }>({ isPanning: false, startX: 0, startY: 0, lastX: 0, lastY: 0, hasMoved: false });
  const ringResizeRef = useRef<{
    segmentId: string;
    center: Waypoint;
  } | null>(null);
  const ringAnglesRef = useRef<Record<string, number>>({});
  const hoveredRingSegmentIdRef = useRef<string | null>(null);
  const hoveredEraseSegmentIdRef = useRef<string | null>(null);
  const isCtrlDownRef = useRef<boolean>(false);
  const activeHoveredPointRef = useRef<{
    setHighlight: (active: boolean) => void;
  } | null>(null);

  const isDrawingModeRef = useRef(isDrawingMode);
  const drawingToolRef = useRef(drawingTool);
  const roadProfileRef = useRef(roadProfile);
  const drawingSegmentsRef = useRef(drawingSegments);
  const drawingSpacingMetersRef = useRef(drawingSpacingMeters);
  const selectedSegmentIdRef = useRef(selectedSegmentId);

  const interruptDrawingRef = useRef<() => void>(() => {});
  interruptDrawingRef.current = () => {
    if (!isDrawingModeRef.current) return;
    const container = containerRef.current;
    const restoreCursor = () => {
      if (container) {
        container.style.cursor =
          isDrawingModeRef.current && drawingToolRef.current !== 'cursor' ? 'crosshair' : '';
      }
    };

    // 1. Cancel active interior road point drag
    const activePointDrag = roadPointDragRef.current;
    if (activePointDrag) {
      if (activePointDrag.debounceTimer) clearTimeout(activePointDrag.debounceTimer);
      activePointDrag.previewController?.abort();
      roadPointDragRef.current = null;
      if (drawingToolRef.current === 'cursor' && mapRef.current) {
        mapRef.current.dragging.enable();
      }
      hoveredRoadHitRef.current = null;
      setHoveredRoadHit(null);
      setRoadDragPreview(null);
      restoreCursor();
      return;
    }

    // 2. Cancel active stroke/ellipse drag
    if (liveDraftRef.current || freehandPressRef.current || roadPressRef.current) {
      liveDraftRef.current = null;
      freehandPressRef.current = null;
      roadPressRef.current = null;
      setLiveDraftSegment(null);
      restoreCursor();
      return;
    }

    // 3. Finish or discard an open unfinished click-segment (polyline / click-freehand / click-road)
    const currentSegments = drawingSegmentsRef.current;
    const unfinishedIdx = currentSegments.findIndex(
      (seg) => (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road') && !seg.isFinished
    );

    if (unfinishedIdx !== -1) {
      const targetSeg = currentSegments[unfinishedIdx];
      const hasEnoughPoints =
        targetSeg.type === 'polyline'
          ? targetSeg.vertices.length >= 2
          : targetSeg.type === 'freehand' || targetSeg.type === 'road'
            ? targetSeg.points.length >= 2
            : true;

      if (hasEnoughPoints) {
        onChangeDrawingSegmentsRef.current?.((prev) =>
          prev.map((seg) =>
            seg.id === targetSeg.id &&
            (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road')
              ? { ...seg, isFinished: true }
              : seg
          )
        );
      } else {
        activeRoadControllersRef.current.forEach((c) => c.abort());
        activeRoadControllersRef.current.clear();
        onRoadStatusChangeRef.current?.('idle');
        onChangeDrawingSegmentsRef.current?.((prev) =>
          prev.filter((seg) => seg.id !== targetSeg.id)
        );
      }
      setCursorWaypoint(null);
      setSnappedEndpoint(null);
      restoreCursor();
      return;
    }

    // 4. Otherwise switch from active drawing tool back to Cursor
    if (drawingToolRef.current !== 'cursor') {
      setCursorWaypoint(null);
      setSnappedEndpoint(null);
      onSelectDrawingToolRef.current?.('cursor');
    }
  };

  // Track global CTRL key state for eraser point-cut mode & Escape to interrupt drawing
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') {
        isCtrlDownRef.current = true;
        if (hoveredEraseSegmentIdRef.current && !activeHoveredPointRef.current) {
          hoveredEraseSegmentIdRef.current = null;
          setHoveredEraseSegmentId(null);
        }
        activeHoveredPointRef.current?.setHighlight(true);
      } else if (e.key === 'Escape' && isDrawingModeRef.current) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        interruptDrawingRef.current();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') {
        isCtrlDownRef.current = false;
        activeHoveredPointRef.current?.setHighlight(false);
      }
    };
    const handleBlur = () => {
      isCtrlDownRef.current = false;
      activeHoveredPointRef.current?.setHighlight(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  useEffect(() => {
    onClearFocusRef.current = onClearFocus;
  }, [onClearFocus]);

  useEffect(() => {
    onSelectTrackerRef.current = onSelectTracker;
  }, [onSelectTracker]);

  useEffect(() => {
    onSelectDrawingToolRef.current = onSelectDrawingTool;
  }, [onSelectDrawingTool]);

  useEffect(() => {
    onSelectSegmentRef.current = onSelectSegment;
  }, [onSelectSegment]);

  useEffect(() => {
    onChangeDrawingSegmentsRef.current = onChangeDrawingSegments;
  }, [onChangeDrawingSegments]);

  useEffect(() => {
    onChangeSegmentDensityFactorRef.current = onChangeSegmentDensityFactor;
  }, [onChangeSegmentDensityFactor]);

  useEffect(() => {
    onDeleteSegmentRef.current = onDeleteSegment;
  }, [onDeleteSegment]);

  useEffect(() => {
    onRoadStatusChangeRef.current = onRoadStatusChange;
  }, [onRoadStatusChange]);

  useEffect(() => {
    roadProfileRef.current = roadProfile;
    hoveredRoadHitRef.current = null;
    setHoveredRoadHit(null);
  }, [roadProfile]);

  useEffect(() => {
    isDrawingModeRef.current = isDrawingMode;
    if (!isDrawingMode) {
      ringResizeRef.current = null;
      hoveredRingSegmentIdRef.current = null;
      hoveredEraseSegmentIdRef.current = null;
      hoveredRoadHitRef.current = null;
      roadPressRef.current = null;
      if (roadPointDragRef.current) {
        if (roadPointDragRef.current.debounceTimer) clearTimeout(roadPointDragRef.current.debounceTimer);
        roadPointDragRef.current.previewController?.abort();
        roadPointDragRef.current = null;
      }
      activeRoadControllersRef.current.forEach((c) => c.abort());
      activeRoadControllersRef.current.clear();
      setHoveredRingSegmentId(null);
      setResizingRingSegmentId(null);
      setHoveredEraseSegmentId(null);
      setHoveredRoadHit(null);
      setRoadDragPreview(null);
      onRoadStatusChangeRef.current?.('idle');
    }
  }, [isDrawingMode]);

  useEffect(() => {
    drawingToolRef.current = drawingTool;
    if (!isDrawingMode || drawingTool === 'cursor' || drawingTool === 'eraser') {
      liveDraftRef.current = null;
      freehandPressRef.current = null;
      roadPressRef.current = null;
      setLiveDraftSegment(null);
      setCursorWaypoint(null);
      setSnappedEndpoint(null);
    }
    if (!isDrawingMode || (drawingTool !== 'road' && drawingTool !== 'cursor')) {
      if (roadPointDragRef.current) {
        if (roadPointDragRef.current.debounceTimer) clearTimeout(roadPointDragRef.current.debounceTimer);
        roadPointDragRef.current.previewController?.abort();
        roadPointDragRef.current = null;
        setRoadDragPreview(null);
      }
    }
    if (!isDrawingMode || drawingTool !== 'road') {
      roadPressRef.current = null;
      hoveredRoadHitRef.current = null;
      if (!roadPointDragRef.current) {
        activeRoadControllersRef.current.forEach((c) => c.abort());
        activeRoadControllersRef.current.clear();
      }
      setHoveredRoadHit(null);
      if (drawingTool !== 'road' && activeRoadControllersRef.current.size === 0) {
        onRoadStatusChangeRef.current?.('idle');
      }
    }
    if (!isDrawingMode || drawingTool !== 'eraser') {
      hoveredEraseSegmentIdRef.current = null;
      setHoveredEraseSegmentId(null);
    }
  }, [drawingTool, isDrawingMode]);

  const hasRoadSegments = drawingSegments.some((s) => s.type === 'road');

  // Load & cache local OSM Overpass vector road grid for the active map viewport when Road-Snap tool or road segments are active
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isDrawingMode) return;
    const shouldLoadForCursor = drawingTool === 'cursor' && hasRoadSegments;
    if (drawingTool !== 'road' && !shouldLoadForCursor) return;

    const zoom = map.getZoom();
    if (zoom < MAP_INTERACTION_TOKENS.roadGridMinZoom) {
      hoveredRoadHitRef.current = null;
      setHoveredRoadHit(null);
      if (drawingTool === 'road') {
        onRoadStatusChangeRef.current?.('zoom_too_low');
      }
      return;
    }

    const b = map.getBounds();
    const bounds = {
      south: b.getSouth(),
      west: b.getWest(),
      north: b.getNorth(),
      east: b.getEast()
    };

    if (isRoadBoundsCached(bounds)) {
      roadWaysRef.current = getCachedRoadWays();
      if (activeRoadControllersRef.current.size === 0) {
        onRoadStatusChangeRef.current?.('idle');
      }
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (drawingTool === 'road') {
        onRoadStatusChangeRef.current?.('loading_grid');
      }
      try {
        const ways = await fetchOverpassRoads(bounds, controller.signal);
        if (!controller.signal.aborted) {
          roadWaysRef.current = ways;
          if (activeRoadControllersRef.current.size === 0) {
            onRoadStatusChangeRef.current?.('idle');
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError' && activeRoadControllersRef.current.size === 0) {
          onRoadStatusChangeRef.current?.('idle');
        }
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isDrawingMode, drawingTool, hasRoadSegments, viewportVersion]);

  useEffect(() => {
    drawingSegmentsRef.current = drawingSegments;
    if (drawingSegments.length === 0 && activeRoadControllersRef.current.size > 0) {
      activeRoadControllersRef.current.forEach((c) => c.abort());
      activeRoadControllersRef.current.clear();
      onRoadStatusChangeRef.current?.('idle');
    }
  }, [drawingSegments]);

  useEffect(() => {
    drawingSpacingMetersRef.current = drawingSpacingMeters;
  }, [drawingSpacingMeters]);

  useEffect(() => {
    selectedSegmentIdRef.current = selectedSegmentId;
  }, [selectedSegmentId]);

  // Helper: find nearest key-node / endpoint within SNAP_THRESHOLD_PX
  const findSnapEndpoint = (
    map: L.Map,
    latLng: L.LatLng,
    segments: DrawingSegment[]
  ): Waypoint | null => {
    const anchors = getSegmentEndpoints(segments);
    if (anchors.length === 0) return null;

    const cursorPx = map.latLngToContainerPoint(latLng);
    let bestPoint: Waypoint | null = null;
    let bestDist = SNAP_THRESHOLD_PX;

    for (const anchor of anchors) {
      const anchorPx = map.latLngToContainerPoint([anchor.point.lat, anchor.point.lon]);
      const dist = cursorPx.distanceTo(anchorPx);
      if (dist <= bestDist) {
        bestDist = dist;
        bestPoint = anchor.point;
      }
    }

    return bestPoint ? { lat: bestPoint.lat, lon: bestPoint.lon, ele: bestPoint.ele ?? 75 } : null;
  };

  // Initialize Map with Free OpenStreetMap Tiles & ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      zoomControl: true,
      attributionControl: true
    }).setView([54.610, 18.030], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      subdomains: 'abc'
    }).addTo(map);

    const drawingGroup = L.layerGroup().addTo(map);
    drawingLayerGroupRef.current = drawingGroup;

    map.on('click', () => {
      if (!isDrawingModeRef.current) {
        onClearFocusRef.current?.();
      }
    });

    map.on('zoomend moveend', () => {
      if (isDrawingModeRef.current) {
        setViewportVersion(v => v + 1);
      }
    });

    mapRef.current = map;

    const invalidate = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize({ pan: false });
      }
    };

    const rafId = requestAnimationFrame(invalidate);
    const timeoutId = setTimeout(invalidate, 250);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        invalidate();
      });
      resizeObserver.observe(container);
    }

    window.addEventListener('resize', invalidate);

    const zoomControl = container.querySelector('.leaflet-control-zoom');
    if (zoomControl) {
      zoomControl.id = 'tour-zoom-controls';
    }

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.removeEventListener('resize', invalidate);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      drawingLayerGroupRef.current = null;
      routeLayersRef.current.clear();
      markerLayersRef.current.clear();
    };
  }, []);

  // Isolate left-button map panning/double-click zoom during active drawing tools
  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;

    const isActivelyDrawing = isDrawingMode && drawingTool !== 'cursor';
    if (isActivelyDrawing) {
      map.dragging.disable();
      map.doubleClickZoom.disable();
      container.style.cursor = 'crosshair';
    } else {
      map.dragging.enable();
      map.doubleClickZoom.enable();
      container.style.cursor = '';
    }
  }, [isDrawingMode, drawingTool]);

  // Right-Click (PPM) Map Panning (drag >= 5px) vs Right-Click Interrupt Drawing (< 5px)
  useEffect(() => {
    const container = containerRef.current;
    const map = mapRef.current;
    if (!container || !map) return;

    const handleContextMenu = (e: MouseEvent) => {
      if (isDrawingModeRef.current) {
        e.preventDefault();
      }
    };

    const handleDomMouseDown = (e: MouseEvent) => {
      if (!isDrawingModeRef.current) return;
      if (e.button === 2) {
        if (e.target instanceof HTMLElement && e.target.closest('.leaflet-control-zoom')) return;
        e.preventDefault();
        rightPanRef.current = {
          isPanning: true,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          hasMoved: false
        };
      }
    };

    const handleDomMouseMove = (e: MouseEvent) => {
      if (!rightPanRef.current.isPanning || !mapRef.current) return;
      if (!rightPanRef.current.hasMoved) {
        if (Math.hypot(e.clientX - rightPanRef.current.startX, e.clientY - rightPanRef.current.startY) >= 5) {
          rightPanRef.current.hasMoved = true;
          container.style.cursor = 'grabbing';
        }
      }
      if (!rightPanRef.current.hasMoved) return;
      const dx = e.clientX - rightPanRef.current.lastX;
      const dy = e.clientY - rightPanRef.current.lastY;
      rightPanRef.current.lastX = e.clientX;
      rightPanRef.current.lastY = e.clientY;
      if (dx !== 0 || dy !== 0) {
        mapRef.current.panBy([-dx, -dy], { animate: false });
      }
    };

    const handleDomMouseUp = (e: MouseEvent) => {
      if (e.button === 2 && rightPanRef.current.isPanning) {
        const wasDragPan = rightPanRef.current.hasMoved;
        rightPanRef.current.isPanning = false;
        rightPanRef.current.hasMoved = false;
        container.style.cursor =
          isDrawingModeRef.current && drawingToolRef.current !== 'cursor'
            ? 'crosshair'
            : '';
        if (!wasDragPan && isDrawingModeRef.current) {
          interruptDrawingRef.current();
        }
      }
    };

    container.addEventListener('contextmenu', handleContextMenu);
    container.addEventListener('mousedown', handleDomMouseDown);
    window.addEventListener('mousemove', handleDomMouseMove);
    window.addEventListener('mouseup', handleDomMouseUp);

    return () => {
      container.removeEventListener('contextmenu', handleContextMenu);
      container.removeEventListener('mousedown', handleDomMouseDown);
      window.removeEventListener('mousemove', handleDomMouseMove);
      window.removeEventListener('mouseup', handleDomMouseUp);
    };
  }, []);

  // Global MouseMove / MouseUp handlers for dragging interior points of a Road segment
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleRoadPointMove = (e: MouseEvent) => {
      const drag = roadPointDragRef.current;
      const map = mapRef.current;
      if (!drag || !map) return;

      const rect = container.getBoundingClientRect();
      const curPx = L.point(e.clientX - rect.left, e.clientY - rect.top);

      if (!drag.hasDragged) {
        if (drag.startPx.distanceTo(curPx) < 3) return;
        drag.hasDragged = true;
        container.style.cursor = 'grabbing';
      }

      const latLng = map.containerPointToLatLng(curPx);
      const rawPt: Waypoint = { lat: latLng.lat, lon: latLng.lng, ele: 75 };
      const p2 = L.point(curPx.x + MAP_INTERACTION_TOKENS.roadSnapThresholdPx, curPx.y);
      const maxMeters = Math.max(15, Math.min(450, map.distance(latLng, map.containerPointToLatLng(p2))));
      const hit = findNearestRoadPoint(
        rawPt,
        roadWaysRef.current,
        drag.dragContext.profile,
        maxMeters
      );
      const snappedPt = hit ? hit.snappedPoint : rawPt;
      hoveredRoadHitRef.current = hit;
      setHoveredRoadHit(hit);
      drag.currentPt = snappedPt;

      // Immediate synchronous preview via local road graph or direct guide
      const local1 = findLocalRoadPath(
        drag.dragContext.prevAnchor,
        snappedPt,
        roadWaysRef.current,
        drag.dragContext.profile
      );
      const local2 = findLocalRoadPath(
        snappedPt,
        drag.dragContext.nextAnchor,
        roadWaysRef.current,
        drag.dragContext.profile
      );
      const optLeg1 = local1 && local1.length >= 2 ? local1 : [drag.dragContext.prevAnchor, snappedPt];
      const optLeg2 = local2 && local2.length >= 2 ? local2 : [snappedPt, drag.dragContext.nextAnchor];
      const syncPreview = buildSplicedRoadSegment(
        drag.baseSegment,
        drag.dragContext,
        snappedPt,
        optLeg1,
        optLeg2
      );
      setRoadDragPreview({
        segmentId: drag.segmentId,
        previewSegment: syncPreview,
        draggedPoint: snappedPt
      });

      // Debounced live Valhalla/OSRM preview while dragging (supports long-distance rerouting)
      if (drag.debounceTimer) clearTimeout(drag.debounceTimer);
      drag.previewController?.abort();
      drag.debounceTimer = setTimeout(() => {
        if (roadPointDragRef.current !== drag) return;
        const controller = new AbortController();
        drag.previewController = controller;
        Promise.all([
          fetchRoadRouteSegment(
            drag.dragContext.prevAnchor,
            snappedPt,
            drag.dragContext.profile,
            roadWaysRef.current,
            controller.signal
          ),
          fetchRoadRouteSegment(
            snappedPt,
            drag.dragContext.nextAnchor,
            drag.dragContext.profile,
            roadWaysRef.current,
            controller.signal
          )
        ])
          .then(([r1, r2]) => {
            if (controller.signal.aborted || roadPointDragRef.current !== drag) return;
            drag.lastAsyncLegs = {
              targetPt: snappedPt,
              leg1: r1.points,
              leg2: r2.points
            };
            const livePreview = buildSplicedRoadSegment(
              drag.baseSegment,
              drag.dragContext,
              snappedPt,
              r1.points,
              r2.points
            );
            setRoadDragPreview({
              segmentId: drag.segmentId,
              previewSegment: livePreview,
              draggedPoint: snappedPt
            });
          })
          .catch(() => {});
      }, 180);
    };

    const handleRoadPointUp = (e: MouseEvent) => {
      const drag = roadPointDragRef.current;
      if (!drag || e.button !== 0) return;

      roadPointDragRef.current = null;
      if (drag.debounceTimer) clearTimeout(drag.debounceTimer);
      drag.previewController?.abort();

      if (drawingToolRef.current === 'cursor' && mapRef.current) {
        mapRef.current.dragging.enable();
      }
      container.style.cursor =
        isDrawingModeRef.current && drawingToolRef.current !== 'cursor' ? 'crosshair' : '';
      hoveredRoadHitRef.current = null;
      setHoveredRoadHit(null);
      setRoadDragPreview(null);

      if (!drag.hasDragged) return;

      const finalPt = drag.currentPt;
      onSelectSegmentRef.current?.(drag.segmentId);

      // If debounced live async route already resolved at this exact point, commit directly
      if (
        drag.lastAsyncLegs &&
        haversineDistanceMeters(drag.lastAsyncLegs.targetPt, finalPt) < 1.5
      ) {
        const committedSeg = buildSplicedRoadSegment(
          drag.baseSegment,
          drag.dragContext,
          finalPt,
          drag.lastAsyncLegs.leg1,
          drag.lastAsyncLegs.leg2
        );
        onChangeDrawingSegmentsRef.current?.((prev) =>
          prev.map((seg) => (seg.id === drag.segmentId ? committedSeg : seg))
        );
        return;
      }

      // Immediate optimistic splice so geometry stays responsive without flicker
      const local1 = findLocalRoadPath(
        drag.dragContext.prevAnchor,
        finalPt,
        roadWaysRef.current,
        drag.dragContext.profile
      );
      const local2 = findLocalRoadPath(
        finalPt,
        drag.dragContext.nextAnchor,
        roadWaysRef.current,
        drag.dragContext.profile
      );
      const optLeg1 = local1 && local1.length >= 2 ? local1 : [drag.dragContext.prevAnchor, finalPt];
      const optLeg2 = local2 && local2.length >= 2 ? local2 : [finalPt, drag.dragContext.nextAnchor];
      const optimisticSeg = buildSplicedRoadSegment(
        drag.baseSegment,
        drag.dragContext,
        finalPt,
        optLeg1,
        optLeg2
      );
      const optimisticAnchor = optimisticSeg.anchors[drag.dragContext.targetAnchorIdx] || finalPt;

      onChangeDrawingSegmentsRef.current?.((prev) =>
        prev.map((seg) => (seg.id === drag.segmentId ? optimisticSeg : seg))
      );

      const controller = new AbortController();
      activeRoadControllersRef.current.add(controller);
      onRoadStatusChangeRef.current?.('routing');

      Promise.all([
        fetchRoadRouteSegment(
          drag.dragContext.prevAnchor,
          finalPt,
          drag.dragContext.profile,
          roadWaysRef.current,
          controller.signal
        ),
        fetchRoadRouteSegment(
          finalPt,
          drag.dragContext.nextAnchor,
          drag.dragContext.profile,
          roadWaysRef.current,
          controller.signal
        )
      ])
        .then(([r1, r2]) => {
          activeRoadControllersRef.current.delete(controller);
          if (controller.signal.aborted) return;

          onChangeDrawingSegmentsRef.current?.((prev) =>
            prev.map((seg) => {
              if (seg.id !== drag.segmentId || seg.type !== 'road') return seg;
              const liveCtx = resolveRoadDragContext(seg, optimisticAnchor);
              if (!liveCtx || !liveCtx.isExistingAnchor) return seg;
              return buildSplicedRoadSegment(seg, liveCtx, finalPt, r1.points, r2.points);
            })
          );

          if (r1.source === 'fallback' && r2.source === 'fallback') {
            onRoadStatusChangeRef.current?.('no_match');
            setTimeout(() => {
              if (drawingToolRef.current === 'road' && activeRoadControllersRef.current.size === 0) {
                onRoadStatusChangeRef.current?.('idle');
              }
            }, 2500);
          } else if (activeRoadControllersRef.current.size === 0) {
            onRoadStatusChangeRef.current?.('idle');
          }
        })
        .catch((err: any) => {
          activeRoadControllersRef.current.delete(controller);
          if (err?.name !== 'AbortError' && activeRoadControllersRef.current.size === 0) {
            onRoadStatusChangeRef.current?.('idle');
          }
        });
    };

    window.addEventListener('mousemove', handleRoadPointMove);
    window.addEventListener('mouseup', handleRoadPointUp);
    return () => {
      window.removeEventListener('mousemove', handleRoadPointMove);
      window.removeEventListener('mouseup', handleRoadPointUp);
    };
  }, []);

  // Radial Endpoint Density Ring Hover & Drag-to-Scale Interaction
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const findRingHit = (
      clientX: number,
      clientY: number
    ): {
      segmentId: string;
      center: Waypoint;
      angleRad: number;
      cursor: string;
    } | null => {
      const map = mapRef.current;
      if (!map || !isDrawingModeRef.current || drawingToolRef.current === 'eraser') return null;

      const rect = container.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }

      const px = L.point(clientX - rect.left, clientY - rect.top);
      const segments = drawingSegmentsRef.current;
      if (segments.length === 0) return null;

      const selId = selectedSegmentIdRef.current;
      const ordered = [
        ...segments.filter(s => s.id === selId),
        ...[...segments].reverse().filter(s => s.id !== selId)
      ];

      for (const seg of ordered) {
        const endPt = getSegmentEndAnchor(seg);
        if (!endPt) continue;

        const radiusPx = getRingRadiusPx(seg.densityFactor ?? 1);
        if (radiusPx < RING_MIN_INTERACTIVE_PX) continue;

        const centerPx = map.latLngToContainerPoint([endPt.lat, endPt.lon]);
        const distToCenter = px.distanceTo(centerPx);
        const innerSnapGuardPx = Math.min(SNAP_THRESHOLD_PX, Math.max(4, radiusPx * 0.45));
        // Keep the center key node reserved for endpoint snapping & drawing
        if (distToCenter <= innerSnapGuardPx) continue;

        const handleAngle = ringAnglesRef.current[seg.id] ?? DEFAULT_RING_HANDLE_ANGLE;
        const handlePx = L.point(
          centerPx.x + radiusPx * Math.cos(handleAngle),
          centerPx.y + radiusPx * Math.sin(handleAngle)
        );

        const rimHitTolerance = Math.min(RING_RIM_HIT_TOLERANCE_PX, Math.max(4.5, radiusPx * 0.45));
        const isOnRim = Math.abs(distToCenter - radiusPx) <= rimHitTolerance;
        const isOnHandle = px.distanceTo(handlePx) <= 11;

        if (isOnRim || isOnHandle) {
          const angleRad = Math.atan2(px.y - centerPx.y, px.x - centerPx.x);
          return {
            segmentId: seg.id,
            center: endPt,
            angleRad,
            cursor: getResizeCursorForAngle(angleRad)
          };
        }
      }

      return null;
    };

    const restoreDefaultCursor = () => {
      container.style.cursor =
        isDrawingModeRef.current && drawingToolRef.current !== 'cursor' ? 'crosshair' : '';
    };

    const handleCaptureMouseDown = (e: MouseEvent) => {
      if (!isDrawingModeRef.current || e.button !== 0 || rightPanRef.current.isPanning || roadPointDragRef.current) return;
      if (e.target instanceof HTMLElement && e.target.closest('.leaflet-control-zoom')) return;

      const hit = findRingHit(e.clientX, e.clientY);
      if (!hit) return;

      e.stopImmediatePropagation();
      e.preventDefault();

      ringResizeRef.current = {
        segmentId: hit.segmentId,
        center: hit.center
      };
      ringAnglesRef.current[hit.segmentId] = hit.angleRad;
      hoveredRingSegmentIdRef.current = hit.segmentId;
      setHoveredRingSegmentId(hit.segmentId);
      setResizingRingSegmentId(hit.segmentId);
      setRingVisualTick(t => t + 1);
      onSelectSegmentRef.current?.(hit.segmentId);
      container.style.cursor = hit.cursor;
    };

    const handleRingMouseMove = (e: MouseEvent) => {
      const map = mapRef.current;
      if (!map) return;

      if (ringResizeRef.current) {
        const { segmentId, center } = ringResizeRef.current;
        const rect = container.getBoundingClientRect();
        const px = L.point(e.clientX - rect.left, e.clientY - rect.top);
        const centerPx = map.latLngToContainerPoint([center.lat, center.lon]);
        const distPx = px.distanceTo(centerPx);
        const nextFactor = ringPxToFactor(distPx);
        const angleRad = Math.atan2(px.y - centerPx.y, px.x - centerPx.x);

        ringAnglesRef.current[segmentId] = angleRad;
        container.style.cursor = getResizeCursorForAngle(angleRad);

        const currentSeg = drawingSegmentsRef.current.find(s => s.id === segmentId);
        if (!currentSeg || (currentSeg.densityFactor ?? 1) !== nextFactor) {
          onChangeSegmentDensityFactorRef.current?.(segmentId, nextFactor);
        }
        setRingVisualTick(t => t + 1);
        return;
      }

      if (
        !isDrawingModeRef.current ||
        liveDraftRef.current ||
        freehandPressRef.current ||
        roadPressRef.current ||
        roadPointDragRef.current ||
        rightPanRef.current.isPanning
      ) {
        return;
      }

      if (e.target instanceof HTMLElement && e.target.closest('.leaflet-control-zoom')) {
        if (hoveredRingSegmentIdRef.current !== null) {
          hoveredRingSegmentIdRef.current = null;
          setHoveredRingSegmentId(null);
          restoreDefaultCursor();
        }
        return;
      }

      const hit = findRingHit(e.clientX, e.clientY);
      if (hit) {
        container.style.cursor = hit.cursor;
        if (hoveredRingSegmentIdRef.current !== hit.segmentId) {
          hoveredRingSegmentIdRef.current = hit.segmentId;
          setHoveredRingSegmentId(hit.segmentId);
        }
      } else if (hoveredRingSegmentIdRef.current !== null) {
        hoveredRingSegmentIdRef.current = null;
        setHoveredRingSegmentId(null);
        restoreDefaultCursor();
      }
    };

    const handleRingMouseUp = (e: MouseEvent) => {
      if (!ringResizeRef.current || e.button !== 0) return;
      ringResizeRef.current = null;
      setResizingRingSegmentId(null);

      const hit = findRingHit(e.clientX, e.clientY);
      if (hit) {
        hoveredRingSegmentIdRef.current = hit.segmentId;
        setHoveredRingSegmentId(hit.segmentId);
        container.style.cursor = hit.cursor;
      } else {
        hoveredRingSegmentIdRef.current = null;
        setHoveredRingSegmentId(null);
        restoreDefaultCursor();
      }
    };

    container.addEventListener('mousedown', handleCaptureMouseDown, { capture: true });
    window.addEventListener('mousemove', handleRingMouseMove);
    window.addEventListener('mouseup', handleRingMouseUp);

    return () => {
      container.removeEventListener('mousedown', handleCaptureMouseDown, { capture: true });
      window.removeEventListener('mousemove', handleRingMouseMove);
      window.removeEventListener('mouseup', handleRingMouseUp);
    };
  }, []);

  // Interactive Drawing Event Handlers (Click & Drag Freehand, Open Polyline, Center-Radius Ellipse)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleMouseDown = (e: L.LeafletMouseEvent) => {
      if (!isDrawingModeRef.current) return;
      if (roadPointDragRef.current) return;
      const tool = drawingToolRef.current;
      if (tool === 'cursor' || tool === 'eraser') return;
      if (e.originalEvent.button !== 0) return;

      const resolveRoadSnapPoint = (latLng: L.LatLng, segments: DrawingSegment[]): {
        pt: Waypoint;
        snapEndpoint: Waypoint | null;
        roadHit: RoadSnapHit | null;
      } => {
        const snap = findSnapEndpoint(map, latLng, segments);
        if (snap) {
          return { pt: snap, snapEndpoint: snap, roadHit: null };
        }
        const rawPt: Waypoint = { lat: latLng.lat, lon: latLng.lng, ele: 75 };
        const p1 = map.latLngToContainerPoint(latLng);
        const p2 = L.point(p1.x + MAP_INTERACTION_TOKENS.roadSnapThresholdPx, p1.y);
        const ll2 = map.containerPointToLatLng(p2);
        const maxMeters = Math.max(12, Math.min(350, map.distance(latLng, ll2)));
        const hit = findNearestRoadPoint(
          rawPt,
          roadWaysRef.current,
          roadProfileRef.current,
          maxMeters
        );
        return {
          pt: hit ? hit.snappedPoint : rawPt,
          snapEndpoint: null,
          roadHit: hit
        };
      };

      const currentSegments = drawingSegmentsRef.current;
      const snap = findSnapEndpoint(map, e.latlng, currentSegments);
      const startPt: Waypoint =
        tool === 'road'
          ? resolveRoadSnapPoint(e.latlng, currentSegments).pt
          : snap || {
              lat: e.latlng.lat,
              lon: e.latlng.lng,
              ele: 75
            };

      if (tool === 'freehand') {
        freehandPressRef.current = {
          startPt,
          startPx: map.latLngToContainerPoint(e.latlng),
          hasDragged: false
        };
      } else if (tool === 'road') {
        roadPressRef.current = {
          startPt,
          startPx: map.latLngToContainerPoint(e.latlng),
          hasDragged: false
        };
      } else if (tool === 'ellipse') {
        const draft: DrawingSegment = {
          id: createSegmentId(),
          type: 'ellipse',
          center: startPt,
          radiusLatDeg: 0,
          radiusLonDeg: 0,
          startAngleRad: 0,
          densityFactor: 1
        };
        liveDraftRef.current = draft;
        setLiveDraftSegment(draft);
      } else if (tool === 'polyline') {
        const lastSeg = currentSegments[currentSegments.length - 1];
        if (lastSeg && lastSeg.type === 'polyline' && !lastSeg.isFinished) {
          const lastV = lastSeg.vertices[lastSeg.vertices.length - 1];
          if (lastV) {
            const p1 = map.latLngToContainerPoint([lastV.lat, lastV.lon]);
            const p2 = map.latLngToContainerPoint([startPt.lat, startPt.lon]);
            if (p1.distanceTo(p2) < 3) {
              return;
            }
          }
          const updated = currentSegments.map((seg, i) =>
            i === currentSegments.length - 1 && seg.type === 'polyline'
              ? { ...seg, vertices: [...seg.vertices, startPt] }
              : seg
          );
          onChangeDrawingSegmentsRef.current?.(updated);
          onSelectSegmentRef.current?.(lastSeg.id);
        } else {
          const newPoly: DrawingSegment = {
            id: createSegmentId(),
            type: 'polyline',
            vertices: [startPt],
            isFinished: false,
            densityFactor: 1
          };
          onChangeDrawingSegmentsRef.current?.([...currentSegments, newPoly]);
          onSelectSegmentRef.current?.(newPoly.id);
        }
      }
    };

    const handleMouseMove = (e: L.LeafletMouseEvent) => {
      if (!isDrawingModeRef.current) return;
      if (ringResizeRef.current || roadPointDragRef.current) return;
      const tool = drawingToolRef.current;
      if (tool === 'cursor' || tool === 'eraser') return;

      if (hoveredRingSegmentIdRef.current) {
        setSnappedEndpoint(null);
        setCursorWaypoint(null);
        if (hoveredRoadHitRef.current) {
          hoveredRoadHitRef.current = null;
          setHoveredRoadHit(null);
        }
        return;
      }

      const currentSegments = drawingSegmentsRef.current;
      const snap = findSnapEndpoint(map, e.latlng, currentSegments);
      setSnappedEndpoint(snap);

      let activePt: Waypoint = snap || {
        lat: e.latlng.lat,
        lon: e.latlng.lng,
        ele: 75
      };

      if (tool === 'road') {
        if (snap) {
          if (hoveredRoadHitRef.current) {
            hoveredRoadHitRef.current = null;
            setHoveredRoadHit(null);
          }
        } else {
          const p1 = map.latLngToContainerPoint(e.latlng);
          const p2 = L.point(p1.x + MAP_INTERACTION_TOKENS.roadSnapThresholdPx, p1.y);
          const ll2 = map.containerPointToLatLng(p2);
          const maxMeters = Math.max(12, Math.min(350, map.distance(e.latlng, ll2)));
          const hit = findNearestRoadPoint(
            activePt,
            roadWaysRef.current,
            roadProfileRef.current,
            maxMeters
          );
          hoveredRoadHitRef.current = hit;
          setHoveredRoadHit(hit);
          if (hit) {
            activePt = hit.snappedPoint;
          }
        }
      } else if (hoveredRoadHitRef.current) {
        hoveredRoadHitRef.current = null;
        setHoveredRoadHit(null);
      }

      setCursorWaypoint(activePt);

      // Promote freehand press to continuous drag stroke once pointer moves >= 6px
      const press = freehandPressRef.current;
      if (tool === 'freehand' && press && !press.hasDragged) {
        const curPx = map.latLngToContainerPoint(e.latlng);
        if (press.startPx.distanceTo(curPx) >= 6) {
          press.hasDragged = true;
          const draft: DrawingSegment = {
            id: createSegmentId(),
            type: 'freehand',
            points: [press.startPt, { lat: e.latlng.lat, lon: e.latlng.lng, ele: 75 }],
            isFinished: true,
            mode: 'drag',
            densityFactor: 1
          };
          liveDraftRef.current = draft;
          setLiveDraftSegment(draft);
          return;
        }
      }

      // Promote road press to drag trail once pointer moves >= 14px (prevents accidental drag on clicks)
      const roadPress = roadPressRef.current;
      if (tool === 'road' && roadPress && !roadPress.hasDragged) {
        const curPx = map.latLngToContainerPoint(e.latlng);
        if (roadPress.startPx.distanceTo(curPx) >= 14) {
          roadPress.hasDragged = true;
          const draft: DrawingSegment = {
            id: createSegmentId(),
            type: 'road',
            anchors: [roadPress.startPt],
            points: [roadPress.startPt, activePt],
            anchorPointCounts: [1, 2],
            profile: roadProfileRef.current,
            isFinished: true,
            mode: 'drag',
            densityFactor: 1
          };
          liveDraftRef.current = draft;
          setLiveDraftSegment(draft);
          return;
        }
      }

      const draft = liveDraftRef.current;
      if (!draft) return;

      if (draft.type === 'freehand') {
        const lastPt = draft.points[draft.points.length - 1];
        if (lastPt) {
          const p1 = map.latLngToContainerPoint([lastPt.lat, lastPt.lon]);
          const p2 = map.latLngToContainerPoint([e.latlng.lat, e.latlng.lng]);
          if (p1.distanceTo(p2) < 4) return;
        }
        const nextDraft: DrawingSegment = {
          ...draft,
          points: [...draft.points, { lat: e.latlng.lat, lon: e.latlng.lng, ele: 75 }]
        };
        liveDraftRef.current = nextDraft;
        setLiveDraftSegment(nextDraft);
      } else if (draft.type === 'road') {
        const lastPt = draft.points[draft.points.length - 1];
        if (lastPt) {
          const p1 = map.latLngToContainerPoint([lastPt.lat, lastPt.lon]);
          const p2 = map.latLngToContainerPoint([activePt.lat, activePt.lon]);
          if (p1.distanceTo(p2) < 4) return;
        }
        const nextDraft: DrawingSegment = {
          ...draft,
          points: [...draft.points, activePt]
        };
        liveDraftRef.current = nextDraft;
        setLiveDraftSegment(nextDraft);
      } else if (draft.type === 'ellipse') {
        const rLat = Math.abs(e.latlng.lat - draft.center.lat);
        const rLon = Math.abs(e.latlng.lng - draft.center.lon);
        const dLat = e.latlng.lat - draft.center.lat;
        const dLon = e.latlng.lng - draft.center.lon;
        const angle =
          rLat > 0 && rLon > 0
            ? Math.atan2(dLat / rLat, dLon / rLon)
            : 0;
        const nextDraft: DrawingSegment = {
          ...draft,
          radiusLatDeg: rLat,
          radiusLonDeg: rLon,
          startAngleRad: angle
        };
        liveDraftRef.current = nextDraft;
        setLiveDraftSegment(nextDraft);
      }
    };

    const finishInteraction = (endLatLng?: L.LatLng, button?: number) => {
      if (button !== undefined && button !== 0) return;

      // Handle freehand click (non-drag) point placement
      const press = freehandPressRef.current;
      if (press && !press.hasDragged) {
        freehandPressRef.current = null;
        const currentSegments = drawingSegmentsRef.current;
        const lastSeg = currentSegments[currentSegments.length - 1];
        const pt = press.startPt;

        if (lastSeg && lastSeg.type === 'freehand' && !lastSeg.isFinished && lastSeg.mode === 'click') {
          const lastP = lastSeg.points[lastSeg.points.length - 1];
          if (lastP) {
            const p1 = map.latLngToContainerPoint([lastP.lat, lastP.lon]);
            const p2 = map.latLngToContainerPoint([pt.lat, pt.lon]);
            if (p1.distanceTo(p2) < 3) {
              return;
            }
          }
          const updated = currentSegments.map((seg, i) =>
            i === currentSegments.length - 1 && seg.type === 'freehand'
              ? { ...seg, points: [...seg.points, pt] }
              : seg
          );
          onChangeDrawingSegmentsRef.current?.(updated);
          onSelectSegmentRef.current?.(lastSeg.id);
        } else {
          const cleaned = currentSegments.map(seg =>
            (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road') && !seg.isFinished
              ? { ...seg, isFinished: true }
              : seg
          );
          const newClickSeg: DrawingSegment = {
            id: createSegmentId(),
            type: 'freehand',
            points: [pt],
            isFinished: false,
            mode: 'click',
            densityFactor: 1
          };
          onChangeDrawingSegmentsRef.current?.([...cleaned, newClickSeg]);
          onSelectSegmentRef.current?.(newClickSeg.id);
        }
        return;
      }
      freehandPressRef.current = null;

      // Handle road click (non-drag) anchor placement & async OSRM curve routing
      const roadPress = roadPressRef.current;
      if (roadPress && !roadPress.hasDragged) {
        roadPressRef.current = null;
        const currentSegments = drawingSegmentsRef.current;
        const lastSeg = currentSegments[currentSegments.length - 1];
        const pt = roadPress.startPt;
        const profile = roadProfileRef.current;

        if (lastSeg && lastSeg.type === 'road' && !lastSeg.isFinished && lastSeg.mode === 'click') {
          const prevAnchor = lastSeg.anchors[lastSeg.anchors.length - 1];
          if (prevAnchor) {
            const p1 = map.latLngToContainerPoint([prevAnchor.lat, prevAnchor.lon]);
            const p2 = map.latLngToContainerPoint([pt.lat, pt.lon]);
            if (p1.distanceTo(p2) < 4) {
              return;
            }
          }

          const segId = lastSeg.id;
          const legIndex = lastSeg.anchors.length - 1;
          const startCount = lastSeg.points.length;

          // Compute instant synchronous local road preview while Valhalla/OSRM resolves full street path
          const localOptimistic = prevAnchor
            ? findLocalRoadPath(prevAnchor, pt, roadWaysRef.current, profile)
            : null;
          const optimisticTail =
            localOptimistic && localOptimistic.length >= 2 ? localOptimistic.slice(1) : [pt];

          onChangeDrawingSegmentsRef.current?.((prev) =>
            prev.map((seg) => {
              if (seg.id !== segId || seg.type !== 'road') return seg;
              const prevCounts = seg.anchorPointCounts ?? seg.anchors.map((_, idx) => idx + 1);
              const nextPoints = [...seg.points, ...optimisticTail];
              return {
                ...seg,
                anchors: [...seg.anchors, pt],
                points: nextPoints,
                anchorPointCounts: [...prevCounts, nextPoints.length],
                profile
              };
            })
          );
          onSelectSegmentRef.current?.(segId);

          if (prevAnchor) {
            const controller = new AbortController();
            activeRoadControllersRef.current.add(controller);
            onRoadStatusChangeRef.current?.('routing');
            fetchRoadRouteSegment(prevAnchor, pt, profile, roadWaysRef.current, controller.signal)
              .then((res) => {
                activeRoadControllersRef.current.delete(controller);
                if (controller.signal.aborted) return;
                onChangeDrawingSegmentsRef.current?.((prev) =>
                  prev.map((seg) => {
                    if (seg.id !== segId || seg.type !== 'road') return seg;
                    if (seg.anchors.length <= legIndex + 1) return seg;
                    const counts = seg.anchorPointCounts ?? seg.anchors.map((_, idx) => idx + 1);
                    const legStartCount = counts[legIndex] ?? startCount;
                    const legEndCount = counts[legIndex + 1] ?? legStartCount + 1;
                    const tail = res.points.length >= 2 ? res.points.slice(1) : [pt];
                    const snapStart =
                      legIndex === 0 && res.source !== 'fallback' && res.points.length >= 2
                        ? res.points[0]
                        : null;
                    const headSlice = snapStart
                      ? [snapStart, ...seg.points.slice(1, legStartCount)]
                      : seg.points.slice(0, legStartCount);
                    const nextPoints = [
                      ...headSlice,
                      ...tail,
                      ...seg.points.slice(legEndCount)
                    ];
                    const delta = tail.length - (legEndCount - legStartCount);
                    const nextCounts = counts.map((c, idx) => (idx >= legIndex + 1 ? c + delta : c));
                    const nextAnchors = seg.anchors.map((a, idx) => {
                      if (idx === 0 && snapStart) return snapStart;
                      if (idx === legIndex + 1 && tail.length > 0) return tail[tail.length - 1];
                      return a;
                    });
                    return {
                      ...seg,
                      anchors: nextAnchors,
                      points: nextPoints,
                      anchorPointCounts: nextCounts
                    };
                  })
                );
                if (res.source === 'fallback') {
                  onRoadStatusChangeRef.current?.('no_match');
                  setTimeout(() => {
                    if (drawingToolRef.current === 'road' && activeRoadControllersRef.current.size === 0) {
                      onRoadStatusChangeRef.current?.('idle');
                    }
                  }, 2500);
                } else if (activeRoadControllersRef.current.size === 0) {
                  onRoadStatusChangeRef.current?.('idle');
                }
              })
              .catch((err: any) => {
                activeRoadControllersRef.current.delete(controller);
                if (err?.name !== 'AbortError' && activeRoadControllersRef.current.size === 0) {
                  onRoadStatusChangeRef.current?.('idle');
                }
              });
          }
        } else {
          const cleaned = currentSegments.map(seg =>
            (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road') && !seg.isFinished
              ? { ...seg, isFinished: true }
              : seg
          );
          const newRoadSeg: DrawingSegment = {
            id: createSegmentId(),
            type: 'road',
            anchors: [pt],
            points: [pt],
            anchorPointCounts: [1],
            profile,
            isFinished: false,
            mode: 'click',
            densityFactor: 1
          };
          onChangeDrawingSegmentsRef.current?.([...cleaned, newRoadSeg]);
          onSelectSegmentRef.current?.(newRoadSeg.id);
        }
        return;
      }
      roadPressRef.current = null;

      // Handle drag stroke / road drag trail / ellipse completion
      const draft = liveDraftRef.current;
      if (!draft) return;
      liveDraftRef.current = null;
      setLiveDraftSegment(null);

      const currentSegments = drawingSegmentsRef.current.map(seg =>
        (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road') && !seg.isFinished
          ? { ...seg, isFinished: true }
          : seg
      );

      if (draft.type === 'freehand') {
        let pts = draft.points;
        if (endLatLng) {
          const snap = findSnapEndpoint(map, endLatLng, currentSegments);
          if (snap && pts.length > 0) {
            pts = [...pts.slice(0, -1), snap];
          }
        }
        if (pts.length >= 2) {
          const committed: DrawingSegment = { ...draft, points: pts, isFinished: true, mode: 'drag' };
          onChangeDrawingSegmentsRef.current?.([...currentSegments, committed]);
          onSelectSegmentRef.current?.(committed.id);
        }
      } else if (draft.type === 'road') {
        let pts = draft.points;
        if (endLatLng && pts.length > 0) {
          const snap = findSnapEndpoint(map, endLatLng, currentSegments);
          if (snap) {
            pts = [...pts.slice(0, -1), snap];
          } else {
            const p1 = map.latLngToContainerPoint(endLatLng);
            const p2 = L.point(p1.x + MAP_INTERACTION_TOKENS.roadSnapThresholdPx, p1.y);
            const maxMeters = Math.max(12, Math.min(350, map.distance(endLatLng, map.containerPointToLatLng(p2))));
            const hit = findNearestRoadPoint(
              { lat: endLatLng.lat, lon: endLatLng.lng, ele: 75 },
              roadWaysRef.current,
              draft.profile,
              maxMeters
            );
            if (hit) {
              pts = [...pts.slice(0, -1), hit.snappedPoint];
            }
          }
        }
        if (pts.length >= 2) {
          const segId = draft.id;
          const profile = draft.profile;
          const committed: DrawingSegment = {
            ...draft,
            anchors: [pts[0], pts[pts.length - 1]],
            points: pts,
            anchorPointCounts: [1, pts.length],
            isFinished: true,
            mode: 'drag'
          };
          onChangeDrawingSegmentsRef.current?.([...currentSegments, committed]);
          onSelectSegmentRef.current?.(segId);

          const controller = new AbortController();
          activeRoadControllersRef.current.add(controller);
          onRoadStatusChangeRef.current?.('routing');
          matchRoadTrail(pts, profile, roadWaysRef.current, controller.signal)
            .then((res) => {
              activeRoadControllersRef.current.delete(controller);
              if (controller.signal.aborted) return;
              if (res.points.length >= 2) {
                onChangeDrawingSegmentsRef.current?.((prev) =>
                  prev.map((seg) =>
                    seg.id === segId && seg.type === 'road'
                      ? {
                          ...seg,
                          anchors: [res.points[0], res.points[res.points.length - 1]],
                          points: res.points,
                          anchorPointCounts: [1, res.points.length]
                        }
                      : seg
                  )
                );
              }
              if (res.source === 'fallback') {
                onRoadStatusChangeRef.current?.('no_match');
                setTimeout(() => {
                  if (drawingToolRef.current === 'road' && activeRoadControllersRef.current.size === 0) {
                    onRoadStatusChangeRef.current?.('idle');
                  }
                }, 2500);
              } else if (activeRoadControllersRef.current.size === 0) {
                onRoadStatusChangeRef.current?.('idle');
              }
            })
            .catch((err: any) => {
              activeRoadControllersRef.current.delete(controller);
              if (err?.name !== 'AbortError' && activeRoadControllersRef.current.size === 0) {
                onRoadStatusChangeRef.current?.('idle');
              }
            });
        }
      } else if (draft.type === 'ellipse') {
        if (draft.radiusLatDeg > 0.00003 || draft.radiusLonDeg > 0.00003) {
          onChangeDrawingSegmentsRef.current?.([...currentSegments, draft]);
          onSelectSegmentRef.current?.(draft.id);
        }
      }
    };

    const handleMouseUp = (e: L.LeafletMouseEvent) => {
      if (!isDrawingModeRef.current) return;
      finishInteraction(e.latlng, e.originalEvent.button);
    };

    const handleWindowMouseUp = (e: MouseEvent) => {
      if (liveDraftRef.current || freehandPressRef.current || roadPressRef.current) {
        finishInteraction(undefined, e.button);
      }
    };

    const handleDblClick = () => {
      if (!isDrawingModeRef.current) return;
      const tool = drawingToolRef.current;
      if (tool !== 'polyline' && tool !== 'freehand' && tool !== 'road') return;

      const currentSegments = drawingSegmentsRef.current;
      const lastSeg = currentSegments[currentSegments.length - 1];
      if (
        lastSeg &&
        (lastSeg.type === 'polyline' || lastSeg.type === 'freehand' || lastSeg.type === 'road') &&
        !lastSeg.isFinished
      ) {
        const updated = currentSegments.map((seg, i) =>
          i === currentSegments.length - 1 &&
          (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road')
            ? { ...seg, isFinished: true }
            : seg
        );
        onChangeDrawingSegmentsRef.current?.(updated);
      }
    };

    map.on('mousedown', handleMouseDown);
    map.on('mousemove', handleMouseMove);
    map.on('mouseup', handleMouseUp);
    map.on('dblclick', handleDblClick);
    window.addEventListener('mouseup', handleWindowMouseUp);

    return () => {
      map.off('mousedown', handleMouseDown);
      map.off('mousemove', handleMouseMove);
      map.off('mouseup', handleMouseUp);
      map.off('dblclick', handleDblClick);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, []);

  // Render Drawing Overlay: Segment lines, uniform GPX dots, large key nodes, and snap highlights
  useEffect(() => {
    const group = drawingLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (!isDrawingMode) return;

    const baseSegments = roadDragPreview
      ? drawingSegments.map(s => (s.id === roadDragPreview.segmentId ? roadDragPreview.previewSegment : s))
      : drawingSegments;
    const effectiveSegments = liveDraftSegment
      ? [...baseSegments, liveDraftSegment]
      : baseSegments;

    const anchors = getSegmentEndpoints(effectiveSegments);

    // Collect all key nodes (segment endpoints, junctions, polyline vertices, and click-freehand vertices)
    const keyNodePoints: Waypoint[] = [];
    const addKeyNode = (pt: Waypoint) => {
      if (!keyNodePoints.some(k => haversineDistanceMeters(k, pt) < 0.8)) {
        keyNodePoints.push(pt);
      }
    };

    anchors.forEach(a => addKeyNode(a.point));
    effectiveSegments.forEach(seg => {
      if (seg.type === 'polyline') {
        seg.vertices.forEach(addKeyNode);
      } else if (seg.type === 'freehand' && seg.mode === 'click') {
        seg.points.forEach(addKeyNode);
      } else if (seg.type === 'road') {
        seg.anchors.forEach(addKeyNode);
      }
    });

    const initiateRoadPointDrag = (
      roadSeg: RoadSegmentType,
      grabbedPt: Waypoint,
      originalEvent: MouseEvent
    ) => {
      if (!containerRef.current) return;
      const dragContext = resolveRoadDragContext(roadSeg, grabbedPt);
      if (!dragContext) return;
      if (roadPointDragRef.current) {
        if (roadPointDragRef.current.debounceTimer) {
          clearTimeout(roadPointDragRef.current.debounceTimer);
        }
        roadPointDragRef.current.previewController?.abort();
      }
      const rect = containerRef.current.getBoundingClientRect();
      const startPx = L.point(originalEvent.clientX - rect.left, originalEvent.clientY - rect.top);
      if (drawingToolRef.current === 'cursor' && mapRef.current) {
        mapRef.current.dragging.disable();
      }
      roadPointDragRef.current = {
        segmentId: roadSeg.id,
        baseSegment: roadSeg,
        dragContext,
        startPx,
        currentPt: grabbedPt,
        hasDragged: false,
        debounceTimer: null,
        previewController: null,
        lastAsyncLegs: null
      };
      onSelectSegmentRef.current?.(roadSeg.id);
    };

    // 0. Nearest OSM road hover highlight & cursor snap preview when Road-Snap tool or road-point drag is active
    if ((drawingTool === 'road' || Boolean(roadDragPreview)) && hoveredRoadHit && !hoveredRingSegmentId) {
      const roadLatLngs = hoveredRoadHit.way.points.map((p) => [p.lat, p.lon] as [number, number]);
      L.polyline(roadLatLngs, {
        color: MAP_INTERACTION_TOKENS.strokeColor.accent,
        weight: 8,
        opacity: 0.24,
        interactive: false
      }).addTo(group);
      L.polyline(roadLatLngs, {
        color: MAP_INTERACTION_TOKENS.strokeColor.accent,
        weight: 2.5,
        opacity: 0.88,
        interactive: false
      }).addTo(group);
      L.circleMarker([hoveredRoadHit.snappedPoint.lat, hoveredRoadHit.snappedPoint.lon], {
        radius: 6,
        color: MAP_INTERACTION_TOKENS.strokeColor.accent,
        weight: 2.5,
        fillColor: '#ffffff',
        fillOpacity: 1,
        interactive: false
      }).addTo(group);
    }

    // 1. Render each segment independently so per-segment density, selection halo & eraser highlight are clear
    effectiveSegments.forEach(seg => {
      const segPoints = sampleSegment(seg, drawingSpacingMeters);
      const linePoints = seg.type === 'road' && seg.points.length >= 2 ? seg.points : segPoints;
      const isSelected = seg.id === selectedSegmentId;
      const isEraseHovered = drawingTool === 'eraser' && seg.id === hoveredEraseSegmentId;
      const segmentStrokeColor = isEraseHovered ? MAP_INTERACTION_TOKENS.strokeColor.danger : drawingColor;

      if (linePoints.length >= 2) {
        const latLngs = linePoints.map(p => [p.lat, p.lon] as [number, number]);

        if (isEraseHovered) {
          L.polyline(latLngs, {
            color: MAP_INTERACTION_TOKENS.strokeColor.danger,
            weight: 10,
            opacity: 0.28,
            interactive: false
          }).addTo(group);
        } else if (isSelected) {
          L.polyline(latLngs, {
            color: MAP_INTERACTION_TOKENS.strokeColor.accent,
            weight: 8,
            opacity: 0.25,
            interactive: false
          }).addTo(group);
        }

        const line = L.polyline(latLngs, {
          color: segmentStrokeColor,
          weight: isEraseHovered ? 4.5 : isSelected ? 4 : 3,
          opacity: isEraseHovered ? 1 : 0.92,
          interactive: drawingTool === 'cursor'
        }).addTo(group);

        if (drawingTool === 'cursor') {
          line.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            onSelectSegmentRef.current?.(seg.id);
          });
        }

        if (drawingTool === 'eraser') {
          const hitTarget = L.polyline(latLngs, {
            color: MAP_INTERACTION_TOKENS.strokeColor.danger,
            weight: MAP_INTERACTION_TOKENS.eraserHitWeightPx,
            opacity: 0,
            interactive: true
          }).addTo(group);

          hitTarget.on('mouseover', (e: L.LeafletMouseEvent) => {
            const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
            if (!isCtrl) {
              hoveredEraseSegmentIdRef.current = seg.id;
              setHoveredEraseSegmentId(seg.id);
            }
            if (containerRef.current) {
              containerRef.current.style.cursor = isCtrl ? 'crosshair' : 'pointer';
            }
          });
          hitTarget.on('mousemove', (e: L.LeafletMouseEvent) => {
            const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
            if (!isCtrl) {
              if (hoveredEraseSegmentIdRef.current !== seg.id) {
                hoveredEraseSegmentIdRef.current = seg.id;
                setHoveredEraseSegmentId(seg.id);
              }
            } else {
              if (hoveredEraseSegmentIdRef.current === seg.id) {
                hoveredEraseSegmentIdRef.current = null;
                setHoveredEraseSegmentId(null);
              }
            }
            if (containerRef.current) {
              containerRef.current.style.cursor = isCtrl ? 'crosshair' : 'pointer';
            }
          });
          hitTarget.on('mouseout', () => {
            if (hoveredEraseSegmentIdRef.current === seg.id) {
              hoveredEraseSegmentIdRef.current = null;
              setHoveredEraseSegmentId(null);
            }
            if (containerRef.current) {
              containerRef.current.style.cursor = 'crosshair';
            }
          });
          hitTarget.on('mousedown', (e) => {
            if (e.originalEvent.button === 0) {
              L.DomEvent.stopPropagation(e);
            }
          });
          hitTarget.on('click', (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e);
            const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
            if (isCtrl) return;
            hoveredEraseSegmentIdRef.current = null;
            setHoveredEraseSegmentId(null);
            if (containerRef.current) {
              containerRef.current.style.cursor = 'crosshair';
            }
            onDeleteSegmentRef.current?.(seg.id);
          });
        }
      } else if (segPoints.length === 1 && drawingTool === 'eraser') {
        const pt = segPoints[0];
        const hitDot = L.circleMarker([pt.lat, pt.lon], {
          radius: MAP_INTERACTION_TOKENS.eraserDotHitRadiusPx,
          color: MAP_INTERACTION_TOKENS.strokeColor.danger,
          weight: 0,
          fillOpacity: 0,
          interactive: true
        }).addTo(group);

        hitDot.on('mouseover', () => {
          hoveredEraseSegmentIdRef.current = seg.id;
          setHoveredEraseSegmentId(seg.id);
          if (containerRef.current) {
            containerRef.current.style.cursor = 'pointer';
          }
        });
        hitDot.on('mouseout', () => {
          if (hoveredEraseSegmentIdRef.current === seg.id) {
            hoveredEraseSegmentIdRef.current = null;
            setHoveredEraseSegmentId(null);
            if (containerRef.current) {
              containerRef.current.style.cursor = 'crosshair';
            }
          }
        });
        hitDot.on('mousedown', (e) => {
          if (e.originalEvent.button === 0) {
            L.DomEvent.stopPropagation(e);
          }
        });
        hitDot.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          hoveredEraseSegmentIdRef.current = null;
          setHoveredEraseSegmentId(null);
          if (containerRef.current) {
            containerRef.current.style.cursor = 'crosshair';
          }
          onDeleteSegmentRef.current?.(seg.id);
        });
      }

      // Render intermediate GPX dots along this segment (skipping key nodes drawn larger below)
      const isRoadDraggable =
        (drawingTool === 'road' || drawingTool === 'cursor') &&
        seg.type === 'road' &&
        seg.points.length >= 2 &&
        !roadDragPreview;
      let renderedInteriorDotsCount = 0;

      const attachRoadPointGrabHandlers = (
        targetDot: L.CircleMarker,
        normalStyle: L.CircleMarkerOptions,
        pt: Waypoint
      ) => {
        if (seg.type !== 'road') return;
        const hitCircle = L.circleMarker([pt.lat, pt.lon], {
          radius: 9,
          color: MAP_INTERACTION_TOKENS.strokeColor.accent,
          weight: 0,
          fillOpacity: 0,
          interactive: true
        }).addTo(group);

        const hoverStyle: L.CircleMarkerOptions = {
          radius: 5.5,
          color: MAP_INTERACTION_TOKENS.strokeColor.accent,
          weight: 2.4,
          fillColor: '#ffffff',
          fillOpacity: 1
        };

        hitCircle.on('mouseover', () => {
          if (roadPointDragRef.current) return;
          targetDot.setStyle(hoverStyle);
          if (containerRef.current) {
            containerRef.current.style.cursor = 'grab';
          }
        });
        hitCircle.on('mouseout', () => {
          if (roadPointDragRef.current) return;
          targetDot.setStyle(normalStyle);
          if (containerRef.current) {
            containerRef.current.style.cursor =
              isDrawingModeRef.current && drawingToolRef.current !== 'cursor' ? 'crosshair' : '';
          }
        });
        hitCircle.on('mousedown', (e: L.LeafletMouseEvent) => {
          if (e.originalEvent.button !== 0) return;
          L.DomEvent.stopPropagation(e);
          initiateRoadPointDrag(seg, pt, e.originalEvent);
        });
        hitCircle.on('click', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
        });
      };

      const isAwayFromEndpointsPx = (pt: Waypoint): boolean => {
        const m = mapRef.current;
        if (!m) return true;
        const ptPx = m.latLngToContainerPoint([pt.lat, pt.lon]);
        return !anchors.some(
          (a) => ptPx.distanceTo(m.latLngToContainerPoint([a.point.lat, a.point.lon])) < 14
        );
      };

      segPoints.forEach(pt => {
        const isKeyNode = keyNodePoints.some(k => haversineDistanceMeters(k, pt) < 0.8);
        if (isKeyNode) return;
        renderedInteriorDotsCount++;

        const normalDotStyle = {
          radius: MAP_INTERACTION_TOKENS.gpxDotRadius,
          color: drawingColor,
          weight: 1.6,
          fillColor: '#ffffff',
          fillOpacity: 1
        };

        const redDotStyle = {
          radius: 6,
          color: '#dc2626',
          weight: 2,
          fillColor: '#dc2626',
          fillOpacity: 1
        };

        const dotMarker = L.circleMarker([pt.lat, pt.lon], {
          ...normalDotStyle,
          interactive: drawingTool === 'eraser'
        }).addTo(group);

        if (isRoadDraggable && isAwayFromEndpointsPx(pt)) {
          attachRoadPointGrabHandlers(dotMarker, normalDotStyle, pt);
        }

        if (drawingTool === 'eraser') {
          const updateDotVisual = (isCtrl: boolean) => {
            if (isCtrl) {
              dotMarker.setStyle(redDotStyle);
              if (hoveredEraseSegmentIdRef.current === seg.id) {
                hoveredEraseSegmentIdRef.current = null;
                setHoveredEraseSegmentId(null);
              }
            } else {
              dotMarker.setStyle(normalDotStyle);
              if (hoveredEraseSegmentIdRef.current !== seg.id) {
                hoveredEraseSegmentIdRef.current = seg.id;
                setHoveredEraseSegmentId(seg.id);
              }
            }
            if (containerRef.current) {
              containerRef.current.style.cursor = 'pointer';
            }
          };

          dotMarker.on('mouseover', (e: L.LeafletMouseEvent) => {
            const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
            activeHoveredPointRef.current = { setHighlight: updateDotVisual };
            updateDotVisual(isCtrl);
          });

          dotMarker.on('mousemove', (e: L.LeafletMouseEvent) => {
            const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
            updateDotVisual(isCtrl);
          });

          dotMarker.on('mouseout', () => {
            if (activeHoveredPointRef.current?.setHighlight === updateDotVisual) {
              activeHoveredPointRef.current = null;
            }
            dotMarker.setStyle(normalDotStyle);
            if (containerRef.current) {
              containerRef.current.style.cursor = 'crosshair';
            }
            if (hoveredEraseSegmentIdRef.current === seg.id) {
              hoveredEraseSegmentIdRef.current = null;
              setHoveredEraseSegmentId(null);
            }
          });

          dotMarker.on('click', (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e);
            const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
            if (!isCtrl) {
              hoveredEraseSegmentIdRef.current = null;
              setHoveredEraseSegmentId(null);
              onDeleteSegmentRef.current?.(seg.id);
              return;
            }

            activeHoveredPointRef.current = null;
            if (containerRef.current) {
              containerRef.current.style.cursor = 'crosshair';
            }

            const updatedSegments = splitSegmentsAtPoint(drawingSegmentsRef.current, pt, drawingSpacingMeters);
            onChangeDrawingSegmentsRef.current?.(updatedSegments);
          });
        }
      });

      // If a road segment is short/sparse with zero interior GPX dots, expose a subtle midpoint grab handle
      if (isRoadDraggable && renderedInteriorDotsCount === 0) {
        const midPt = getPolylineMidpoint(seg.points);
        if (midPt && isAwayFromEndpointsPx(midPt)) {
          const midDotStyle = {
            radius: 3.4,
            color: drawingColor,
            weight: 1.6,
            fillColor: '#ffffff',
            fillOpacity: 1
          };
          const midDot = L.circleMarker([midPt.lat, midPt.lon], {
            ...midDotStyle,
            interactive: false
          }).addTo(group);
          attachRoadPointGrabHandlers(midDot, midDotStyle, midPt);
        }
      }
    });

    // 2. Rubber-band dashed guide for unfinished open polyline, click-freehand, or click-road segment
    if ((drawingTool === 'polyline' || drawingTool === 'freehand' || drawingTool === 'road') && cursorWaypoint && !roadDragPreview) {
      const lastSeg = drawingSegments[drawingSegments.length - 1];
      let lastVertex: Waypoint | null = null;
      if (lastSeg && lastSeg.type === 'polyline' && !lastSeg.isFinished && lastSeg.vertices.length >= 1) {
        lastVertex = lastSeg.vertices[lastSeg.vertices.length - 1];
      } else if (
        lastSeg &&
        lastSeg.type === 'freehand' &&
        !lastSeg.isFinished &&
        lastSeg.mode === 'click' &&
        lastSeg.points.length >= 1
      ) {
        lastVertex = lastSeg.points[lastSeg.points.length - 1];
      } else if (
        lastSeg &&
        lastSeg.type === 'road' &&
        !lastSeg.isFinished &&
        lastSeg.mode === 'click' &&
        lastSeg.points.length >= 1
      ) {
        lastVertex = lastSeg.points[lastSeg.points.length - 1];
      }

      if (lastVertex) {
        let previewCoords: [number, number][] = [
          [lastVertex.lat, lastVertex.lon],
          [cursorWaypoint.lat, cursorWaypoint.lon]
        ];
        if (drawingTool === 'road' && lastSeg?.type === 'road') {
          const localPreview = findLocalRoadPath(
            lastVertex,
            cursorWaypoint,
            roadWaysRef.current,
            roadProfile
          );
          if (localPreview && localPreview.length >= 2) {
            previewCoords = localPreview.map((p) => [p.lat, p.lon] as [number, number]);
          }
        }
        L.polyline(previewCoords, {
          color: MAP_INTERACTION_TOKENS.strokeColor.accent,
          weight: 2.2,
          dashArray: '5 5',
          opacity: 0.9,
          interactive: false
        }).addTo(group);
      }
    }

    // 3. Active ellipse center & radius indicator while dragging
    if (liveDraftSegment && liveDraftSegment.type === 'ellipse') {
      const c = liveDraftSegment.center;
      L.circleMarker([c.lat, c.lon], {
        radius: 4.5,
        color: '#171717',
        weight: 2,
        fillColor: '#ffffff',
        fillOpacity: 1,
        interactive: false
      }).addTo(group);

      if (cursorWaypoint) {
        L.polyline(
          [
            [c.lat, c.lon],
            [cursorWaypoint.lat, cursorWaypoint.lon]
          ],
          {
            color: '#171717',
            weight: 1.5,
            dashArray: '4 4',
            opacity: 0.65,
            interactive: false
          }
        ).addTo(group);
      }
    }

    // 4. Render larger Key Nodes (endpoints, vertices, and joined multi-line junctions)
    keyNodePoints.forEach(pt => {
      const anchorMeta = anchors.find(a => haversineDistanceMeters(a.point, pt) < 0.8);
      const isJunction = (anchorMeta?.connectionCount ?? 1) >= 2;
      const isSnapped =
        snappedEndpoint &&
        haversineDistanceMeters(snappedEndpoint, pt) < 0.8;

      const radius = isSnapped
        ? MAP_INTERACTION_TOKENS.keyNodeRadius.snapped
        : isJunction
          ? MAP_INTERACTION_TOKENS.keyNodeRadius.junction
          : MAP_INTERACTION_TOKENS.keyNodeRadius.default;

      const ownerSegment = drawingSegmentsRef.current.find(s => {
        if (s.type === 'polyline' && s.vertices.some(v => haversineDistanceMeters(v, pt) < 1.5)) return true;
        if (s.type === 'freehand' && s.points.some(p => haversineDistanceMeters(p, pt) < 1.5)) return true;
        if (s.type === 'road' && s.anchors.some(a => haversineDistanceMeters(a, pt) < 1.5)) return true;
        const pts = sampleSegment(s, drawingSpacingMeters);
        return pts.some(p => haversineDistanceMeters(p, pt) < 1.5);
      });

      const normalNodeStyle = {
        radius: drawingTool === 'eraser' ? Math.max(radius, 7) : radius,
        color: isSnapped ? MAP_INTERACTION_TOKENS.strokeColor.accent : MAP_INTERACTION_TOKENS.strokeColor.neutral,
        weight: isSnapped ? 3 : isJunction ? 2.6 : 2.1,
        fillColor: isSnapped ? '#eff6ff' : isJunction ? MAP_INTERACTION_TOKENS.strokeColor.junctionFill : '#ffffff',
        fillOpacity: 1
      };

      const redNodeStyle = {
        radius: Math.max(radius + 2, 8.5),
        color: '#dc2626',
        weight: 2.5,
        fillColor: '#dc2626',
        fillOpacity: 1
      };

      const nodeMarker = L.circleMarker([pt.lat, pt.lon], {
        ...normalNodeStyle,
        interactive: drawingTool === 'eraser'
      }).addTo(group);

      const isEndpointAnchor = Boolean(anchorMeta);
      const ownerRoadSegment =
        !isEndpointAnchor &&
        (drawingTool === 'road' || drawingTool === 'cursor') &&
        !roadDragPreview
          ? effectiveSegments.find(
              (s): s is RoadSegmentType =>
                s.type === 'road' &&
                s.points.length >= 2 &&
                s.anchors.slice(1, -1).some((a) => haversineDistanceMeters(a, pt) < 1.5)
            )
          : undefined;

      if (ownerRoadSegment) {
        const hitCircle = L.circleMarker([pt.lat, pt.lon], {
          radius: 10,
          color: MAP_INTERACTION_TOKENS.strokeColor.accent,
          weight: 0,
          fillOpacity: 0,
          interactive: true
        }).addTo(group);

        const hoverNodeStyle = {
          radius: Math.max(radius + 1.5, 7.5),
          color: MAP_INTERACTION_TOKENS.strokeColor.accent,
          weight: 2.6,
          fillColor: '#eff6ff',
          fillOpacity: 1
        };

        hitCircle.on('mouseover', () => {
          if (roadPointDragRef.current) return;
          nodeMarker.setStyle(hoverNodeStyle);
          if (containerRef.current) {
            containerRef.current.style.cursor = 'grab';
          }
        });
        hitCircle.on('mouseout', () => {
          if (roadPointDragRef.current) return;
          nodeMarker.setStyle(normalNodeStyle);
          if (containerRef.current) {
            containerRef.current.style.cursor =
              isDrawingModeRef.current && drawingToolRef.current !== 'cursor' ? 'crosshair' : '';
          }
        });
        hitCircle.on('mousedown', (e: L.LeafletMouseEvent) => {
          if (e.originalEvent.button !== 0) return;
          L.DomEvent.stopPropagation(e);
          initiateRoadPointDrag(ownerRoadSegment, pt, e.originalEvent);
        });
        hitCircle.on('click', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
        });
      }

      if (drawingTool === 'eraser') {
        const updateNodeVisual = (isCtrl: boolean) => {
          if (isCtrl) {
            nodeMarker.setStyle(redNodeStyle);
            if (ownerSegment && hoveredEraseSegmentIdRef.current === ownerSegment.id) {
              hoveredEraseSegmentIdRef.current = null;
              setHoveredEraseSegmentId(null);
            }
          } else {
            nodeMarker.setStyle(normalNodeStyle);
            if (ownerSegment && hoveredEraseSegmentIdRef.current !== ownerSegment.id) {
              hoveredEraseSegmentIdRef.current = ownerSegment.id;
              setHoveredEraseSegmentId(ownerSegment.id);
            }
          }
          if (containerRef.current) {
            containerRef.current.style.cursor = 'pointer';
          }
        };

        nodeMarker.on('mouseover', (e: L.LeafletMouseEvent) => {
          const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
          activeHoveredPointRef.current = { setHighlight: updateNodeVisual };
          updateNodeVisual(isCtrl);
        });

        nodeMarker.on('mousemove', (e: L.LeafletMouseEvent) => {
          const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
          updateNodeVisual(isCtrl);
        });

        nodeMarker.on('mouseout', () => {
          if (activeHoveredPointRef.current?.setHighlight === updateNodeVisual) {
            activeHoveredPointRef.current = null;
          }
          nodeMarker.setStyle(normalNodeStyle);
          if (containerRef.current) {
            containerRef.current.style.cursor = 'crosshair';
          }
          if (ownerSegment && hoveredEraseSegmentIdRef.current === ownerSegment.id) {
            hoveredEraseSegmentIdRef.current = null;
            setHoveredEraseSegmentId(null);
          }
        });

        nodeMarker.on('click', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          const isCtrl = Boolean(e.originalEvent.ctrlKey || e.originalEvent.metaKey || isCtrlDownRef.current);
          if (!isCtrl) {
            if (ownerSegment) {
              hoveredEraseSegmentIdRef.current = null;
              setHoveredEraseSegmentId(null);
              onDeleteSegmentRef.current?.(ownerSegment.id);
            }
            return;
          }

          activeHoveredPointRef.current = null;
          if (containerRef.current) {
            containerRef.current.style.cursor = 'crosshair';
          }

          const updatedSegments = splitSegmentsAtPoint(drawingSegmentsRef.current, pt, drawingSpacingMeters);
          onChangeDrawingSegmentsRef.current?.(updatedSegments);
        });
      }
    });

    // Active dragged interior road point indicator
    if (roadDragPreview) {
      L.circleMarker([roadDragPreview.draggedPoint.lat, roadDragPreview.draggedPoint.lon], {
        radius: 13,
        color: MAP_INTERACTION_TOKENS.strokeColor.accent,
        weight: 0,
        fillColor: MAP_INTERACTION_TOKENS.strokeColor.accent,
        fillOpacity: 0.22,
        interactive: false
      }).addTo(group);
      L.circleMarker([roadDragPreview.draggedPoint.lat, roadDragPreview.draggedPoint.lon], {
        radius: 7.5,
        color: '#ffffff',
        weight: 2.5,
        fillColor: MAP_INTERACTION_TOKENS.strokeColor.accent,
        fillOpacity: 1,
        interactive: false
      }).addTo(group);
    }

    // 5. Render Radial Endpoint GPX Density Ring controls at fixed screen pixel size (70px..150px diameter)
    const map = mapRef.current;
    if (map && drawingTool !== 'eraser' && !roadDragPreview) {
      drawingSegments.forEach(seg => {
        const endPt = getSegmentEndAnchor(seg);
        if (!endPt) return;

        const factor = seg.densityFactor ?? 1;
        const effectiveSpacing = getEffectiveSpacingMeters(drawingSpacingMeters, factor);
        const radiusPx = getRingRadiusPx(factor);
        const isHovered = hoveredRingSegmentId === seg.id;
        const isResizing = resizingRingSegmentId === seg.id;
        const isSelected = selectedSegmentId === seg.id;
        const isActiveRing = isHovered || isResizing;
        const handleAngle = ringAnglesRef.current[seg.id] ?? DEFAULT_RING_HANDLE_ANGLE;

        if (isActiveRing && radiusPx >= RING_MIN_INTERACTIVE_PX) {
          L.circleMarker([endPt.lat, endPt.lon], {
            radius: radiusPx,
            color: '#0070f3',
            weight: 6,
            opacity: 0.16,
            fillOpacity: 0,
            interactive: false
          }).addTo(group);
        }

        // Fixed-pixel circle rim centered on the segment's ending key node (does not scale with map zoom)
        L.circleMarker([endPt.lat, endPt.lon], {
          radius: radiusPx,
          color: isActiveRing ? '#0070f3' : isSelected ? '#171717' : '#52525b',
          weight: isActiveRing ? 2.2 : isSelected ? 1.75 : 1.35,
          opacity: isActiveRing ? 0.95 : isSelected ? 0.8 : 0.55,
          fillColor: '#0070f3',
          fillOpacity: isResizing ? 0.05 : 0,
          interactive: false
        }).addTo(group);

        if (radiusPx < RING_MIN_INTERACTIVE_PX) {
          return;
        }

        const centerPx = map.latLngToContainerPoint([endPt.lat, endPt.lon]);
        const rimPx = L.point(
          centerPx.x + radiusPx * Math.cos(handleAngle),
          centerPx.y + radiusPx * Math.sin(handleAngle)
        );
        const rimLatLng = map.containerPointToLatLng(rimPx);

        // Dashed line from circle center to rim handle
        L.polyline(
          [
            [endPt.lat, endPt.lon],
            [rimLatLng.lat, rimLatLng.lng]
          ],
          {
            color: isActiveRing ? '#0070f3' : '#171717',
            weight: isActiveRing ? 1.8 : 1.4,
            dashArray: '4 4',
            opacity: isActiveRing ? 0.9 : 0.65,
            interactive: false
          }
        ).addTo(group);

        // Double-headed arrow handle on the rim
        const deg = (handleAngle * 180) / Math.PI;
        const strokeColor = isActiveRing ? '#0070f3' : '#171717';
        const arrowHtml = `
          <div style="width:22px;height:22px;display:flex;align-items:center;justify-content:center;position:relative;pointer-events:none;">
            <div style="width:20px;height:20px;border-radius:9999px;background:#ffffff;border:1.5px solid ${strokeColor};box-shadow:0 2px 6px rgba(0,0,0,0.18);display:flex;align-items:center;justify-content:center;transform:rotate(${deg.toFixed(1)}deg);">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M2.5 8H13.5M2.5 8L5.2 5.3M2.5 8L5.2 10.7M13.5 8L10.8 5.3M13.5 8L10.8 10.7" stroke="${strokeColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            ${isActiveRing ? `<div style="position:absolute;left:24px;top:-2px;padding:1px 5px;border-radius:4px;background:#171717;color:#ffffff;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.2);">${Number(factor.toFixed(2))}x · ${effectiveSpacing >= 1000 ? `${Number((effectiveSpacing / 1000).toFixed(1))}km` : `${Math.round(effectiveSpacing)}m`}</div>` : ''}
          </div>
        `;

        L.marker(rimLatLng, {
          icon: L.divIcon({
            className: 'ring-density-handle-icon',
            html: arrowHtml,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          }),
          interactive: false
        }).addTo(group);
      });
    }
  }, [
    isDrawingMode,
    drawingTool,
    roadProfile,
    drawingSegments,
    liveDraftSegment,
    drawingSpacingMeters,
    drawingColor,
    selectedSegmentId,
    cursorWaypoint,
    snappedEndpoint,
    hoveredRingSegmentId,
    resizingRingSegmentId,
    hoveredEraseSegmentId,
    hoveredRoadHit,
    roadDragPreview,
    ringVisualTick,
    viewportVersion
  ]);

  // Fit map bounds onto existing route geometry when re-editing a saved route
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !drawingFitNonce || !isDrawingModeRef.current) return;
    const segments = drawingSegmentsRef.current;
    if (!segments || segments.length === 0) return;

    const allPoints: Waypoint[] = [];
    segments.forEach((seg) => {
      allPoints.push(...sampleSegment(seg, drawingSpacingMetersRef.current));
    });
    if (allPoints.length === 0) return;

    const bounds = L.latLngBounds(allPoints.map((pt) => [pt.lat, pt.lon] as [number, number]));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [72, 72], maxZoom: 16, animate: true });
    }
  }, [drawingFitNonce]);

  // Attach camera & continuously follow focused tracker while active (disabled during drawing)
  useEffect(() => {
    if (!mapRef.current || !focusedTrackerId || isDrawingMode) {
      prevFocusedIdRef.current = null;
      lastFollowedPointRef.current = null;
      return;
    }

    const tracker = trackers.find(t => (t.uid || t.id) === focusedTrackerId);
    if (tracker && tracker.route && tracker.route.length > 0) {
      const clampedIndex = Math.min(tracker.currentIndex, tracker.route.length - 1);
      const pt = tracker.route[clampedIndex] || tracker.route[0];
      if (pt) {
        const pointKey = `${pt.lat},${pt.lon}`;
        if (prevFocusedIdRef.current !== focusedTrackerId) {
          mapRef.current.setView([pt.lat, pt.lon], Math.max(mapRef.current.getZoom(), 15), { animate: true });
          prevFocusedIdRef.current = focusedTrackerId;
          lastFollowedPointRef.current = pointKey;
        } else if (lastFollowedPointRef.current !== pointKey) {
          mapRef.current.panTo([pt.lat, pt.lon], { animate: true, duration: 0.35 });
          lastFollowedPointRef.current = pointKey;
        }
      }
    }
  }, [focusedTrackerId, trackers, isDrawingMode]);

  // Update routes and markers for all trackers
  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    const safeGlobalSpeed = Math.max(0.1, Number(globalSpeedMultiplier) || 1);
    const activeTrackerKeys = new Set(trackers.map(t => t.uid || t.id));

    routeLayersRef.current.forEach((layer, key) => {
      if (!activeTrackerKeys.has(key)) {
        layer.remove();
        routeLayersRef.current.delete(key);
      }
    });

    markerLayersRef.current.forEach((marker, key) => {
      if (!activeTrackerKeys.has(key)) {
        marker.remove();
        markerLayersRef.current.delete(key);
      }
    });

    trackers.forEach(tracker => {
      const trackerKey = tracker.uid || tracker.id;
      const isFocused = trackerKey === focusedTrackerId;
      const dimDuringDrawing = isDrawingMode;

      if (tracker.route && tracker.route.length > 0) {
        const latLngs = tracker.route.map(p => [p.lat, p.lon] as [number, number]);

        let polyline = routeLayersRef.current.get(trackerKey);
        if (polyline) {
          polyline.setLatLngs(latLngs);
          polyline.setStyle({
            color: tracker.color,
            opacity: dimDuringDrawing ? 0.18 : isFocused ? 0.95 : 0.7,
            weight: isFocused && !isDrawingMode ? 4.5 : 3
          });
        } else {
          polyline = L.polyline(latLngs, {
            color: tracker.color,
            weight: isFocused && !isDrawingMode ? 4.5 : 3,
            opacity: dimDuringDrawing ? 0.18 : isFocused ? 0.95 : 0.75
          }).addTo(map);
          polyline.on('click', (e) => {
            if (isDrawingModeRef.current) return;
            L.DomEvent.stopPropagation(e);
            onSelectTrackerRef.current?.(trackerKey);
          });
          routeLayersRef.current.set(trackerKey, polyline);
        }
      } else {
        const polyline = routeLayersRef.current.get(trackerKey);
        if (polyline) {
          polyline.remove();
          routeLayersRef.current.delete(trackerKey);
        }
      }

      const clampedIndex = tracker.route && tracker.route.length > 0
        ? Math.min(tracker.currentIndex, tracker.route.length - 1)
        : 0;
      const currentPoint = tracker.route && tracker.route.length > 0
        ? (tracker.route[clampedIndex] || tracker.route[0])
        : null;

      if (currentPoint) {
        const latLng: [number, number] = [currentPoint.lat, currentPoint.lon];
        const trackerMult = Math.max(0.1, Number(tracker.speedMultiplier) || 1);
        const effectiveMult = trackerMult * safeGlobalSpeed;
        const speedKmh = tracker.isRunning ? Math.round(30 * effectiveMult) : 0;

        const iconHtml = `
          <div style="background-color: ${escapeHtml(tracker.color)};" class="w-5 h-5 rounded-full border-2 border-white shadow-[0_2px_8px_rgba(0,0,0,0.28)] flex items-center justify-center transition-transform ${isFocused ? 'ring-4 ring-[#0070f3]/35 scale-125' : ''} ${dimDuringDrawing ? 'opacity-45' : ''}">
            <div class="w-1.5 h-1.5 bg-white rounded-full"></div>
          </div>
        `;

        const icon = L.divIcon({
          className: 'custom-tracker-icon',
          html: iconHtml,
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        });

        const tooltipHtml = `
          <div style="line-height: 1.35;">
            <div style="font-weight: 600; color: #171717;">${escapeHtml(tracker.name || tracker.id)}</div>
            <div style="font-family: 'JetBrains Mono', monospace; font-size: 10px; color: #666666;">
              ${escapeHtml(tracker.id)} · ${speedKmh} km/h (${effectiveMult.toFixed(1)}x) · ${clampedIndex + 1}/${tracker.route.length}
            </div>
          </div>
        `;

        let marker = markerLayersRef.current.get(trackerKey);
        if (marker) {
          marker.setLatLng(latLng);
          marker.setIcon(icon);
          if (marker.getTooltip()) {
            marker.setTooltipContent(tooltipHtml);
          } else {
            marker.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -10] });
          }
        } else {
          marker = L.marker(latLng, { icon }).addTo(map);
          marker.on('click', (e) => {
            if (isDrawingModeRef.current) return;
            L.DomEvent.stopPropagation(e);
            onSelectTrackerRef.current?.(trackerKey);
          });
          marker.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -10] });
          markerLayersRef.current.set(trackerKey, marker);
        }
      } else {
        const marker = markerLayersRef.current.get(trackerKey);
        if (marker) {
          marker.remove();
          markerLayersRef.current.delete(trackerKey);
        }
      }
    });
  }, [trackers, focusedTrackerId, globalSpeedMultiplier, isDrawingMode]);

  return <div ref={containerRef} className="h-full w-full min-h-[300px] bg-[#f5f5f5] z-0 absolute inset-0" />;
};

export default SimulationMap;