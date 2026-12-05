import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Settings, Play, Pause, Square, Upload, Download, FileJson, MapPin, Activity, Wand2, Info, Repeat, Radio, ShieldAlert, Sparkles, Languages, Map, Github, List, Share2, X, Copy, Link as LinkIcon, Terminal, CheckCircle2, Navigation, Zap, HelpCircle, ChevronDown, ChevronUp, ChevronRight, LayoutTemplate, PartyPopper, GraduationCap, Users, Plus, Trash2, Pencil, Route as RouteIcon } from 'lucide-react';
import { Waypoint, SimulationConfig, SimulationStatus, LogEntry, TrackerInstance, ExportedSettings, DrawingTool, DrawingSegment, SavedRoute } from './types';
import { DEFAULT_CONFIG, DIAGNOSTIC_POINTS, PRESET_ROUTES } from './constants';
import { sendLocationUpdate, calculateBearing } from './services/traccarService';
import {
  calculateRouteDistanceKm,
  densityLevelToSpacingMeters,
  dimensionsMetersToEllipseRadii,
  getEllipseDimensionsMeters,
  inferShapeType,
  parseGpx,
  segmentsToWaypoints,
  serializeGpx
} from './services/gpxService';
import { generateRoute } from './services/geminiService';
import { translations, Language } from './translations';
import SimulationMap from './components/SimulationMap';
import DrawingToolbar from './components/DrawingToolbar';
import RoutesCollectionTab from './components/RoutesCollectionTab';

// Types for Tutorial
type TourStep = {
  targetId: string | null;
  requiredTab?: 'fleet' | 'routes' | 'config' | 'logs';
  translationKeyTitle: keyof typeof translations['pl'];
  translationKeyDesc: keyof typeof translations['pl'];
  position: 'right' | 'left' | 'top' | 'bottom' | 'center';
};

const TOUR_STEPS: TourStep[] = [
  { targetId: 'tour-fleet-tab', requiredTab: 'fleet', translationKeyTitle: 'tourStepFleetTabTitle', translationKeyDesc: 'tourStepFleetTabDesc', position: 'bottom' },
  { targetId: 'tour-fleet-prefix', requiredTab: 'fleet', translationKeyTitle: 'tourStepPrefixTitle', translationKeyDesc: 'tourStepPrefixDesc', position: 'bottom' },
  { targetId: 'tour-first-tracker', requiredTab: 'fleet', translationKeyTitle: 'tourStepCardTitle', translationKeyDesc: 'tourStepCardDesc', position: 'bottom' },
  { targetId: 'tour-server-config', requiredTab: 'config', translationKeyTitle: 'tourStep1Title', translationKeyDesc: 'tourStep1Desc', position: 'bottom' },
  { targetId: 'tour-share-btn', requiredTab: 'config', translationKeyTitle: 'tourStepShareTitle', translationKeyDesc: 'tourStepShareDesc', position: 'bottom' },
  { targetId: 'tour-controls', translationKeyTitle: 'tourStep3Title', translationKeyDesc: 'tourStep3Desc', position: 'top' },
  { targetId: 'tour-map-area', translationKeyTitle: 'tourStep4Title', translationKeyDesc: 'tourStep4Desc', position: 'left' },
  { targetId: 'tour-zoom-controls', translationKeyTitle: 'tourStepZoomTitle', translationKeyDesc: 'tourStepZoomDesc', position: 'right' },
  { targetId: 'tour-status-panel', translationKeyTitle: 'tourStepStatusTitle', translationKeyDesc: 'tourStepStatusDesc', position: 'left' },
  { targetId: null, translationKeyTitle: 'tourStepFinalTitle', translationKeyDesc: 'tourStepFinalDesc', position: 'center' }
];

