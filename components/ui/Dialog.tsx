import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { UI_TOKENS, cn } from './tokens';

export interface DialogProps {
  open: boolean;
  onClose?: () => void;
  maxWidth?: 'sm' | 'md' | 'lg';
  zIndexClass?: string;
  children: React.ReactNode;
  className?: string;
}

const MAX_WIDTH_MAP = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg'
};

export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  maxWidth = 'md',
  zIndexClass = UI_TOKENS.zIndex.modal,
  children,
  className
}) => {
  useEffect(() => {
    if (!open || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={cn(
        'fixed inset-0 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4',
        zIndexClass
      )}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'bg-white border border-[#eaeaea] w-full rounded-xl p-6 relative',
          UI_TOKENS.elevation.modal,
          MAX_WIDTH_MAP[maxWidth],
          className
        )}
      >
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute top-4 right-4 text-[#888888] hover:text-[#171717] p-1 rounded-md hover:bg-[#fafafa] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        {children}
      </div>
    </div>
  );
};
