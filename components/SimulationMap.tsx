import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { DrawingSegment, DrawingTool, TrackerInstance, Waypoint } from '../types';
import {
  getSegmentEndpoints,
  segmentsToWaypoints
} from '../services/gpxService';

interface SimulationMapProps {
  trackers: TrackerInstance[];
  globalSpeedMultiplier?: number;
  focusedTrackerId?: string | null;
  onClearFocus?: () => void;
  onSelectTracker?: (trackerUid: string) => void;
  // Drawing mode props
  isDrawingMode?: boolean;
  drawingTool?: DrawingTool;
  drawingSegments?: DrawingSegment[];
  drawingSpacingMeters?: number;
  drawingColor?: string;
  onChangeDrawingSegments?: (segments: DrawingSegment[]) => void;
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

const SNAP_THRESHOLD_PX = 16;

const SimulationMap: React.FC<SimulationMapProps> = ({
  trackers,
  globalSpeedMultiplier = 1,
  focusedTrackerId,
  onClearFocus,
  onSelectTracker,
  isDrawingMode = false,
  drawingTool = 'cursor',
  drawingSegments = [],
  drawingSpacingMeters = 25,
  drawingColor = '#0070f3',
  onChangeDrawingSegments
}) => {
  const mapRef = useRef<L.Map | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onClearFocusRef = useRef(onClearFocus);
  const onSelectTrackerRef = useRef(onSelectTracker);
  const onChangeDrawingSegmentsRef = useRef(onChangeDrawingSegments);
  const prevFocusedIdRef = useRef<string | null | undefined>(null);
  const lastFollowedPointRef = useRef<string | null>(null);

  const routeLayersRef = useRef<Map<string, L.Polyline>>(new Map());
  const markerLayersRef = useRef<Map<string, L.Marker>>(new Map());
  const drawingLayerGroupRef = useRef<L.LayerGroup | null>(null);

  // Live transient drawing state for smooth dragging & rubber-band preview
  const [liveDraftSegment, setLiveDraftSegment] = useState<DrawingSegment | null>(null);
  const [cursorWaypoint, setCursorWaypoint] = useState<Waypoint | null>(null);
  const [snappedEndpoint, setSnappedEndpoint] = useState<Waypoint | null>(null);

  const liveDraftRef = useRef<DrawingSegment | null>(null);
  const isDrawingModeRef = useRef(isDrawingMode);
  const drawingToolRef = useRef(drawingTool);
  const drawingSegmentsRef = useRef(drawingSegments);

  useEffect(() => {
    onClearFocusRef.current = onClearFocus;
  }, [onClearFocus]);

  useEffect(() => {
    onSelectTrackerRef.current = onSelectTracker;
  }, [onSelectTracker]);

  useEffect(() => {
    onChangeDrawingSegmentsRef.current = onChangeDrawingSegments;
  }, [onChangeDrawingSegments]);

  useEffect(() => {
    isDrawingModeRef.current = isDrawingMode;
  }, [isDrawingMode]);

  useEffect(() => {
    drawingToolRef.current = drawingTool;
    if (!isDrawingMode || drawingTool === 'cursor') {
      liveDraftRef.current = null;
      setLiveDraftSegment(null);
      setCursorWaypoint(null);
      setSnappedEndpoint(null);
    }
  }, [drawingTool, isDrawingMode]);

  useEffect(() => {
    drawingSegmentsRef.current = drawingSegments;
  }, [drawingSegments]);

  // Helper: find nearest endpoint within SNAP_THRESHOLD_PX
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

  // Isolate map panning/double-click zoom during active drawing tools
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

  // Interactive Drawing Event Handlers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleMouseDown = (e: L.LeafletMouseEvent) => {
      if (!isDrawingModeRef.current) return;
      const tool = drawingToolRef.current;
      if (tool === 'cursor') return;
      if (e.originalEvent.button !== 0) return;

      const currentSegments = drawingSegmentsRef.current;
      const snap = findSnapEndpoint(map, e.latlng, currentSegments);
      const startPt: Waypoint = snap || {
        lat: e.latlng.lat,
        lon: e.latlng.lng,
        ele: 75
      };

      if (tool === 'freehand') {
        const draft: DrawingSegment = {
          id: createSegmentId(),
          type: 'freehand',
          points: [startPt]
        };
        liveDraftRef.current = draft;
        setLiveDraftSegment(draft);
      } else if (tool === 'ellipse') {
        const draft: DrawingSegment = {
          id: createSegmentId(),
          type: 'ellipse',
          center: startPt,
          radiusLatDeg: 0,
          radiusLonDeg: 0,
          startAngleRad: 0
        };
        liveDraftRef.current = draft;
        setLiveDraftSegment(draft);
      } else if (tool === 'polyline') {
        // Ignore the 2nd click of a double-click if it's almost identical to the last vertex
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
        } else {
          const newPoly: DrawingSegment = {
            id: createSegmentId(),
            type: 'polyline',
            vertices: [startPt],
            isFinished: false
          };
          onChangeDrawingSegmentsRef.current?.([...currentSegments, newPoly]);
        }
      }
    };

    const handleMouseMove = (e: L.LeafletMouseEvent) => {
      if (!isDrawingModeRef.current) return;
      const tool = drawingToolRef.current;
      if (tool === 'cursor') return;

      const currentSegments = drawingSegmentsRef.current;
      const snap = findSnapEndpoint(map, e.latlng, currentSegments);
      setSnappedEndpoint(snap);

      const activePt: Waypoint = snap || {
        lat: e.latlng.lat,
        lon: e.latlng.lng,
        ele: 75
      };
      setCursorWaypoint(activePt);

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

    const finishDragStroke = (endLatLng?: L.LatLng) => {
      const draft = liveDraftRef.current;
      if (!draft) return;
      liveDraftRef.current = null;
      setLiveDraftSegment(null);

      const currentSegments = drawingSegmentsRef.current;
      if (draft.type === 'freehand') {
        let pts = draft.points;
        if (endLatLng) {
          const snap = findSnapEndpoint(map, endLatLng, currentSegments);
          if (snap && pts.length > 0) {
            pts = [...pts.slice(0, -1), snap];
          }
        }
        if (pts.length >= 2) {
          onChangeDrawingSegmentsRef.current?.([...currentSegments, { ...draft, points: pts }]);
        }
      } else if (draft.type === 'ellipse') {
        if (draft.radiusLatDeg > 0.00003 || draft.radiusLonDeg > 0.00003) {
          onChangeDrawingSegmentsRef.current?.([...currentSegments, draft]);
        }
      }
    };

    const handleMouseUp = (e: L.LeafletMouseEvent) => {
      if (!isDrawingModeRef.current) return;
      finishDragStroke(e.latlng);
    };

    const handleWindowMouseUp = () => {
      if (liveDraftRef.current) {
        finishDragStroke();
      }
    };

    const handleDblClick = () => {
      if (!isDrawingModeRef.current) return;
      if (drawingToolRef.current !== 'polyline') return;

      const currentSegments = drawingSegmentsRef.current;
      const lastSeg = currentSegments[currentSegments.length - 1];
      if (lastSeg && lastSeg.type === 'polyline' && !lastSeg.isFinished) {
        // Keep open polyline finished as-is
        const updated = currentSegments.map((seg, i) =>
          i === currentSegments.length - 1 && seg.type === 'polyline'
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

  // Render Drawing Overlay: Preview line, clear GPX dots, endpoint snap anchors, and rubber-band line
  useEffect(() => {
    const group = drawingLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (!isDrawingMode) return;

    const effectiveSegments = liveDraftSegment
      ? [...drawingSegments, liveDraftSegment]
      : drawingSegments;

    // 1. Continuous preview route line & clear GPX points
    const gpxPoints = segmentsToWaypoints(effectiveSegments, drawingSpacingMeters);
    if (gpxPoints.length >= 2) {
      L.polyline(
        gpxPoints.map(p => [p.lat, p.lon] as [number, number]),
        {
          color: drawingColor,
          weight: 3.5,
          opacity: 0.9,
          interactive: false
        }
      ).addTo(group);
    }

    // Distinct GPX sample points along the line
    gpxPoints.forEach(pt => {
      L.circleMarker([pt.lat, pt.lon], {
        radius: 3.2,
        color: drawingColor,
        weight: 1.8,
        fillColor: '#ffffff',
        fillOpacity: 1,
        interactive: false
      }).addTo(group);
    });

    // 2. Active rubber-band guide for unfinished open polyline
    if (drawingTool === 'polyline' && cursorWaypoint) {
      const lastSeg = drawingSegments[drawingSegments.length - 1];
      if (lastSeg && lastSeg.type === 'polyline' && !lastSeg.isFinished && lastSeg.vertices.length >= 1) {
        const lastVertex = lastSeg.vertices[lastSeg.vertices.length - 1];
        L.polyline(
          [
            [lastVertex.lat, lastVertex.lon],
            [cursorWaypoint.lat, cursorWaypoint.lon]
          ],
          {
            color: '#0070f3',
            weight: 2,
            dashArray: '5 5',
            opacity: 0.85,
            interactive: false
          }
        ).addTo(group);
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

    // 4. Endpoint anchor handles where new tools can snap and continue
    const anchors = getSegmentEndpoints(effectiveSegments);
    anchors.forEach(anchor => {
      const isSnapped =
        snappedEndpoint &&
        Math.abs(snappedEndpoint.lat - anchor.point.lat) < 1e-9 &&
        Math.abs(snappedEndpoint.lon - anchor.point.lon) < 1e-9;

      L.circleMarker([anchor.point.lat, anchor.point.lon], {
        radius: isSnapped ? 8.5 : 5.5,
        color: isSnapped ? '#0070f3' : '#171717',
        weight: isSnapped ? 3 : 2.2,
        fillColor: isSnapped ? '#eff6ff' : '#ffffff',
        fillOpacity: 1,
        interactive: false
      }).addTo(group);
    });
  }, [
    isDrawingMode,
    drawingTool,
    drawingSegments,
    liveDraftSegment,
    drawingSpacingMeters,
    drawingColor,
    cursorWaypoint,
    snappedEndpoint
  ]);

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
      const dimDuringDrawing = isDrawingMode && !isFocused;

      if (tracker.route && tracker.route.length > 0) {
        const latLngs = tracker.route.map(p => [p.lat, p.lon] as [number, number]);

        let polyline = routeLayersRef.current.get(trackerKey);
        if (polyline) {
          polyline.setLatLngs(latLngs);
          polyline.setStyle({
            color: tracker.color,
            opacity: dimDuringDrawing ? 0.25 : isFocused ? 0.95 : 0.7,
            weight: isFocused ? 4.5 : 3
          });
        } else {
          polyline = L.polyline(latLngs, {
            color: tracker.color,
            weight: isFocused ? 4.5 : 3,
            opacity: dimDuringDrawing ? 0.25 : isFocused ? 0.95 : 0.75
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