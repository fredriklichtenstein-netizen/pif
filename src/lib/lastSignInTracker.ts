import { supabase } from "@/integrations/supabase/client";
import { methodFromSession, setLastSignInMethod } from "./lastSignInMethod";

/**
 * Keeps "Senast använd" (Trello #137) current for devices that stay signed
 * in: whenever a session is present, store how it signed in. The explicit
 * calls at each sign-in still cover what a session can't tell apart (an
 * account with both Google and Apple).
 */
export function installLastSignInTracker(): void {
  supabase.auth.onAuthStateChange((event, session) => {
    if (event !== "INITIAL_SESSION" && event !== "SIGNED_IN") return;
    const method = methodFromSession(session);
    if (method) setLastSignInMethod(method);
  });
}
