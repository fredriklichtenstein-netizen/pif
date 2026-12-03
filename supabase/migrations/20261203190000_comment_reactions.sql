-- Trello #96, part 2: comments get the same six emoji reactions as chat
-- messages, instead of the old thumbs up. A reaction is a comment_likes row
-- with an emoji: one per person per comment (the existing unique key), and
-- choosing another emoji updates the row.
--
-- Additive: the default '👍' keeps every existing like (they become 👍
-- reactions) and keeps installed app builds working, which still insert rows
-- without an emoji and count rows as likes. Idempotent.

ALTER TABLE public.comment_likes
  ADD COLUMN IF NOT EXISTS emoji text NOT NULL DEFAULT '👍';

ALTER TABLE public.comment_likes DROP CONSTRAINT IF EXISTS comment_likes_emoji_check;
ALTER TABLE public.comment_likes ADD CONSTRAINT comment_likes_emoji_check
  CHECK (emoji = ANY (ARRAY['❤️', '👍', '😂', '😮', '😢', '🙏']));

-- Change one's own reaction, on an open post only (same rule as adding one).
DROP POLICY IF EXISTS comment_likes_update_own ON public.comment_likes;
CREATE POLICY comment_likes_update_own ON public.comment_likes
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.comments c
                WHERE c.id = comment_likes.comment_id AND public.item_is_open(c.item_id))
  );

-- The table has table-wide grants (anon too); new column readable like the
-- rest, and only the emoji is updatable.
GRANT SELECT (emoji) ON public.comment_likes TO anon, authenticated;
REVOKE UPDATE ON public.comment_likes FROM anon, authenticated;
GRANT UPDATE (emoji) ON public.comment_likes TO authenticated;
