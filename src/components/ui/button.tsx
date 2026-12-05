import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        /** soft primary: secondary actions next to a main one ("Read again", "Scan details") */
        tint: "border border-primary/40 bg-primary/5 text-primary hover:bg-primary/10",
        /** delete and remove next to a safe choice */
        dangerOutline: "border border-input bg-background text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30",
      },
      size: {
        default: "h-11 px-4 py-2 md:h-10",
        sm: "h-11 rounded-lg px-3 md:h-9",
        lg: "h-11 rounded-lg px-8",
        icon: "h-11 w-11 md:h-10 md:w-10",
        /** the big call-to-action at the bottom of a form or sheet */
        xl: "min-h-[52px] rounded-2xl px-4 text-base font-semibold",
      },
      /** stretch to the full width of its row */
      block: { true: "w-full", false: "" },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
      block: false,
    },
  }
);

interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, block, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, block, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };