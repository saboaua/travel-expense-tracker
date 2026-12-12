import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A tick box with its label. The whole row is a 44px tap area. Extra props (data-testid, disabled, checked, onChange) go to the input. */
export function Checkbox({ children, className, ...input }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children"> & { children: ReactNode }) {
  return (
    <label className={cn("flex min-h-11 items-center gap-3 text-sm", input.disabled && "opacity-60", className)}>
      <input {...input} type="checkbox" className="h-5 w-5 shrink-0 accent-primary" />
      {children}
    </label>
  );
}
