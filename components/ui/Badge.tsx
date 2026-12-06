import React from 'react';
import { cn } from './tokens';

export type BadgeVariant = 'neutral' | 'accent' | 'outline' | 'danger' | 'success' | 'imported';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  mono?: boolean;
}

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  neutral: 'bg-[#fafafa] border border-[#eaeaea] text-[#171717]',
  accent: 'bg-[#eff6ff] border border-[#dbeafe] text-[#0070f3]',
  outline: 'bg-white/90 border border-[#eaeaea] text-[#666666]',
  danger: 'bg-red-50 border border-red-200 text-red-600',
  success: 'bg-emerald-50 border border-emerald-200 text-emerald-700',
  imported: 'bg-[#f4efe8] border border-[#ddd3c5] text-[#5c4f42]'
};

export const Badge: React.FC<BadgeProps> = ({
  className,
  variant = 'neutral',
  mono = false,
  ...props
}) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap',
      BADGE_VARIANTS[variant],
      mono && 'font-mono tabular-nums',
      className
    )}
    {...props}
  />
);

export interface StatusDotProps {
  color?: string;
  active?: boolean;
  size?: 'sm' | 'md';
  ring?: boolean;
  className?: string;
}

export const StatusDot: React.FC<StatusDotProps> = ({
  color,
  active = false,
  size = 'md',
  ring = false,
  className
}) => (
  <span
    className={cn(
      'rounded-full shrink-0 inline-block',
      size === 'sm' ? 'w-1.5 h-1.5' : 'w-2.5 h-2.5',
      !color && (active ? 'bg-[#0070f3]' : 'bg-[#d4d4d8]'),
      ring && 'ring-2 ring-white shadow-sm',
      className
    )}
    style={color ? { backgroundColor: color } : undefined}
  />
);
