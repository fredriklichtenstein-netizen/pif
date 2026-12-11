import { useTranslation } from "react-i18next";
import type { MyList } from "@/utils/mapFiltersStorage";
import { ChipRow, FilterChip } from "./FilterChip";

/** A "Mitt" list, plus the feed-only drafts view. */
export type MyListChoice = MyList | "drafts";

/** Order shown in the "Mitt" row: your own posts first, then what you've done on others'. */
export const FEED_MY_LISTS: MyListChoice[] = ["posts", "with_interest", "drafts", "interested", "commented", "saved"];
/** Drafts have no place on the map. */
export const MAP_MY_LISTS: MyListChoice[] = ["posts", "with_interest", "interested", "commented", "saved"];

interface Props {
  lists: MyListChoice[];
  value: MyListChoice;
  onChange: (value: MyListChoice) => void;
  floating?: boolean;
}

/** The sub-choices of the "Mitt" view (Trello #154), shared by feed and map. */
export function MyListChips({ lists, value, onChange, floating }: Props) {
  const { t } = useTranslation();
  return (
    <ChipRow label={t("filters.my_lists", "Mina listor")}>
      {lists.map((list) => (
        <FilterChip key={list} active={value === list} onClick={() => onChange(list)} floating={floating}>
          {t(`filters.my_${list}`)}
        </FilterChip>
      ))}
    </ChipRow>
  );
}
