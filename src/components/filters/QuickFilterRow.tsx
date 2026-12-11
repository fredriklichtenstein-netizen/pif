import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MapPin, SlidersHorizontal } from "lucide-react";
import { ChipRow, FilterChip } from "./FilterChip";
import type { FilterSection } from "./PostFiltersSheet";

interface Props {
  onOpenSheet: (section: FilterSection | null) => void;
  /** Number of active filters, on the Filter chip. */
  activeCount: number;
  selectedItemTypes: string[];
  onItemTypeChange: (types: string[]) => void;
  selectedCategories: string[];
  /** Feed: the distance chip. Undefined = no chip (the map shows distance on the map itself). */
  selectedDistance?: number | null;
  /** Chips placed right after the Filter chip (the map's "Mitt"). */
  leading?: ReactNode;
  /** Controls at the end of the row (the feed's sort). */
  trailing?: ReactNode;
  floating?: boolean;
}

/**
 * Quick filters under the search (Trello #154): the most used choices one tap
 * away, everything else behind "Filter". Shared by feed and map.
 */
export function QuickFilterRow({
  onOpenSheet,
  activeCount,
  selectedItemTypes,
  onItemTypeChange,
  selectedCategories,
  selectedDistance,
  leading,
  trailing,
  floating,
}: Props) {
  const { t } = useTranslation();
  const only = (type: string) => selectedItemTypes.length === 1 && selectedItemTypes[0] === type;
  const toggleType = (type: string) => onItemTypeChange(only(type) ? [] : [type]);

  return (
    <ChipRow label={t("filters.quick", "Snabbfilter")}>
      <FilterChip
        onClick={() => onOpenSheet(null)}
        icon={<SlidersHorizontal className="h-4 w-4" />}
        count={activeCount}
        floating={floating}
      >
        {t("filters.title", "Filter")}
      </FilterChip>
      {leading}
      <FilterChip active={only("offer")} tone="pif" onClick={() => toggleType("offer")} floating={floating} icon={<span aria-hidden>🎁</span>}>
        {t("map_filters.pifs")}
      </FilterChip>
      <FilterChip active={only("request")} tone="wish" onClick={() => toggleType("request")} floating={floating} icon={<span aria-hidden>✨</span>}>
        {t("map_filters.wishes")}
      </FilterChip>
      {selectedDistance !== undefined && (
        <FilterChip
          active={selectedDistance !== null}
          onClick={() => onOpenSheet("location")}
          icon={<MapPin className="h-4 w-4" />}
          floating={floating}
        >
          {selectedDistance !== null
            ? t("feed.within_km", { km: selectedDistance })
            : t("filters.distance_title", "Avstånd")}
        </FilterChip>
      )}
      <FilterChip
        active={selectedCategories.length > 0}
        onClick={() => onOpenSheet("category")}
        floating={floating}
      >
        {selectedCategories.length === 1
          ? t(`categories.${selectedCategories[0]}`)
          : selectedCategories.length > 1
            ? t("filters.categories_count", { count: selectedCategories.length })
            : t("interactions.filter_category", "Kategori")}
      </FilterChip>
      {trailing}
    </ChipRow>
  );
}
