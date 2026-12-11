import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatImage } from "@/components/messaging/ChatImage";
import { CHAT_IMAGE_ONLY_TEXT, removeChatImage } from "@/lib/chatImages";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Loader2, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MainNav } from "@/components/MainNav";
import { flashToast } from "@/lib/flashToast";
import { useModerationStore } from "@/stores/moderationStore";
import { useProfileSheetStore } from "@/stores/profileSheetStore";
import { ModerationPostDialog } from "@/components/moderation/ModerationPostDialog";

/**
 * Moderering (Trello D6): reports from users, for moderators only (the RPCs
 * refuse everyone else). Open reports first; each one shows what was
 * reported and offers the actions that fit it. Every action is logged on the
 * report and tells the person affected why. No addresses, emails or chats:
 * a chat message is only ever shown as the reported text.
 */

type Kind = "post" | "comment" | "message" | "user";

interface LogEntry {
  action: string;
  reason: string | null;
  note: string | null;
  created_at: string;
  moderator: string | null;
}

interface Report {
  id: number;
  created_at: string;
  status: "open" | "handled";
  handled_at: string | null;
  reason: string | null;
  reason_text: string | null;
  description: string | null;
  target_kind: Kind;
  target_id: number | null;
  reported_text: string | null;
  item_id: number | null;
  item_title: string | null;
  item_type: "offer" | "request" | null;
  item_status: string | null;
  reported_user_id: string | null;
  reported_name: string | null;
  reported_suspended: boolean;
  reported_is_moderator: boolean;
  other_reports: number;
  reporter_name: string | null;
  comment_exists: boolean | null;
  message_hidden: boolean | null;
  /** Photo of a reported chat message, while it isn't hidden (Trello #156). */
  message_image_path?: string | null;
  actions: LogEntry[];
}

type Action = "delete_comment" | "hide_message" | "archive_item" | "suspend" | "unsuspend" | "mark_handled" | "reopen";

const DAY = 24 * 60 * 60 * 1000;

