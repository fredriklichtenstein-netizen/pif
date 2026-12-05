
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { AtSign, Smile } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import data from '@emoji-mart/data';
import Picker from '@emoji-mart/react';
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { safeGetItem, safeSetItem, safeRemoveItem } from "@/utils/safeStorage";
import { useCommentMentions } from "./CommentMentionContext";
import {
  activeMentionQuery,
  filterCandidates,
  mentionsStillInText,
  type CommentMentionPick,
  type MentionCandidate,
} from "@/lib/commentMentions";

interface CommentInputProps {
  onSubmit: (text: string, mentions?: CommentMentionPick[]) => void;
  placeholder?: string;
  disabled?: boolean;
  /**
   * Identifies this input for draft persistence (e.g. `reply:${commentId}`
   * for a reply box). Defaults to the current pathname, which is unique
   * enough for a page's single main comment box. Pass an explicit key for
   * any input that shares a page with others (like per-comment replies) to
   * avoid draft collisions between them.
   */
  draftKey?: string;
}

export function CommentInput({ onSubmit, placeholder = "Write a comment...", disabled = false, draftKey }: CommentInputProps) {
  const location = useLocation();
  const storageKey = `pif:comment-draft:${draftKey ?? location.pathname}`;
  const [text, setText] = useState(() => safeGetItem(storageKey) ?? "");
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [caret, setCaret] = useState(0);
  const [picks, setPicks] = useState<CommentMentionPick[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { user } = useGlobalAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const mentionCtx = useCommentMentions();
  const canMention = !!mentionCtx && !!user;

  const updateText = (value: string) => {
    setText(value);
    if (value) {
      safeSetItem(storageKey, value);
    } else {
      safeRemoveItem(storageKey);
    }
  };

  const query = canMention ? activeMentionQuery(text, caret) : null;
  const wantsCandidates = !!query && !!mentionCtx && !mentionCtx.loaded;
  useEffect(() => {
    if (wantsCandidates) mentionCtx?.load();
  }, [wantsCandidates, mentionCtx]);
  const suggestions = useMemo(
    () => (query && mentionCtx ? filterCandidates(mentionCtx.candidates, query.query) : []),
    [query?.query, query?.start, mentionCtx?.candidates],
  );
  const showSuggestions = !!query && !disabled;

  const requireAuth = (): boolean => {
    if (!user) {
      toast(t('comments.login_to_comment', 'Logga in för att kommentera'));
      navigate('/auth');
      return false;
    }
    return true;
  };

  const handleSubmit = () => {
    if (!text.trim() || disabled) return;
    if (!requireAuth()) return;
    const tagged = mentionsStillInText(text, picks);
    onSubmit(text, tagged.length ? tagged : undefined);
    safeRemoveItem(storageKey);
    setText("");
    setPicks([]);
    setCaret(0);
  };

  const choose = (c: MentionCandidate) => {
    if (!query) return;
    const insert = `@${c.firstName} `;
    const next = text.slice(0, query.start) + insert + text.slice(caret);
    const pos = query.start + insert.length;
    updateText(next);
    setPicks((prev) => [...prev.filter((p) => p.id !== c.id), { id: c.id, name: c.firstName }]);
    setCaret(pos);
    setActiveIndex(0);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  const startMention = () => {
    if (!requireAuth()) return;
    const el = textareaRef.current;
    const at = el ? el.selectionStart ?? text.length : text.length;
    const needsSpace = at > 0 && !/\s/.test(text[at - 1]);
    const insert = `${needsSpace ? " " : ""}@`;
    const next = text.slice(0, at) + insert + text.slice(at);
    const pos = at + insert.length;
    updateText(next);
    setCaret(pos);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (showSuggestions && suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(suggestions[Math.min(activeIndex, suggestions.length - 1)]);
        return;
      }
    }
    if (e.key === "Escape" && showSuggestions) {
      e.preventDefault();
      setCaret(-1);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const syncCaret = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    setCaret(e.currentTarget.selectionStart ?? 0);
  };

  const handleEmojiSelect = (emoji: any) => {
    updateText(text + emoji.native);
    setShowEmojiPicker(false);
  };

  return (
    <div className="flex gap-2">
      <div className="flex-1 relative">
        {showSuggestions && (
          <div
            className="absolute bottom-full left-0 right-0 z-20 mb-1 max-h-60 overflow-y-auto rounded-md border bg-popover p-1 shadow-md"
            role="listbox"
            aria-label={t('comments.mention_list', 'Tagga någon')}
          >
            {!mentionCtx?.loaded ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">{t('comments.mention_loading', 'Hämtar…')}</p>
            ) : suggestions.length === 0 ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">
                {t('comments.mention_none', 'Du kan tagga inläggets ägare och de som har kommenterat eller visat intresse.')}
              </p>
            ) : (
              suggestions.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={i === activeIndex}
                  // Keep focus (and the caret) in the text field.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(c)}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${i === activeIndex ? 'bg-muted' : 'hover:bg-muted'}`}
                >
                  {c.avatarUrl ? (
                    <img src={c.avatarUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs">
                      {c.firstName.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="truncate">{`${c.firstName} ${c.lastName}`.trim()}</span>
                  {c.isOwner && (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{t('comments.mention_owner', 'Ägare')}</span>
                  )}
                </button>
              ))
            )}
          </div>
        )}
        <Textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            updateText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          onSelect={syncCaret}
          onClick={syncCaret}
          onBlur={() => setTimeout(() => setCaret(-1), 150)}
          placeholder={placeholder}
          className={`min-h-[50px] py-2 resize-none ${canMention ? 'pr-16' : 'pr-10'}`}
          disabled={disabled}
        />
        <div className="absolute right-2 bottom-2 flex items-center gap-1.5">
          {canMention && (
            <button
              type="button"
              className="text-gray-400 hover:text-gray-600"
              onMouseDown={(e) => e.preventDefault()}
              onClick={startMention}
              disabled={disabled}
              aria-label={t('comments.mention_button', 'Tagga någon')}
              title={t('comments.mention_button', 'Tagga någon')}
            >
              <AtSign size={18} />
            </button>
          )}
          <Popover open={showEmojiPicker && !disabled} onOpenChange={setShowEmojiPicker}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="text-gray-400 hover:text-gray-600"
                onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                disabled={disabled}
              >
                <Smile size={18} />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-full p-0">
              <Picker
                data={data}
                onEmojiSelect={handleEmojiSelect}
                theme="light"
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <Button
        onClick={handleSubmit}
        size="sm"
        className="self-end whitespace-nowrap h-9"
        disabled={disabled}
      >
        Post
      </Button>
    </div>
  );
}
