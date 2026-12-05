import { SimulationConfig, Waypoint, PresetRoute } from "./types";

export const DEFAULT_CONFIG: SimulationConfig = {
  serverUrl: 'http://demo.traccar.org:5055',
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

const originalZielnowoGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="https://gpx.studio" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
    <metadata>
        <name>Zielnowo Oryginał</name>
    </metadata>
    <trk>
        <name>Zielnowo Oryginał</name>
        <trkseg>
            <trkpt lat="54.607866" lon="18.032646"><ele>74.87</ele></trkpt>
            <trkpt lat="54.607919" lon="18.032518"><ele>74.85</ele></trkpt>
            <trkpt lat="54.60788" lon="18.032045"><ele>76.9</ele></trkpt>
            <trkpt lat="54.607938" lon="18.030911"><ele>83</ele></trkpt>
            <trkpt lat="54.608023" lon="18.030424"><ele>85.1</ele></trkpt>
            <trkpt lat="54.607992" lon="18.029977"><ele>86.5</ele></trkpt>
            <trkpt lat="54.60778" lon="18.029663"><ele>84.55</ele></trkpt>
            <trkpt lat="54.607579" lon="18.02907"><ele>78.25</ele></trkpt>
            <trkpt lat="54.607633" lon="18.028636"><ele>77.8</ele></trkpt>
            <trkpt lat="54.607869" lon="18.028223"><ele>77.8</ele></trkpt>
            <trkpt lat="54.607955" lon="18.027904"><ele>77.3</ele></trkpt>
            <trkpt lat="54.60804" lon="18.027585"><ele>79</ele></trkpt>
            <trkpt lat="54.608449" lon="18.027318"><ele>75.33</ele></trkpt>
            <trkpt lat="54.608772" lon="18.026411"><ele>74.64</ele></trkpt>
            <trkpt lat="54.609076" lon="18.025447"><ele>72.14</ele></trkpt>
            <trkpt lat="54.609236" lon="18.025078"><ele>74.8</ele></trkpt>
            <trkpt lat="54.609294" lon="18.024697"><ele>78.25</ele></trkpt>
            <trkpt lat="54.60942" lon="18.024282"><ele>79.35</ele></trkpt>
            <trkpt lat="54.609546" lon="18.023867"><ele>82.87</ele></trkpt>
            <trkpt lat="54.609576" lon="18.023646"><ele>85.96</ele></trkpt>
            <trkpt lat="54.609683" lon="18.022868"><ele>96.85</ele></trkpt>
            <trkpt lat="54.609785" lon="18.022005"><ele>103.76</ele></trkpt>
            <trkpt lat="54.610504" lon="18.024618"><ele>86.9</ele></trkpt>
            <trkpt lat="54.610836" lon="18.024867"><ele>78.7</ele></trkpt>
            <trkpt lat="54.611023" lon="18.024937"><ele>73.5</ele></trkpt>
            <trkpt lat="54.611357" lon="18.024956"><ele>75.6</ele></trkpt>
            <trkpt lat="54.611569" lon="18.02511"><ele>79.35</ele></trkpt>
            <trkpt lat="54.61183" lon="18.025235"><ele>79.05</ele></trkpt>
            <trkpt lat="54.612476" lon="18.025359"><ele>86.2</ele></trkpt>
            <trkpt lat="54.612722" lon="18.025142"><ele>89.02</ele></trkpt>
            <trkpt lat="54.612989" lon="18.025532"><ele>90.75</ele></trkpt>
            <trkpt lat="54.613071" lon="18.026054"><ele>88.95</ele></trkpt>
            <trkpt lat="54.613092" lon="18.026454"><ele>85.4</ele></trkpt>
            <trkpt lat="54.613133" lon="18.027254"><ele>84.2</ele></trkpt>
            <trkpt lat="54.613309" lon="18.027537"><ele>84.07</ele></trkpt>
            <trkpt lat="54.61053" lon="18.031552"><ele>65.99</ele></trkpt>
            <trkpt lat="54.610759" lon="18.032478"><ele>63.8</ele></trkpt>
            <trkpt lat="54.611317" lon="18.03441"><ele>64</ele></trkpt>
            <trkpt lat="54.611517" lon="18.035425"><ele>62.81</ele></trkpt>
            <trkpt lat="54.608572" lon="18.037844"><ele>64.55</ele></trkpt>
            <trkpt lat="54.60962" lon="18.038893"><ele>60.25</ele></trkpt>
            <trkpt lat="54.6107" lon="18.039035"><ele>57.2</ele></trkpt>
            <trkpt lat="54.607866" lon="18.032646"><ele>74.87</ele></trkpt>
        </trkseg>
    </trk>
</gpx>`;

// Deterministic PRNG for reproducible pedestrian route variations
const createRng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// Displaces each waypoint by 10m to 100m from the original point while keeping a natural pedestrian path
const generateVariantGpx = (seed: number, nameSuffix: string) => {
  const rng = createRng(seed * 10007 + 42);
  let currentAngle = rng() * 2 * Math.PI;
  let currentDist = 20 + rng() * 70; // Start within [20, 90]m

  return originalZielnowoGpx
    .replace(/Zielnowo Oryginał/g, `Polska/Zielnowo (${nameSuffix})`)
    .replace(/lat="([0-9.]+)" lon="([0-9.]+)"/g, (_match, latStr, lonStr) => {
      const lat = parseFloat(latStr);
      const lon = parseFloat(lonStr);

      // Smoothly evolve bearing & distance so consecutive steps stay natural and strictly within 10-100m
      currentAngle += (rng() - 0.5) * 1.5;
      currentDist = Math.min(100, Math.max(10, currentDist + (rng() - 0.5) * 45));

      const dNorthMeters = currentDist * Math.sin(currentAngle);
      const dEastMeters = currentDist * Math.cos(currentAngle);

      const metersPerDegLat = 111320;
      const metersPerDegLon = 111320 * Math.cos((lat * Math.PI) / 180);

      const newLat = lat + dNorthMeters / metersPerDegLat;
      const newLon = lon + dEastMeters / metersPerDegLon;

      return `lat="${newLat.toFixed(6)}" lon="${newLon.toFixed(6)}"`;
    });
};

const generateEllipseGpxString = (centerLat: number, centerLon: number, radiusKmLat: number, radiusKmLon: number, name: string, pointsCount = 180) => {
  let pts = '';
  const dLat = radiusKmLat / 111.0;
  const dLon = radiusKmLon / (111.0 * Math.cos(centerLat * Math.PI / 180));
  for (let i = 0; i <= pointsCount; i++) {
    const angle = (i / pointsCount) * 2 * Math.PI;
    const lat = (centerLat + dLat * Math.sin(angle)).toFixed(6);
    const lon = (centerLon + dLon * Math.cos(angle)).toFixed(6);
    pts += `            <trkpt lat="${lat}" lon="${lon}"><ele>72.5</ele></trkpt>\n`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="https://gpx.studio" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
    <metadata><name>${name}</name></metadata>
    <trk><name>${name}</name><trkseg>
${pts}    </trkseg></trk>
</gpx>`;
};