function stamp(iso: string, lang: string): string {
  return new Date(iso).toLocaleString(lang.startsWith("en") ? "en-GB" : "sv-SE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Moderation() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const focusId = Number(params.get("report")) || null;
  const isModerator = useModerationStore((s) => s.isModerator);
  const loadedFor = useModerationStore((s) => s.loadedFor);
  const [tab, setTab] = useState<"open" | "handled">("open");
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState<{ report: Report; action: Action } | null>(null);
  const [viewItem, setViewItem] = useState<number | null>(null);

  // The post opens in a popup so the moderator stays on this page. A
  // reported comment is opened and highlighted via ?post=&comment=, which
  // the comment hooks read when the card mounts.
  const openPost = (itemId: number, commentId?: number | null) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("post", String(itemId));
        if (commentId) next.set("comment", String(commentId));
        else next.delete("comment");
        return next;
      },
      { replace: true },
    );
    setViewItem(itemId);
  };
  const closePost = () => {
    setViewItem(null);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("post");
        next.delete("comment");
        return next;
      },
      { replace: true },
    );
    // The moderator may have acted from the card's own menu.
    void fetchReports(tab);
  };

  const fetchReports = useCallback(async (status: "open" | "handled") => {
    setError(false);
    const { data, error: rpcError } = await (supabase.rpc as any)("mod_list_reports", { p_status: status });
    if (rpcError) {
      console.error("[moderation] list failed", rpcError);
      setError(true);
      setReports([]);
      return;
    }
    setReports((data ?? []) as Report[]);
  }, []);

  // A link to one report (email, push) opens the tab it is in.
  const focusChecked = useRef(false);
  useEffect(() => {
    if (!isModerator) return;
    void (async () => {
      if (focusId && !focusChecked.current) {
        focusChecked.current = true;
        const { data } = await (supabase.rpc as any)("mod_list_reports", { p_status: null });
        const hit = ((data ?? []) as Report[]).find((r) => r.id === focusId);
        if (hit && hit.status !== tab) {
          setTab(hit.status);
          return;
        }
      }
      await fetchReports(tab);
    })();
  }, [isModerator, tab, focusId, fetchReports]);

  useEffect(() => {
    if (!focusId || !reports?.length) return;
    const el = document.getElementById(`report-${focusId}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusId, reports]);

  const header = (
    <div className="space-y-4">
      <Link to="/account-settings">
        <Button variant="ghost" size="sm" className="gap-1">
          <ArrowLeft size={16} />
          {t("settings.title", "Inställningar")}
        </Button>
      </Link>
      <h1 className="text-2xl font-bold flex items-center gap-2">
        <ShieldAlert className="h-6 w-6 text-primary" />
        {t("moderation.page_title")}
      </h1>
    </div>
  );

  let body: React.ReactNode;
  if (!loadedFor) {
    body = <Spinner />;
  } else if (!isModerator) {
    body = <p className="text-muted-foreground">{t("moderation.not_moderator")}</p>;
  } else {
    body = (
      <>
        <Tabs value={tab} onValueChange={(v) => { setReports(null); setTab(v as "open" | "handled"); }}>
          <TabsList>
            <TabsTrigger value="open">{t("moderation.tab_open")}</TabsTrigger>
            <TabsTrigger value="handled">{t("moderation.tab_handled")}</TabsTrigger>
          </TabsList>
        </Tabs>
        {reports === null ? (
          <Spinner />
        ) : error ? (
          <p className="text-destructive">{t("moderation.load_error")}</p>
        ) : reports.length === 0 ? (
          <p className="text-muted-foreground">
            {t(tab === "open" ? "moderation.empty_open" : "moderation.empty_handled")}
          </p>
        ) : (
          <div className="space-y-4">
            {reports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                focused={r.id === focusId}
                lang={i18n.language ?? "sv"}
                onAction={(action) => setPending({ report: r, action })}
                onOpenPost={openPost}
              />
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8 pb-24">
        <div className="max-w-3xl mx-auto space-y-6">
          {header}
          {body}
        </div>
      </div>
      <ActionDialog
        pending={pending}
        onClose={() => setPending(null)}
        onDone={() => {
          setPending(null);
          if (focusId) setParams({}, { replace: true });
          void fetchReports(tab);
        }}
      />
      <ModerationPostDialog itemId={viewItem} onClose={closePost} />
      <MainNav />
    </>
  );
}

function Spinner() {
  return (
    <div className="flex justify-center py-12">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
    </div>
  );
}

function ReportCard({
  report: r,
  focused,
  lang,
  onAction,
  onOpenPost,
}: {
  report: Report;
  focused: boolean;
  lang: string;
  onAction: (a: Action) => void;
  onOpenPost: (itemId: number, commentId?: number | null) => void;
}) {
  const { t } = useTranslation();
  const openProfile = useProfileSheetStore((s) => s.open);
  const deadline = new Date(new Date(r.created_at).getTime() + DAY);
  const overdue = r.status === "open" && deadline.getTime() < Date.now();

  const showComment = r.target_kind === "comment" && !!r.target_id && !!r.comment_exists;

  const itemArchived = r.item_status === "archived";
  const canDeleteComment = r.target_kind === "comment" && !!r.target_id && r.comment_exists;
  const canHideMessage = r.target_kind === "message" && !!r.target_id && r.message_hidden === false;
  const canArchive = r.target_kind === "post" && r.item_id != null && r.item_status != null && !itemArchived;
  const canSuspend = !!r.reported_user_id && !r.reported_is_moderator;

  return (
    <Card id={`report-${r.id}`} className={focused ? "ring-2 ring-primary" : undefined}>
      <CardContent className="pt-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{t(`moderation.kind_${r.target_kind}`)}</Badge>
          {r.status === "open" ? (
            <span className={`text-xs font-semibold rounded-full px-2.5 py-1 ${overdue ? "bg-destructive text-destructive-foreground" : "bg-pink-100 text-pink-800"}`}>
              {t(overdue ? "moderation.overdue" : "moderation.deadline", { time: stamp(deadline.toISOString(), lang) })}
            </span>
          ) : (
            r.handled_at && (
              <span className="text-xs text-muted-foreground">
                {t("moderation.handled_at", { time: stamp(r.handled_at, lang) })}
              </span>
            )
          )}
          <span className="text-xs text-muted-foreground ml-auto">#{r.id}</span>
        </div>

        <p className="text-sm">
          <span className="text-muted-foreground">{t("moderation.reason")}: </span>
          <strong>{r.reason || "–"}</strong>
        </p>

        {r.message_image_path && (
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("moderation.reported_photo")}
            </div>
            <div className="mt-1 max-w-xs">
              <ChatImage path={r.message_image_path} />
            </div>
          </div>
        )}
        {r.reported_text && !(r.message_image_path && r.reported_text.trim() === CHAT_IMAGE_ONLY_TEXT) && (
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("moderation.reported_text")}
            </div>
            <blockquote className="mt-1 whitespace-pre-wrap rounded border-l-4 border-primary bg-muted/50 px-3 py-2 text-sm">
              {r.reported_text}
            </blockquote>
          </div>
        )}
        {r.target_kind === "comment" && r.comment_exists === false && (
          <p className="text-xs text-muted-foreground">{t("moderation.comment_gone")}</p>
        )}
        {r.target_kind === "message" && r.message_hidden && (
          <p className="text-xs text-muted-foreground">{t("moderation.message_hidden")}</p>
        )}

        {r.item_title && r.target_kind !== "user" && (
          <p className="text-sm text-muted-foreground">
            {t("moderation.on_post", { title: r.item_title })}
            {itemArchived && ` (${t("moderation.post_archived")})`}
          </p>
        )}

        {(r.reason_text || r.description) && (
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("moderation.reporter_description")}
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm">
              {[r.reason_text, r.description].filter(Boolean).join("\n\n")}
            </p>
          </div>
        )}

        <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
          {r.reported_user_id && (
            <>
              <dt className="text-muted-foreground">{t("moderation.reported_person")}</dt>
              <dd>
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => openProfile({ id: r.reported_user_id!, name: r.reported_name ?? undefined })}
                >
                  {r.reported_name || "–"}
                </button>{" "}
                <span className="text-muted-foreground">
                  · {t("moderation.other_reports", { count: r.other_reports })}
                </span>
                {r.reported_suspended && (
                  <Badge variant="destructive" className="ml-2">{t("moderation.suspended_badge")}</Badge>
                )}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">{t("moderation.reported_by")}</dt>
          <dd>
            {r.reporter_name || "–"} <span className="text-muted-foreground">· {stamp(r.created_at, lang)}</span>
          </dd>
        </dl>

        {(r.item_id != null && r.target_kind !== "user") || r.reported_user_id ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {r.item_id != null && r.target_kind !== "user" && (
              <button
                type="button"
                className="text-sm text-primary hover:underline"
                onClick={() => onOpenPost(r.item_id!, showComment ? r.target_id : null)}
              >
                {t(showComment ? "moderation.open_comment" : "moderation.open_post")}
              </button>
            )}
            {r.reported_user_id && (
              <button
                type="button"
                className="text-sm text-primary hover:underline"
                onClick={() => openProfile({ id: r.reported_user_id!, name: r.reported_name ?? undefined })}
              >
                {t("moderation.open_profile")}
              </button>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          {canDeleteComment && (
            <Button size="sm" variant="destructive" onClick={() => onAction("delete_comment")}>
              {t("moderation.action_delete_comment")}
            </Button>
          )}
          {canHideMessage && (
            <Button size="sm" variant="destructive" onClick={() => onAction("hide_message")}>
              {t("moderation.action_hide_message")}
            </Button>
          )}
          {canArchive && (
            <Button size="sm" variant="destructive" onClick={() => onAction("archive_item")}>
              {t("moderation.action_archive_item")}
            </Button>
          )}
          {canSuspend && !r.reported_suspended && (
            <Button size="sm" variant="outline" className="border-destructive text-destructive" onClick={() => onAction("suspend")}>
              {t("moderation.action_suspend")}
            </Button>
          )}
          {canSuspend && r.reported_suspended && (
            <Button size="sm" variant="outline" onClick={() => onAction("unsuspend")}>
              {t("moderation.action_unsuspend")}
            </Button>
          )}
          {r.status === "open" ? (
            <Button size="sm" variant="secondary" onClick={() => onAction("mark_handled")}>
              {t("moderation.action_mark_handled")}
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => onAction("reopen")}>
              {t("moderation.action_reopen")}
            </Button>
          )}
        </div>

        {r.actions.length > 0 && (
          <div className="border-t pt-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">
              {t("moderation.log_title")}
            </div>
            <ul className="space-y-1 text-sm">
              {r.actions.map((a, i) => (
                <li key={i}>
                  <span className="text-muted-foreground">{stamp(a.created_at, lang)}</span>{" "}
                  {a.moderator && <span className="font-medium">{a.moderator}: </span>}
                  {t(`moderation.log_${a.action}`, a.action)}
                  {(a.reason || a.note) && <span className="text-muted-foreground"> – {a.reason || a.note}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const ACTION_COPY: Record<Action, { title: string; body: string; needsReason: boolean; destructive: boolean }> = {
  delete_comment: { title: "moderation.action_delete_comment", body: "moderation.confirm_delete_comment", needsReason: true, destructive: true },
  hide_message: { title: "moderation.action_hide_message", body: "moderation.confirm_hide_message", needsReason: true, destructive: true },
  archive_item: { title: "moderation.action_archive_item", body: "moderation.confirm_archive_item", needsReason: true, destructive: true },
  suspend: { title: "moderation.action_suspend", body: "moderation.confirm_suspend", needsReason: true, destructive: true },
  unsuspend: { title: "moderation.action_unsuspend", body: "moderation.confirm_unsuspend", needsReason: false, destructive: false },
  mark_handled: { title: "moderation.action_mark_handled", body: "moderation.confirm_mark_handled", needsReason: false, destructive: false },
  reopen: { title: "moderation.action_reopen", body: "", needsReason: false, destructive: false },
};

function ActionDialog({
  pending,
  onClose,
  onDone,
}: {
  pending: { report: Report; action: Action } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const copy = pending ? ACTION_COPY[pending.action] : null;
  const takesNote = pending?.action === "mark_handled";

  useEffect(() => {
    if (pending) setText("");
  }, [pending]);

  const canConfirm = useMemo(
    () => !!copy && !busy && (!copy.needsReason || text.trim().length > 0),
    [copy, busy, text],
  );

  const run = async () => {
    if (!pending) return;
    const { report: r, action } = pending;
    const reason = text.trim();
    const call = (fn: string, args: Record<string, unknown>) => (supabase.rpc as any)(fn, args);
    setBusy(true);
    try {
      // Remove a reported photo while it can still be read (hiding the
      // message makes it unreadable, also for Storage's delete).
      if (action === "hide_message") await removeChatImage(r.message_image_path);
      const { error } = await {
        delete_comment: () => call("mod_delete_comment", { p_comment_id: r.target_id, p_reason: reason, p_report_id: r.id }),
        hide_message: () => call("mod_hide_message", { p_report_id: r.id, p_reason: reason }),
        archive_item: () => call("mod_archive_item", { p_item_id: r.item_id, p_reason: reason, p_report_id: r.id }),
        suspend: () => call("mod_suspend_user", { p_user_id: r.reported_user_id, p_reason: reason, p_report_id: r.id }),
        unsuspend: () => call("mod_unsuspend_user", { p_user_id: r.reported_user_id, p_report_id: r.id }),
        mark_handled: () => call("mod_set_report_status", { p_report_id: r.id, p_status: "handled", p_note: reason || null }),
        reopen: () => call("mod_set_report_status", { p_report_id: r.id, p_status: "open", p_note: null }),
      }[action]();
      if (error) throw error;
      flashToast("success", t("moderation.done_toast"));
      onDone();
    } catch (e) {
      console.error("[moderation] action failed", e);
      flashToast("error", t("moderation.error_toast"), 3000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!pending} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        {copy && (
          <>
            <DialogHeader>
              <DialogTitle>{t(copy.title)}</DialogTitle>
              {copy.body && <DialogDescription>{t(copy.body)}</DialogDescription>}
            </DialogHeader>
            {(copy.needsReason || takesNote) && (
              <div className="space-y-2">
                <Label htmlFor="moderation-text">
                  {t(takesNote ? "moderation.note_label" : "moderation.reason_label")}
                </Label>
                <Textarea
                  id="moderation-text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t(takesNote ? "moderation.note_placeholder" : "moderation.reason_placeholder")}
                  maxLength={500}
                  rows={3}
                />
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                {t("moderation.cancel")}
              </Button>
              <Button
                variant={copy.destructive ? "destructive" : "default"}
                onClick={() => void run()}
                disabled={!canConfirm}
              >
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("moderation.confirm")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
