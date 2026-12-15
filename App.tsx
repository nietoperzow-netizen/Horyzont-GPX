import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Settings,
  Play,
  Pause,
  Square,
  Download,
  FileJson,
  Repeat,
  ShieldAlert,
  Languages,
  Terminal,
  HelpCircle,
  Users,
  Plus,
  Route as RouteIcon,
  Hand,
  Crosshair
} from 'lucide-react';
import { Waypoint, SimulationConfig, LogEntry, TrackerInstance, ExportedSettings, DrawingTool, DrawingSegment, RoadProfile, SavedRoute } from './types';
import { DEFAULT_CONFIG, DIAGNOSTIC_POINTS } from './constants';
import { sendLocationUpdate, testConnection, normalizeTraccarServerUrl, calculateBearing } from './services/traccarService';
import {
  BATTERY_TIER_RANGES,
  clampBatteryToTier,
  computeNextSimulationBattery,
  createTrackerBatteryState,
  getNextBatteryTier,
  inferBatteryTier,
  isBatteryTier
} from './services/batteryService';
import {
  calculateRouteDistanceKm,
  cloneDrawingSegments,
  densityLevelToSpacingMeters,
  dimensionsMetersToEllipseRadii,
  getEllipseDimensionsMeters,
  inferShapeType,
  parseGpx,
  segmentsToWaypoints,
  serializeGpx,
  waypointsToDrawingSegments
} from './services/gpxService';
import { translations, Language } from './translations';
import SimulationMap, { RoadToolStatus } from './components/SimulationMap';
import DrawingToolbar from './components/DrawingToolbar';
import RoutesCollectionTab from './components/RoutesCollectionTab';
import TrackerCard from './components/TrackerCard';
import ServerConfigTab from './components/ServerConfigTab';
import LogsTab from './components/LogsTab';
import { MapHudOverlay, DrawingTargetBanner } from './components/MapHudOverlay';
import { WelcomeModal, SaveRouteModal, ShareModal, TourOverlay } from './components/AppModals';
import GitHubImportModal, { ImportedGithubRoutePayload } from './components/GitHubImportModal';
import { DEFAULT_GITHUB_REPO_URL } from './services/githubGpxService';
import { Button, Card, CardDescription, CardTitle, FieldLabel, HintTooltip, Input, SegmentedTabs, UI_TOKENS, cn } from './components/ui';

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
    const clearedLegacyDefault = localStorage.getItem('traccar_sim_default_server_cleared') === '1';
    if (!clearedLegacyDefault) {
      if (initialConfig.serverUrl === 'http://srv47.mikr.us:40255') {
        initialConfig.serverUrl = '';
      }
      localStorage.setItem('traccar_sim_default_server_cleared', '1');
    }
    if (!initialConfig.serverUrl || initialConfig.serverUrl === 'http://demo.traccar.org:5055') {
      initialConfig.serverUrl = DEFAULT_CONFIG.serverUrl;
    }
    initialConfig.httpMethod = initialConfig.httpMethod === 'POST' ? 'POST' : 'GET';
    if (urlServer) initialConfig.serverUrl = urlServer;
    if (urlId) initialConfig.deviceId = urlId;
    return initialConfig;
  });
  const configRef = useRef(config);
  configRef.current = config;

  // State: Global Prefix & Suffix for Tracker IDs
  const [globalPrefix, setGlobalPrefix] = useState<string>(() => {
    return localStorage.getItem('traccar_sim_global_prefix') || '';
  });
  const [globalSuffix, setGlobalSuffix] = useState<string>(() => {
    return localStorage.getItem('traccar_sim_global_suffix') || '';
  });

  // State: Fleet of Trackers (up to 10)
  const [trackers, setTrackers] = useState<TrackerInstance[]>(() => {
    try {
      const savedTrackers = localStorage.getItem('traccar_sim_trackers');
      if (savedTrackers) {
        const parsed = JSON.parse(savedTrackers);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.slice(0, 10).map((item: any, idx: number) => {
            const restoredRoute = Array.isArray(item.route) ? item.route : [];
            const resolvedTier = isBatteryTier(item.batteryTier)
              ? item.batteryTier
              : (typeof item.battery === 'number' && item.battery < 100
                  ? inferBatteryTier(item.battery)
                  : 'high');
            const tierRange = BATTERY_TIER_RANGES[resolvedTier];
            const hasValidBattery =
              typeof item.battery === 'number' &&
              Number.isFinite(item.battery) &&
              item.battery >= tierRange.min &&
              item.battery <= tierRange.max;
            const fallbackBatteryState = createTrackerBatteryState(resolvedTier);
            const battery = hasValidBattery
              ? clampBatteryToTier(item.battery, resolvedTier)
              : fallbackBatteryState.battery;
            const batteryStart =
              typeof item.batteryStart === 'number' &&
              Number.isFinite(item.batteryStart) &&
              item.batteryStart >= tierRange.min &&
              item.batteryStart <= tierRange.max
                ? clampBatteryToTier(item.batteryStart, resolvedTier)
                : battery;

            return {
              uid: typeof item.uid === 'string' && item.uid ? item.uid : createTrackerUid(),
              id: typeof item.id === 'string' && item.id.trim() ? item.id : `device_0${idx + 1}`,
              name: typeof item.name === 'string' ? item.name : `Tracker ${idx + 1}`,
              route: restoredRoute,
              savedRouteId: item.savedRouteId,
              gpxFileName: item.gpxFileName,
              currentIndex: 0,
              isRunning: false,
              isWaitingToLoop: false,
              lastSentTime: null,
              color: item.color || TRACKER_COLORS[idx % TRACKER_COLORS.length],
              speedMultiplier: typeof item.speedMultiplier === 'number' && item.speedMultiplier > 0 ? item.speedMultiplier : 1,
              battery,
              batteryTier: resolvedTier,
              batteryStart,
              isCollapsed: Boolean(item.isCollapsed)
            };
          });
        }
      }
    } catch (e) {
      console.warn('Failed to restore trackers from localStorage:', e);
    }

    return [
      {
        uid: createTrackerUid(),
        id: 'device_01',
        name: 'Tracker 1',
        route: [],
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: TRACKER_COLORS[0],
        speedMultiplier: 1,
        ...createTrackerBatteryState('high')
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
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [drawingFitNonce, setDrawingFitNonce] = useState(0);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>('freehand');
  const [roadProfile, setRoadProfile] = useState<RoadProfile>('car');
  const [roadStatus, setRoadStatus] = useState<RoadToolStatus>('idle');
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

  // GitHub Routes Import Modal State
  const [showGithubModal, setShowGithubModal] = useState(false);
  const [githubRepoUrl, setGithubRepoUrl] = useState<string>(() => {
    return localStorage.getItem('traccar_sim_github_repo') || DEFAULT_GITHUB_REPO_URL;
  });
  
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
    localStorage.setItem('traccar_sim_github_repo', githubRepoUrl);
  }, [githubRepoUrl]);

  useEffect(() => {
    const serializable = trackers.map(tr => ({
      id: tr.id,
      name: tr.name,
      color: tr.color,
      speedMultiplier: tr.speedMultiplier,
      battery: tr.battery,
      batteryTier: tr.batteryTier,
      batteryStart: tr.batteryStart,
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

  const activeTestDeviceId = useMemo(() => {
    const selected = selectedTrackerUid ? trackers.find((t) => t.uid === selectedTrackerUid) : null;
    return selected?.id || trackers[0]?.id || config.deviceId;
  }, [selectedTrackerUid, trackers, config.deviceId]);

  const activeTestDeviceIdRef = useRef(activeTestDeviceId);
  activeTestDeviceIdRef.current = activeTestDeviceId;

  // Diagnostic Test Logic
  useEffect(() => {
    if (!testModeActive) {
      if (testTimerRef.current) clearTimeout(testTimerRef.current);
      return;
    }

    let diagIndex = 0;
    const runDiagnosticStep = async () => {
      const point = DIAGNOSTIC_POINTS[diagIndex];
      const testId = activeTestDeviceIdRef.current;
      addLog(`[TEST] Sending (${testId}): ${point.time}...`, 'info');
      
      try {
        const success = await sendLocationUpdate(
          configRef.current.serverUrl,
          testId,
          point,
          100,
          0,
          100,
          configRef.current.httpMethod
        );

        if (success) {
          addLog(`[TEST] Sent (${configRef.current.httpMethod}) ${point.time} (${testId}) → ${configRef.current.serverUrl}`, 'success');
        }
      } catch (err: any) {
        addLog(`[TEST Error] (${testId}) ${err?.message || 'Network error'}`, 'error');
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

  const handleApplyServerUrl = async (rawUrl: string) => {
    const normalized = normalizeTraccarServerUrl(rawUrl);
    if (!normalized) {
      return { ok: false, error: 'Adres serwera nie może być pusty.' };
    }
    const method = configRef.current.httpMethod === 'POST' ? 'POST' : 'GET';
    const nextConfig = { ...configRef.current, serverUrl: normalized, httpMethod: method };
    configRef.current = nextConfig;
    setConfig(nextConfig);

    const testId = activeTestDeviceIdRef.current;
    addLog(`[SERWER] Zatwierdzono adres ${normalized} (${method}, test ID: ${testId})...`, 'info');
    const result = await testConnection(normalized, testId, method);
    if (result.ok) {
      addLog(`[SERWER] Połączono z ${normalized} (${method} · HTTP ${result.status ?? 200}, ID: ${testId}).`, 'success');
    } else {
      addLog(`[SERWER] Błąd dla ${normalized} (${method}, ID: ${testId}): ${result.error || `HTTP ${result.status}`}`, 'error');
    }
    return result;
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
    const payload: ExportedSettings & { githubRepoUrl?: string } = {
      version: 2,
      exportedAt: new Date().toISOString(),
      config,
      globalPrefix,
      globalSuffix,
      githubRepoUrl,
      trackers: trackers.map(tr => ({
        id: tr.id,
        name: tr.name,
        color: tr.color,
        speedMultiplier: tr.speedMultiplier,
        battery: tr.battery,
        batteryTier: tr.batteryTier,
        batteryStart: tr.batteryStart,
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
        const parsed = JSON.parse(content) as Partial<ExportedSettings> & { githubRepoUrl?: string };

        if (!parsed || (typeof parsed !== 'object') || (!parsed.config && !Array.isArray(parsed.trackers) && !Array.isArray(parsed.savedRoutes))) {
          addLog('Nieprawidłowy format pliku ustawień (.json).', 'error');
          return;
        }

        // Stop any active timers cleanly before applying imported state
        (Object.values(simulationTimersRef.current) as ReturnType<typeof setTimeout>[]).forEach(timer => clearTimeout(timer));
        simulationTimersRef.current = {};

        if (parsed.config && typeof parsed.config === 'object') {
          setConfig(prev => {
            const merged = {
              ...DEFAULT_CONFIG,
              ...prev,
              ...parsed.config
            };
            return {
              ...merged,
              httpMethod: merged.httpMethod === 'POST' ? 'POST' : 'GET'
            };
          });
        }

        if (typeof parsed.globalPrefix === 'string') {
          setGlobalPrefix(parsed.globalPrefix);
        }
        if (typeof parsed.globalSuffix === 'string') {
          setGlobalSuffix(parsed.globalSuffix);
        }
        if (typeof parsed.githubRepoUrl === 'string') {
          setGithubRepoUrl(parsed.githubRepoUrl);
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
            const route: Waypoint[] = Array.isArray(item.route) ? item.route : [];
            const resolvedTier = isBatteryTier(item.batteryTier)
              ? item.batteryTier
              : (typeof item.battery === 'number' && item.battery < 100
                  ? inferBatteryTier(item.battery)
                  : 'high');
            const tierRange = BATTERY_TIER_RANGES[resolvedTier];
            const hasValidBattery =
              typeof item.battery === 'number' &&
              Number.isFinite(item.battery) &&
              item.battery >= tierRange.min &&
              item.battery <= tierRange.max;
            const fallbackBatteryState = createTrackerBatteryState(resolvedTier);
            const battery = hasValidBattery
              ? clampBatteryToTier(item.battery, resolvedTier)
              : fallbackBatteryState.battery;
            const batteryStart =
              typeof item.batteryStart === 'number' &&
              Number.isFinite(item.batteryStart) &&
              item.batteryStart >= tierRange.min &&
              item.batteryStart <= tierRange.max
                ? clampBatteryToTier(item.batteryStart, resolvedTier)
                : battery;

            return {
              uid: createTrackerUid(),
              id: typeof item.id === 'string' && item.id.trim() ? item.id : buildTrackerId(idx, parsed.globalPrefix || '', parsed.globalSuffix || ''),
              name: typeof item.name === 'string' ? item.name : `Tracker ${idx + 1}`,
              route,
              savedRouteId: item.savedRouteId,
              gpxFileName: item.gpxFileName,
              currentIndex: 0,
              isRunning: false,
              isWaitingToLoop: false,
              lastSentTime: null,
              color: item.color || TRACKER_COLORS[idx % TRACKER_COLORS.length],
              speedMultiplier: typeof item.speedMultiplier === 'number' && item.speedMultiplier > 0 ? item.speedMultiplier : 1,
              battery,
              batteryTier: resolvedTier,
              batteryStart,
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
    
    setTrackers(prev => [
      ...prev,
      {
        uid: createTrackerUid(),
        id: newId,
        name: `Tracker ${idx + 1}`,
        route: [],
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: TRACKER_COLORS[prev.length % TRACKER_COLORS.length],
        speedMultiplier: 1,
        ...createTrackerBatteryState('high')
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
      savedRouteId: saved.id,
      gpxFileName: undefined,
      currentIndex: 0,
      isRunning: false,
      isWaitingToLoop: false
    } : t));
    setSelectedTrackerUid(trackerUid);
    addLog(`${target.name || target.id} ← ${saved.name} (${saved.route.length} pkt)`, 'success');
  };

  const unassignRouteFromTracker = (trackerUid: string) => {
    const target = trackers.find(t => t.uid === trackerUid);
    if (!target) return;
    if (simulationTimersRef.current[trackerUid]) {
      clearTimeout(simulationTimersRef.current[trackerUid]);
      delete simulationTimersRef.current[trackerUid];
    }
    setTrackers(prev => prev.map(t => t.uid === trackerUid ? {
      ...t,
      route: [],
      savedRouteId: undefined,
      gpxFileName: undefined,
      currentIndex: 0,
      isRunning: false,
      isWaitingToLoop: false
    } : t));
    addLog(`${target.name || target.id} — ${lang === 'pl' ? 'odpięto trasę' : 'route unassigned'}`, 'info');
  };

  const createTrackerWithSavedRoute = (routeId: string) => {
    if (trackers.length >= 10) {
      addLog("Maximum 10 trackers allowed in group.", 'error');
      return;
    }
    const saved = savedRoutes.find(r => r.id === routeId);
    if (!saved) return;

    const idx = trackers.length;
    const newUid = createTrackerUid();
    const newId = buildTrackerId(idx, globalPrefix, globalSuffix);
    const trackerName = saved.name.trim() || `Tracker ${idx + 1}`;

    setTrackers(prev => [
      ...prev,
      {
        uid: newUid,
        id: newId,
        name: trackerName,
        route: saved.route,
        savedRouteId: saved.id,
        currentIndex: 0,
        isRunning: false,
        isWaitingToLoop: false,
        lastSentTime: null,
        color: TRACKER_COLORS[prev.length % TRACKER_COLORS.length],
        speedMultiplier: 1,
        ...createTrackerBatteryState('high')
      }
    ]);
    setSelectedTrackerUid(newUid);
    addLog(`+ ${trackerName} (${newId}) ← ${saved.name} (${saved.route.length} pkt)`, 'success');
  };

  const handleTrackerRouteSelect = (uid: string, value: string) => {
    if (value.startsWith('saved:')) {
      assignSavedRouteToTracker(value.slice(6), uid);
    }
  };

  const handleUploadCollectionGpxFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const inputEl = event.target;
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      try {
        const waypoints = parseGpx(content);
        if (waypoints.length >= 2) {
          const routeName = file.name.replace(/\.gpx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Wczytana trasa';
          const distanceKm = calculateRouteDistanceKm(waypoints);

          const newRoute: SavedRoute = {
            id: `route_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`,
            name: routeName,
            route: waypoints,
            shapeType: 'imported',
            distanceKm,
            createdAt: new Date().toISOString(),
            sourceOrigin: 'local_file',
            gpxFileName: file.name
          };

          setSavedRoutes(prev => [newRoute, ...prev]);
          addLog(
            lang === 'pl'
              ? `Dodano trasę "${routeName}" (${waypoints.length} pkt, ${distanceKm.toFixed(2)} km) z pliku ${file.name} do kolekcji.`
              : `Added route "${routeName}" (${waypoints.length} pts, ${distanceKm.toFixed(2)} km) from ${file.name} to collection.`,
            'success'
          );
        } else {
          addLog(
            lang === 'pl'
              ? `Plik ${file.name} zawiera mniej niż 2 punkty GPX.`
              : `File ${file.name} contains fewer than 2 GPX waypoints.`,
            'error'
          );
        }
      } catch (err) {
        addLog(
          lang === 'pl'
            ? `Błąd podczas odczytu pliku GPX: ${(err as any)?.message || 'nieznany błąd'}`
            : `Error parsing GPX file: ${(err as any)?.message || 'unknown error'}`,
          'error'
        );
      } finally {
        inputEl.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleImportGithubRoutes = (imported: ImportedGithubRoutePayload[]) => {
    if (imported.length === 0) return;

    setSavedRoutes(prev => {
      const existingKeys = new Set(
        prev.map(r => (r.sourceRepo && r.sourcePath ? `${r.sourceRepo}:${r.sourcePath}` : r.name.toLowerCase()))
      );

      const newRoutes: SavedRoute[] = [];
      const updatedPrev = prev.map(r => {
        const match = imported.find(
          item => `${item.sourceRepo}:${item.sourcePath}` === `${r.sourceRepo}:${r.sourcePath}`
        );
        if (match) {
          return {
            ...r,
            route: match.route,
            distanceKm: match.distanceKm,
            shapeType: 'imported' as const,
            sourceOrigin: 'github' as const,
            sourceRepo: match.sourceRepo,
            sourcePath: match.sourcePath,
            gpxFileName: match.gpxFileName
          };
        }
        return r;
      });

      imported.forEach(item => {
        const key = `${item.sourceRepo}:${item.sourcePath}`;
        if (!existingKeys.has(key)) {
          newRoutes.push({
            id: `route_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`,
            name: item.name,
            route: item.route,
            shapeType: 'imported',
            distanceKm: item.distanceKm,
            createdAt: new Date().toISOString(),
            sourceOrigin: 'github',
            sourceRepo: item.sourceRepo,
            sourcePath: item.sourcePath,
            gpxFileName: item.gpxFileName
          });
        }
      });

      return [...newRoutes, ...updatedPrev];
    });

    setActiveTab('routes');
    addLog(
      lang === 'pl'
        ? `Zaimportowano ${imported.length} tras z GitHub (${imported[0]?.sourceRepo || 'repozytorium'}).`
        : `Imported ${imported.length} routes from GitHub (${imported[0]?.sourceRepo || 'repository'}).`,
      'success'
    );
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
    setEditingRouteId(null);
    setDrawingTargetUid(targetTrackerUid);
    if (targetTrackerUid) {
      setSelectedTrackerUid(targetTrackerUid);
    }
    setDrawingSegments([]);
    setSelectedSegmentId(null);
    setDrawingTool('freehand');
    setIsDrawingMode(true);
  };

  const handleEditSavedRoute = (route: SavedRoute) => {
    const segments =
      route.segments && route.segments.length > 0
        ? cloneDrawingSegments(route.segments)
        : waypointsToDrawingSegments(route.route);

    if (typeof route.densityLevel === 'number') {
      setDensityLevel(route.densityLevel);
    }

    const linkedTracker =
      (selectedTrackerUid && trackers.find(t => t.uid === selectedTrackerUid && t.savedRouteId === route.id)) ||
      trackers.find(t => t.savedRouteId === route.id) ||
      null;

    setEditingRouteId(route.id);
    setDrawingTargetUid(linkedTracker ? linkedTracker.uid : null);
    setDrawingSegments(segments);
    setSelectedSegmentId(segments.length > 0 ? segments[segments.length - 1].id : null);
    setDrawingTool('freehand');
    setIsDrawingMode(true);
    setDrawingFitNonce(n => n + 1);
  };

  const handleCloseDrawing = () => {
    setIsDrawingMode(false);
    setEditingRouteId(null);
    setDrawingSegments([]);
    setSelectedSegmentId(null);
    setShowSaveRouteModal(false);
  };

  const handleSelectDrawingTool = (nextTool: DrawingTool) => {
    if ((drawingTool === 'polyline' || drawingTool === 'freehand' || drawingTool === 'road') && nextTool !== drawingTool) {
      setDrawingSegments(prev =>
        prev.map(seg =>
          (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road') && !seg.isFinished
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
      if (last.type === 'road' && last.mode === 'click' && last.anchors.length > 1) {
        const nextAnchors = last.anchors.slice(0, -1);
        const counts = last.anchorPointCounts;
        const prevCount =
          counts && counts.length >= 2
            ? counts[counts.length - 2]
            : nextAnchors.length;
        return prev.map((seg, i) =>
          i === prev.length - 1 && seg.type === 'road'
            ? {
                ...seg,
                anchors: nextAnchors,
                points: seg.points.slice(0, Math.max(1, prevCount)),
                anchorPointCounts: counts ? counts.slice(0, -1) : undefined,
                isFinished: false
              }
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
        (seg.type === 'polyline' || seg.type === 'freehand' || seg.type === 'road') && !seg.isFinished
          ? { ...seg, isFinished: true }
          : seg
      )
    );
    const editingRoute = editingRouteId
      ? savedRoutes.find(r => r.id === editingRouteId)
      : null;
    const targetTracker = drawingTargetUid
      ? trackers.find(t => t.uid === drawingTargetUid)
      : null;
    const defaultName = editingRoute
      ? editingRoute.name
      : targetTracker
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
    const savedSegments = cloneDrawingSegments(drawingSegments);
    const shapeType = inferShapeType(drawingSegments);

    if (editingRouteId && savedRoutes.some(r => r.id === editingRouteId)) {
      const updatedRoute: SavedRoute = {
        ...(savedRoutes.find(r => r.id === editingRouteId) as SavedRoute),
        name: trimmedName,
        route: drawingPreviewWaypoints,
        shapeType,
        distanceKm: drawingPreviewDistanceKm,
        segments: savedSegments,
        densityLevel
      };

      setSavedRoutes(prev => prev.map(r => (r.id === editingRouteId ? updatedRoute : r)));

      const affectedTrackers = trackers.filter(t => t.savedRouteId === editingRouteId);
      affectedTrackers.forEach(t => {
        if (simulationTimersRef.current[t.uid]) {
          clearTimeout(simulationTimersRef.current[t.uid]);
          delete simulationTimersRef.current[t.uid];
        }
      });

      if (affectedTrackers.length > 0) {
        setTrackers(prev =>
          prev.map(t =>
            t.savedRouteId === editingRouteId
              ? {
                  ...t,
                  route: updatedRoute.route,
                  gpxFileName: undefined,
                  currentIndex: 0,
                  isRunning: false,
                  isWaitingToLoop: false
                }
              : t
          )
        );
      }

      addLog(`Zaktualizowano trasę "${trimmedName}" (${updatedRoute.route.length} pkt).`, 'success');
      setShowSaveRouteModal(false);
      setIsDrawingMode(false);
      setEditingRouteId(null);
      setDrawingSegments([]);
      return;
    }

    const newSavedRoute: SavedRoute = {
      id: `route_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`,
      name: trimmedName,
      route: drawingPreviewWaypoints,
      shapeType,
      distanceKm: drawingPreviewDistanceKm,
      createdAt: new Date().toISOString(),
      segments: savedSegments,
      densityLevel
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
    setEditingRouteId(null);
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

  const cycleTrackerBatteryTier = (uid: string) => {
    setTrackers(prev => prev.map(t => {
      if (t.uid !== uid) return t;
      const currentTier = t.batteryTier ?? inferBatteryTier(t.battery);
      const nextTier = getNextBatteryTier(currentTier);
      const nextBatteryState = createTrackerBatteryState(nextTier);
      return {
        ...t,
        ...nextBatteryState
      };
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
    setTrackers(prev => prev.map(t => {
      const tier = t.batteryTier ?? inferBatteryTier(t.battery);
      const resetBattery =
        typeof t.batteryStart === 'number'
          ? clampBatteryToTier(t.batteryStart, tier)
          : createTrackerBatteryState(tier).battery;
      return {
        ...t,
        isRunning: false,
        currentIndex: 0,
        isWaitingToLoop: false,
        batteryTier: tier,
        battery: resetBattery
      };
    }));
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
          
          const activeTier = tracker.batteryTier ?? inferBatteryTier(tracker.battery);
          const battery = computeNextSimulationBattery(
            activeTier,
            tracker.batteryStart,
            tracker.battery,
            tracker.currentIndex,
            tracker.route.length
          );

          let success = false;
          try {
            success = await sendLocationUpdate(
              configRef.current.serverUrl,
              tracker.id,
              point,
              speedKmh,
              bearing,
              battery,
              configRef.current.httpMethod
            );
          } catch (err: any) {
            success = false;
            if (tracker.currentIndex % 5 === 0) {
              addLog(`[${tracker.id}] Error (${configRef.current.serverUrl}): ${err?.message || 'Network error'}`, 'error');
            }
          }

          if (success) {
            setTrackers(prev => prev.map(t => (t.uid === key && t.isRunning) ? {
              ...t,
              battery,
              batteryTier: activeTier,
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
      <TourOverlay
        active={tourStep >= 0 && Boolean(TOUR_STEPS[tourStep])}
        stepIndex={tourStep}
        totalSteps={TOUR_STEPS.length}
        targetId={TOUR_STEPS[tourStep]?.targetId ?? null}
        tourRect={tourRect}
        title={TOUR_STEPS[tourStep] ? t(TOUR_STEPS[tourStep].translationKeyTitle) : ''}
        description={TOUR_STEPS[tourStep] ? t(TOUR_STEPS[tourStep].translationKeyDesc) : ''}
        finalTitle={t('tourStepFinalTitle')}
        finalDescription={t('tourStepFinalDesc')}
        onSkip={skipTour}
        onNext={nextTourStep}
        labels={{
          tourSkip: t('tourSkip'),
          tourNext: t('tourNext'),
          tourFinish: t('tourFinish')
        }}
      />

      {/* WELCOME MODAL */}
      <WelcomeModal
        open={showWelcomeModal}
        dontShowAgain={dontShowWelcomeAgain}
        onChangeDontShowAgain={setDontShowWelcomeAgain}
        onStartTour={startTour}
        onClose={handleCloseWelcome}
        labels={{
          welcomeTitle: t('welcomeTitle'),
          welcomeSubtitle: t('welcomeSubtitle'),
          welcomeFeat1: t('welcomeFeat1'),
          welcomeDesc1: t('welcomeDesc1'),
          welcomeFeat2: t('welcomeFeat2'),
          welcomeDesc2: t('welcomeDesc2'),
          welcomeFeat3: t('welcomeFeat3'),
          welcomeDesc3: t('welcomeDesc3'),
          checkDontShow: t('checkDontShow'),
          btnTutorial: t('btnTutorial'),
          btnStartApp: t('btnStartApp')
        }}
      />

      {/* SAVE DRAWN ROUTE MODAL */}
      <SaveRouteModal
        open={showSaveRouteModal}
        routeName={saveRouteNameInput}
        onChangeRouteName={setSaveRouteNameInput}
        pointCount={drawingPreviewWaypoints.length}
        distanceKm={drawingPreviewDistanceKm}
        hasTargetTracker={Boolean(drawingTargetUid && trackers.some((tr) => tr.uid === drawingTargetUid))}
        isEditing={Boolean(editingRouteId)}
        onConfirm={handleConfirmSaveRoute}
        onClose={() => setShowSaveRouteModal(false)}
        labels={{
          saveRouteModalTitle: t('saveRouteModalTitle'),
          saveRouteModalTitleEdit: t('saveRouteModalTitleEdit'),
          saveRouteModalDescTarget: t('saveRouteModalDescTarget'),
          saveRouteModalDescCollection: t('saveRouteModalDescCollection'),
          saveRouteModalDescEdit: t('saveRouteModalDescEdit'),
          labelRouteName: t('labelRouteName'),
          placeholderRouteName: t('placeholderRouteName'),
          btnCancel: t('btnCancel'),
          btnConfirmSaveRoute: t('btnConfirmSaveRoute'),
          btnConfirmEditRoute: t('btnConfirmEditRoute')
        }}
      />

      {/* GITHUB ROUTES IMPORT MODAL */}
      <GitHubImportModal
        isOpen={showGithubModal}
        onClose={() => setShowGithubModal(false)}
        savedRoutes={savedRoutes}
        defaultRepoUrl={githubRepoUrl}
        onSaveRepoUrl={(url) => setGithubRepoUrl(url)}
        onImportRoutes={handleImportGithubRoutes}
        lang={lang}
        labels={{
          githubModalTitle: t('githubModalTitle'),
          githubModalSubtitle: t('githubModalSubtitle'),
          labelGithubRepoUrl: t('labelGithubRepoUrl'),
          placeholderGithubRepoUrl: t('placeholderGithubRepoUrl'),
          btnFetchTree: t('btnFetchTree'),
          btnRefreshTree: t('btnRefreshTree'),
          githubTreeSearchPlaceholder: t('githubTreeSearchPlaceholder'),
          githubSelectAll: t('githubSelectAll'),
          githubSelectNew: t('githubSelectNew'),
          githubDeselectAll: t('githubDeselectAll'),
          githubSelectedCount: t('githubSelectedCount'),
          githubBtnImportSelected: t('githubBtnImportSelected'),
          githubImportProgress: t('githubImportProgress'),
          githubInCollection: t('githubInCollection'),
          githubPreviewTitle: t('githubPreviewTitle'),
          githubPreviewEmpty: t('githubPreviewEmpty'),
          githubPreviewLoading: t('githubPreviewLoading'),
          githubErrorRateLimit: t('githubErrorRateLimit'),
          githubErrorEmpty: t('githubErrorEmpty'),
          btnCancel: t('btnCancel')
        }}
      />

      {/* SHARE MODAL */}
      <ShareModal
        open={showShareModal}
        shareUrl={shareUrl}
        onCopy={copyShareLink}
        onClose={() => setShowShareModal(false)}
        labels={{
          shareModalTitle: t('shareModalTitle'),
          shareModalDesc: t('shareModalDesc'),
          labelShareUrl: t('labelShareUrl'),
          btnCopy: t('btnCopy'),
          btnClose: t('btnClose')
        }}
      />

      {/* DIAGNOSTIC ACTIVE OVERLAY BANNER */}
      {testModeActive && (
        <div
          className={cn(
            'absolute top-0 left-0 right-0 bg-[#171717] text-white px-4 py-2.5 flex justify-between items-center border-b border-black/10 shadow-md',
            UI_TOKENS.zIndex.diagnosticBanner
          )}
        >
          <div className="flex items-center gap-2.5 text-xs font-medium min-w-0">
            <ShieldAlert className="w-4 h-4 text-[#0070f3] shrink-0" />
            <span className="whitespace-nowrap">{t('diagActiveTitle')}</span>
            <span className="text-[#888888]">·</span>
            <span className="font-mono text-[11px] text-zinc-300 truncate">
              {config.serverUrl} ({activeTestDeviceId})
            </span>
          </div>
          <Button
            variant="outline"
            size="xs"
            onClick={handleToggleTestMode}
            className="px-3 bg-white text-[#171717] hover:bg-zinc-100 border-transparent"
          >
            {t('btnStopTest')}
          </Button>
        </div>
      )}

      {/* SIDEBAR / CONTROL PANEL */}
      <div
        className={cn(
          'w-full md:w-[440px] shrink-0 flex flex-col bg-white border-r border-[#eaeaea] z-10 transition-opacity',
          testModeActive ? 'opacity-25 pointer-events-none' : 'opacity-100'
        )}
      >
        {/* Top Bar */}
        <div className="h-14 px-4 border-b border-[#eaeaea] bg-white flex justify-between items-center shrink-0 relative z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/obraz_615bab60.png"
                alt="Horyzont GPX"
                className="w-full h-full object-contain"
              />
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
            <HintTooltip
              title={t('hintShowTutorial')}
              side="bottom"
              align="right"
              icon={<HelpCircle className="w-3.5 h-3.5 text-[#60a5fa] shrink-0" />}
            >
              <Button
                variant="outline"
                size="iconSm"
                onClick={startTour}
                aria-label={t('hintShowTutorial')}
                className="text-[#666666] hover:text-[#171717]"
              >
                <HelpCircle className="w-4 h-4" />
              </Button>
            </HintTooltip>
            <Button
              variant="outline"
              size="xs"
              onClick={toggleLanguage}
              className="px-2.5 py-1.5 text-[#666666] hover:text-[#171717]"
              title={lang === 'pl' ? 'Switch to English' : 'Przełącz na polski'}
            >
              <Languages className="w-3.5 h-3.5" />
              <span className="text-[11px] font-mono font-medium uppercase">{lang}</span>
            </Button>
          </div>
        </div>

        {/* Segmented Navigation Tabs */}
        <div className="px-4 py-2.5 border-b border-[#eaeaea] bg-[#fafafa] shrink-0">
          <SegmentedTabs
            value={activeTab}
            onChange={setActiveTab}
            items={[
              {
                id: 'fleet',
                elementId: 'tour-fleet-tab',
                label: t('tabFleet'),
                icon: <Users className="w-3.5 h-3.5 shrink-0" />,
                badge: trackers.length
              },
              {
                id: 'routes',
                label: t('tabRoutes'),
                icon: <RouteIcon className="w-3.5 h-3.5 shrink-0" />,
                badge: savedRoutes.length > 0 ? savedRoutes.length : undefined
              },
              {
                id: 'config',
                elementId: 'tour-server-config',
                label: t('tabServer'),
                icon: <Settings className="w-3.5 h-3.5 shrink-0" />
              },
              {
                id: 'logs',
                label: t('tabLogs'),
                icon: <Terminal className="w-3.5 h-3.5 shrink-0" />,
                badge: logs.length > 0 ? logs.length : undefined
              }
            ]}
          />
        </div>

        {/* Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#fafafa]">
          {/* FLEET MANAGEMENT TAB */}
          {activeTab === 'fleet' && (
            <div className="space-y-3.5">
              <div className="flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <CardTitle>{t('fleetTitle')}</CardTitle>
                  <CardDescription className="mt-0.5">{t('fleetSubtitle')}</CardDescription>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={addTracker}
                  disabled={trackers.length >= 10}
                >
                  <Plus className="w-3.5 h-3.5" /> {t('btnAddTracker')}
                </Button>
              </div>

              {/* Synchronized Global Prefix & Suffix + Quick Settings Export/Import */}
              <Card id="tour-fleet-prefix" className="p-3.5 space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <FieldLabel>{t('labelGlobalPrefix')}</FieldLabel>
                    <Input
                      type="text"
                      mono
                      value={globalPrefix}
                      onChange={(e) => handleGlobalPrefixChange(e.target.value)}
                      placeholder={t('placeholderPrefix')}
                    />
                  </div>
                  <div>
                    <FieldLabel>{t('labelGlobalSuffix')}</FieldLabel>
                    <Input
                      type="text"
                      mono
                      value={globalSuffix}
                      onChange={(e) => handleGlobalSuffixChange(e.target.value)}
                      placeholder={t('placeholderSuffix')}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-[#eaeaea]">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportSettings}
                    title={t('titleExportJson')}
                  >
                    <Download className="w-3.5 h-3.5 text-[#666666]" />
                    {t('btnExportJson')}
                  </Button>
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
              </Card>

              {/* Tracker Cards List */}
              <div className="space-y-2.5">
                {trackers.map((tracker, idx) => {
                  const linkedSavedRoute = tracker.savedRouteId
                    ? savedRoutes.find((r) => r.id === tracker.savedRouteId)
                    : undefined;
                  return (
                    <TrackerCard
                      key={tracker.uid}
                      tracker={tracker}
                      index={idx}
                      isSelected={selectedTrackerUid === tracker.uid}
                      isDrawingTarget={isDrawingMode && drawingTargetUid === tracker.uid}
                      savedRoutes={savedRoutes}
                      lang={lang}
                      onSelect={() =>
                        setSelectedTrackerUid((prev) => (prev === tracker.uid ? null : tracker.uid))
                      }
                      onToggleRunning={() => toggleTrackerRunning(tracker.uid)}
                      onCycleBatteryTier={() => cycleTrackerBatteryTier(tracker.uid)}
                      onToggleCollapsed={() => toggleTrackerCollapsed(tracker.uid)}
                      onStartDrawing={() => handleStartDrawing(tracker.uid)}
                      onEditSavedRoute={
                        linkedSavedRoute ? () => handleEditSavedRoute(linkedSavedRoute) : undefined
                      }
                      onRemove={() => removeTracker(tracker.uid)}
                      onUpdateField={(field, value) => updateTrackerField(tracker.uid, field, value)}
                      onSelectRoute={(value) => handleTrackerRouteSelect(tracker.uid, value)}
                      labels={{
                        statusTransmittingLower: t('statusTransmittingLower'),
                        statusReady: t('statusReady'),
                        statusNoRoute: t('statusNoRoute'),
                        btnPause: t('btnPause'),
                        btnStart: t('btnStart'),
                        titleExpandCard: t('titleExpandCard'),
                        titleCollapseCard: t('titleCollapseCard'),
                        titleDeleteTracker: t('titleDeleteTracker'),
                        placeholderTrackerName: t('placeholderTrackerName'),
                        placeholderDeviceId: t('placeholderDeviceId'),
                        btnDrawRoute: t('btnDrawRoute'),
                        btnEditRoute: t('btnEditRoute'),
                        labelPresetGpx: t('labelPresetGpx'),
                        selectPlaceholder: t('selectPlaceholder'),
                        savedRoutesGroupLabel: t('savedRoutesGroupLabel'),
                        tooltipTrackerSpeed: t('tooltipTrackerSpeed'),
                        labelTrackerSpeed: t('labelTrackerSpeed'),
                        batteryTitlePrefix: t('batteryTitlePrefix'),
                        batteryTierHigh: t('batteryTierHigh'),
                        batteryTierMedium: t('batteryTierMedium'),
                        batteryTierLow: t('batteryTierLow'),
                        batteryClickHint: t('batteryClickHint')
                      }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* CONFIG TAB */}
          {activeTab === 'config' && (
            <ServerConfigTab
              config={config}
              activeTestDeviceId={activeTestDeviceId}
              onChangeConfig={setConfig}
              onApplyServerUrl={handleApplyServerUrl}
              onShareConfig={handleShareConfig}
              onToggleTestMode={handleToggleTestMode}
              onExportSettings={handleExportSettings}
              onImportSettings={handleImportSettings}
              labels={{
                sectionServer: t('sectionServer'),
                serverSectionSubtitle: t('serverSectionSubtitle'),
                labelServerUrl: t('labelServerUrl'),
                tooltipServerUrl: t('tooltipServerUrl'),
                labelHttpMethod: t('labelHttpMethod'),
                tooltipHttpMethod: t('tooltipHttpMethod'),
                httpMethodGetDesc: t('httpMethodGetDesc'),
                httpMethodPostDesc: t('httpMethodPostDesc'),
                btnApplyServer: t('btnApplyServer'),
                btnCheckingServer: t('btnCheckingServer'),
                serverUrlPendingHint: t('serverUrlPendingHint'),
                serverConnectedPrefix: t('serverConnectedPrefix'),
                serverFailedPrefix: t('serverFailedPrefix'),
                labelInterval: t('labelInterval'),
                tooltipInterval: t('tooltipInterval'),
                labelSpeed: t('labelSpeed'),
                tooltipSpeed: t('tooltipSpeed'),
                btnShare: t('btnShare'),
                btnDiagnostic: t('btnDiagnostic'),
                backupTitle: t('backupTitle'),
                backupDesc: t('backupDesc'),
                btnExportJson: t('btnExportJson'),
                btnImportJson: t('btnImportJson'),
                authorCredit: t('authorCredit')
              }}
            />
          )}

          {/* ROUTES COLLECTION TAB */}
          {activeTab === 'routes' && (
            <RoutesCollectionTab
              savedRoutes={savedRoutes}
              trackers={trackers}
              selectedTrackerUid={selectedTrackerUid}
              canCreateTracker={trackers.length < 10}
              onStartDrawing={handleStartDrawing}
              onEditRoute={handleEditSavedRoute}
              onRenameRoute={handleRenameSavedRoute}
              onAssignRouteToTracker={assignSavedRouteToTracker}
              onUnassignRouteFromTracker={unassignRouteFromTracker}
              onCreateTrackerWithRoute={createTrackerWithSavedRoute}
              onDownloadRouteGpx={handleDownloadSavedRouteGpx}
              onDeleteRoute={handleDeleteSavedRoute}
              onOpenGithubImport={() => setShowGithubModal(true)}
              onUploadGpxFile={handleUploadCollectionGpxFile}
              labels={{
                routesTabTitle: t('routesTabTitle'),
                routesTabSubtitle: t('routesTabSubtitle'),
                btnDrawNewRoute: t('btnDrawNewRoute'),
                btnImportGithub: t('btnImportGithub'),
                btnImportGpxFile: t('btnImportGpxFile'),
                routesEmptyTitle: t('routesEmptyTitle'),
                routesEmptyDesc: t('routesEmptyDesc'),
                ctxAssignToTracker: t('ctxAssignToTracker'),
                ctxCreateTrackerWithRoute: t('ctxCreateTrackerWithRoute'),
                ctxUnassignFromTracker: t('ctxUnassignFromTracker'),
                ctxRightClickHint: t('ctxRightClickHint'),
                btnEditRoute: t('btnEditRoute'),
                btnDownloadGpx: t('btnDownloadGpx'),
                btnDeleteRoute: t('btnDeleteRoute'),
                shapeFreehand: t('shapeFreehand'),
                shapePolyline: t('shapePolyline'),
                shapeEllipse: t('shapeEllipse'),
                shapeRoad: t('shapeRoad'),
                shapeMixed: t('shapeMixed'),
                shapeImported: t('shapeImported'),
                roadProfileCar: t('roadProfileCar'),
                roadProfileBike: t('roadProfileBike'),
                roadProfileFoot: t('roadProfileFoot'),
                githubOriginLabel: t('githubOriginLabel'),
                localFileOriginLabel: t('localFileOriginLabel')
              }}
            />
          )}

          {/* LOGS TAB */}
          {activeTab === 'logs' && (
            <LogsTab
              logs={logs}
              onClearLogs={() => setLogs([])}
              labels={{
                labelConsole: t('labelConsole'),
                btnClear: t('btnClear'),
                textNoLogs: t('textNoLogs')
              }}
            />
          )}
        </div>

        {/* Master Footer Controls */}
        <div className="p-4 border-t border-[#eaeaea] bg-white z-20 space-y-3 shrink-0" id="tour-controls">
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-[#666666] font-medium">{t('labelGroupProgress')}</span>
              <span className="font-mono tabular-nums text-[#171717] font-medium">
                {currentWaypointsSum} / {totalWaypointsSum} pkt
              </span>
            </div>
            <div className="w-full bg-[#f4f4f5] h-1.5 rounded-full overflow-hidden">
              <div
                className={cn(
                  'h-full transition-all duration-300 ease-out',
                  anyRunning ? 'bg-[#0070f3]' : 'bg-[#171717]'
                )}
                style={{
                  width: `${totalWaypointsSum > 0 ? (currentWaypointsSum / totalWaypointsSum) * 100 : 0}%`
                }}
              />
            </div>
          </div>

          <div className="flex gap-2">
            <Button
              variant={config.isLooping ? 'accentSoft' : 'outline'}
              size="md"
              onClick={() => setConfig((prev) => ({ ...prev, isLooping: !prev.isLooping }))}
              className="px-3 py-2"
              title={t('btnLoop')}
            >
              <Repeat className="w-4 h-4" />
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={anyRunning ? stopAllTrackers : startAllTrackers}
              className={cn(
                'flex-1 py-2',
                anyRunning && 'bg-amber-600 hover:bg-amber-700'
              )}
            >
              {anyRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {anyRunning ? t('btnStopAll') : t('btnStartAll')}
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={stopAllTrackers}
              className="px-3.5 py-2 text-[#666666] hover:text-[#171717]"
              title={t('btnReset')}
            >
              <Square className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* MAIN MAP AREA */}
      <div className="flex-1 min-h-[320px] relative bg-[#f5f5f5] transition-opacity opacity-100" id="tour-map-area">
        {(() => {
          const drawingTarget = drawingTargetUid
            ? trackers.find((tr) => tr.uid === drawingTargetUid) || null
            : null;
          const editingRoute = editingRouteId
            ? savedRoutes.find((r) => r.id === editingRouteId) || null
            : null;
          const drawingColor = drawingTarget?.color || '#0070f3';

          return (
            <>
              <SimulationMap
                trackers={trackers}
                globalSpeedMultiplier={config.speedMultiplier}
                focusedTrackerId={selectedTrackerUid}
                onClearFocus={() => setSelectedTrackerUid(null)}
                onSelectTracker={(uid) => setSelectedTrackerUid((prev) => (prev === uid ? null : uid))}
                isDrawingMode={isDrawingMode}
                drawingTool={drawingTool}
                onSelectDrawingTool={handleSelectDrawingTool}
                roadProfile={roadProfile}
                drawingSegments={drawingSegments}
                drawingSpacingMeters={drawingSpacingMeters}
                drawingColor={drawingColor}
                selectedSegmentId={selectedSegmentId}
                onSelectSegment={setSelectedSegmentId}
                onChangeDrawingSegments={setDrawingSegments}
                onChangeSegmentDensityFactor={handleChangeSegmentDensityFactor}
                onDeleteSegment={handleDeleteDrawingSegment}
                onRoadStatusChange={setRoadStatus}
                drawingFitNonce={drawingFitNonce}
              />

              {/* Drawing Target Pill Banner */}
              {isDrawingMode && (
                <DrawingTargetBanner
                  color={drawingColor}
                  targetName={drawingTarget ? drawingTarget.name || drawingTarget.id : null}
                  editingRouteName={editingRoute ? editingRoute.name : null}
                  labels={{
                    drawModeBannerTarget: t('drawModeBannerTarget'),
                    drawModeBannerCollection: t('drawModeBannerCollection'),
                    drawModeBannerEdit: t('drawModeBannerEdit')
                  }}
                />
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
                  roadProfile={roadProfile}
                  onChangeRoadProfile={setRoadProfile}
                  roadStatus={roadStatus}
                  labels={{
                    toolCursor: t('toolCursor'),
                    toolFreehand: t('toolFreehand'),
                    toolRoad: t('toolRoad'),
                    toolRoadHint: t('toolRoadHint'),
                    toolPolyline: t('toolPolyline'),
                    toolEllipse: t('toolEllipse'),
                    toolEraser: t('toolEraser'),
                    toolEraserHint: t('toolEraserHint'),
                    toolUndo: t('toolUndo'),
                    toolClear: t('toolClear'),
                    btnSaveRoute: t('btnSaveRoute'),
                    btnCloseDraw: t('btnCloseDraw'),
                    labelRoadProfile: t('labelRoadProfile'),
                    roadProfileCar: t('roadProfileCar'),
                    roadProfileBike: t('roadProfileBike'),
                    roadProfileFoot: t('roadProfileFoot'),
                    roadGridLoading: t('roadGridLoading'),
                    roadRoutingLoading: t('roadRoutingLoading'),
                    roadZoomHint: t('roadZoomHint'),
                    roadNoMatchHint: t('roadNoMatchHint'),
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

        {/* Bottom-Left Map Navigation Instruction Pill */}
        <div className="absolute bottom-4 left-4 z-[400] pointer-events-none hidden sm:flex items-center gap-2 bg-white/92 backdrop-blur-md border border-[#eaeaea] px-3.5 py-1.5 rounded-lg shadow-sm text-[11px] font-medium text-[#666666]">
          {isDrawingMode ? (
            <>
              <Plus className="w-4 h-4 text-[#0070f3] stroke-[2.5] shrink-0" />
              <span><strong className="font-semibold text-[#171717]">LPM</strong> rysuje / dodaje punkty</span>
              <span className="text-[#d1d1d6]">·</span>
              <Hand className="w-3.5 h-3.5 text-[#0070f3] shrink-0" />
              <span><strong className="font-semibold text-[#171717]">PPM</strong> przesuwa mapę</span>
              <span className="text-[#d1d1d6]">·</span>
              <span><strong className="font-semibold text-[#171717]">Esc / PPM</strong> przerywa</span>
            </>
          ) : (
            <>
              <Hand className="w-3.5 h-3.5 text-[#0070f3] shrink-0" />
              <span>Przytrzymaj <strong className="font-semibold text-[#171717]">LPM</strong> porusza mapą · <strong className="font-semibold text-[#171717]">Klik</strong> zaznacza obiekty</span>
            </>
          )}
        </div>

        {/* Overlay Container: Status & HUD Logs */}
        <div className="absolute top-4 right-4 z-[400] pointer-events-none flex flex-col items-end gap-2">
          <MapHudOverlay
            anyRunning={anyRunning}
            runningCount={runningCount}
            totalTrackers={trackers.length}
            isLooping={config.isLooping}
            logs={logs}
            labels={{
              hudActiveObjects: t('hudActiveObjects'),
              hudTransmitting: t('hudTransmitting'),
              hudIdle: t('hudIdle'),
              loopTitle: t('loopTitle'),
              on: t('on'),
              off: t('off')
            }}
          />
        </div>
      </div>
    </div>
  );
};

export default App;