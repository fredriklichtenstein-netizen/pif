import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { UserPlus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { appOrigin } from "@/lib/appOrigin";
import { cn } from "@/lib/utils";

interface MyInvite {
  code: string;
  joined: number;
}

/** The person's invite link: <app>/?ref=inv-<code> (see campaignRef.ts). */
export function inviteUrl(code: string): string {
  return `${appOrigin()}/?ref=inv-${code}`;
}

/**
 * "Bjud in vänner och grannar" (Trello D4). Opens the share sheet with the
 * person's own invite link, or copies it where there is none (desktop, the
 * Android app). Shows how many have signed up through the link — a count,
 * never who. Renders nothing until the code has loaded (signed-in only).
 */
export function InviteFriendsCard({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [invite, setInvite] = useState<MyInvite | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await (supabase.rpc as any)("get_my_invite");
      if (cancelled) return;
      if (error) {
        console.warn("[InviteFriendsCard] get_my_invite failed", error.message);
        return;
      }
      if (data && typeof data.code === "string") {
        setInvite({ code: data.code, joined: Number(data.joined) || 0 });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleInvite = useCallback(async () => {
    if (!invite) return;
    const url = inviteUrl(invite.code);
    const text = t("invite.share_text");
    setBusy(true);
    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: t("invite.share_title"), text, url });
          void (supabase.rpc as any)("record_invite_share");
          return;
        } catch (error) {
          if ((error as Error)?.name === "AbortError") return;
          // Share sheet unavailable (e.g. not allowed here): copy instead.
        }
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      void (supabase.rpc as any)("record_invite_share");
      toast({ title: t("invite.copied"), description: t("invite.copied_hint") });
    } catch (error) {
      console.error("[InviteFriendsCard] sharing failed", error);
      toast({ title: t("invite.failed"), description: url, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }, [invite, t, toast]);

  if (!invite) return null;

  return (
    <div className={cn("rounded-2xl border border-pink-200 bg-white/80 p-5 shadow-sm", className)}>
      <div className="flex items-start gap-3">
        <div className="rounded-full bg-pink-100 p-2.5 text-pink-600 shrink-0">
          <UserPlus className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-gray-900">{t("invite.title")}</h3>
          <p className="mt-1 text-sm text-gray-600">{t("invite.description")}</p>
          {invite.joined > 0 && (
            <p className="mt-2 text-sm font-medium text-green-700">
              {t("invite.joined", { count: invite.joined })}
            </p>
          )}
          <Button className="mt-3 rounded-full" onClick={handleInvite} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
            {t("invite.button")}
          </Button>
        </div>
      </div>
    </div>
  );
}
