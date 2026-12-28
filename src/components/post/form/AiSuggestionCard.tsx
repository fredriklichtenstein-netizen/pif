import { useState } from "react";
import { Sparkles, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { MAX_ANALYSED_PHOTOS, suggestFromPostImages, type PostSuggestion } from "@/lib/aiImage";

interface AiSuggestionCardProps {
  imageUrls: string[];
  itemType: "offer" | "request";
  onUse: (suggestion: PostSuggestion) => void;
}

/**
 * Trello D1: on request, Claude suggests a title, description, category and
 * condition from the post's photos (up to MAX_ANALYSED_PHOTOS). Nothing is filled in until the user
 * taps "Använd förslaget", and everything stays editable afterwards.
 */
export function AiSuggestionCard({ imageUrls, itemType, onUse }: AiSuggestionCardProps) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<"idle" | "loading" | "failed" | "done">("idle");
  const [suggestion, setSuggestion] = useState<PostSuggestion | null>(null);
  const several = imageUrls.length > 1;

  const run = async () => {
    setState("loading");
    const result = await suggestFromPostImages(imageUrls, itemType, i18n.language);
    if (result) {
      setSuggestion(result);
      setState("idle");
    } else {
      setState("failed");
    }
  };

  if (state === "done") return null;

  if (suggestion) {
    return (
      <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4" data-testid="ai-suggestion">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden />
          {several ? t("post.ai_suggestion_title_many") : t("post.ai_suggestion_title")}
        </p>
        <div className="space-y-1 text-sm">
          <p className="font-semibold">{suggestion.title}</p>
          {suggestion.description && <p className="text-muted-foreground">{suggestion.description}</p>}
          <p className="text-xs text-muted-foreground">
            {t(`categories.${suggestion.category}`)}
            {suggestion.condition ? ` · ${t(conditionLabel(itemType, suggestion.condition))}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onUse(suggestion);
              setState("done");
            }}
          >
            {t("post.ai_use")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setState("done")}>
            {t("post.ai_dismiss")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("post.ai_note")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="outline"
        className="w-full gap-2"
        onClick={run}
        disabled={state === "loading"}
        data-testid="ai-suggest-button"
      >
        {state === "loading" ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Sparkles className="h-4 w-4 text-primary" aria-hidden />
        )}
        {state === "loading"
          ? t(several ? "post.ai_loading_many" : "post.ai_loading")
          : t(several ? "post.ai_suggest_many" : "post.ai_suggest")}
      </Button>
      {imageUrls.length > MAX_ANALYSED_PHOTOS && state !== "failed" && (
        <p className="text-xs text-muted-foreground">
          {t("post.ai_first_photos", { count: MAX_ANALYSED_PHOTOS })}
        </p>
      )}
      {state === "failed" && <p className="text-xs text-muted-foreground">{t("post.ai_failed")}</p>}
    </div>
  );
}

function conditionLabel(itemType: "offer" | "request", key: string): string {
  if (itemType === "request") {
    return key === "any" ? "conditions.any" : key === "good" ? "conditions.good_enough" : "conditions.prefer_new";
  }
  return `conditions.${key}`;
}
