import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { FeedDistanceFilter } from "@/components/feed/FeedDistanceFilter";
import { MIXED_CATEGORY_KEYS, REST_CATEGORY_KEYS } from "@/utils/categories";
import { cn } from "@/lib/utils";

export const CONDITION_KEYS = ["new", "like_new", "very_good", "good", "ok", "poor"];

export type FilterSection = "type" | "location" | "category";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Section to scroll to when opened from its quick chip. */
  focusSection?: FilterSection | null;
  /** True totals per type (feed); counts are left out when not given. */
  typeCounts?: { all: number; pifs: number; wishes: number };
  selectedItemTypes: string[];
  onItemTypeChange: (types: string[]) => void;
  selectedDistance: number | null;
  onDistanceChange: (d: number | null) => void;
  userLocation: [number, number] | null;
  onUserLocationChange: (loc: [number, number] | null) => void;
  selectedCategories: string[];
  onCategoryChange: (c: string[]) => void;
  selectedConditions: string[];
  onConditionChange: (c: string[]) => void;
  /** "Dölj mina egna inlägg" -- left out when undefined (logged out, or a "Mitt" list). */
  hideOwnPosts?: boolean;
  onHideOwnPostsChange?: (v: boolean) => void;
  /** "Dölj ej aktiva" -- feed only; left out when undefined. */
  hideInactive?: boolean;
  onHideInactiveChange?: (v: boolean) => void;
  /** How many posts the filters leave, when known; the button says so. */
  resultCount: number | null;
  activeCount: number;
  onResetAll: () => void;
  /** Extra classes for the sheet (the map needs it above its overlays). */
  className?: string;
}

/**
 * The one filter sheet for the feed and the map (Trello #154): what narrows
 * everyone's posts. Your own lists live in "Mitt", not here. Filters apply
 * live; the button closes the sheet and says how many posts are left.
 */
