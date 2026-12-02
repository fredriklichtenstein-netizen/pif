import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";

interface FeedSearchFieldProps {
  value: string;
  onChange: (value: string) => void;
}

/** The feed's search box (Trello #129): posts by title/description, people by name. */
export function FeedSearchField({ value, onChange }: FeedSearchFieldProps) {
  const { t } = useTranslation();
  return (
    <form
      role="search"
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        // Close the phone keyboard; the results are already showing.
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        type="search"
        enterKeyHint="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("feed.search_placeholder", "Sök inlägg eller personer")}
        aria-label={t("feed.search_label", "Sök i flödet")}
        maxLength={120}
        className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-9 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          aria-label={t("feed.search_clear", "Rensa sökningen")}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </form>
  );
}
