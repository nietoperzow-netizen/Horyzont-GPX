import React from 'react';
import { cn } from './tokens';

export interface RangeSliderProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  tone?: 'neutral' | 'accent';
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  className,
  tone = 'neutral',
  ...props
}) => (
  <input
    type="range"
    className={cn(
      'h-1.5 bg-[#e4e4e7] rounded-full appearance-none cursor-pointer',
      tone === 'accent' ? 'accent-[#0070f3]' : 'accent-[#171717]',
      className
    )}
    {...props}
  />
);