const Tooltip: React.FC<{ text: string }> = ({ text }) => (
  <div className="group relative flex items-center ml-1.5">
    <Info className="w-3.5 h-3.5 text-[#888888] hover:text-[#171717] cursor-help transition-colors" />
    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block w-52 px-2.5 py-2 bg-[#171717] text-[11px] leading-snug text-white rounded-md shadow-[0_8px_24px_rgba(0,0,0,0.18)] z-50 pointer-events-none font-sans">
      {text}
      <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-[#171717]" />
    </div>
  </div>
);

const createTrackerUid = (): string =>
  `trk_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

const TRACKER_COLORS = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ef4444', // red
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#84cc16', // lime
  '#f97316', // orange
  '#6366f1'  // indigo
];

// Helper to generate 1km ellipse around center
const generateEllipseRoute = (centerLat: number, centerLon: number, radiusKmLat: number, radiusKmLon: number, pointsCount = 40): Waypoint[] => {
  const waypoints: Waypoint[] = [];
  const dLat = radiusKmLat / 111.0;
  const dLon = radiusKmLon / (111.0 * Math.cos(centerLat * Math.PI / 180));

  for (let i = 0; i <= pointsCount; i++) {
    const angle = (i / pointsCount) * 2 * Math.PI;
    const lat = centerLat + dLat * Math.sin(angle);
    const lon = centerLon + (dLon * 1.3) * Math.cos(angle);
    waypoints.push({ lat, lon, ele: 75 });
  }
  return waypoints;
};

const App: React.FC = () => {
  // State: Language
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('traccar_sim_lang');
    return (saved === 'en' || saved === 'pl') ? saved : 'pl';
  });

  const t = (key: keyof typeof translations['pl']) => translations[lang][key];

  // State: Configuration
  const [config, setConfig] = useState<SimulationConfig>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlServer = params.get('server');
    const urlId = params.get('id');
    const saved = localStorage.getItem('traccar_sim_config');
    const savedConfig = saved ? JSON.parse(saved) : {};
    const initialConfig = { ...DEFAULT_CONFIG, ...savedConfig };
    if (urlServer) initialConfig.serverUrl = urlServer;
    if (urlId) initialConfig.deviceId = urlId;
    return initialConfig;
  });

  // State: Global Prefix & Suffix for Tracker IDs
  const [globalPrefix, setGlobalPrefix] = useState<string>(() => {
    return localStorage.getItem('traccar_sim_global_prefix') || '';
  });
  const [globalSuffix, setGlobalSuffix] = useState<string>(() => {
    return localStorage.getItem('traccar_sim_global_suffix') || '';
  });

  // State: Fleet of Trackers (up to 10)
  const [trackers, setTrackers] = useState<TrackerInstance[]>(() => {
    const getPresetRoute = (id: string) => {
      const p = PRESET_ROUTES.find(r => r.id === id) || PRESET_ROUTES[0];
      return p ? parseGpx(p.gpx) : [];
    };

    try {
      const savedTrackers = localStorage.getItem('traccar_sim_trackers');
      if (savedTrackers) {
        const parsed = JSON.parse(savedTrackers);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.slice(0, 10).map((item: any, idx: number) => {
            const restoredRoute = Array.isArray(item.route) && item.route.length > 0
              ? item.route
              : (item.presetId ? getPresetRoute(item.presetId) : getPresetRoute('zielnowo_orig'));
            return {
              uid: typeof item.uid === 'string' && item.uid ? item.uid : createTrackerUid(),
              id: typeof item.id === 'string' && item.id.trim() ? item.id : `device_0${idx + 1}`,
              name: typeof item.name === 'string' ? item.name : `Tracker ${idx + 1}`,
              route: restoredRoute,
              presetId: item.presetId,
              savedRouteId: item.savedRouteId,
              gpxFileName: item.gpxFileName,
              currentIndex: 0,
              isRunning: false,
              isWaitingToLoop: false,
              lastSentTime: null,
              color: item.color || TRACKER_COLORS[idx % TRACKER_COLORS.length],
              speedMultiplier: typeof item.speedMultiplier === 'number' && item.speedMultiplier > 0 ? item.speedMultiplier : 1,
              battery: typeof item.battery === 'number' ? item.battery : 100,
              isCollapsed: Boolean(item.isCollapsed)
            };
          });
        }
      }
    } catch (e) {
      console.warn('Failed to restore trackers from localStorage:', e);
    }

    // Center of Zielnowo area from GPX
    const centerLat = 54.610;
    const centerLon = 18.030;
    const ellipseRoute = generateEllipseRoute(centerLat, centerLon, 1.0, 1.0, 180);

    return [
      {
        uid: createTrackerUid(),
        id: 'device_01',
        name: 'Tracker Alpha',
        route: getPresetRoute('zielnowo_orig'),
        presetId: 'zielnowo_orig',
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: TRACKER_COLORS[0],
        speedMultiplier: 1,
        battery: 100
      },
      {
        uid: createTrackerUid(),
        id: 'device_02',
        name: 'Tracker Beta',
        route: getPresetRoute('zielnowo_walk_1'),
        presetId: 'zielnowo_walk_1',
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: TRACKER_COLORS[1],
        speedMultiplier: 1,
        battery: 95
      },
      {
        uid: createTrackerUid(),
        id: 'device_03',
        name: 'Tracker Gamma',
        route: getPresetRoute('zielnowo_walk_2'),
        presetId: 'zielnowo_walk_2',
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: TRACKER_COLORS[2],
        speedMultiplier: 1.5,
        battery: 90
      },
      {
        uid: createTrackerUid(),
        id: 'device_ellipse',
        name: 'Tracker Elipsa (1km)',
        route: ellipseRoute,
        presetId: 'zielnowo_ellipse_classic',
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: '#ec4899',
        speedMultiplier: 0.7,
        battery: 98
      }
    ];
  });

  // State: Saved Drawn Routes Collection
  const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>(() => {
    try {
      const raw = localStorage.getItem('traccar_sim_saved_routes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (r: any) => r && typeof r.id === 'string' && typeof r.name === 'string' && Array.isArray(r.route)
          );
        }
      }
    } catch (e) {
      console.warn('Failed to restore saved routes from localStorage:', e);
    }
    return [];
  });

  // State: UI & Logs
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [activeTab, setActiveTab] = useState<'fleet' | 'routes' | 'config' | 'logs'>(() => {
    const saved = localStorage.getItem('traccar_sim_active_tab');
    return (saved === 'config' || saved === 'fleet' || saved === 'routes' || saved === 'logs') ? saved : 'fleet';
  });
  const [selectedTrackerUid, setSelectedTrackerUid] = useState<string | null>(null);

  // State: GPX Drawing Editor
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [drawingTargetUid, setDrawingTargetUid] = useState<string | null>(null);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>('freehand');
  const [drawingSegments, setDrawingSegments] = useState<DrawingSegment[]>([]);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [densityLevel, setDensityLevel] = useState<number>(60);
  const [showSaveRouteModal, setShowSaveRouteModal] = useState(false);
  const [saveRouteNameInput, setSaveRouteNameInput] = useState('');
  
  // Share Modal State
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareUrl, setShareUrl] = useState('');

  // Welcome Modal State - Temporarily disabled
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [dontShowWelcomeAgain, setDontShowWelcomeAgain] = useState(false);

  // Diagnostic Mode State
  const [testModeActive, setTestModeActive] = useState(false);
  
  // Tour State
  const [tourStep, setTourStep] = useState<number>(-1);
  const [tourRect, setTourRect] = useState<DOMRect | null>(null);

  const simulationTimersRef = useRef<{ [key: string]: ReturnType<typeof setTimeout> }>({});
  const testTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persistence Effects
  useEffect(() => {
    localStorage.setItem('traccar_sim_config', JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    localStorage.setItem('traccar_sim_lang', lang);
  }, [lang]);

  useEffect(() => {
    localStorage.setItem('traccar_sim_global_prefix', globalPrefix);
  }, [globalPrefix]);

  useEffect(() => {
    localStorage.setItem('traccar_sim_global_suffix', globalSuffix);
  }, [globalSuffix]);

  useEffect(() => {
    localStorage.setItem('traccar_sim_active_tab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('traccar_sim_saved_routes', JSON.stringify(savedRoutes));
    } catch (e) {
      console.warn('Failed to persist saved routes to localStorage:', e);
    }
  }, [savedRoutes]);

  useEffect(() => {
    const serializable = trackers.map(tr => ({
      id: tr.id,
      name: tr.name,
      color: tr.color,
      speedMultiplier: tr.speedMultiplier,
      battery: tr.battery,
      presetId: tr.presetId,
      savedRouteId: tr.savedRouteId,
      gpxFileName: tr.gpxFileName,
      route: tr.route,
      isCollapsed: Boolean(tr.isCollapsed)
    }));
    try {
      localStorage.setItem('traccar_sim_trackers', JSON.stringify(serializable));
    } catch (e) {
      // Fallback without massive GPX point arrays if localStorage quota is exceeded
      try {
        const lightweight = serializable.map(({ route: _route, ...meta }) => meta);
        localStorage.setItem('traccar_sim_trackers', JSON.stringify(lightweight));
      } catch (_err) {}
    }
  }, [trackers]);

  // Spotlight Tour positioning
  const updateSpotlight = useCallback(() => {
    if (tourStep >= 0 && tourStep < TOUR_STEPS.length) {
      const step = TOUR_STEPS[tourStep];
      if (step.targetId) {
        const element = document.getElementById(step.targetId);
        if (element) {
          if (step.targetId !== 'tour-map-area') {
            element.scrollIntoView({ block: 'nearest', behavior: 'auto' });
          }
          const rect = element.getBoundingClientRect();
          if (step.targetId === 'tour-map-area') {
            const focusWidth = Math.min(rect.width * 0.8, 400);
            const focusHeight = Math.min(rect.height * 0.6, 300);
            const top = rect.top + (rect.height - focusHeight) / 2;
            const left = rect.left + (rect.width - focusWidth) / 2;
            setTourRect({
              top, left, width: focusWidth, height: focusHeight,
              bottom: top + focusHeight, right: left + focusWidth,
              x: left, y: top, toJSON: () => {}
            } as DOMRect);
          } else {
            setTourRect(rect);
          }
          return;
        }
      }
    }
    setTourRect(null);
  }, [tourStep]);

  useEffect(() => {
    if (tourStep >= 0 && tourStep < TOUR_STEPS.length) {
      const step = TOUR_STEPS[tourStep];
      if (step.requiredTab && activeTab !== step.requiredTab) {
        setTourRect(null);
        setActiveTab(step.requiredTab);
        return;
      }
      const rafId = requestAnimationFrame(() => {
        updateSpotlight();
      });
      window.addEventListener('resize', updateSpotlight);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', updateSpotlight);
      };
    } else {
      setTourRect(null);
    }
  }, [tourStep, activeTab, updateSpotlight]);

  const addLog = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
    setLogs(prev => [{
      id: Math.random().toString(36).substr(2, 9),
      timestamp: new Date(),
      message,
      type
    }, ...prev].slice(0, 100)); 
  }, []);

  // Diagnostic Test Logic
  useEffect(() => {
    if (!testModeActive) {
      if (testTimerRef.current) clearTimeout(testTimerRef.current);
      return;
    }

    let diagIndex = 0;
    const runDiagnosticStep = async () => {
      const point = DIAGNOSTIC_POINTS[diagIndex];
      addLog(`[TEST] Sending: ${point.time}...`, 'info');
      
      try {
        const success = await sendLocationUpdate(
          config.serverUrl,
          config.deviceId,
          point,
          100, 0, 100
        );

        if (success) {
          addLog(`[TEST] Sent ${point.time} successfully.`, 'success');
        }
      } catch (err: any) {
        addLog(`[TEST Error] ${err?.message || 'Network error'}. Note: HTTP servers may be blocked by browser HTTPS security.`, 'error');
      }

      diagIndex = (diagIndex + 1) % DIAGNOSTIC_POINTS.length;
      testTimerRef.current = setTimeout(runDiagnosticStep, 2000);
    };

    runDiagnosticStep();
    return () => {
      if (testTimerRef.current) clearTimeout(testTimerRef.current);
    };
  }, [testModeActive, config.serverUrl, config.deviceId, addLog]);

  const handleToggleTestMode = () => {
    setTestModeActive(prev => !prev);
    addLog(testModeActive ? "Diagnostic Mode stopped." : "Starting Diagnostic Burst Mode...", 'info');
  };

  const handleShareConfig = () => {
    const baseUrl = window.location.origin + window.location.pathname;
    const params = new URLSearchParams();
    if (config.serverUrl) params.set('server', config.serverUrl);
    if (config.deviceId) params.set('id', config.deviceId);
    setShareUrl(`${baseUrl}?${params.toString()}`);
    setShowShareModal(true);
  };

  const copyShareLink = () => {
     navigator.clipboard.writeText(shareUrl).then(() => {
        addLog(t('msgLinkCopied'), 'success');
     }).catch(() => {
        addLog("Failed to copy link.", 'error');
     });
  };

  const handleCloseWelcome = () => {
    if (dontShowWelcomeAgain) {
        localStorage.setItem('hyper_welcome_seen', 'true');
    }
    setShowWelcomeModal(false);
  };

  const startTour = () => {
      setShowWelcomeModal(false);
      setTourRect(null);
      setActiveTab('fleet');
      setTourStep(0);
  };

  const nextTourStep = () => {
      if (tourStep < TOUR_STEPS.length - 1) {
          const nextIdx = tourStep + 1;
          const nextStep = TOUR_STEPS[nextIdx];
          setTourRect(null);
          if (nextStep.requiredTab && activeTab !== nextStep.requiredTab) {
            setActiveTab(nextStep.requiredTab);
          }
          setTourStep(nextIdx);
      } else {
          setTourStep(-1);
          setTourRect(null);
      }
  };

  const skipTour = () => {
      setTourStep(-1);
      setTourRect(null);
  };

  const buildTrackerId = (index: number, prefix: string, suffix: string) => {
    const numStr = index + 1 < 10 ? `0${index + 1}` : `${index + 1}`;
    const base = prefix ? `${prefix}${numStr}` : `device_${numStr}`;
    return `${base}${suffix}`;
  };

  // Global Prefix & Suffix Synchronization Handlers
  const handleGlobalPrefixChange = (prefix: string) => {
    setGlobalPrefix(prefix);
    setTrackers(prev => prev.map((tr, idx) => ({
      ...tr,
      id: buildTrackerId(idx, prefix, globalSuffix)
    })));
  };

  const handleGlobalSuffixChange = (suffix: string) => {
    setGlobalSuffix(suffix);
    setTrackers(prev => prev.map((tr, idx) => ({
      ...tr,
      id: buildTrackerId(idx, globalPrefix, suffix)
    })));
  };

  // Export & Import Settings Handlers
  const handleExportSettings = () => {
    const payload: ExportedSettings = {
      version: 2,
      exportedAt: new Date().toISOString(),
      config,
      globalPrefix,
      globalSuffix,
      trackers: trackers.map(tr => ({
        id: tr.id,
        name: tr.name,
        color: tr.color,
        speedMultiplier: tr.speedMultiplier,
        battery: tr.battery,
        presetId: tr.presetId,
        savedRouteId: tr.savedRouteId,
        gpxFileName: tr.gpxFileName,
        route: tr.route,
        isCollapsed: Boolean(tr.isCollapsed)
      })),
      savedRoutes
    };

    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `hyper-gpx-sim-settings-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    addLog(`Wyeksportowano ustawienia (${trackers.length} trackerów, ${savedRoutes.length} tras, serwer).`, 'success');
  };

  const handleImportSettings = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const inputEl = event.target;
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const parsed = JSON.parse(content) as Partial<ExportedSettings>;

        if (!parsed || (typeof parsed !== 'object') || (!parsed.config && !Array.isArray(parsed.trackers) && !Array.isArray(parsed.savedRoutes))) {
          addLog('Nieprawidłowy format pliku ustawień (.json).', 'error');
          return;
        }

        // Stop any active timers cleanly before applying imported state
        (Object.values(simulationTimersRef.current) as ReturnType<typeof setTimeout>[]).forEach(timer => clearTimeout(timer));
        simulationTimersRef.current = {};

        if (parsed.config && typeof parsed.config === 'object') {
          setConfig(prev => ({
            ...DEFAULT_CONFIG,
            ...prev,
            ...parsed.config
          }));
        }

        if (typeof parsed.globalPrefix === 'string') {
          setGlobalPrefix(parsed.globalPrefix);
        }
        if (typeof parsed.globalSuffix === 'string') {
          setGlobalSuffix(parsed.globalSuffix);
        }

        if (Array.isArray(parsed.savedRoutes)) {
          setSavedRoutes(
            parsed.savedRoutes.filter(
              (r: any) => r && typeof r.id === 'string' && typeof r.name === 'string' && Array.isArray(r.route)
            )
          );
        }

        if (Array.isArray(parsed.trackers) && parsed.trackers.length > 0) {
          const restored: TrackerInstance[] = parsed.trackers.slice(0, 10).map((item, idx) => {
            let route: Waypoint[] = Array.isArray(item.route) ? item.route : [];
            if (route.length === 0 && item.presetId) {
              const preset = PRESET_ROUTES.find(p => p.id === item.presetId);
              if (preset) {
                route = parseGpx(preset.gpx);
              }
            }
            if (route.length === 0 && PRESET_ROUTES[0]) {
              route = parseGpx(PRESET_ROUTES[0].gpx);
            }

            return {
              uid: createTrackerUid(),
              id: typeof item.id === 'string' && item.id.trim() ? item.id : buildTrackerId(idx, parsed.globalPrefix || '', parsed.globalSuffix || ''),
              name: typeof item.name === 'string' ? item.name : `Tracker ${idx + 1}`,
              route,
              presetId: item.presetId,
              savedRouteId: item.savedRouteId,
              gpxFileName: item.gpxFileName,
              currentIndex: 0,
              isRunning: false,
              isWaitingToLoop: false,
              lastSentTime: null,
              color: item.color || TRACKER_COLORS[idx % TRACKER_COLORS.length],
              speedMultiplier: typeof item.speedMultiplier === 'number' && item.speedMultiplier > 0 ? item.speedMultiplier : 1,
              battery: typeof item.battery === 'number' ? item.battery : 100,
              isCollapsed: Boolean(item.isCollapsed)
            };
          });

          setTrackers(restored);
          setSelectedTrackerUid(null);
          addLog(`Wczytano ustawienia z pliku (${restored.length} trackerów, serwer, prefix/suffix).`, 'success');
        } else {
          addLog('Wczytano konfigurację serwera i prefix/suffix z pliku.', 'success');
        }
      } catch (err) {
        addLog('Błąd podczas odczytu pliku ustawień (.json).', 'error');
      } finally {
        inputEl.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Tracker Management Functions
  const addTracker = () => {
    if (trackers.length >= 10) {
      addLog("Maximum 10 trackers allowed in group.", 'error');
      return;
    }
    const idx = trackers.length;
    const newId = buildTrackerId(idx, globalPrefix, globalSuffix);
    const defaultPreset = PRESET_ROUTES[0];
    const route = defaultPreset ? parseGpx(defaultPreset.gpx) : [];
    
    setTrackers(prev => [
      ...prev,
      {
        uid: createTrackerUid(),
        id: newId,
        name: `Tracker ${idx + 1}`,
        route,
        presetId: defaultPreset?.id,
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: TRACKER_COLORS[prev.length % TRACKER_COLORS.length],
        speedMultiplier: 1,
        battery: 100
      }
    ]);
    addLog(`Added new tracker: ${newId}`, 'success');
  };

  const removeTracker = (uid: string) => {
    if (trackers.length <= 1) {
      addLog("Group must contain at least 1 tracker.", 'error');
      return;
    }
    const target = trackers.find(t => t.uid === uid);
    if (simulationTimersRef.current[uid]) {
      clearTimeout(simulationTimersRef.current[uid]);
      delete simulationTimersRef.current[uid];
    }
    setTrackers(prev => prev.filter(t => t.uid !== uid));
    if (selectedTrackerUid === uid) {
      setSelectedTrackerUid(null);
    }
    addLog(`Removed tracker ${target?.id || uid}`, 'info');
  };

  const updateTrackerField = (uid: string, field: keyof TrackerInstance, value: any) => {
    setTrackers(prev => prev.map(t => t.uid === uid ? { ...t, [field]: value } : t));
  };

  const toggleTrackerCollapsed = (uid: string) => {
    setTrackers(prev => prev.map(t => t.uid === uid ? { ...t, isCollapsed: !t.isCollapsed } : t));
  };

  const assignPresetToTracker = (uid: string, presetId: string) => {
    const preset = PRESET_ROUTES.find(p => p.id === presetId);
    if (!preset) return;
    const target = trackers.find(t => t.uid === uid);
    if (simulationTimersRef.current[uid]) {
      clearTimeout(simulationTimersRef.current[uid]);
      delete simulationTimersRef.current[uid];
    }
    try {
      const waypoints = parseGpx(preset.gpx);
      if (waypoints.length > 0) {
        setTrackers(prev => prev.map(t => t.uid === uid ? {
          ...t,
          route: waypoints,
          presetId: preset.id,
          savedRouteId: undefined,
          gpxFileName: undefined,
          currentIndex: 0,
          isRunning: false,
          isWaitingToLoop: false
        } : t));
        addLog(`Tracker ${target?.id || uid} assigned preset: ${preset.name[lang]} (${waypoints.length} pts)`, 'success');
      }
    } catch (err) {
      addLog(`Failed to parse preset for tracker ${target?.id || uid}`, 'error');
    }
  };

  const assignSavedRouteToTracker = (routeId: string, trackerUid: string) => {
    const saved = savedRoutes.find(r => r.id === routeId);
    if (!saved) return;
    const target = trackers.find(t => t.uid === trackerUid);
    if (!target) return;
    if (simulationTimersRef.current[trackerUid]) {
      clearTimeout(simulationTimersRef.current[trackerUid]);
      delete simulationTimersRef.current[trackerUid];
    }
    setTrackers(prev => prev.map(t => t.uid === trackerUid ? {
      ...t,
      route: saved.route,
      presetId: undefined,
      savedRouteId: saved.id,
      gpxFileName: undefined,
      currentIndex: 0,
      isRunning: false,
      isWaitingToLoop: false
    } : t));
    setSelectedTrackerUid(trackerUid);
    addLog(`${target.name || target.id} ← ${saved.name} (${saved.route.length} pkt)`, 'success');
  };

  const handleTrackerRouteSelect = (uid: string, value: string) => {
    if (value.startsWith('saved:')) {
      assignSavedRouteToTracker(value.slice(6), uid);
    } else {
      assignPresetToTracker(uid, value);
    }
  };

  const handleTrackerFileUpload = (uid: string, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const inputEl = event.target;
    if (!file) return;
    const target = trackers.find(t => t.uid === uid);
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      try {
        const waypoints = parseGpx(content);
        if (waypoints.length > 0) {
          if (simulationTimersRef.current[uid]) {
            clearTimeout(simulationTimersRef.current[uid]);
            delete simulationTimersRef.current[uid];
          }
          setTrackers(prev => prev.map(t => t.uid === uid ? {
            ...t,
            route: waypoints,
            presetId: undefined,
            savedRouteId: undefined,
            gpxFileName: file.name,
            currentIndex: 0,
            isRunning: false,
            isWaitingToLoop: false
          } : t));
          addLog(`Tracker ${target?.id || uid} loaded ${waypoints.length} points from ${file.name}.`, 'success');
        } else {
          addLog(`No valid waypoints in GPX for tracker ${target?.id || uid}`, 'error');
        }
      } catch (err) {
        addLog(`Failed to parse GPX for tracker ${target?.id || uid}`, 'error');
      } finally {
        inputEl.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Drawing Mode & Routes Collection Handlers
  const drawingSpacingMeters = densityLevelToSpacingMeters(densityLevel);

  const drawingPreviewWaypoints = useMemo(
    () => (isDrawingMode ? segmentsToWaypoints(drawingSegments, drawingSpacingMeters) : []),
    [isDrawingMode, drawingSegments, drawingSpacingMeters]
  );

  const drawingPreviewDistanceKm = useMemo(
    () => calculateRouteDistanceKm(drawingPreviewWaypoints),
    [drawingPreviewWaypoints]
  );

  const activeEllipseSegmentIndex = useMemo(() => {
    for (let i = drawingSegments.length - 1; i >= 0; i--) {
      if (drawingSegments[i].type === 'ellipse') {
        if (drawingTool === 'ellipse' || i === drawingSegments.length - 1) {
          return i;
        }
      }
    }
    return -1;
  }, [drawingSegments, drawingTool]);

  const activeEllipseDimensions = useMemo(() => {
    if (activeEllipseSegmentIndex < 0) return null;
    const seg = drawingSegments[activeEllipseSegmentIndex];
    if (!seg || seg.type !== 'ellipse') return null;
    const dims = getEllipseDimensionsMeters(seg.center, seg.radiusLatDeg, seg.radiusLonDeg);
    return { widthMeters: dims.widthMeters, heightMeters: dims.heightMeters };
  }, [drawingSegments, activeEllipseSegmentIndex]);

  const handleUpdateEllipseDimensions = (widthMeters: number, heightMeters: number) => {
    if (activeEllipseSegmentIndex < 0) return;
    setDrawingSegments(prev =>
      prev.map((seg, idx) => {
        if (idx !== activeEllipseSegmentIndex || seg.type !== 'ellipse') return seg;
        const { radiusLatDeg, radiusLonDeg } = dimensionsMetersToEllipseRadii(
          seg.center,
          widthMeters,
          heightMeters
        );
        return { ...seg, radiusLatDeg, radiusLonDeg };
      })
    );
  };

  const handleStartDrawing = (targetTrackerUid: string | null) => {
    setDrawingTargetUid(targetTrackerUid);
    if (targetTrackerUid) {
      setSelectedTrackerUid(targetTrackerUid);
    }
    setDrawingSegments([]);
    setSelectedSegmentId(null);
    setDrawingTool('freehand');
    setIsDrawingMode(true);
  };

  const handleCloseDrawing = () => {
    setIsDrawingMode(false);
    setDrawingSegments([]);
    setSelectedSegmentId(null);
    setShowSaveRouteModal(false);
  };

  const handleSelectDrawingTool = (nextTool: DrawingTool) => {
    if ((drawingTool === 'polyline' || drawingTool === 'freehand') && nextTool !== drawingTool) {
      setDrawingSegments(prev =>
        prev.map(seg =>
          (seg.type === 'polyline' || seg.type === 'freehand') && !seg.isFinished
            ? { ...seg, isFinished: true }
            : seg
        )
      );
    }
    setDrawingTool(nextTool);
  };

  const handleChangeSegmentDensityFactor = (segmentId: string, factor: number) => {
    const clamped = Math.max(0.25, Math.min(3, factor));
    setDrawingSegments(prev =>
      prev.map(seg => (seg.id === segmentId ? { ...seg, densityFactor: clamped } : seg))
    );
  };

  const handleUndoDrawing = () => {
    setDrawingSegments(prev => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last.type === 'polyline' && last.vertices.length > 1) {
        return prev.map((seg, i) =>
          i === prev.length - 1 && seg.type === 'polyline'
            ? { ...seg, vertices: seg.vertices.slice(0, -1), isFinished: false }
            : seg
        );
      }
      if (last.type === 'freehand' && last.mode === 'click' && last.points.length > 1) {
        return prev.map((seg, i) =>
          i === prev.length - 1 && seg.type === 'freehand'
            ? { ...seg, points: seg.points.slice(0, -1), isFinished: false }
            : seg
        );
      }
      const next = prev.slice(0, -1);
      if (selectedSegmentId === last.id) {
        setSelectedSegmentId(next.length > 0 ? next[next.length - 1].id : null);
      }
      return next;
    });
  };

  const handleClearDrawing = () => {
    setDrawingSegments([]);
    setSelectedSegmentId(null);
  };

  const handleDeleteDrawingSegment = (segmentId: string) => {
    const next = drawingSegments.filter(seg => seg.id !== segmentId);
    setDrawingSegments(next);
    if (selectedSegmentId === segmentId) {
      setSelectedSegmentId(next.length > 0 ? next[next.length - 1].id : null);
    }
  };

  const handleRequestSaveRoute = () => {
    if (drawingPreviewWaypoints.length < 2) return;
    setDrawingSegments(prev =>
      prev.map(seg =>
        (seg.type === 'polyline' || seg.type === 'freehand') && !seg.isFinished
          ? { ...seg, isFinished: true }
          : seg
      )
    );
    const targetTracker = drawingTargetUid
      ? trackers.find(t => t.uid === drawingTargetUid)
      : null;
    const defaultName = targetTracker
      ? (targetTracker.name || targetTracker.id)
      : (lang === 'pl' ? `Trasa #${savedRoutes.length + 1}` : `Route #${savedRoutes.length + 1}`);
    setSaveRouteNameInput(defaultName);
    setShowSaveRouteModal(true);
  };

  const handleConfirmSaveRoute = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (drawingPreviewWaypoints.length < 2) return;

    const trimmedName = saveRouteNameInput.trim() ||
      (lang === 'pl' ? `Trasa #${savedRoutes.length + 1}` : `Route #${savedRoutes.length + 1}`);

    const newSavedRoute: SavedRoute = {
      id: `route_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`,
      name: trimmedName,
      route: drawingPreviewWaypoints,
      shapeType: inferShapeType(drawingSegments),
      distanceKm: drawingPreviewDistanceKm,
      createdAt: new Date().toISOString()
    };

    setSavedRoutes(prev => [newSavedRoute, ...prev]);

    const targetUid = drawingTargetUid && trackers.some(t => t.uid === drawingTargetUid)
      ? drawingTargetUid
      : null;

    if (targetUid) {
      if (simulationTimersRef.current[targetUid]) {
        clearTimeout(simulationTimersRef.current[targetUid]);
        delete simulationTimersRef.current[targetUid];
      }
      const targetTracker = trackers.find(t => t.uid === targetUid);
      setTrackers(prev => prev.map(t => t.uid === targetUid ? {
        ...t,
        route: newSavedRoute.route,
        presetId: undefined,
        savedRouteId: newSavedRoute.id,
        gpxFileName: undefined,
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false
      } : t));
      addLog(`Zapisano trasę "${trimmedName}" (${newSavedRoute.route.length} pkt) → ${targetTracker?.name || targetTracker?.id}`, 'success');
    } else {
      addLog(`Zapisano trasę "${trimmedName}" (${newSavedRoute.route.length} pkt) w kolekcji.`, 'success');
    }

    setShowSaveRouteModal(false);
    setIsDrawingMode(false);
    setDrawingSegments([]);
  };

  const handleRenameSavedRoute = (routeId: string, newName: string) => {
    setSavedRoutes(prev => prev.map(r => r.id === routeId ? { ...r, name: newName } : r));
  };

  const handleDeleteSavedRoute = (routeId: string) => {
    setSavedRoutes(prev => prev.filter(r => r.id !== routeId));
    setTrackers(prev => prev.map(t => t.savedRouteId === routeId ? { ...t, savedRouteId: undefined } : t));
    addLog(`Usunięto trasę z kolekcji.`, 'info');
  };

  const handleDownloadSavedRouteGpx = (route: SavedRoute) => {
    const xml = serializeGpx(route.name, route.route);
    const blob = new Blob([xml], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeFileName = route.name.toLowerCase().replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'route';
    link.href = url;
    link.download = `${safeFileName}.gpx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const toggleTrackerRunning = (uid: string) => {
    setTrackers(prev => prev.map(t => {
      if (t.uid !== uid) return t;
      if (!t.isRunning && t.route.length === 0) {
        addLog(`Tracker ${t.id} has no route loaded!`, 'error');
        return t;
      }
      const nextRunning = !t.isRunning;
      if (!nextRunning && simulationTimersRef.current[uid]) {
        clearTimeout(simulationTimersRef.current[uid]);
        delete simulationTimersRef.current[uid];
      }
      return { ...t, isRunning: nextRunning, isWaitingToLoop: false };
    }));
  };

  const startAllTrackers = () => {
    setTrackers(prev => prev.map(t => {
      if (t.route.length === 0) return t;
      return { ...t, isRunning: true, isWaitingToLoop: false };
    }));
    addLog("Started all ready trackers in group.", 'success');
  };

  const stopAllTrackers = () => {
    (Object.values(simulationTimersRef.current) as ReturnType<typeof setTimeout>[]).forEach(timer => clearTimeout(timer));
    simulationTimersRef.current = {};
    setTrackers(prev => prev.map(t => ({
      ...t,
      isRunning: false,
      currentIndex: 0,
      isWaitingToLoop: false
    })));
    addLog("Stopped and reset all trackers in group.", 'info');
  };

  // Simulation Loop for Each Tracker (OsmAnd Protocol)
  useEffect(() => {
    const safeGlobalSpeed = Math.max(0.1, Number(config.speedMultiplier) || 1);
    const safeInterval = Math.max(200, Number(config.interval) || 2000);

    trackers.forEach(tracker => {
      const key = tracker.uid;

      if (!tracker.isRunning) {
        if (simulationTimersRef.current[key]) {
          clearTimeout(simulationTimersRef.current[key]);
          delete simulationTimersRef.current[key];
        }
        return;
      }

      if (simulationTimersRef.current[key]) return;

      if (tracker.currentIndex >= tracker.route.length) {
        if (config.isLooping && !tracker.isWaitingToLoop) {
          setTrackers(prev => prev.map(t => t.uid === key ? { ...t, isWaitingToLoop: true } : t));
          addLog(`Tracker ${tracker.id} finished route. Looping in 5s...`, 'info');
          simulationTimersRef.current[key] = setTimeout(() => {
            setTrackers(prev => prev.map(t => (t.uid === key && t.isRunning) ? { ...t, currentIndex: 0, isWaitingToLoop: false } : t));
            delete simulationTimersRef.current[key];
          }, 5000);
        } else if (!config.isLooping) {
          setTrackers(prev => prev.map(t => t.uid === key ? { ...t, isRunning: false, currentIndex: 0 } : t));
          addLog(`Tracker ${tracker.id} simulation completed.`, 'info');
        }
        return;
      }

      if (!tracker.isWaitingToLoop) {
        const trackerMult = Math.max(0.1, Number(tracker.speedMultiplier) || 1);
        const effectiveMult = safeGlobalSpeed * trackerMult;
        const speedKmh = Math.round(30 * effectiveMult);

        const executeTrackerStep = async () => {
          const point = tracker.route[tracker.currentIndex];
          if (!point) {
            delete simulationTimersRef.current[key];
            return;
          }

          let bearing = 0;
          if (tracker.currentIndex < tracker.route.length - 1) {
            const nextPoint = tracker.route[tracker.currentIndex + 1];
            bearing = calculateBearing(point.lat, point.lon, nextPoint.lat, nextPoint.lon);
          }
          
          const battery = Math.max(10, 100 - Math.floor((tracker.currentIndex / Math.max(1, tracker.route.length)) * 40));

          let success = false;
          try {
            success = await sendLocationUpdate(
              config.serverUrl,
              tracker.id,
              point,
              speedKmh,
              bearing,
              battery
            );
          } catch (err: any) {
            success = false;
            if (tracker.currentIndex === 0) {
              addLog(`[${tracker.id}] Connection Error: ${err?.message || 'Network blocked'}.`, 'error');
            }
          }

          if (success) {
            setTrackers(prev => prev.map(t => (t.uid === key && t.isRunning) ? {
              ...t,
              battery,
              lastSentTime: new Date(),
              currentIndex: t.currentIndex + 1
            } : t));
            
            if (tracker.currentIndex % 5 === 0) {
              addLog(`[${tracker.id}] Sent pt ${tracker.currentIndex + 1}/${tracker.route.length}`, 'success');
            }
          } else {
            setTrackers(prev => prev.map(t => (t.uid === key && t.isRunning) ? {
              ...t,
              currentIndex: t.currentIndex + 1
            } : t));
          }

          delete simulationTimersRef.current[key];
        };

        const delay = Math.max(200, safeInterval / effectiveMult);
        simulationTimersRef.current[key] = setTimeout(executeTrackerStep, delay);
      }
    });
  }, [trackers, config.serverUrl, config.interval, config.speedMultiplier, config.isLooping, addLog]);

  const toggleLanguage = () => {
    setLang(prev => prev === 'pl' ? 'en' : 'pl');
  };

  const anyRunning = trackers.some(t => t.isRunning);
  const totalWaypointsSum = trackers.reduce((acc, t) => acc + t.route.length, 0);
  const currentWaypointsSum = trackers.reduce((acc, t) => acc + t.currentIndex, 0);

  const runningCount = trackers.filter(t => t.isRunning).length;

  return (
    <div className="flex h-screen w-full flex-col md:flex-row bg-[#fafafa] text-[#171717] overflow-hidden font-sans relative">
      
      {/* SPOTLIGHT TOUR OVERLAY */}
      {tourStep >= 0 && TOUR_STEPS[tourStep] && (
          <div className="fixed inset-0 z-[5000] pointer-events-none">
              {TOUR_STEPS[tourStep].targetId && tourRect && (() => {
                  const tooltipWidth = 320;
                  const estimatedHeight = 195;
                  const placeAbove =
                    tourRect.bottom + estimatedHeight + 20 > window.innerHeight &&
                    tourRect.top - estimatedHeight - 16 > 16;
                  const top = placeAbove
                    ? Math.max(16, tourRect.top - estimatedHeight - 12)
                    : Math.min(Math.max(16, tourRect.bottom + 14), Math.max(16, window.innerHeight - estimatedHeight - 16));
                  const left = Math.min(
                    Math.max(16, tourRect.left + tooltipWidth > window.innerWidth ? tourRect.right - tooltipWidth : tourRect.left),
                    Math.max(16, window.innerWidth - tooltipWidth - 16)
                  );
                  return (
                    <>
                      <div 
                          className="absolute transition-all duration-200 ease-out"
                          style={{
                              top: tourRect.top, left: tourRect.left, width: tourRect.width, height: tourRect.height,
                              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
                              borderRadius: '8px'
                          }}
                      />
                      <div 
                           className="absolute border-2 border-[#0070f3] rounded-lg transition-all duration-200 ease-out"
                           style={{
                              top: tourRect.top - 4, left: tourRect.left - 4, width: tourRect.width + 8, height: tourRect.height + 8,
                           }}
                      />
                      <div 
                          className="absolute pointer-events-auto bg-white border border-[#eaeaea] p-5 rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.16)] w-80 flex flex-col gap-3 transition-all duration-200 z-[5001]"
                          style={{ top, left }}
                      >
                          <div className="flex justify-between items-start gap-2">
                             <h3 className="text-sm font-semibold text-[#171717]">{t(TOUR_STEPS[tourStep].translationKeyTitle)}</h3>
                             <span className="text-[11px] font-mono tabular-nums text-[#666666] whitespace-nowrap">
                                 {tourStep + 1} / {TOUR_STEPS.length}
                             </span>
                          </div>
                          <p className="text-xs text-[#666666] leading-relaxed">
                              {t(TOUR_STEPS[tourStep].translationKeyDesc)}
                          </p>
                          <div className="flex justify-between items-center pt-2 border-t border-[#eaeaea]">
                              <button onClick={skipTour} className="text-xs text-[#666666] hover:text-[#171717] font-medium whitespace-nowrap">
                                  {t('tourSkip')}
                              </button>
                              <button onClick={nextTourStep} className="px-3.5 py-1.5 bg-[#171717] hover:bg-[#2e2e2e] text-white font-medium text-xs rounded-md transition-colors whitespace-nowrap">
                                  {tourStep === TOUR_STEPS.length - 1 ? t('tourFinish') : t('tourNext')}
                              </button>
                          </div>
                      </div>
                    </>
                  );
              })()}
              {TOUR_STEPS[tourStep].targetId === null && (
                  <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center pointer-events-auto p-4">
                      <div className="bg-white border border-[#eaeaea] p-7 rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.16)] max-w-md w-full flex flex-col gap-4 text-center">
                          <div className="w-11 h-11 bg-[#fafafa] border border-[#eaeaea] text-[#171717] rounded-lg flex items-center justify-center mx-auto">
                              <PartyPopper className="w-5 h-5" />
                          </div>
                          <h3 className="text-lg font-semibold text-[#171717] tracking-tight">{t('tourStepFinalTitle')}</h3>
                          <p className="text-[#666666] text-xs leading-relaxed">{t('tourStepFinalDesc')}</p>
                          <button onClick={nextTourStep} className="w-full py-2.5 bg-[#171717] hover:bg-[#2e2e2e] text-white font-medium text-xs rounded-md transition-colors">
                              {t('tourFinish')}
                          </button>
                      </div>
                  </div>
              )}
          </div>
      )}

      {/* WELCOME MODAL */}
      {showWelcomeModal && (
          <div className="fixed inset-0 z-[4000] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
              <div className="bg-white border border-[#eaeaea] w-full max-w-lg rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.16)] p-6 flex flex-col gap-5">
                  <div className="flex justify-between items-start">
                      <div className="flex items-center gap-3">
                          <div className="w-10 h-10 flex items-center justify-center shrink-0">
                              <img src="/assets/aistudio/obraz_615bab60.png" alt="Horyzont GPX" className="w-full h-full object-contain" />
                          </div>
                          <div>
                              <h2 className="text-base font-semibold text-[#171717] tracking-tight">{t('welcomeTitle')}</h2>
                              <span className="text-xs font-mono text-[#666666]">{t('welcomeSubtitle')}</span>
                          </div>
                      </div>
                      <button onClick={handleCloseWelcome} className="text-[#888888] hover:text-[#171717] p-1 rounded-md hover:bg-[#fafafa] transition-colors">
                          <X className="w-4 h-4" />
                      </button>
                  </div>

                  <div className="divide-y divide-[#eaeaea] border border-[#eaeaea] rounded-lg overflow-hidden bg-white">
                      <div className="p-3.5 flex items-start gap-3">
                          <MapPin className="w-4 h-4 text-[#0070f3] mt-0.5 flex-shrink-0" />
                          <div>
                              <h4 className="text-xs font-semibold text-[#171717]">{t('welcomeFeat1')}</h4>
                              <p className="text-xs text-[#666666] mt-0.5">{t('welcomeDesc1')}</p>
                          </div>
                      </div>
                      <div className="p-3.5 flex items-start gap-3">
                          <Users className="w-4 h-4 text-[#171717] mt-0.5 flex-shrink-0" />
                          <div>
                              <h4 className="text-xs font-semibold text-[#171717]">{t('welcomeFeat2')}</h4>
                              <p className="text-xs text-[#666666] mt-0.5">{t('welcomeDesc2')}</p>
                          </div>
                      </div>
                      <div className="p-3.5 flex items-start gap-3">
                          <Radio className="w-4 h-4 text-[#059669] mt-0.5 flex-shrink-0" />
                          <div>
                              <h4 className="text-xs font-semibold text-[#171717]">{t('welcomeFeat3')}</h4>
                              <p className="text-xs text-[#666666] mt-0.5">{t('welcomeDesc3')}</p>
                          </div>
                      </div>
                  </div>

                  <div className="flex flex-col gap-3">
                      <div className="flex items-center gap-2">
                          <input 
                            type="checkbox" 
                            id="dontShow" 
                            checked={dontShowWelcomeAgain}
                            onChange={(e) => setDontShowWelcomeAgain(e.target.checked)}
                            className="rounded border-[#d4d4d8] text-[#171717] focus:ring-0"
                          />
                          <label htmlFor="dontShow" className="text-xs text-[#666666] cursor-pointer">{t('checkDontShow')}</label>
                      </div>

                      <div className="flex gap-2.5">
                          <button 
                            onClick={startTour}
                            className="flex-1 py-2.5 bg-white hover:bg-[#fafafa] text-[#171717] font-medium text-xs rounded-md flex items-center justify-center gap-2 transition-colors border border-[#eaeaea] whitespace-nowrap"
                          >
                              <GraduationCap className="w-4 h-4 text-[#666666]" />
                              {t('btnTutorial')}
                          </button>
                          <button 
                            onClick={handleCloseWelcome}
                            className="flex-[2] py-2.5 bg-[#171717] hover:bg-[#2e2e2e] text-white font-medium text-xs rounded-md transition-colors whitespace-nowrap"
                          >
                              {t('btnStartApp')}
                          </button>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* SAVE DRAWN ROUTE MODAL */}
      {showSaveRouteModal && (
        <div className="fixed inset-0 z-[4500] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmSaveRoute}
            className="bg-white border border-[#eaeaea] max-w-md w-full rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.16)] p-6 relative space-y-4"
          >
            <button
              type="button"
              onClick={() => setShowSaveRouteModal(false)}
              className="absolute top-4 right-4 text-[#888888] hover:text-[#171717] p-1 rounded-md hover:bg-[#fafafa] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-[#fafafa] border border-[#eaeaea] rounded-lg flex items-center justify-center">
                <RouteIcon className="w-4 h-4 text-[#171717]" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#171717] tracking-tight">
                  {t('saveRouteModalTitle')}
                </h2>
                <p className="text-[11px] font-mono tabular-nums text-[#666666]">
                  {drawingPreviewWaypoints.length} pkt · {drawingPreviewDistanceKm.toFixed(2)} km
                </p>
              </div>
            </div>

            <p className="text-xs text-[#666666] leading-relaxed">
              {drawingTargetUid && trackers.some(tr => tr.uid === drawingTargetUid)
                ? t('saveRouteModalDescTarget')
                : t('saveRouteModalDescCollection')}
            </p>

            <div>
              <label className="text-[11px] font-medium text-[#666666] mb-1.5 block">
                {t('labelRouteName')}
              </label>
              <input
                type="text"
                autoFocus
                value={saveRouteNameInput}
                onChange={(e) => setSaveRouteNameInput(e.target.value)}
                placeholder={t('placeholderRouteName')}
                className="w-full bg-white border border-[#eaeaea] rounded-md px-3 py-2 text-xs text-[#171717] focus:border-[#171717] focus:ring-2 focus:ring-black/5 outline-none"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowSaveRouteModal(false)}
                className="px-4 py-2 bg-white hover:bg-[#fafafa] border border-[#eaeaea] text-[#171717] font-medium text-xs rounded-md transition-colors whitespace-nowrap"
              >
                {t('btnCancel')}
              </button>
              <button
                type="submit"
                className="flex-1 py-2 bg-[#171717] hover:bg-[#2e2e2e] text-white font-medium text-xs rounded-md transition-colors whitespace-nowrap"
              >
                {t('btnConfirmSaveRoute')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SHARE MODAL */}
      {showShareModal && (
        <div className="fixed inset-0 z-[4000] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
            <div className="bg-white border border-[#eaeaea] max-w-md w-full rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.16)] p-6 relative">
                <button onClick={() => setShowShareModal(false)} className="absolute top-4 right-4 text-[#888888] hover:text-[#171717] p-1 rounded-md hover:bg-[#fafafa] transition-colors">
                    <X className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-3 mb-3">
                    <div className="w-9 h-9 bg-[#fafafa] border border-[#eaeaea] rounded-lg flex items-center justify-center">
                        <LinkIcon className="w-4 h-4 text-[#171717]" />
                    </div>
                    <h2 className="text-base font-semibold text-[#171717] tracking-tight">{t('shareModalTitle')}</h2>
                </div>
                <p className="text-xs text-[#666666] mb-4 leading-relaxed">{t('shareModalDesc')}</p>
                <div className="mb-5">
                    <label className="text-[11px] font-medium text-[#666666] mb-1.5 block">{t('labelShareUrl')}</label>
                    <input 
                        type="text" 
                        readOnly 
                        value={shareUrl}
                        className="w-full bg-[#fafafa] border border-[#eaeaea] rounded-md px-3 py-2 text-xs text-[#171717] font-mono focus:border-[#171717] outline-none select-all"
                        onClick={(e) => e.currentTarget.select()}
                    />
                </div>
                <div className="flex gap-2.5">
                    <button onClick={copyShareLink} className="flex-1 py-2 bg-[#171717] hover:bg-[#2e2e2e] text-white font-medium text-xs rounded-md flex items-center justify-center gap-2 transition-colors whitespace-nowrap">
                        <Copy className="w-3.5 h-3.5" /> {t('btnCopy')}
                    </button>
                    <button onClick={() => setShowShareModal(false)} className="px-4 py-2 bg-white hover:bg-[#fafafa] border border-[#eaeaea] text-[#171717] font-medium text-xs rounded-md transition-colors whitespace-nowrap">
                        {t('btnClose')}
                    </button>
                </div>
            </div>
        </div>
      )}

      {/* DIAGNOSTIC ACTIVE OVERLAY BANNER */}
      {testModeActive && (
          <div className="absolute top-0 left-0 right-0 z-[3000] bg-[#171717] text-white px-4 py-2.5 flex justify-between items-center border-b border-black/10 shadow-md">
              <div className="flex items-center gap-2.5 text-xs font-medium min-w-0">
                  <ShieldAlert className="w-4 h-4 text-[#0070f3] shrink-0" />
                  <span className="whitespace-nowrap">{t('diagActiveTitle')}</span>
                  <span className="text-[#888888]">·</span>
                  <span className="font-mono text-[11px] text-zinc-300 truncate">{config.serverUrl} ({config.deviceId})</span>
              </div>
              <button 
                  onClick={handleToggleTestMode}
                  className="px-3 py-1 bg-white text-[#171717] font-medium text-xs rounded-md hover:bg-zinc-100 transition-colors whitespace-nowrap shrink-0"
              >
                  {t('btnStopTest')}
              </button>
          </div>
      )}

      {/* SIDEBAR / CONTROL PANEL */}
      <div className={`w-full md:w-[440px] shrink-0 flex flex-col bg-white border-r border-[#eaeaea] z-10 transition-opacity ${testModeActive ? 'opacity-25 pointer-events-none' : 'opacity-100'}`}>
        
        {/* Top Bar */}
        <div className="h-14 px-4 border-b border-[#eaeaea] bg-white flex justify-between items-center shrink-0 relative z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 flex items-center justify-center shrink-0">
              <img src="/assets/aistudio/obraz_615bab60.png" alt="Horyzont GPX" className="w-full h-full object-contain" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-[#171717] whitespace-nowrap leading-none">
                Horyzont GPX
              </h1>
              <span className="text-[#d4d4d8] select-none">/</span>
              <span className="text-xs text-[#666666] font-mono truncate">OsmAnd</span>
            </div>
          </div>
          
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="relative group">
              <button
                onClick={startTour}
                aria-label={t('hintShowTutorial')}
                className="p-1.5 rounded-md border border-[#eaeaea] bg-white hover:bg-[#fafafa] hover:border-[#d4d4d8] text-[#666666] hover:text-[#171717] transition-colors flex items-center justify-center"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
              <div className="pointer-events-none opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 absolute top-full right-0 mt-2.5 z-[100]">
                <div className="relative bg-[#171717] text-white px-4 py-2.5 rounded-lg shadow-[0_12px_32px_rgba(0,0,0,0.25)] border border-black/10 flex items-center gap-2 whitespace-nowrap">
                  <HelpCircle className="w-4 h-4 text-[#60a5fa] shrink-0" />
                  <span className="text-sm font-semibold tracking-tight">{t('hintShowTutorial')}</span>
                  <div className="absolute -top-1.5 right-2.5 w-3 h-3 bg-[#171717] rotate-45" />
                </div>
              </div>
            </div>
            <button 
                onClick={toggleLanguage}
                className="px-2.5 py-1.5 rounded-md border border-[#eaeaea] bg-white hover:bg-[#fafafa] text-[#666666] hover:text-[#171717] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title={lang === 'pl' ? "Switch to English" : "Przełącz na polski"}
            >
                <Languages className="w-3.5 h-3.5" />
                <span className="text-[11px] font-mono font-medium uppercase">{lang}</span>
            </button>
          </div>
        </div>

        {/* Segmented Navigation Tabs */}
        <div className="px-4 py-2.5 border-b border-[#eaeaea] bg-[#fafafa] shrink-0">
          <div className="grid grid-cols-4 gap-1 p-1 bg-[#f4f4f5] border border-[#eaeaea] rounded-lg">
            <button 
              id="tour-fleet-tab"
              onClick={() => setActiveTab('fleet')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
                activeTab === 'fleet' 
                  ? 'bg-white text-[#171717] shadow-[0_1px_2px_rgba(0,0,0,0.06)]' 
                  : 'text-[#666666] hover:text-[#171717]'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>{t('tabFleet')}</span>
              <span className="font-mono tabular-nums text-[10px] text-[#888888]">{trackers.length}</span>
            </button>
            <button 
              onClick={() => setActiveTab('routes')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
                activeTab === 'routes' 
                  ? 'bg-white text-[#171717] shadow-[0_1px_2px_rgba(0,0,0,0.06)]' 
                  : 'text-[#666666] hover:text-[#171717]'
              }`}
            >
              <RouteIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{t('tabRoutes')}</span>
              {savedRoutes.length > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-[#888888]">{savedRoutes.length}</span>
              )}
            </button>
            <button 
              id="tour-server-config"
              onClick={() => setActiveTab('config')}
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
                activeTab === 'config' 
                  ? 'bg-white text-[#171717] shadow-[0_1px_2px_rgba(0,0,0,0.06)]' 
                  : 'text-[#666666] hover:text-[#171717]'
              }`}
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              <span>{t('tabServer')}</span>
            </button>
            <button 
               onClick={() => setActiveTab('logs')}
               className={`px-2 py-1.5 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
                 activeTab === 'logs' 
                   ? 'bg-white text-[#171717] shadow-[0_1px_2px_rgba(0,0,0,0.06)]' 
                   : 'text-[#666666] hover:text-[#171717]'
               }`}
            >
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span>{t('tabLogs')}</span>
              {logs.length > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-[#888888]">{logs.length}</span>
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#fafafa]">
          
          {/* FLEET MANAGEMENT TAB */}
          {activeTab === 'fleet' && (
            <div className="space-y-3.5">
              <div className="flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#171717] tracking-tight">
                    {t('fleetTitle')}
                  </h2>
                  <p className="text-xs text-[#666666] mt-0.5">{t('fleetSubtitle')}</p>
                </div>
                <button 
                  onClick={addTracker}
                  disabled={trackers.length >= 10}
                  className="flex items-center gap-1.5 bg-[#171717] hover:bg-[#2e2e2e] disabled:opacity-40 text-white px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> {t('btnAddTracker')}
                </button>
              </div>

              {/* Synchronized Global Prefix & Suffix + Quick Settings Export/Import */}
              <div id="tour-fleet-prefix" className="bg-white p-3.5 rounded-lg border border-[#eaeaea] space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] text-[#666666] font-medium block mb-1">{t('labelGlobalPrefix')}</label>
                    <input 
                      type="text"
                      value={globalPrefix}
                      onChange={(e) => handleGlobalPrefixChange(e.target.value)}
                      placeholder={t('placeholderPrefix')}
                      className="w-full bg-white border border-[#eaeaea] rounded-md px-2.5 py-1.5 text-xs font-mono text-[#171717] placeholder:text-[#a1a1aa] focus:border-[#171717] focus:ring-2 focus:ring-black/5 outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#666666] font-medium block mb-1">{t('labelGlobalSuffix')}</label>
                    <input 
                      type="text"
                      value={globalSuffix}
                      onChange={(e) => handleGlobalSuffixChange(e.target.value)}
                      placeholder={t('placeholderSuffix')}
                      className="w-full bg-white border border-[#eaeaea] rounded-md px-2.5 py-1.5 text-xs font-mono text-[#171717] placeholder:text-[#a1a1aa] focus:border-[#171717] focus:ring-2 focus:ring-black/5 outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-[#eaeaea]">
                  <button
                    onClick={handleExportSettings}
                    className="py-1.5 px-2.5 bg-white hover:bg-[#fafafa] border border-[#eaeaea] rounded-md text-xs font-medium text-[#171717] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    title={t('titleExportJson')}
                  >
                    <Download className="w-3.5 h-3.5 text-[#666666]" />
                    {t('btnExportJson')}
                  </button>
                  <label className="py-1.5 px-2.5 bg-white hover:bg-[#fafafa] border border-[#eaeaea] rounded-md text-xs font-medium text-[#171717] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                    <FileJson className="w-3.5 h-3.5 text-[#0070f3]" />
                    {t('btnImportJson')}
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportSettings}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Tracker Cards List */}
              <div className="space-y-2.5">
                {trackers.map((tracker, idx) => {
                  const isSelected = selectedTrackerUid === tracker.uid;
                  const isCollapsed = Boolean(tracker.isCollapsed);

                  if (isCollapsed) {
                    return (
                      <div
                        key={tracker.uid}
                        id={idx === 0 ? 'tour-first-tracker' : undefined}
                        onClick={() => setSelectedTrackerUid(prev => prev === tracker.uid ? null : tracker.uid)}
                        className={`border rounded-lg px-3 py-2.5 flex items-center justify-between gap-2.5 transition-all duration-150 cursor-pointer ${
                          isSelected
                            ? 'bg-white border-[#171717] -translate-x-0.5 -translate-y-0.5 shadow-[3px_3px_0px_0px_#000000]'
                            : 'bg-white border-[#eaeaea] hover:border-[#d4d4d8] shadow-[0_1px_2px_rgba(0,0,0,0.03)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <div
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0 ring-2 ring-white shadow-sm"
                            style={{ backgroundColor: tracker.color }}
                          />
                          <span className="text-xs font-medium text-[#171717] truncate">
                            {tracker.name || tracker.id}
                          </span>
                          <span className="text-[#d4d4d8] shrink-0">·</span>
                          <span className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${tracker.isRunning ? 'text-[#0070f3]' : 'text-[#666666]'}`}>
                            {tracker.isRunning ? t('statusTransmittingLower') : (tracker.route.length > 0 ? t('statusReady') : t('statusNoRoute'))}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#888888] whitespace-nowrap shrink-0">
                            {tracker.currentIndex}/{tracker.route.length}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={(e) => { e.stopPropagation(); toggleTrackerRunning(tracker.uid); }}
                            disabled={tracker.route.length === 0}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                              tracker.isRunning
                                ? 'bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100'
                                : 'bg-[#171717] hover:bg-[#2e2e2e] text-white disabled:opacity-40'
                            }`}
                          >
                            {tracker.isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                            {tracker.isRunning ? t('btnPause') : t('btnStart')}
                          </button>

                          <button
                            onClick={(e) => { e.stopPropagation(); toggleTrackerCollapsed(tracker.uid); }}
                            className="text-[#888888] hover:text-[#171717] p-1 rounded-md hover:bg-[#fafafa] transition-colors"
                            title={t('titleExpandCard')}
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div 
                      key={tracker.uid}
                      id={idx === 0 ? 'tour-first-tracker' : undefined}
                      onClick={() => setSelectedTrackerUid(prev => prev === tracker.uid ? null : tracker.uid)}
                      className={`border rounded-lg p-3.5 space-y-3 relative transition-all duration-150 cursor-pointer ${
                        isSelected 
                          ? 'bg-white border-[#171717] -translate-x-0.5 -translate-y-0.5 shadow-[3px_3px_0px_0px_#000000]' 
                          : 'bg-white border-[#eaeaea] hover:border-[#d4d4d8] shadow-[0_1px_2px_rgba(0,0,0,0.03)]'
                      }`}
                    >
                      {/* Top Row: Color dot, Name, ID, Collapse, Delete */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <div 
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0 ring-2 ring-white shadow-sm" 
                            style={{ backgroundColor: tracker.color }} 
                          />
                          <input 
                            type="text"
                            value={tracker.name}
                            onChange={(e) => updateTrackerField(tracker.uid, 'name', e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-[#fafafa] focus:bg-white border border-[#eaeaea] focus:border-[#171717] rounded-md px-2 py-1 text-xs font-medium text-[#171717] w-28 outline-none transition-colors"
                            placeholder={t('placeholderTrackerName')}
                          />
                          <div className="flex items-center gap-1.5 flex-1 min-w-0">
                            <span className="text-[11px] text-[#888888] font-mono shrink-0">ID</span>
                            <input 
                              type="text"
                              value={tracker.id}
                              onChange={(e) => updateTrackerField(tracker.uid, 'id', e.target.value)}
                              onClick={(e) => e.stopPropagation()}
                              className="bg-[#fafafa] focus:bg-white border border-[#eaeaea] focus:border-[#171717] rounded-md px-2 py-1 text-xs font-mono text-[#171717] w-full outline-none transition-colors"
                              placeholder={t('placeholderDeviceId')}
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            onClick={(e) => { e.stopPropagation(); handleStartDrawing(tracker.uid); }}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                              isDrawingMode && drawingTargetUid === tracker.uid
                                ? 'bg-[#171717] text-white'
                                : 'text-[#171717] bg-[#fafafa] hover:bg-[#f4f4f5] border border-[#eaeaea]'
                            }`}
                            title={t('btnDrawRoute')}
                          >
                            <Pencil className="w-3 h-3" />
                            <span className="hidden sm:inline">{t('btnDrawRoute')}</span>
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); toggleTrackerCollapsed(tracker.uid); }}
                            className="text-[#888888] hover:text-[#171717] p-1.5 rounded-md hover:bg-[#fafafa] transition-colors"
                            title={t('titleCollapseCard')}
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={(e) => { e.stopPropagation(); removeTracker(tracker.uid); }}
                            className="text-[#888888] hover:text-red-600 p-1.5 rounded-md hover:bg-red-50 transition-colors"
                            title={t('titleDeleteTracker')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Route Selection & Speed per tracker */}
                      <div className="grid grid-cols-12 gap-2">
                        <div className="col-span-5">
                          <label className="text-[11px] font-medium text-[#666666] block mb-1">{t('labelPresetGpx')}</label>
                          <select 
                            onChange={(e) => handleTrackerRouteSelect(tracker.uid, e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            value={tracker.savedRouteId ? `saved:${tracker.savedRouteId}` : (tracker.presetId || '')}
                            className="w-full bg-white border border-[#eaeaea] hover:border-[#d4d4d8] rounded-md px-2 py-1.5 text-xs text-[#171717] outline-none focus:border-[#171717] transition-colors"
                          >
                            <option value="" disabled>{t('selectPlaceholder')}</option>
                            {savedRoutes.length > 0 && (
                              <optgroup label={t('savedRoutesGroupLabel')}>
                                {savedRoutes.map(sr => (
                                  <option key={sr.id} value={`saved:${sr.id}`}>
                                    ★ {sr.name}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {PRESET_ROUTES.map(p => (
                              <option key={p.id} value={p.id}>{p.name[lang]}</option>
                            ))}
                          </select>
                        </div>

                        <div className="col-span-4">
                          <label className="text-[11px] font-medium text-[#666666] block mb-1 truncate">
                            {tracker.gpxFileName ? tracker.gpxFileName : t('labelCustomGpx')}
                          </label>
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="relative overflow-hidden bg-white border border-[#eaeaea] hover:border-[#171717] hover:bg-[#fafafa] rounded-md px-2 py-1.5 text-center cursor-pointer transition-colors"
                          >
                            <input 
                              type="file" 
                              accept=".gpx"
                              onChange={(e) => handleTrackerFileUpload(tracker.uid, e)}
                              className="absolute inset-0 opacity-0 cursor-pointer"
                            />
                            <span className="text-xs font-medium text-[#171717] flex items-center justify-center gap-1 whitespace-nowrap">
                              <Upload className="w-3 h-3 text-[#666666] shrink-0" />
                              <span className="truncate">{t('btnChooseFile')}</span>
                            </span>
                          </div>
                        </div>

                        <div className="col-span-3">
                          <label className="text-[11px] font-medium text-[#666666] block mb-1 truncate" title={t('tooltipTrackerSpeed')}>
                            {t('labelTrackerSpeed')}
                          </label>
                          <select
                            value={tracker.speedMultiplier}
                            onChange={(e) => updateTrackerField(tracker.uid, 'speedMultiplier', Number(e.target.value))}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full bg-white border border-[#eaeaea] hover:border-[#d4d4d8] rounded-md px-1.5 py-1.5 text-xs font-mono text-[#171717] outline-none focus:border-[#171717] transition-colors"
                          >
                            {[0.5, 0.7, 1, 1.5, 2, 3, 5].map(mult => (
                              <option key={mult} value={mult}>{mult}x</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Progress / Status / Individual Play */}
                      <div className="flex items-center justify-between pt-2.5 border-t border-[#f0f0f0] text-xs gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] min-w-0">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tracker.isRunning ? 'bg-[#0070f3]' : 'bg-[#d4d4d8]'}`} />
                          <span className={`font-medium whitespace-nowrap ${tracker.isRunning ? 'text-[#0070f3]' : 'text-[#666666]'}`}>
                            {tracker.isRunning ? t('statusTransmittingLower') : t('statusReady')}
                          </span>
                          <span className="text-[#d4d4d8]">·</span>
                          <span className="font-mono tabular-nums text-[#171717] whitespace-nowrap">
                            {tracker.currentIndex} / {tracker.route.length} pkt
                          </span>
                          <span className="text-[#d4d4d8]">·</span>
                          <span className="font-mono tabular-nums text-[#888888] whitespace-nowrap">
                            {tracker.battery}%
                          </span>
                        </div>

                        <button 
                          onClick={(e) => { e.stopPropagation(); toggleTrackerRunning(tracker.uid); }}
                          disabled={tracker.route.length === 0}
                          className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                            tracker.isRunning 
                              ? 'bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100' 
                              : 'bg-[#171717] hover:bg-[#2e2e2e] text-white disabled:opacity-40'
                          }`}
                        >
                          {tracker.isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          {tracker.isRunning ? t('btnPause') : t('btnStart')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* CONFIG TAB */}
          {activeTab === 'config' && (
            <div className="space-y-4">
              <div className="bg-white border border-[#eaeaea] rounded-lg p-4 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <div>
                  <h2 className="text-sm font-semibold text-[#171717] tracking-tight">{t('sectionServer')}</h2>
                  <p className="text-xs text-[#666666] mt-0.5">{t('serverSectionSubtitle')}</p>
                </div>

                <div>
                  <label className="flex items-center text-xs font-medium text-[#666666] mb-1.5">
                      {t('labelServerUrl')}
                      <Tooltip text={t('tooltipServerUrl')} />
                  </label>
                  <input 
                      type="text" 
                      value={config.serverUrl}
                      onChange={(e) => setConfig(prev => ({ ...prev, serverUrl: e.target.value }))}
                      className="w-full bg-white border border-[#eaeaea] rounded-md px-3 py-2 text-xs text-[#171717] focus:border-[#171717] focus:ring-2 focus:ring-black/5 outline-none font-mono transition-colors"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                   <div>
                     <label className="flex items-center text-xs font-medium text-[#666666] mb-1.5">
                         {t('labelInterval')}
                         <Tooltip text={t('tooltipInterval')} />
                     </label>
                     <input 
                       type="number" 
                       value={config.interval}
                       onChange={(e) => setConfig(prev => ({ ...prev, interval: Number(e.target.value) }))}
                       className="w-full bg-white border border-[#eaeaea] rounded-md px-3 py-2 text-xs text-[#171717] font-mono tabular-nums focus:border-[#171717] focus:ring-2 focus:ring-black/5 outline-none transition-colors"
                     />
                   </div>
                   <div>
                     <label className="flex items-center text-xs font-medium text-[#666666] mb-1.5">
                         {t('labelSpeed')}
                         <Tooltip text={t('tooltipSpeed')} />
                     </label>
                     <input 
                       type="number" 
                       step="0.5"
                       value={config.speedMultiplier}
                       onChange={(e) => setConfig(prev => ({ ...prev, speedMultiplier: Number(e.target.value) }))}
                       className="w-full bg-white border border-[#eaeaea] rounded-md px-3 py-2 text-xs text-[#171717] font-mono tabular-nums focus:border-[#171717] focus:ring-2 focus:ring-black/5 outline-none transition-colors"
                     />
                   </div>
                </div>

                <div id="tour-share-btn" className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#eaeaea]">
                    <button 
                        onClick={handleShareConfig}
                        className="py-2 px-3 bg-white border border-[#eaeaea] hover:bg-[#fafafa] hover:border-[#d4d4d8] rounded-md flex items-center justify-center gap-1.5 transition-colors text-xs font-medium text-[#171717] whitespace-nowrap"
                    >
                        <Share2 className="w-3.5 h-3.5 text-[#666666]" />
                        {t('btnShare')}
                    </button>

                    <button 
                        onClick={handleToggleTestMode}
                        className="py-2 px-3 bg-white border border-[#eaeaea] hover:bg-[#fafafa] hover:border-[#d4d4d8] rounded-md flex items-center justify-center gap-1.5 transition-colors text-xs font-medium text-[#171717] whitespace-nowrap"
                    >
                        <Radio className="w-3.5 h-3.5 text-[#0070f3]" />
                        {t('btnDiagnostic')}
                    </button>
                </div>
              </div>

              {/* Settings Backup & Restore */}
              <div className="bg-white border border-[#eaeaea] rounded-lg p-4 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#171717] tracking-tight">
                  <FileJson className="w-4 h-4 text-[#0070f3]" />
                  {t('backupTitle')}
                </div>
                <p className="text-xs text-[#666666] leading-relaxed">
                  {t('backupDesc')}
                </p>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    onClick={handleExportSettings}
                    className="py-2 px-3 bg-[#171717] hover:bg-[#2e2e2e] rounded-md text-xs font-medium text-white flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t('btnExportJson')}
                  </button>
                  <label className="py-2 px-3 bg-white hover:bg-[#fafafa] border border-[#eaeaea] hover:border-[#d4d4d8] rounded-md text-xs font-medium text-[#171717] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5 text-[#666666]" />
                    {t('btnImportJson')}
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportSettings}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Author Credit */}
              <div className="pt-2 flex justify-center">
                <a 
                  href="https://github.com/spooky-bat" 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="group flex items-center gap-1.5 text-xs text-[#888888] hover:text-[#171717] transition-colors"
                >
                  <Github className="w-3.5 h-3.5" />
                  <span className="font-medium">{t('authorCredit')}</span>
                </a>
              </div>
            </div>
          )}

          {/* ROUTES COLLECTION TAB */}
          {activeTab === 'routes' && (
            <RoutesCollectionTab
              savedRoutes={savedRoutes}
              trackers={trackers}
              selectedTrackerUid={selectedTrackerUid}
              onStartDrawing={handleStartDrawing}
              onRenameRoute={handleRenameSavedRoute}
              onAssignRouteToTracker={assignSavedRouteToTracker}
              onDownloadRouteGpx={handleDownloadSavedRouteGpx}
              onDeleteRoute={handleDeleteSavedRoute}
              labels={{
                routesTabTitle: t('routesTabTitle'),
                routesTabSubtitle: t('routesTabSubtitle'),
                btnDrawNewRoute: t('btnDrawNewRoute'),
                routesEmptyTitle: t('routesEmptyTitle'),
                routesEmptyDesc: t('routesEmptyDesc'),
                ctxAssignToTracker: t('ctxAssignToTracker'),
                ctxRightClickHint: t('ctxRightClickHint'),
                btnDownloadGpx: t('btnDownloadGpx'),
                btnDeleteRoute: t('btnDeleteRoute'),
                shapeFreehand: t('shapeFreehand'),
                shapePolyline: t('shapePolyline'),
                shapeEllipse: t('shapeEllipse'),
                shapeMixed: t('shapeMixed')
              }}
            />
          )}

          {/* LOGS TAB */}
          {activeTab === 'logs' && (
             <div className="bg-white border border-[#eaeaea] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex flex-col min-h-[280px]">
                 <div className="flex justify-between items-center px-3.5 py-2.5 border-b border-[#eaeaea] bg-[#fafafa] text-xs">
                     <span className="font-medium text-[#171717]">{t('labelConsole')}</span>
                     <button onClick={() => setLogs([])} className="text-[#666666] hover:text-[#171717] font-medium transition-colors">{t('btnClear')}</button>
                 </div>
                 <div className="p-3 space-y-1.5 font-mono text-[11px] flex-1 overflow-y-auto">
                   {logs.length === 0 && <div className="text-[#888888] text-center py-12 font-sans text-xs">{t('textNoLogs')}</div>}
                   {logs.map(log => (
                       <div key={log.id} className={`flex gap-2 break-all leading-relaxed ${
                           log.type === 'error' ? 'text-red-600' : 
                           log.type === 'success' ? 'text-emerald-700' : 'text-[#666666]'
                       }`}>
                           <span className="text-[#a1a1aa] tabular-nums whitespace-nowrap shrink-0">[{log.timestamp.toLocaleTimeString()}]</span>
                           <span>{log.message}</span>
                       </div>
                   ))}
                 </div>
             </div>
          )}

        </div>

        {/* Master Footer Controls */}
        <div className="p-4 border-t border-[#eaeaea] bg-white z-20 space-y-3 shrink-0" id="tour-controls">
          <div>
              <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[#666666] font-medium">{t('labelGroupProgress')}</span>
                  <span className="font-mono tabular-nums text-[#171717] font-medium">{currentWaypointsSum} / {totalWaypointsSum} pkt</span>
              </div>
              <div className="w-full bg-[#f4f4f5] h-1.5 rounded-full overflow-hidden">
                  <div 
                    className={`h-full transition-all duration-300 ease-out ${anyRunning ? 'bg-[#0070f3]' : 'bg-[#171717]'}`}
                    style={{ width: `${totalWaypointsSum > 0 ? (currentWaypointsSum / totalWaypointsSum) * 100 : 0}%` }}
                  />
              </div>
          </div>

          <div className="flex gap-2">
            <button 
                onClick={() => setConfig(prev => ({ ...prev, isLooping: !prev.isLooping }))}
                className={`px-3 py-2 rounded-md border transition-colors flex items-center justify-center shrink-0 ${
                    config.isLooping 
                    ? 'bg-[#eff6ff] border-[#0070f3] text-[#0070f3]' 
                    : 'bg-white border-[#eaeaea] text-[#666666] hover:text-[#171717] hover:bg-[#fafafa]'
                }`}
                title={t('btnLoop')}
            >
                <Repeat className="w-4 h-4" />
            </button>
            <button 
              onClick={anyRunning ? stopAllTrackers : startAllTrackers}
              className={`flex-1 py-2 rounded-md font-medium text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                anyRunning 
                  ? 'bg-amber-600 hover:bg-amber-700 text-white' 
                  : 'bg-[#171717] hover:bg-[#2e2e2e] text-white'
              }`}
            >
              {anyRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {anyRunning ? t('btnStopAll') : t('btnStartAll')}
            </button>
            <button 
                onClick={stopAllTrackers}
                className="px-3.5 py-2 bg-white hover:bg-[#fafafa] border border-[#eaeaea] text-[#666666] hover:text-[#171717] rounded-md transition-colors shrink-0"
                title={t('btnReset')}
            >
                <Square className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* MAIN MAP AREA */}
      <div className="flex-1 min-h-[320px] relative bg-[#f5f5f5] transition-opacity opacity-100" id="tour-map-area">
        {(() => {
          const drawingTarget = drawingTargetUid
            ? trackers.find(tr => tr.uid === drawingTargetUid) || null
            : null;
          const drawingColor = drawingTarget?.color || '#0070f3';

          return (
            <>
              <SimulationMap
                trackers={trackers}
                globalSpeedMultiplier={config.speedMultiplier}
                focusedTrackerId={selectedTrackerUid}
                onClearFocus={() => setSelectedTrackerUid(null)}
                onSelectTracker={(uid) => setSelectedTrackerUid(prev => prev === uid ? null : uid)}
                isDrawingMode={isDrawingMode}
                drawingTool={drawingTool}
                drawingSegments={drawingSegments}
                drawingSpacingMeters={drawingSpacingMeters}
                drawingColor={drawingColor}
                selectedSegmentId={selectedSegmentId}
                onSelectSegment={setSelectedSegmentId}
                onChangeDrawingSegments={setDrawingSegments}
                onChangeSegmentDensityFactor={handleChangeSegmentDensityFactor}
                onDeleteSegment={handleDeleteDrawingSegment}
              />

              {/* Drawing Target Pill Banner */}
              {isDrawingMode && (
                <div className="absolute top-4 left-14 z-[1100] bg-white/95 backdrop-blur-md border border-[#eaeaea] rounded-lg px-3 py-1.5 shadow-[0_4px_16px_rgba(0,0,0,0.08)] flex items-center gap-2 text-xs pointer-events-none">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: drawingColor }}
                  />
                  {drawingTarget ? (
                    <>
                      <span className="text-[#666666]">{t('drawModeBannerTarget')}</span>
                      <span className="font-semibold text-[#171717]">
                        {drawingTarget.name || drawingTarget.id}
                      </span>
                    </>
                  ) : (
                    <span className="font-medium text-[#171717]">{t('drawModeBannerCollection')}</span>
                  )}
                </div>
              )}

              {/* Floating Drawing Toolbar */}
              {isDrawingMode && (
                <DrawingToolbar
                  activeTool={drawingTool}
                  onSelectTool={handleSelectDrawingTool}
                  densityLevel={densityLevel}
                  onChangeDensity={setDensityLevel}
                  spacingMeters={drawingSpacingMeters}
                  pointCount={drawingPreviewWaypoints.length}
                  distanceKm={drawingPreviewDistanceKm}
                  canUndo={drawingSegments.length > 0}
                  canSave={drawingPreviewWaypoints.length >= 2}
                  onUndo={handleUndoDrawing}
                  onClear={handleClearDrawing}
                  onSave={handleRequestSaveRoute}
                  onClose={handleCloseDrawing}
                  segments={drawingSegments}
                  selectedSegmentId={selectedSegmentId}
                  onSelectSegment={setSelectedSegmentId}
                  onChangeSegmentDensityFactor={handleChangeSegmentDensityFactor}
                  ellipseDimensions={activeEllipseDimensions}
                  onUpdateEllipseDimensions={handleUpdateEllipseDimensions}
                  labels={{
                    toolCursor: t('toolCursor'),
                    toolFreehand: t('toolFreehand'),
                    toolPolyline: t('toolPolyline'),
                    toolEllipse: t('toolEllipse'),
                    toolEraser: t('toolEraser'),
                    toolEraserHint: t('toolEraserHint'),
                    toolUndo: t('toolUndo'),
                    toolClear: t('toolClear'),
                    btnSaveRoute: t('btnSaveRoute'),
                    btnCloseDraw: t('btnCloseDraw'),
                    labelGpxDensity: t('labelGpxDensity'),
                    labelSegmentDensity: t('labelSegmentDensity'),
                    labelSegmentReset: t('labelSegmentReset'),
                    labelDensitySpacing: t('labelDensitySpacing'),
                    labelEllipseWidth: t('labelEllipseWidth'),
                    labelEllipseLength: t('labelEllipseLength'),
                    snapActiveHint: t('snapActiveHint')
                  }}
                />
              )}
            </>
          );
        })()}
        
        {/* Overlay Container: Status & HUD Logs */}
        <div 
             id="tour-status-panel" 
             className="absolute top-4 right-4 flex flex-col gap-2 items-end pointer-events-none z-10 max-w-[340px]"
        >
            <div className="bg-white/95 backdrop-blur-md border border-[#eaeaea] px-3.5 py-2.5 rounded-lg shadow-[0_4px_16px_rgba(0,0,0,0.08)] flex items-center gap-4 pointer-events-auto">
                <div className="flex flex-col gap-0.5">
                    <div className="text-[10px] text-[#888888] uppercase tracking-wider font-medium">{t('hudActiveObjects')}</div>
                    <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${anyRunning ? 'bg-[#0070f3]' : 'bg-[#d4d4d8]'}`} />
                        <span className="text-xs font-mono tabular-nums font-semibold text-[#171717] whitespace-nowrap">
                            {runningCount} / {trackers.length}
                        </span>
                        <span className="text-xs text-[#666666] whitespace-nowrap">
                            {anyRunning ? t('hudTransmitting') : t('hudIdle')}
                        </span>
                    </div>
                </div>
                <div className="w-px h-7 bg-[#eaeaea]" />
                <div className="flex flex-col gap-0.5">
                    <div className="text-[10px] text-[#888888] uppercase tracking-wider font-medium">{t('loopTitle')}</div>
                    <div className="flex items-center gap-1.5">
                        <Repeat className={`w-3 h-3 ${config.isLooping ? 'text-[#0070f3]' : 'text-[#a1a1aa]'}`} />
                        <span className="text-xs font-medium text-[#171717] whitespace-nowrap">{config.isLooping ? t('on') : t('off')}</span>
                    </div>
                </div>
            </div>

            {/* HUD Logs */}
            <div className="w-full flex flex-col items-end gap-1.5 font-mono">
                {logs.slice(0, 4).map((log, index) => (
                    <div 
                        key={log.id} 
                        style={{ opacity: Math.max(0.45, 1 - (index * 0.16)) }}
                        className={`bg-white/92 backdrop-blur-sm border border-[#eaeaea] px-2.5 py-1 rounded-md shadow-sm text-[11px] font-medium text-right max-w-full truncate ${
                            log.type === 'error' ? 'text-red-600' : log.type === 'success' ? 'text-emerald-700' : 'text-[#666666]'
                        }`}
                    >
                        {log.message}
                    </div>
                ))}
            </div>
        </div>
      </div>
    </div>
  );
};

export default App;