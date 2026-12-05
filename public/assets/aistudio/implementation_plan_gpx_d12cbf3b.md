# Implementation Plan - Hyper GPX SIM: Multi-Tracker Group Simulation & Map Fix

## User Requirements
1. **Fix Map Display**: Ensure Leaflet map correctly initializes, invalidates size on resize/mount, and renders all tracker markers and routes cleanly without display bugs.
2. **Group Tracker Simulation**: Add support for simulating a group of trackers (up to 10 trackers / large fleet).
3. **Individual GPX per Tracker**: Allow configuring and selecting individual GPX files or presets for each tracker in the group.
4. **OsmAnd Protocol**: Maintain and use the OsmAnd protocol (`/?id=...&lat=...&lon=...`) for sending location updates for all active trackers to the Traccar server.

---

## Proposed Changes

### 1. Types & Constants (`types.ts`, `constants.ts`)
- Define `TrackerConfig` and `TrackerStatus` interfaces:
  - `id`: string (Device ID for Traccar)
  - `name`: string
  - `route`: Waypoint[]
  - `currentIndex`: number
  - `isRunning`: boolean
  - `speedMultiplier`: number
  - `color`: string (for map marker/polyline)
  - `gpxFileName`?: string
- Update global state in `App.tsx` to manage a list of group trackers (defaulting to 3-10 configurable trackers).

### 2. Map Component (`components/SimulationMap.tsx`)
- Enhance `SimulationMap` to accept and render multiple trackers (`trackers: TrackerStatus[]` or list of routes & current positions).
- Render individual polylines and colored markers for each tracker with tooltips/labels showing device ID and speed.
- Add `map.invalidateSize()` on mount and resize events to fix map display rendering issues.

### 3. Traccar Service & Simulation Logic (`services/traccarService.ts`, `App.tsx`)
- Maintain existing `sendLocationUpdate` using OsmAnd protocol (`/?id=...`).
- Implement group simulation loop where all running trackers advance along their respective routes at their configured intervals/speeds and transmit their position updates independently.
- Add UI controls for managing the tracker group:
  - Add/remove/configure individual trackers in the group.
  - Upload or select individual GPX files / presets for each tracker.
  - Master "Start All" / "Stop All" and individual tracker Play/Pause controls.

### 4. Verification
- Compile and lint applet (`compile_applet`, `lint_applet`).
