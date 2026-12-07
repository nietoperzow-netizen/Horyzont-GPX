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
      const leftAnchors = anchorsList.filter(a => leftPts.some(p => haversineDistanceMeters(p, a) < 3));
      const rightAnchors = anchorsList.filter(a => rightPts.some(p => haversineDistanceMeters(p, a) < 3));

      if (leftPts.length >= 1) {
        updatedSegments.push({
          ...seg,
          id: `${seg.id}_l_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          anchors: leftAnchors.length >= 2 ? leftAnchors : leftPts,
          points: leftPts
        });
      }
      if (rightPts.length >= 1) {
        updatedSegments.push({
          ...seg,
          id: `${seg.id}_r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          anchors: rightAnchors.length >= 2 ? rightAnchors : rightPts,
          points: rightPts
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

const SimulationMap: React.FC<SimulationMapProps> = ({
  trackers,
  globalSpeedMultiplier = 1,
  focusedTrackerId,
  onClearFocus,
  onSelectTracker,
  isDrawingMode = false,
  drawingTool = 'cursor',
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
  const hoveredRoadHitRef = useRef<RoadSnapHit | null>(null);
  const roadWaysRef = useRef<RoadWay[]>(getCachedRoadWays());
  const activeRoadControllersRef = useRef<Set<AbortController>>(new Set());
  const rightPanRef = useRef<{
    isPanning: boolean;
    lastX: number;
    lastY: number;
  }>({ isPanning: false, lastX: 0, lastY: 0 });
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

  // Track global CTRL key state for eraser point-cut mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') {
        isCtrlDownRef.current = true;
        if (hoveredEraseSegmentIdRef.current && !activeHoveredPointRef.current) {
          hoveredEraseSegmentIdRef.current = null;
          setHoveredEraseSegmentId(null);
        }
        activeHoveredPointRef.current?.setHighlight(true);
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
      activeRoadControllersRef.current.forEach((c) => c.abort());
      activeRoadControllersRef.current.clear();
      setHoveredRingSegmentId(null);
      setResizingRingSegmentId(null);
      setHoveredEraseSegmentId(null);
      setHoveredRoadHit(null);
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
    if (!isDrawingMode || drawingTool !== 'road') {
      roadPressRef.current = null;
      hoveredRoadHitRef.current = null;
      activeRoadControllersRef.current.forEach((c) => c.abort());
      activeRoadControllersRef.current.clear();
      setHoveredRoadHit(null);
      if (drawingTool !== 'road') {
        onRoadStatusChangeRef.current?.('idle');
      }
    }
    if (!isDrawingMode || drawingTool !== 'eraser') {
      hoveredEraseSegmentIdRef.current = null;
      setHoveredEraseSegmentId(null);
    }
  }, [drawingTool, isDrawingMode]);

  // Load & cache local OSM Overpass vector road grid for the active map viewport when Road-Snap tool is active
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isDrawingMode || drawingTool !== 'road') return;

    const zoom = map.getZoom();
    if (zoom < MAP_INTERACTION_TOKENS.roadGridMinZoom) {
      hoveredRoadHitRef.current = null;
      setHoveredRoadHit(null);
      onRoadStatusChangeRef.current?.('zoom_too_low');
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
      onRoadStatusChangeRef.current?.('idle');
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      onRoadStatusChangeRef.current?.('loading_grid');
      try {
        const ways = await fetchOverpassRoads(bounds, controller.signal);
        if (!controller.signal.aborted) {
          roadWaysRef.current = ways;
          onRoadStatusChangeRef.current?.('idle');
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          onRoadStatusChangeRef.current?.('idle');
        }
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isDrawingMode, drawingTool, viewportVersion]);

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

  // Right-Click (PPM) Map Panning while in Drawing Mode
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
        e.preventDefault();
        rightPanRef.current = {
          isPanning: true,
          lastX: e.clientX,
          lastY: e.clientY
        };
        container.style.cursor = 'grabbing';
      }
    };

    const handleDomMouseMove = (e: MouseEvent) => {
      if (!rightPanRef.current.isPanning || !mapRef.current) return;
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
        rightPanRef.current.isPanning = false;
        container.style.cursor =
          isDrawingModeRef.current && drawingToolRef.current !== 'cursor'
            ? 'crosshair'
            : '';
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
      if (!isDrawingModeRef.current || e.button !== 0 || rightPanRef.current.isPanning) return;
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
      if (ringResizeRef.current) return;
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

    const effectiveSegments = liveDraftSegment
      ? [...drawingSegments, liveDraftSegment]
      : drawingSegments;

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

    // 0. Nearest OSM road hover highlight & cursor snap preview when Road-Snap tool is active
    if (drawingTool === 'road' && hoveredRoadHit && !hoveredRingSegmentId) {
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
      segPoints.forEach(pt => {
        const isKeyNode = keyNodePoints.some(k => haversineDistanceMeters(k, pt) < 0.8);
        if (isKeyNode) return;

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
    });

    // 2. Rubber-band dashed guide for unfinished open polyline, click-freehand, or click-road segment
    if ((drawingTool === 'polyline' || drawingTool === 'freehand' || drawingTool === 'road') && cursorWaypoint) {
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

    // 5. Render Radial Endpoint GPX Density Ring controls at fixed screen pixel size (70px..150px diameter)
    const map = mapRef.current;
    if (map && drawingTool !== 'eraser') {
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