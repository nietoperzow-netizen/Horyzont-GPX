import React from 'react';
import { LogEntry } from '../types';
import { Card, cn } from './ui';

interface LogsTabProps {
  logs: LogEntry[];
  onClearLogs: () => void;
  labels: {
    labelConsole: string;
    btnClear: string;
    textNoLogs: string;
  };
}

const LogsTab: React.FC<LogsTabProps> = ({ logs, onClearLogs, labels }) => {
  return (
    <Card className="overflow-hidden flex flex-col min-h-[280px]">
      <div className="flex justify-between items-center px-3.5 py-2.5 border-b border-[#eaeaea] bg-[#fafafa] text-xs">
        <span className="font-medium text-[#171717]">{labels.labelConsole}</span>
        <button
          type="button"
          onClick={onClearLogs}
          className="text-[#666666] hover:text-[#171717] font-medium transition-colors cursor-pointer"
        >
          {labels.btnClear}
        </button>
      </div>
      <div className="p-3 space-y-1.5 font-mono text-[11px] flex-1 overflow-y-auto">
        {logs.length === 0 && (
          <div className="text-[#888888] text-center py-12 font-sans text-xs">
            {labels.textNoLogs}
          </div>
        )}
        {logs.map((log) => (
          <div
            key={log.id}
            className={cn(
              'flex gap-2 break-all leading-relaxed',
              log.type === 'error'
                ? 'text-red-600'
                : log.type === 'success'
                  ? 'text-emerald-700'
                  : 'text-[#666666]'
            )}
          >
            <span className="text-[#a1a1aa] tabular-nums whitespace-nowrap shrink-0">
              [{log.timestamp.toLocaleTimeString()}]
            </span>
            <span>{log.message}</span>
          </div>
        ))}
      </div>
    </Card>
  );
};

export default LogsTab;
