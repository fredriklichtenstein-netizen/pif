/**
 * One chat for two people with several pifs together (Trello #150).
 *
 * The database keeps one conversation per post (every pif function finds its
 * chat by post + the two people, and installed app builds read it that way).
 * The app shows the open chats of the same two people about active pifs as
 * one chat instead: the messages of all of them in one timeline, whichever
 * post it's opened from. A message is sent into the chat of the post it was
 * opened from. Wishes keep their own chats (several helpers per wish).
 */

export interface LinkedChat {
  conversationId: string;
  itemId: string;
  title: string | null;
}

export interface LinkableChat {
  conversationId: string;
  itemId: string | null;
  title: string | null;
  /** "offer" for a pif. */
  itemType: string | null;
  /** The post's status (completed / archived end it). */
  itemStatus: string | null;
  closedAt: string | null | undefined;
  reopenedAt: string | null | undefined;
  /** The other person in the chat. */
  otherUserId: string | null;
}

const isTerminal = (status: string | null) => {
  const s = (status || "").toLowerCase();
  return s === "completed" || s === "archived";
};

/**
 * For each chat that shares its two people with at least one other open chat
 * about an active pif: those other chats, oldest post first. Chats that
 * aren't linked are left out.
 */
export function linkPifChats(chats: LinkableChat[]): Record<string, LinkedChat[]> {
  const byPerson = new Map<string, LinkableChat[]>();
  for (const c of chats) {
    if (!c.itemId || !c.otherUserId) continue;
    if (c.itemType !== "offer" || isTerminal(c.itemStatus)) continue;
    if (c.closedAt && !c.reopenedAt) continue;
    const list = byPerson.get(c.otherUserId) ?? [];
    list.push(c);
    byPerson.set(c.otherUserId, list);
  }
  const out: Record<string, LinkedChat[]> = {};
  for (const group of byPerson.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => Number(a.itemId) - Number(b.itemId));
    for (const c of sorted) {
      out[c.conversationId] = sorted
        .filter((o) => o.conversationId !== c.conversationId)
        .map((o) => ({ conversationId: o.conversationId, itemId: o.itemId as string, title: o.title }));
    }
  }
  return out;
}
