import React from 'react';
import { cn } from './tokens';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  inputSize?: 'xs' | 'sm' | 'md';
  mono?: boolean;
  variant?: 'default' | 'subtle' | 'inlineGhost';
}

const INPUT_SIZE_STYLES = {
  xs: 'px-1.5 py-0.5 text-[11px] rounded',
  sm: 'px-2.5 py-1.5 text-xs rounded-md',
  md: 'px-3 py-2 text-xs rounded-md'
};

const INPUT_VARIANT_STYLES = {
  default:
    'bg-white border border-[#eaeaea] text-[#171717] placeholder:text-[#a1a1aa] focus:border-[#171717] focus:ring-2 focus:ring-black/5',
  subtle:
    'bg-[#fafafa] focus:bg-white border border-[#eaeaea] text-[#171717] placeholder:text-[#a1a1aa] focus:border-[#171717]',
  inlineGhost:
    'bg-transparent hover:bg-[#fafafa] focus:bg-white border border-transparent focus:border-[#171717] text-[#171717]'
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, inputSize = 'sm', mono = false, variant = 'default', ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'w-full outline-none transition-colors',
        INPUT_SIZE_STYLES[inputSize],
        INPUT_VARIANT_STYLES[variant],
        mono && 'font-mono tabular-nums',
        className
      )}
      {...props}
    />
  )
);

Input.displayName = 'Input';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  selectSize?: 'sm' | 'md';
  mono?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, selectSize = 'sm', mono = false, children, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'w-full bg-white border border-[#eaeaea] hover:border-[#d4d4d8] focus:border-[#171717] rounded-md text-xs text-[#171717] outline-none transition-colors',
        selectSize === 'sm' ? 'px-2 py-1.5' : 'px-3 py-2',
        mono && 'font-mono tabular-nums',
        className
      )}
      {...props}
    >
      {children}
    </select>
  )
);

Select.displayName = 'Select';

export interface FieldLabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  children: React.ReactNode;
}

export const FieldLabel: React.FC<FieldLabelProps> = ({ className, children, ...props }) => (
  <label className={cn('text-[11px] font-medium text-[#666666] block mb-1', className)} {...props}>
    {children}
  </label>
);
