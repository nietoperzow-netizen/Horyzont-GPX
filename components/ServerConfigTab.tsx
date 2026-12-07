import React from 'react';
import { Download, FileJson, Github, Radio, Share2, Upload } from 'lucide-react';
import { SimulationConfig } from '../types';
import { Button, Card, CardDescription, CardTitle, InfoHint, Input } from './ui';

interface ServerConfigTabProps {
  config: SimulationConfig;
  onChangeConfig: (updater: (prev: SimulationConfig) => SimulationConfig) => void;
  onShareConfig: () => void;
  onToggleTestMode: () => void;
  onExportSettings: () => void;
  onImportSettings: (e: React.ChangeEvent<HTMLInputElement>) => void;
  labels: {
    sectionServer: string;
    serverSectionSubtitle: string;
    labelServerUrl: string;
    tooltipServerUrl: string;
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
  onChangeConfig,
  onShareConfig,
  onToggleTestMode,
  onExportSettings,
  onImportSettings,
  labels
}) => {
  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-4">
        <div>
          <CardTitle>{labels.sectionServer}</CardTitle>
          <CardDescription className="mt-0.5">{labels.serverSectionSubtitle}</CardDescription>
        </div>

        <div>
          <label className="flex items-center text-xs font-medium text-[#666666] mb-1.5">
            {labels.labelServerUrl}
            <InfoHint text={labels.tooltipServerUrl} />
          </label>
          <Input
            type="text"
            inputSize="md"
            mono
            placeholder="http://srv47.mikr.us:40255"
            value={config.serverUrl}
            onChange={(e) => onChangeConfig((prev) => ({ ...prev, serverUrl: e.target.value }))}
            onBlur={(e) =>
              onChangeConfig((prev) => ({ ...prev, serverUrl: e.target.value.trim() }))
            }
          />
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
