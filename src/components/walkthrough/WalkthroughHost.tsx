import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuthStore } from "@/hooks/auth/authStore";
import { useWalkthroughStore } from "@/stores/walkthroughStore";
import {
  bubblePosition,
  WALKTHROUGH_EXEMPT_PATHS,
  WALKTHROUGH_STEPS,
} from "@/lib/walkthroughSteps";

const BUBBLE_MAX_WIDTH = 340;
const PAD = 6;

/** Another popup (announcements, terms, rating, a sheet) is on screen. */
function otherDialogOpen(): boolean {
  return !!document.querySelector(
    '[role="dialog"]:not([data-walkthrough]), [role="alertdialog"]',
  );
}

function anchorRect(anchor: string | undefined): DOMRect | null {
  if (!anchor) return null;
  const el = document.querySelector<HTMLElement>(`[data-tour="${anchor}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  if (r.bottom < 0 || r.top > window.innerHeight) return null;
  return r;
}

/**
 * The app walkthrough (Trello #88, decided by Fredrik 2026-12-06): a welcome
 * card, then the app dims and each bottom-nav item lights up in turn with a
 * bubble explaining it. Starts by itself once for a new account (after
 * "Skapa profil"; the account remembers it, `walkthrough_seen_at`), waiting
 * until no other popup is open; replayed from the home page and Settings.
 */
export function WalkthroughHost() {
  const { t } = useTranslation();
  const location = useLocation();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const profileCompleted = useAuthStore((s) => s.profileCompleted);
  const open = useWalkthroughStore((s) => s.open);
  const step = useWalkthroughStore((s) => s.step);
  const start = useWalkthroughStore((s) => s.start);
  const goTo = useWalkthroughStore((s) => s.goTo);
  const close = useWalkthroughStore((s) => s.close);

  // The account hasn't seen it yet: start it by itself when the time is right.
  const [pending, setPending] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const primaryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setPending(false);
    if (!userId || profileCompleted !== true) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await (supabase.rpc as any)("get_my_walkthrough_seen");
      // A failed lookup never starts it: better missed than shown every time.
      if (!cancelled && !error && data === false) setPending(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, profileCompleted]);

  const exempt = WALKTHROUGH_EXEMPT_PATHS.some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`),
  );

  useEffect(() => {
    if (!pending || open || exempt) return;
    const tryStart = () => {
      // Wait for a page with the nav, and for other popups to be closed.
      if (!document.querySelector('[data-tour="nav-feed"]') || otherDialogOpen()) return false;
      setPending(false);
      start();
      return true;
    };
    if (tryStart()) return;
    const id = window.setInterval(() => {
      if (tryStart()) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [pending, open, exempt, start]);

  const current = WALKTHROUGH_STEPS[step] ?? WALKTHROUGH_STEPS[0];
  const isLast = step === WALKTHROUGH_STEPS.length - 1;

  // Follow the lit element (layout shifts, rotation, the nav settling).
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      setRect(anchorRect(current.anchor));
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    update();
    const id = window.setInterval(update, 300);
    window.addEventListener("resize", update);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("resize", update);
    };
  }, [open, current.anchor]);

  useEffect(() => {
    if (open) primaryRef.current?.focus();
  }, [open, step]);

  const finish = useCallback(() => {
    close();
    if (userId) {
      void (supabase.rpc as any)("mark_walkthrough_seen").then(({ error }: { error: unknown }) => {
        if (error) console.warn("mark_walkthrough_seen failed", error);
      });
    }
  }, [close, userId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight" && !isLast) goTo(step + 1);
      if (e.key === "ArrowLeft" && step > 0) goTo(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step, isLast, finish, goTo]);

  if (!open) return null;

  const bubbleWidth = Math.min(BUBBLE_MAX_WIDTH, viewport.width - 24);
  const anchored = rect !== null;
  const pos = anchored
    ? bubblePosition({ left: rect.left, top: rect.top - PAD, width: rect.width }, viewport, bubbleWidth)
    : null;

  const card = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkthrough-title"
      aria-describedby="walkthrough-body"
      data-walkthrough
      className="pointer-events-auto rounded-2xl bg-background p-5 text-foreground shadow-2xl"
      style={
        pos
          ? { position: "fixed", left: pos.left, bottom: pos.bottom, width: bubbleWidth }
          : { width: bubbleWidth }
      }
    >
      {current.emoji && (
        <div className="mb-2 text-3xl" aria-hidden="true">
          {current.emoji}
        </div>
      )}
      <h2 id="walkthrough-title" className="text-lg font-semibold leading-tight">
        {t(`walkthrough.${current.id}_title`)}
      </h2>
      <p id="walkthrough-body" className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {t(`walkthrough.${current.id}_body`)}
      </p>
      <div className="mt-4 flex items-center gap-2">
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {t("walkthrough.step_count", { current: step + 1, total: WALKTHROUGH_STEPS.length })}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {!isLast && (
            <Button variant="ghost" size="sm" onClick={finish}>
              {t("walkthrough.skip")}
            </Button>
          )}
          {step > 0 && (
            <Button variant="outline" size="sm" onClick={() => goTo(step - 1)}>
              {t("walkthrough.back")}
            </Button>
          )}
          <Button
            ref={primaryRef}
            size="sm"
            onClick={() => (isLast ? finish() : goTo(step + 1))}
          >
            {isLast ? t("walkthrough.finish") : t("walkthrough.next")}
          </Button>
        </div>
      </div>
      {pos && (
        <span
          aria-hidden="true"
          className="absolute -bottom-1.5 h-3 w-3 rotate-45 bg-background"
          style={{ left: pos.arrowX - 6 }}
        />
      )}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[100]">
      {/* Blocks the app underneath while the tour is open. */}
      <div className={`absolute inset-0 ${anchored ? "" : "bg-black/55"}`} />
      {anchored && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-2xl transition-all duration-300 ease-out"
          style={{
            left: rect.left - PAD,
            top: rect.top - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.55), 0 0 0 3px hsl(var(--primary))",
          }}
        />
      )}
      {anchored ? card : <div className="absolute inset-0 flex items-center justify-center p-3">{card}</div>}
    </div>,
    document.body,
  );
}
