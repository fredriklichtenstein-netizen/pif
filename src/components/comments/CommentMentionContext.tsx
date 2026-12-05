import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { fetchMentionCandidates, type MentionCandidate } from "@/lib/commentMentions";

/**
 * Which post the comment boxes belong to, plus its tag candidates, loaded
 * once on the first "@" (Trello #87). Without a provider, tagging is off.
 */
interface CommentMentionValue {
  candidates: MentionCandidate[];
  loaded: boolean;
  load: () => void;
}

const Ctx = createContext<CommentMentionValue | null>(null);

export function CommentMentionProvider({ itemId, children }: { itemId: string; children: ReactNode }) {
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [loaded, setLoaded] = useState(false);
  const loading = useRef(false);
  const numericId = parseInt(itemId, 10);

  const load = useCallback(() => {
    if (loading.current || loaded || isNaN(numericId)) return;
    loading.current = true;
    fetchMentionCandidates(numericId)
      .then((list) => {
        setCandidates(list);
        setLoaded(true);
      })
      .finally(() => {
        loading.current = false;
      });
  }, [loaded, numericId]);

  return <Ctx.Provider value={{ candidates, loaded, load }}>{children}</Ctx.Provider>;
}

export const useCommentMentions = () => useContext(Ctx);
