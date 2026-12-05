import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { TrackerInstance } from '../types';

interface SimulationMapProps {
  trackers: TrackerInstance[];
  globalSpeedMultiplier?: number;
  focusedTrackerId?: string | null;
  onClearFocus?: () => void;
  onSelectTracker?: (trackerUid: string) => void;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const SimulationMap: React.FC<SimulationMapProps> = ({
  trackers,
  globalSpeedMultiplier = 1,
  focusedTrackerId,
  onClearFocus,
  onSelectTracker
}) => {
  const mapRef = useRef<L.Map | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onClearFocusRef = useRef(onClearFocus);
  const onSelectTrackerRef = useRef(onSelectTracker);
  const prevFocusedIdRef = useRef<string | null | undefined>(null);
  const lastFollowedPointRef = useRef<string | null>(null);

  const routeLayersRef = useRef<Map<string, L.Polyline>>(new Map());
  const markerLayersRef = useRef<Map<string, L.Marker>>(new Map());

  useEffect(() => {
    onClearFocusRef.current = onClearFocus;
  }, [onClearFocus]);

  useEffect(() => {
    onSelectTrackerRef.current = onSelectTracker;
  }, [onSelectTracker]);

  // Initialize Map with Free OpenStreetMap Tiles & ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      zoomControl: true,
      attributionControl: true
    }).setView([54.610, 18.030], 13); // Centered on Zielnowo by default

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      subdomains: 'abc'
    }).addTo(map);

    map.on('click', () => {
      onClearFocusRef.current?.();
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
      routeLayersRef.current.clear();
      markerLayersRef.current.clear();
    };
  }, []);

  // Attach camera & continuously follow focused tracker while active
  useEffect(() => {
    if (!mapRef.current || !focusedTrackerId) {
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
  }, [focusedTrackerId, trackers]);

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

      if (tracker.route && tracker.route.length > 0) {
        const latLngs = tracker.route.map(p => [p.lat, p.lon] as [number, number]);

        let polyline = routeLayersRef.current.get(trackerKey);
        if (polyline) {
          polyline.setLatLngs(latLngs);
          polyline.setStyle({
            color: tracker.color,
            opacity: isFocused ? 0.95 : 0.7,
            weight: isFocused ? 4.5 : 3
          });
        } else {
          polyline = L.polyline(latLngs, {
            color: tracker.color,
            weight: isFocused ? 4.5 : 3,
            opacity: isFocused ? 0.95 : 0.75
          }).addTo(map);
          polyline.on('click', (e) => {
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
          <div style="background-color: ${escapeHtml(tracker.color)};" class="w-5 h-5 rounded-full border-2 border-white shadow-[0_2px_8px_rgba(0,0,0,0.28)] flex items-center justify-center transition-transform ${isFocused ? 'ring-4 ring-[#0070f3]/35 scale-125' : ''}">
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
  }, [trackers, focusedTrackerId, globalSpeedMultiplier]);

  return <div ref={containerRef} className="h-full w-full min-h-[300px] bg-[#f5f5f5] z-0 absolute inset-0" />;
};

export default SimulationMap;