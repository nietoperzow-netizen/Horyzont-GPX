import React from 'react';
import {
  Copy,
  GraduationCap,
  Link as LinkIcon,
  MapPin,
  PartyPopper,
  Radio,
  Route as RouteIcon,
  Users
} from 'lucide-react';
import { Button, Dialog, FieldLabel, Input, UI_TOKENS, cn } from './ui';

interface WelcomeModalProps {
  open: boolean;
  dontShowAgain: boolean;
  onChangeDontShowAgain: (checked: boolean) => void;
  onStartTour: () => void;
  onClose: () => void;
  labels: {
    welcomeTitle: string;
    welcomeSubtitle: string;
    welcomeFeat1: string;
    welcomeDesc1: string;
    welcomeFeat2: string;
    welcomeDesc2: string;
    welcomeFeat3: string;
    welcomeDesc3: string;
    checkDontShow: string;
    btnTutorial: string;
    btnStartApp: string;
  };
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  open,
  dontShowAgain,
  onChangeDontShowAgain,
  onStartTour,
  onClose,
  labels
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="lg" className="flex flex-col gap-5">
    <div className="flex items-center gap-3 pr-6">
      <div className="w-10 h-10 flex items-center justify-center shrink-0">
        <img
          src="/assets/aistudio/obraz_615bab60.png"
          alt="Horyzont GPX"
          className="w-full h-full object-contain"
        />
      </div>
      <div>
        <h2 className="text-base font-semibold text-[#171717] tracking-tight">
          {labels.welcomeTitle}
        </h2>
        <span className="text-xs font-mono text-[#666666]">{labels.welcomeSubtitle}</span>
      </div>
    </div>

    <div className="divide-y divide-[#eaeaea] border border-[#eaeaea] rounded-lg overflow-hidden bg-white">
      <div className="p-3.5 flex items-start gap-3">
        <MapPin className="w-4 h-4 text-[#0070f3] mt-0.5 flex-shrink-0" />
        <div>
          <h4 className="text-xs font-semibold text-[#171717]">{labels.welcomeFeat1}</h4>
          <p className="text-xs text-[#666666] mt-0.5">{labels.welcomeDesc1}</p>
        </div>
      </div>
      <div className="p-3.5 flex items-start gap-3">
        <Users className="w-4 h-4 text-[#171717] mt-0.5 flex-shrink-0" />
        <div>
          <h4 className="text-xs font-semibold text-[#171717]">{labels.welcomeFeat2}</h4>
          <p className="text-xs text-[#666666] mt-0.5">{labels.welcomeDesc2}</p>
        </div>
      </div>
      <div className="p-3.5 flex items-start gap-3">
        <Radio className="w-4 h-4 text-[#059669] mt-0.5 flex-shrink-0" />
        <div>
          <h4 className="text-xs font-semibold text-[#171717]">{labels.welcomeFeat3}</h4>
          <p className="text-xs text-[#666666] mt-0.5">{labels.welcomeDesc3}</p>
        </div>
      </div>
    </div>

    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          id="dontShow"
          checked={dontShowAgain}
          onChange={(e) => onChangeDontShowAgain(e.target.checked)}
          className="rounded border-[#d4d4d8] text-[#171717] focus:ring-0"
        />
        <label htmlFor="dontShow" className="text-xs text-[#666666] cursor-pointer">
          {labels.checkDontShow}
        </label>
      </div>

      <div className="flex gap-2.5">
        <Button variant="outline" onClick={onStartTour} className="flex-1 py-2.5">
          <GraduationCap className="w-4 h-4 text-[#666666]" />
          {labels.btnTutorial}
        </Button>
        <Button variant="primary" onClick={onClose} className="flex-[2] py-2.5">
          {labels.btnStartApp}
        </Button>
      </div>
    </div>
  </Dialog>
);

