-- Trello #117: other people's saves ("Spara", table likes) only showed after a
-- refresh. Saves are private (likes RLS: own rows only), and Realtime applies
-- the same RLS, so nobody else ever got the event. Now items carries a public
-- counter kept by a trigger; items is in the realtime publication, so every
-- feed gets the new count as an items UPDATE, without any user ids.
--
-- Additive: one new column with a default; get_bulk_interaction_counts is
-- unchanged (installed app builds keep using it). The items UPDATE triggers
-- are all column-scoped (coordinates_json/location, item_type), so updating
-- saves_count fires none of them. Idempotent.

ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS saves_count integer NOT NULL DEFAULT 0;

GRANT SELECT (saves_count) ON public.items TO anon, authenticated;

CREATE OR REPLACE FUNCTION public._trg_likes_saves_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.items SET saves_count = saves_count + 1 WHERE id = NEW.item_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.items SET saves_count = GREATEST(0, saves_count - 1) WHERE id = OLD.item_id;
  END IF;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public._trg_likes_saves_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_likes_saves_count ON public.likes;
CREATE TRIGGER trg_likes_saves_count
  AFTER INSERT OR DELETE ON public.likes
  FOR EACH ROW EXECUTE FUNCTION public._trg_likes_saves_count();

-- Backfill (also corrects any drift if this is re-run).
UPDATE public.items i
   SET saves_count = c.n
  FROM (SELECT it.id, count(l.id)::int AS n
          FROM public.items it LEFT JOIN public.likes l ON l.item_id = it.id
         GROUP BY it.id) c
 WHERE c.id = i.id AND i.saves_count IS DISTINCT FROM c.n;
