/**
 * Central UI & UX Design System Tokens for Horyzont GPX.
 * Single source of truth for surfaces, borders, typography, elevations,
 * z-index layering, and interactive map/drawing geometries.
 */

export const cn = (...classes: Array<string | false | null | undefined>): string =>
  classes.filter(Boolean).join(' ');

export const UI_TOKENS = {
  colors: {
    canvas: '#fafafa',
    surface: '#ffffff',
    surfaceMuted: '#f4f4f5',
    border: '#eaeaea',
    borderStrong: '#d4d4d8',
    textPrimary: '#171717',
    textSecondary: '#666666',
    textMuted: '#888888',
    textSubtle: '#a1a1aa',
    accent: '#0070f3',
    accentSoft: '#eff6ff',
    accentBorder: '#dbeafe',
    danger: '#ef4444',
    success: '#059669',
    warning: '#d97706'
  },
  elevation: {
    card: 'shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
    selectedCard: 'shadow-[3px_3px_0px_0px_#000000]',
    floatingPanel: 'shadow-[0_4px_16px_rgba(0,0,0,0.08)]',
    toolbar: 'shadow-[0_12px_32px_rgba(0,0,0,0.14)]',
    popover: 'shadow-[0_12px_32px_rgba(0,0,0,0.16)]',
    tooltip: 'shadow-[0_8px_24px_rgba(0,0,0,0.2)]',
    modal: 'shadow-[0_20px_60px_rgba(0,0,0,0.16)]'
  },
  zIndex: {
    mapHud: 'z-10',
    drawingBanner: 'z-[1100]',
    drawingToolbar: 'z-[1200]',
    diagnosticBanner: 'z-[3000]',
    modal: 'z-[4000]',
    saveRouteModal: 'z-[4500]',
    contextMenu: 'z-[4500]',
    tour: 'z-[5000]'
  }
} as const;

export const MAP_INTERACTION_TOKENS = {
  snapThresholdPx: 16,
  eraserHitWeightPx: 18,
  eraserDotHitRadiusPx: 14,
  ringMinDiameterPx: 70,
  ringMaxDiameterPx: 150,
  ringRimHitTolerancePx: 8,
  ringMinInteractivePx: 7,
  ringDefaultHandleAngleRad: -Math.PI / 4,
  roadSnapThresholdPx: 26,
  roadGridMinZoom: 13,
  keyNodeRadius: {
    default: 5.8,
    junction: 7.5,
    snapped: 9.5
  },
  gpxDotRadius: 3,
  strokeColor: {
    accent: '#0070f3',
    neutral: '#171717',
    muted: '#52525b',
    junctionFill: '#fde047',
    danger: '#ef4444'
  }
} as const;