interface SaveRouteModalProps {
  open: boolean;
  routeName: string;
  onChangeRouteName: (name: string) => void;
  pointCount: number;
  distanceKm: number;
  hasTargetTracker: boolean;
  isEditing?: boolean;
  onConfirm: (e: React.FormEvent) => void;
  onClose: () => void;
  labels: {
    saveRouteModalTitle: string;
    saveRouteModalTitleEdit: string;
    saveRouteModalDescTarget: string;
    saveRouteModalDescCollection: string;
    saveRouteModalDescEdit: string;
    labelRouteName: string;
    placeholderRouteName: string;
    btnCancel: string;
    btnConfirmSaveRoute: string;
    btnConfirmEditRoute: string;
  };
}

export const SaveRouteModal: React.FC<SaveRouteModalProps> = ({
  open,
  routeName,
  onChangeRouteName,
  pointCount,
  distanceKm,
  hasTargetTracker,
  isEditing = false,
  onConfirm,
  onClose,
  labels
}) => (
  <Dialog
    open={open}
    onClose={onClose}
    maxWidth="md"
    zIndexClass={UI_TOKENS.zIndex.saveRouteModal}
  >
    <form onSubmit={onConfirm} className="space-y-4">
      <div className="flex items-center gap-3 pr-6">
        <div className="w-9 h-9 bg-[#fafafa] border border-[#eaeaea] rounded-lg flex items-center justify-center">
          <RouteIcon className="w-4 h-4 text-[#171717]" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-[#171717] tracking-tight">
            {isEditing ? labels.saveRouteModalTitleEdit : labels.saveRouteModalTitle}
          </h2>
          <p className="text-[11px] font-mono tabular-nums text-[#666666]">
            {pointCount} pkt · {distanceKm.toFixed(2)} km
          </p>
        </div>
      </div>

      <p className="text-xs text-[#666666] leading-relaxed">
        {isEditing
          ? labels.saveRouteModalDescEdit
          : hasTargetTracker
            ? labels.saveRouteModalDescTarget
            : labels.saveRouteModalDescCollection}
      </p>

      <div>
        <FieldLabel className="mb-1.5">{labels.labelRouteName}</FieldLabel>
        <Input
          type="text"
          autoFocus
          inputSize="md"
          value={routeName}
          onChange={(e) => onChangeRouteName(e.target.value)}
          placeholder={labels.placeholderRouteName}
        />
      </div>

      <div className="flex gap-2.5 pt-1">
        <Button variant="outline" size="md" onClick={onClose}>
          {labels.btnCancel}
        </Button>
        <Button type="submit" variant="primary" size="md" className="flex-1">
          {isEditing ? labels.btnConfirmEditRoute : labels.btnConfirmSaveRoute}
        </Button>
      </div>
    </form>
  </Dialog>
);

interface ShareModalProps {
  open: boolean;
  shareUrl: string;
  onCopy: () => void;
  onClose: () => void;
  labels: {
    shareModalTitle: string;
    shareModalDesc: string;
    labelShareUrl: string;
    btnCopy: string;
    btnClose: string;
  };
}

export const ShareModal: React.FC<ShareModalProps> = ({
  open,
  shareUrl,
  onCopy,
  onClose,
  labels
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="md">
    <div className="flex items-center gap-3 mb-3 pr-6">
      <div className="w-9 h-9 bg-[#fafafa] border border-[#eaeaea] rounded-lg flex items-center justify-center">
        <LinkIcon className="w-4 h-4 text-[#171717]" />
      </div>
      <h2 className="text-base font-semibold text-[#171717] tracking-tight">
        {labels.shareModalTitle}
      </h2>
    </div>
    <p className="text-xs text-[#666666] mb-4 leading-relaxed">{labels.shareModalDesc}</p>
    <div className="mb-5">
      <FieldLabel className="mb-1.5">{labels.labelShareUrl}</FieldLabel>
      <Input
        type="text"
        readOnly
        inputSize="md"
        mono
        variant="subtle"
        value={shareUrl}
        className="select-all"
        onClick={(e) => e.currentTarget.select()}
      />
    </div>
    <div className="flex gap-2.5">
      <Button variant="primary" size="md" onClick={onCopy} className="flex-1">
        <Copy className="w-3.5 h-3.5" /> {labels.btnCopy}
      </Button>
      <Button variant="outline" size="md" onClick={onClose}>
        {labels.btnClose}
      </Button>
    </div>
  </Dialog>
);

interface TourOverlayProps {
  active: boolean;
  stepIndex: number;
  totalSteps: number;
  targetId: string | null;
  tourRect: DOMRect | null;
  title: string;
  description: string;
  finalTitle: string;
  finalDescription: string;
  onSkip: () => void;
  onNext: () => void;
  labels: {
    tourSkip: string;
    tourNext: string;
    tourFinish: string;
  };
}

export const TourOverlay: React.FC<TourOverlayProps> = ({
  active,
  stepIndex,
  totalSteps,
  targetId,
  tourRect,
  title,
  description,
  finalTitle,
  finalDescription,
  onSkip,
  onNext,
  labels
}) => {
  if (!active) return null;

  return (
    <div className={cn('fixed inset-0 pointer-events-none', UI_TOKENS.zIndex.tour)}>
      {tourRect && targetId && (() => {
        const tooltipWidth = 320;
        const estimatedHeight = 195;
        const placeAbove =
          tourRect.bottom + estimatedHeight + 20 > window.innerHeight &&
          tourRect.top - estimatedHeight - 16 > 16;
        const top = placeAbove
          ? Math.max(16, tourRect.top - estimatedHeight - 12)
          : Math.min(
              Math.max(16, tourRect.bottom + 14),
              Math.max(16, window.innerHeight - estimatedHeight - 16)
            );
        const left = Math.min(
          Math.max(
            16,
            tourRect.left + tooltipWidth > window.innerWidth
              ? tourRect.right - tooltipWidth
              : tourRect.left
          ),
          Math.max(16, window.innerWidth - tooltipWidth - 16)
        );
        return (
          <>
            <div
              className="absolute transition-all duration-200 ease-out"
              style={{
                top: tourRect.top,
                left: tourRect.left,
                width: tourRect.width,
                height: tourRect.height,
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
                borderRadius: '8px'
              }}
            />
            <div
              className="absolute border-2 border-[#0070f3] rounded-lg transition-all duration-200 ease-out"
              style={{
                top: tourRect.top - 4,
                left: tourRect.left - 4,
                width: tourRect.width + 8,
                height: tourRect.height + 8
              }}
            />
            <div
              className="absolute pointer-events-auto bg-white border border-[#eaeaea] p-5 rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.16)] w-80 flex flex-col gap-3 transition-all duration-200 z-[5001]"
              style={{ top, left }}
            >
              <div className="flex justify-between items-start gap-2">
                <h3 className="text-sm font-semibold text-[#171717]">{title}</h3>
                <span className="text-[11px] font-mono tabular-nums text-[#666666] whitespace-nowrap">
                  {stepIndex + 1} / {totalSteps}
                </span>
              </div>
              <p className="text-xs text-[#666666] leading-relaxed">{description}</p>
              <div className="flex justify-between items-center pt-2 border-t border-[#eaeaea]">
                <button
                  type="button"
                  onClick={onSkip}
                  className="text-xs text-[#666666] hover:text-[#171717] font-medium whitespace-nowrap cursor-pointer"
                >
                  {labels.tourSkip}
                </button>
                <Button variant="primary" size="sm" onClick={onNext}>
                  {stepIndex === totalSteps - 1 ? labels.tourFinish : labels.tourNext}
                </Button>
              </div>
            </div>
          </>
        );
      })()}

      {targetId === null && (
        <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center pointer-events-auto p-4">
          <div
            className={cn(
              'bg-white border border-[#eaeaea] p-7 rounded-xl max-w-md w-full flex flex-col gap-4 text-center',
              UI_TOKENS.elevation.modal
            )}
          >
            <div className="w-11 h-11 bg-[#fafafa] border border-[#eaeaea] text-[#171717] rounded-lg flex items-center justify-center mx-auto">
              <PartyPopper className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-semibold text-[#171717] tracking-tight">{finalTitle}</h3>
            <p className="text-[#666666] text-xs leading-relaxed">{finalDescription}</p>
            <Button variant="primary" onClick={onNext} className="w-full py-2.5">
              {labels.tourFinish}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
