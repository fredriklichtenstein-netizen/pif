import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Loader2 } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { appOrigin } from "@/lib/appOrigin";

interface MagicLinkDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** What's already typed in the sign-in form, so nobody types it twice. */
  initialEmail?: string;
}

/**
 * Sign in with a link sent by email, no password (Trello #76).
 *
 * Existing accounts only (`shouldCreateUser: false`): a new account still
 * goes through "Skapa konto" and its terms step. The email (template
 * `magic_link`) links to /email-confirmation?token_hash=…&type=magiclink,
 * which verifies it with verifyOtp, so it works in another browser or device
 * than the one that asked for it.
 *
 * Like the password reset, the reply never says whether an account exists.
 */
export function MagicLinkDialog({ isOpen, onClose, initialEmail = "" }: MagicLinkDialogProps) {
  const { t } = useTranslation();
  const [email, setEmail] = useState(initialEmail);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (isOpen) setEmail(initialEmail);
  }, [isOpen, initialEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${appOrigin()}/email-confirmation`,
        },
      });
      if (otpError) {
        const code = (otpError as { code?: string }).code ?? "";
        if (otpError.status === 429 || code.includes("rate_limit")) {
          setError(t("auth.magic_link_rate_limited"));
          return;
        }
        // No such account (signups are off for this call): answer as if it
        // were sent, so the dialog can't be used to look up addresses.
        if (code !== "otp_disabled" && code !== "user_not_found" && !/signups? not allowed/i.test(otpError.message)) {
          setError(t("auth.magic_link_failed"));
          return;
        }
      }
      setSubmitted(true);
    } catch {
      setError(t("auth.magic_link_failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setSubmitted(false);
    setError(null);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{t("auth.magic_link_title")}</DialogTitle>
          <DialogDescription>{t("auth.magic_link_description")}</DialogDescription>
        </DialogHeader>

        {!submitted ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="magic-link-email">{t("auth.email_input_label")}</Label>
              <Input
                id="magic-link-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("auth.enter_email_address")}
                required
                disabled={loading}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={loading}>
                {t("auth.cancel")}
              </Button>
              <Button type="submit" disabled={loading || !email.trim()}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("auth.sending")}
                  </>
                ) : (
                  t("auth.magic_link_send")
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-4">
            <Alert>
              <AlertDescription className="text-center py-2">
                <Trans
                  i18nKey="auth.magic_link_sent"
                  values={{ email: email.trim() }}
                  components={{ strong: <strong /> }}
                />
              </AlertDescription>
            </Alert>
            <DialogFooter>
              <Button onClick={handleClose}>{t("auth.close")}</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
