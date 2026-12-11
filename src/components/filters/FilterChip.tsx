import { forwardRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface FilterChipProps {
  active?: boolean;
  onClick?: () => void;
  icon?: ReactNode;
  children: ReactNode;
  /** Shown as a small number after the label (e.g. how many filters are on). */
  count?: number;
  /** Map overlay: a shadow so the chip reads on top of the map. */
  floating?: boolean;
  /** Active colour; defaults to the primary colour. */
  tone?: "primary" | "pif" | "wish";
  ariaLabel?: string;
  className?: string;
}

const ACTIVE_TONE = {
  primary: "border-primary bg-primary text-primary-foreground",
  pif: "border-teal-600 bg-teal-600 text-white",
  wish: "border-amber-500 bg-amber-500 text-white",
};

/**
 * One pill in a quick-filter row (Trello #154). A toggle when `active` is
 * given (aria-pressed), otherwise a plain button that opens something.
 */
export const FilterChip = forwardRef<HTMLButtonElement, FilterChipProps>(function FilterChip(
  { active, onClick, icon, children, count, floating, tone = "primary", ariaLabel, className },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={active === undefined ? undefined : active}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors",
        active ? ACTIVE_TONE[tone] : "border-border bg-background text-foreground hover:bg-accent",
        floating && "shadow-md",
        className,
      )}
    >
      {icon}
      {children}
      {count !== undefined && count > 0 && (
        <span
          className={cn(
            "ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs",
            active ? "bg-background/25" : "bg-primary text-primary-foreground",
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
});

/** A horizontally scrolling row of chips; scrolls rather than wraps on a phone. */
export function ChipRow({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "-mx-1 flex items-center gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {children}
    </div>
  );
}
