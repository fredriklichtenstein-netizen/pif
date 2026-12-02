import { MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { UserAvatar } from "@/components/messaging/UserAvatar";
import { useProfileSheetStore } from "@/stores/profileSheetStore";
import type { UserSearchResult } from "@/services/search/feedSearch";

/**
 * People matching the feed search, as a row of cards that open the profile
 * sheet (where "Visa alla … inlägg" filters the feed to them). Area only,
 * never an address.
 */
export function FeedUserResults({ users }: { users: UserSearchResult[] }) {
  const { t } = useTranslation();
  const openProfile = useProfileSheetStore((s) => s.open);
  if (users.length === 0) return null;
  return (
    <section aria-label={t("feed.search_people", "Personer")}>
      <h2 className="mb-1.5 text-sm font-semibold">{t("feed.search_people", "Personer")}</h2>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {users.map((u) => (
          <button
            key={u.id}
            type="button"
            onClick={() => openProfile({ id: u.id, name: u.name, avatar: u.avatar })}
            className="flex min-w-[9rem] max-w-[14rem] flex-shrink-0 items-center gap-2 rounded-lg border bg-background px-2.5 py-2 text-left hover:bg-muted/50"
          >
            <UserAvatar src={u.avatar} name={u.name} size={32} className="h-8 w-8 flex-shrink-0" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{u.name}</span>
              {u.city && (
                <span className="flex items-center gap-0.5 truncate text-xs text-muted-foreground">
                  <MapPin className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                  {u.city}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
