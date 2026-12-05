import React from 'react';
import { cn } from './tokens';

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  elementId?: string;
}

export interface SegmentedTabsProps<T extends string> {
  items: Array<SegmentedTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  className
}: SegmentedTabsProps<T>) {
  return (
    <div className={cn('grid grid-cols-4 gap-1 p-1 bg-[#f4f4f5] border border-[#eaeaea] rounded-lg', className)}>
      {items.map((item) => {
        const isActive = value === item.id;
        return (
          <button
            key={item.id}
            id={item.elementId}
            type="button"
            onClick={() => onChange(item.id)}
            className={cn(
              'px-2 py-1.5 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer',
              isActive
                ? 'bg-white text-[#171717] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-[#666666] hover:text-[#171717]'
            )}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="font-mono tabular-nums text-[10px] text-[#888888]">{item.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