export function PostFiltersSheet({
  open,
  onOpenChange,
  focusSection,
  typeCounts,
  selectedItemTypes,
  onItemTypeChange,
  selectedDistance,
  onDistanceChange,
  userLocation,
  onUserLocationChange,
  selectedCategories,
  onCategoryChange,
  selectedConditions,
  onConditionChange,
  hideOwnPosts,
  onHideOwnPostsChange,
  hideInactive,
  onHideInactiveChange,
  resultCount,
  activeCount,
  onResetAll,
  className,
}: Props) {
  const { t } = useTranslation();
  const sections = {
    type: useRef<HTMLElement>(null),
    location: useRef<HTMLElement>(null),
    category: useRef<HTMLElement>(null),
  };

  useEffect(() => {
    if (!open || !focusSection) return;
    // After the sheet's slide-in, so the scroll container exists.
    const timer = window.setTimeout(() => {
      sections[focusSection].current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, focusSection]);

  const toggle = (list: string[], key: string, onChange: (next: string[]) => void) =>
    onChange(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

  const isOnlyPifs = selectedItemTypes.length === 1 && selectedItemTypes[0] === "offer";
  const isOnlyWishes = selectedItemTypes.length === 1 && selectedItemTypes[0] === "request";
  const showingAll = !isOnlyPifs && !isOnlyWishes;
  const withCount = (label: string, n?: number) => (n === undefined ? label : `${label} (${n})`);

  const chip = (active: boolean, activeClass = "border-primary bg-primary text-primary-foreground") =>
    cn(
      "min-h-[36px] rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
      active ? activeClass : "bg-background hover:bg-accent",
    );

  const categoryChips = (keys: string[]) =>
    keys.map((key) => {
      const active = selectedCategories.includes(key);
      return (
        <button
          key={key}
          type="button"
          aria-pressed={active}
          onClick={() => toggle(selectedCategories, key, onCategoryChange)}
          className={chip(active)}
        >
          {t(`categories.${key}`)}
        </button>
      );
    });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* overflow-y-auto sits on the inner div, not on the animated
          SheetContent: iOS Safari blanks a long list that scrolls inside a
          transformed element (seen with the category list, Trello B3). */}
      <SheetContent side="bottom" className={cn("max-h-[85vh] flex flex-col rounded-t-2xl", className)}>
        <SheetHeader>
          <SheetTitle>{t("filters.title", "Filter")}</SheetTitle>
          <SheetDescription className="sr-only">
            {t("filters.description", "Välj vilka inlägg som visas")}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto py-4 pb-safe">
          <section ref={sections.type} className="scroll-mt-2 space-y-2">
            <h3 className="text-sm font-semibold">{t("interactions.filter_type", "Typ")}</h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={showingAll} onClick={() => onItemTypeChange([])} className={chip(showingAll)}>
                {withCount(t("map_filters.all"), typeCounts?.all)}
              </button>
              <button
                type="button"
                aria-pressed={isOnlyPifs}
                onClick={() => onItemTypeChange(["offer"])}
                className={chip(isOnlyPifs, "border-teal-600 bg-teal-600 text-white")}
              >
                🎁 {withCount(t("map_filters.pifs"), typeCounts?.pifs)}
              </button>
              <button
                type="button"
                aria-pressed={isOnlyWishes}
                onClick={() => onItemTypeChange(["request"])}
                className={chip(isOnlyWishes, "border-amber-500 bg-amber-500 text-white")}
              >
                ✨ {withCount(t("map_filters.wishes"), typeCounts?.wishes)}
              </button>
            </div>
          </section>

          <section ref={sections.location} className="scroll-mt-2 space-y-2">
            <h3 className="text-sm font-semibold">{t("filters.distance_title", "Avstånd")}</h3>
            <FeedDistanceFilter
              selectedDistance={selectedDistance}
              onDistanceChange={onDistanceChange}
              userLocation={userLocation}
              onUserLocationChange={onUserLocationChange}
            />
          </section>

          <section ref={sections.category} className="scroll-mt-2 space-y-2">
            <h3 className="text-sm font-semibold">{t("interactions.filter_category", "Kategori")}</h3>
            <div className="flex flex-wrap gap-2">{categoryChips(MIXED_CATEGORY_KEYS)}</div>
            <div className="flex flex-wrap gap-2">{categoryChips(REST_CATEGORY_KEYS)}</div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{t("map_filters.condition_label")}</h3>
            <div className="flex flex-wrap gap-2">
              {CONDITION_KEYS.map((key) => {
                const active = selectedConditions.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggle(selectedConditions, key, onConditionChange)}
                    className={chip(active)}
                  >
                    {t(`conditions.${key}`)}
                  </button>
                );
              })}
            </div>
          </section>

          {(hideOwnPosts !== undefined || hideInactive !== undefined) && (
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">{t("filters.show_title", "Visa")}</h3>
              {hideInactive !== undefined && (
                <label className="flex items-center justify-between gap-3">
                  <span>
                    <span className="block text-sm">{t("feed.hide_inactive", "Dölj ej aktiva")}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t("feed.hide_inactive_hint", "Arkiverade, piffade och uppfyllda inlägg")}
                    </span>
                  </span>
                  <Switch checked={hideInactive} onCheckedChange={(v) => onHideInactiveChange?.(v)} />
                </label>
              )}
              {hideOwnPosts !== undefined && (
                <label className="flex items-center justify-between gap-3">
                  <span className="text-sm">{t("map.hide_own_posts", "Dölj mina egna inlägg")}</span>
                  <Switch checked={hideOwnPosts} onCheckedChange={(v) => onHideOwnPostsChange?.(v)} />
                </label>
              )}
            </section>
          )}
        </div>

        <div className="flex gap-2 border-t pt-3">
          <Button variant="outline" onClick={onResetAll} disabled={activeCount === 0} className="flex-1">
            <RotateCcw className="mr-2 h-4 w-4" />
            {t("interactions.reset_filters", "Återställ filter")}
          </Button>
          <Button onClick={() => onOpenChange(false)} className="flex-1">
            {resultCount === null
              ? t("feed.show_results", "Visa inlägg")
              : resultCount === 0
                ? t("filters.no_results", "Inga inlägg")
                : t("filters.show_count", { count: resultCount })}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