export const PRESET_ROUTES: PresetRoute[] = [
  {
    id: 'zielnowo_orig',
    name: { pl: "Polska/Zielnowo (Oryginał)", en: "Poland/Zielnowo (Original)" },
    gpx: originalZielnowoGpx
  },
  {
    id: 'zielnowo_walk_1',
    name: { pl: "Polska/Zielnowo (Spacer 1)", en: "Poland/Zielnowo (Walk 1)" },
    gpx: generateVariantGpx(1, 'Spacer 1')
  },
  {
    id: 'zielnowo_walk_2',
    name: { pl: "Polska/Zielnowo (Spacer 2)", en: "Poland/Zielnowo (Walk 2)" },
    gpx: generateVariantGpx(2, 'Spacer 2')
  },
  {
    id: 'zielnowo_walk_3',
    name: { pl: "Polska/Zielnowo (Spacer 3)", en: "Poland/Zielnowo (Walk 3)" },
    gpx: generateVariantGpx(3, 'Spacer 3')
  },
  {
    id: 'zielnowo_walk_4',
    name: { pl: "Polska/Zielnowo (Spacer 4)", en: "Poland/Zielnowo (Walk 4)" },
    gpx: generateVariantGpx(4, 'Spacer 4')
  },
  {
    id: 'zielnowo_walk_5',
    name: { pl: "Polska/Zielnowo (Spacer 5)", en: "Poland/Zielnowo (Walk 5)" },
    gpx: generateVariantGpx(5, 'Spacer 5')
  },
  {
    id: 'zielnowo_ellipse_classic',
    name: { pl: "Polska/Zielnowo/elipsa (Klasyczna 100x)", en: "Poland/Zielnowo/ellipse (Classic 100x)" },
    gpx: generateEllipseGpxString(54.610, 18.030, 0.009 * 100, 0.015 * 100, "Polska/Zielnowo/elipsa (Klasyczna 100x)", 180)
  },
  {
    id: 'zielnowo_ellipse_wide',
    name: { pl: "Polska/Zielnowo/elipsa (Szeroka 200x)", en: "Poland/Zielnowo/ellipse (Wide 200x)" },
    gpx: generateEllipseGpxString(54.610, 18.030, 0.006 * 200, 0.022 * 200, "Polska/Zielnowo/elipsa (Szeroka 200x)", 240)
  },
  {
    id: 'zielnowo_ellipse_long',
    name: { pl: "Polska/Zielnowo/elipsa (Wydłużona 300x)", en: "Poland/Zielnowo/ellipse (Elongated 300x)" },
    gpx: generateEllipseGpxString(54.610, 18.030, 0.015 * 300, 0.009 * 300, "Polska/Zielnowo/elipsa (Wydłużona 300x)", 300)
  },
  {
    id: 'horizont_trojica',
    name: { pl: "Horizont, Trojica (Góry)", en: "Horizont, Trojica (Mountain)" },
    gpx: `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" creator="Kurviger.de" version="1.1">
<metadata><name>Horizont, Trojica</name></metadata>
<trk><name>Horizont, Trojica</name><trkseg>
<trkpt lat="42.411703" lon="18.779355"><ele>451.66</ele></trkpt>
<trkpt lat="42.411977" lon="18.779398"><ele>451.05</ele></trkpt>
</trkseg></trk>
</gpx>`
  }
];