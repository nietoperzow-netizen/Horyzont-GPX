import React from 'react';
import { Info } from 'lucide-react';
import { UI_TOKENS, cn } from './tokens';

export interface HintTooltipProps {
  title: string;
  description?: string;
  side?: 'top' | 'bottom';
  align?: 'center' | 'right';
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * Unified hover HINT / Tooltip wrapper used for toolbar buttons and header actions.
 */
export const HintTooltip: React.FC<HintTooltipProps> = ({
  title,
  description,
  side = 'top',
  align = 'center',
  icon,
  children,
  className
}) => {
  const positionClass =
    side === 'top'
      ? 'bottom-full mb-2'
      : 'top-full mt-2.5';

  const alignClass =
    align === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';

  const arrowClass =
    side === 'top'
      ? 'top-full left-1/2 -translate-x-1/2 -mt-px border-4 border-transparent border-t-[#171717]'
      : 'bottom-full right-3 -mb-px border-4 border-transparent border-b-[#171717]';

  return (
    <div className={cn('group relative inline-flex items-center', className)}>
      {children}
      <div
        role="tooltip"
        className={cn(
          'pointer-events-none opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-150 absolute z-50 w-max max-w-[230px] px-2.5 py-1.5 bg-[#171717] text-white rounded-md',
          UI_TOKENS.elevation.tooltip,
          positionClass,
          alignClass,
          description ? 'text-center' : 'text-left'
        )}
      >
        <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium leading-snug">
          {icon}
          <span>{title}</span>
        </div>
        {description && (
          <div className="text-[10px] text-[#a1a1aa] leading-snug mt-0.5">{description}</div>
        )}
        <div className={cn('absolute', arrowClass)} />
      </div>
    </div>
  );
};

export interface InfoHintProps {
  text: string;
}

/**
 * Compact (i) inline info hint for form labels.
 */
export const InfoHint: React.FC<InfoHintProps> = ({ text }) => (
  <div className="group relative flex items-center ml-1.5">
    <Info className="w-3.5 h-3.5 text-[#888888] hover:text-[#171717] cursor-help transition-colors" />
    <div
      role="tooltip"
      className={cn(
        'absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block w-52 px-2.5 py-2 bg-[#171717] text-[11px] leading-snug text-white rounded-md z-50 pointer-events-none font-sans',
        UI_TOKENS.elevation.tooltip
      )}
    >
      {text}
      <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-[#171717]" />
    </div>
  </div>
);
