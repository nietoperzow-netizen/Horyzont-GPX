import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Download, FileJson, Github, Loader2, Radio, Share2, Upload, XCircle } from 'lucide-react';
import { OsmAndHttpMethod, SimulationConfig } from '../types';
import { normalizeTraccarServerUrl, TraccarSendResult } from '../services/traccarService';
import { Button, Card, CardDescription, CardTitle, InfoHint, Input, cn } from './ui';

interface ServerConfigTabProps {
  config: SimulationConfig;
  activeTestDeviceId: string;
  onChangeConfig: (updater: (prev: SimulationConfig) => SimulationConfig) => void;
  onApplyServerUrl: (serverUrl: string) => Promise<TraccarSendResult>;
  onShareConfig: () => void;
  onToggleTestMode: () => void;
  onExportSettings: () => void;
  onImportSettings: (e: React.ChangeEvent<HTMLInputElement>) => void;
  labels: {
    sectionServer: string;
    serverSectionSubtitle: string;
    labelServerUrl: string;
    tooltipServerUrl: string;
    labelHttpMethod: string;
    tooltipHttpMethod: string;
    httpMethodGetDesc: string;
    httpMethodPostDesc: string;
    btnApplyServer: string;
    btnCheckingServer: string;
    serverUrlPendingHint: string;
    serverConnectedPrefix: string;
    serverFailedPrefix: string;
    labelInterval: string;
    tooltipInterval: string;
    labelSpeed: string;
    tooltipSpeed: string;
    btnShare: string;
    btnDiagnostic: string;
    backupTitle: string;
    backupDesc: string;
    btnExportJson: string;
    btnImportJson: string;
    authorCredit: string;
  };
}

