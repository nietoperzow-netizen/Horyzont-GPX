import React from 'react';
import { UI_TOKENS, cn } from './tokens';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  selected?: boolean;
  dashed?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, interactive = false, selected = false, dashed = false, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'bg-white rounded-lg border transition-all duration-150',
        dashed ? 'border-dashed border-[#d4d4d8]' : 'border-[#eaeaea]',
        interactive && !selected && 'hover:border-[#d4d4d8] cursor-pointer',
        selected
          ? cn('border-[#171717] -translate-x-0.5 -translate-y-0.5', UI_TOKENS.elevation.selectedCard)
          : UI_TOKENS.elevation.card,
        className
      )}
      {...props}
    />
  )
);

Card.displayName = 'Card';

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => <div className={cn('flex items-center justify-between gap-2', className)} {...props} />;

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  className,
  ...props
}) => <h2 className={cn('text-sm font-semibold text-[#171717] tracking-tight', className)} {...props} />;

export const CardDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  className,
  ...props
}) => <p className={cn('text-xs text-[#666666]', className)} {...props} />;
