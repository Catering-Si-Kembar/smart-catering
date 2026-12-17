import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-[15px] font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(153,27,27,0.28)] hover:bg-[#7f1d1d]',
        destructive:
          'bg-destructive text-destructive-foreground shadow-[0_1px_2px_rgba(185,28,28,0.28)] hover:bg-[#991b1b]',
        outline:
          'border border-[#1c1917]/[0.12] bg-card text-foreground shadow-[0_1px_2px_rgba(28,25,23,0.07)] hover:bg-[#faf9f7] hover:text-foreground',
        secondary:
          'border border-[#1c1917]/[0.08] bg-muted text-foreground shadow-[0_1px_2px_rgba(28,25,23,0.05)] hover:bg-[#e7e5e0]',
        ghost: 'text-foreground hover:bg-muted/80 hover:text-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-[44px] px-4 py-2',
        sm: 'min-h-[36px] rounded-lg px-3 text-xs sm:text-[13px]',
        lg: 'min-h-[48px] rounded-xl px-5 text-base',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
