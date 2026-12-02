/**
 * Which inbox thread (and which chat in it) was open, so leaving Inkorg and
 * coming back reopens it (Trello C17). Kept for the browser session only, per
 * user, in sessionStorage with an in-memory fallback. The thread's back arrow
 * and tapping Inkorg while already in the inbox forget it.
 */
export interface InboxMemory {
  userId: string;
  threadKey: string;
  conversationId: string | null;
}

const KEY = "pif:inbox-open-thread";
let memory: InboxMemory | null = null;

export function readInboxMemory(userId: string | undefined): InboxMemory | null {
  if (!userId) return null;
  let value = memory;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) value = JSON.parse(raw) as InboxMemory;
  } catch {
    // Storage blocked: use the in-memory copy.
  }
  return value && value.userId === userId && typeof value.threadKey === "string" ? value : null;
}

export function writeInboxMemory(value: InboxMemory | null): void {
  memory = value;
  try {
    if (value) sessionStorage.setItem(KEY, JSON.stringify(value));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the in-memory copy still works until a reload.
  }
}