const ServerConfigTab: React.FC<ServerConfigTabProps> = ({
  config,
  activeTestDeviceId,
  onChangeConfig,
  onApplyServerUrl,
  onShareConfig,
  onToggleTestMode,
  onExportSettings,
  onImportSettings,
  labels
}) => {
  const [draftServerUrl, setDraftServerUrl] = useState(config.serverUrl);
  const [isApplying, setIsApplying] = useState(false);
  const [applyResult, setApplyResult] = useState<(TraccarSendResult & { testedUrl: string; deviceId: string }) | null>(null);

  useEffect(() => {
    setDraftServerUrl(config.serverUrl);
  }, [config.serverUrl]);

  const normalizedDraft = normalizeTraccarServerUrl(draftServerUrl);
  const normalizedSaved = normalizeTraccarServerUrl(config.serverUrl);
  const hasPendingChange = normalizedDraft !== normalizedSaved;
  const activeMethod: OsmAndHttpMethod = config.httpMethod === 'POST' ? 'POST' : 'GET';

  const handleConfirmServer = async () => {
    if (!normalizedDraft || isApplying) return;
    setIsApplying(true);
    setApplyResult(null);
    try {
      const result = await onApplyServerUrl(normalizedDraft);
      setApplyResult({
        ...result,
        testedUrl: normalizedDraft,
        deviceId: activeTestDeviceId
      });
    } finally {
      setIsApplying(false);
    }
  };

  const handleSelectMethod = (method: OsmAndHttpMethod) => {
    if (activeMethod === method) return;
    setApplyResult(null);
    onChangeConfig((prev) => ({ ...prev, httpMethod: method }));
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-4">
        <div>
          <CardTitle>{labels.sectionServer}</CardTitle>
          <CardDescription className="mt-0.5">{labels.serverSectionSubtitle}</CardDescription>
        </div>

        <div className="space-y-1.5">
          <label className="flex items-center text-xs font-medium text-[#666666]">
            {labels.labelServerUrl}
            <InfoHint text={labels.tooltipServerUrl} />
          </label>
          <div className="flex items-center gap-2">
            <Input
              type="text"
              inputSize="md"
              mono
              placeholder="http://srv47.mikr.us:40255"
              value={draftServerUrl}
              onChange={(e) => {
                setDraftServerUrl(e.target.value);
                if (applyResult) setApplyResult(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleConfirmServer();
                }
              }}
              className="flex-1 min-w-0"
            />
            <Button
              type="button"
              variant={hasPendingChange ? 'primary' : 'secondary'}
              size="md"
              onClick={handleConfirmServer}
              disabled={!normalizedDraft || isApplying}
              className="shrink-0"
            >
              {isApplying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{isApplying ? labels.btnCheckingServer : labels.btnApplyServer}</span>
            </Button>
          </div>

          {hasPendingChange && !isApplying && (
            <p className="text-[11px] text-[#d97706] leading-snug">
              {labels.serverUrlPendingHint}
            </p>
          )}

          {applyResult && !hasPendingChange && (
            <div
              className={`flex items-center gap-1.5 text-[11px] leading-snug ${
                applyResult.ok ? 'text-[#059669]' : 'text-[#ef4444]'
              }`}
            >
              {applyResult.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <XCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">
                {applyResult.ok
                  ? `${labels.serverConnectedPrefix} (${applyResult.method ?? activeMethod} · HTTP ${applyResult.status ?? 200}) · ID: ${applyResult.deviceId}`
                  : `${labels.serverFailedPrefix} (${applyResult.method ?? activeMethod}): ${applyResult.error || `HTTP ${applyResult.status}`}`}
              </span>
            </div>
          )}
        </div>

        {/* OsmAnd HTTP Method Switcher (GET / POST) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center text-xs font-medium text-[#666666]">
              {labels.labelHttpMethod}
              <InfoHint text={labels.tooltipHttpMethod} />
            </label>
            <span className="text-[11px] text-[#888888] truncate">
              {activeMethod === 'GET' ? labels.httpMethodGetDesc : labels.httpMethodPostDesc}
            </span>
          </div>

          <div
            role="group"
            aria-label={labels.labelHttpMethod}
            className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#f4f4f5] border border-[#eaeaea]"
          >
            {(['GET', 'POST'] as OsmAndHttpMethod[]).map((methodOption) => {
              const isActive = activeMethod === methodOption;
              return (
                <button
                  key={methodOption}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleSelectMethod(methodOption)}
                  className={cn(
                    'py-1.5 px-3 rounded-[5px] text-xs font-mono font-medium transition-colors cursor-pointer whitespace-nowrap',
                    isActive
                      ? 'bg-white text-[#171717] shadow-xs border border-[#e4e4e7]'
                      : 'text-[#666666] hover:text-[#171717] border border-transparent'
                  )}
                >
                  {methodOption}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="flex items-center text-xs font-medium text-[#666666] mb-1.5">
              {labels.labelInterval}
              <InfoHint text={labels.tooltipInterval} />
            </label>
            <Input
              type="number"
              inputSize="md"
              mono
              value={config.interval}
              onChange={(e) =>
                onChangeConfig((prev) => ({ ...prev, interval: Number(e.target.value) }))
              }
            />
          </div>
          <div>
            <label className="flex items-center text-xs font-medium text-[#666666] mb-1.5">
              {labels.labelSpeed}
              <InfoHint text={labels.tooltipSpeed} />
            </label>
            <Input
              type="number"
              step="0.5"
              inputSize="md"
              mono
              value={config.speedMultiplier}
              onChange={(e) =>
                onChangeConfig((prev) => ({ ...prev, speedMultiplier: Number(e.target.value) }))
              }
            />
          </div>
        </div>

        <div id="tour-share-btn" className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#eaeaea]">
          <Button variant="outline" size="md" onClick={onShareConfig}>
            <Share2 className="w-3.5 h-3.5 text-[#666666]" />
            {labels.btnShare}
          </Button>

          <Button variant="outline" size="md" onClick={onToggleTestMode}>
            <Radio className="w-3.5 h-3.5 text-[#0070f3]" />
            {labels.btnDiagnostic}
          </Button>
        </div>
      </Card>

      {/* Settings Backup & Restore */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#171717] tracking-tight">
          <FileJson className="w-4 h-4 text-[#0070f3]" />
          {labels.backupTitle}
        </div>
        <p className="text-xs text-[#666666] leading-relaxed">{labels.backupDesc}</p>
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Button variant="primary" size="md" onClick={onExportSettings}>
            <Download className="w-3.5 h-3.5" />
            {labels.btnExportJson}
          </Button>
          <label className="py-2 px-3 bg-white hover:bg-[#fafafa] border border-[#eaeaea] hover:border-[#d4d4d8] rounded-md text-xs font-medium text-[#171717] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
            <Upload className="w-3.5 h-3.5 text-[#666666]" />
            {labels.btnImportJson}
            <input
              type="file"
              accept=".json,application/json"
              onChange={onImportSettings}
              className="hidden"
            />
          </label>
        </div>
      </Card>

      {/* Author Credit */}
      <div className="pt-2 flex justify-center">
        <a
          href="https://github.com/spooky-bat"
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-center gap-1.5 text-xs text-[#888888] hover:text-[#171717] transition-colors"
        >
          <Github className="w-3.5 h-3.5" />
          <span className="font-medium">{labels.authorCredit}</span>
        </a>
      </div>
    </div>
  );
};

export default ServerConfigTab;
