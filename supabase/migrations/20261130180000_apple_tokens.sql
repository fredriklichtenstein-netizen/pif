-- Sign in with Apple: the refresh token Apple issues for a user, so that
-- deleting the account can revoke it (App Store guideline 5.1.1(v)).
-- Written by edge function apple-token after a native Apple sign-in, read and
-- revoked by delete-account. Server-only: RLS on with no policies and no
-- grants to anon/authenticated, so only the service role can touch it.
-- Deleted with the account (cascade). Idempotent.
CREATE TABLE IF NOT EXISTS public.apple_tokens (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  apple_sub text NOT NULL,
  refresh_token text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.apple_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.apple_tokens FROM anon, authenticated;
