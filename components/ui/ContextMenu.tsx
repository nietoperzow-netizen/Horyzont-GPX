import React, { useEffect } from 'react';
import { UI_TOKENS, cn } from './tokens';

export interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  title?: string;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  open,
  x,
  y,
  title,
  onClose,
  children,
  className
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('click', onClose);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', onClose);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const hasWidthClass = Boolean(className && /(^|\s)w-/.test(className));

  return (
    <div
      style={{ top: y, left: x }}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'fixed bg-white border border-[#eaeaea] rounded-lg py-1.5 text-xs',
        !hasWidthClass && 'w-56',
        UI_TOKENS.zIndex.contextMenu,
        UI_TOKENS.elevation.popover,
        className
      )}
    >
      {title && (
        <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#888888] border-b border-[#f4f4f5]">
          {title}
        </div>
      )}
      <div className="max-h-60 overflow-y-auto py-1">{children}</div>
    </div>
  );
};

export interface ContextMenuItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
}

export const ContextMenuItem: React.FC<ContextMenuItemProps> = ({
  className,
  children,
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    className={cn(
      'w-full px-3 py-1.5 text-left hover:bg-[#fafafa] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent',
      className
    )}
    {...props}
  >
    {children}
  </button>
);

export const ContextMenuSeparator: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('my-1 border-t border-[#f4f4f5]', className)} />
);
