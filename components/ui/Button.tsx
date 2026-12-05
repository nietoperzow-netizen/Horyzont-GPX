import React from 'react';
import { cn } from './tokens';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'dangerGhost'
  | 'warningSoft'
  | 'accentSoft';

export type ButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'iconSm';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
}

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#171717] hover:bg-[#2e2e2e] text-white border border-transparent shadow-sm disabled:opacity-40 disabled:pointer-events-none',
  secondary:
    'bg-[#fafafa] hover:bg-[#f4f4f5] text-[#171717] border border-[#eaeaea] disabled:opacity-40 disabled:pointer-events-none',
  outline:
    'bg-white hover:bg-[#fafafa] text-[#171717] border border-[#eaeaea] hover:border-[#d4d4d8] disabled:opacity-40 disabled:pointer-events-none',
  ghost:
    'bg-transparent text-[#666666] hover:text-[#171717] hover:bg-[#f4f4f5] border border-transparent disabled:opacity-35 disabled:pointer-events-none',
  danger:
    'bg-red-600 hover:bg-red-700 text-white border border-transparent shadow-sm disabled:opacity-40 disabled:pointer-events-none',
  dangerGhost:
    'bg-transparent text-[#666666] hover:text-red-600 hover:bg-red-50 border border-transparent disabled:opacity-35 disabled:pointer-events-none',
  warningSoft:
    'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 disabled:opacity-40 disabled:pointer-events-none',
  accentSoft:
    'bg-[#eff6ff] text-[#0070f3] border border-[#0070f3] disabled:opacity-40 disabled:pointer-events-none'
};

const ACTIVE_VARIANT_STYLES: Partial<Record<ButtonVariant, string>> = {
  ghost:
    'bg-[#171717] hover:bg-[#262626] text-white border border-[#171717] shadow-sm ring-2 ring-[#0070f3]/25 disabled:opacity-40 disabled:pointer-events-none',
  dangerGhost:
    'bg-red-600 hover:bg-red-700 text-white border border-red-600 shadow-sm ring-2 ring-red-600/25 disabled:opacity-40 disabled:pointer-events-none'
};

const SIZE_STYLES: Record<ButtonSize, string> = {
  xs: 'px-2 py-1 text-[11px] rounded-md',
  sm: 'px-3 py-1.5 text-xs rounded-md',
  md: 'px-4 py-2 text-xs rounded-md',
  icon: 'h-9 w-9 rounded-lg',
  iconSm: 'p-1.5 rounded-md'
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'sm', active = false, type = 'button', ...props }, ref) => {
    const resolvedVariantClass =
      (active && ACTIVE_VARIANT_STYLES[variant]) || VARIANT_STYLES[variant];

    return (
      <button
        ref={ref}
        type={type}
        aria-pressed={active || undefined}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#171717]/20',
          resolvedVariantClass,
          SIZE_STYLES[size],
          className
        )}
        {...props}
      />
    );
  }
);

Button.displayName = 'Button';
