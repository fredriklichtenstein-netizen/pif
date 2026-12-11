import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LegalBackButton } from "@/components/legal/LegalBackButton";
import { LanguageSelector } from "@/components/common/LanguageSelector";

// Public "how to delete your account" page. Google Play requires a web address
// where people can ask for deletion without installing the app. What gets
// deleted mirrors the privacy policy, section 4 (src/pages/Privacy.tsx) –
// keep the two in step.
const h1 = "text-3xl sm:text-4xl font-bold text-center mb-2 mt-2";
const meta = "text-sm text-muted-foreground text-center mb-8";
const h2 = "text-xl sm:text-2xl font-semibold mt-10 mb-3 text-foreground";
const p = "text-base leading-relaxed text-foreground/90 mb-4";
const ul = "list-disc pl-6 mb-4 space-y-1.5 text-foreground/90";
const ol = "list-decimal pl-6 mb-4 space-y-1.5 text-foreground/90";
const link = "text-primary underline";

function Swedish() {
  return (
    <article className="text-left">
      <h1 className={h1}>Radera ditt PIF-konto</h1>
      <p className={meta}>PIF drivs av PIF App AB</p>

      <h2 className={h2}>Radera kontot själv</h2>
      <ol className={ol}>
        <li>
          Logga in på{" "}
          <a href="https://pif.today" className={link}>
            pif.today
          </a>{" "}
          eller i appen.
        </li>
        <li>Gå till Profil → Inställningar → Farozon.</li>
        <li>Välj "Radera mitt konto" och bekräfta.</li>
      </ol>
      <p className={p}>Kontot raderas direkt.</p>

      <h2 className={h2}>Eller be oss radera det</h2>
      <p className={p}>
        Mejla{" "}
        <a href="mailto:hej@pif.community?subject=Radera%20mitt%20konto" className={link}>
          hej@pif.community
        </a>{" "}
        från den e-postadress kontot är registrerat på och skriv att du vill att vi raderar det. Vi
        raderar kontot inom 30 dagar och bekräftar via e-post.
      </p>

      <h2 className={h2}>Det här raderas</h2>
      <ul className={ul}>
        <li>Dina profiluppgifter (namn, e-post, profilbild, adress) raderas permanent.</li>
        <li>Dina piffar, önskningar och utkast som aldrig slutförts raderas, med bilder.</li>
      </ul>

      <h2 className={h2}>Det här anonymiseras</h2>
      <ul className={ul}>
        <li>
          Piffar och önskningar som slutförts, och dina meddelanden, visas med "Borttagen användare"
          så att den andra personen behåller sin historik.
        </li>
        <li>Dina betyg räknas anonymt i den andras snittbetyg, utan koppling till dig.</li>
      </ul>

      <p className={p}>
        Mer om hur vi hanterar personuppgifter står i vår{" "}
        <Link to="/privacy" className={link}>
          integritetspolicy
        </Link>
        .
      </p>
    </article>
  );
}

function English() {
  return (
    <article className="text-left">
      <h1 className={h1}>Delete your PIF account</h1>
      <p className={meta}>PIF is run by PIF App AB</p>

      <h2 className={h2}>Delete it yourself</h2>
      <ol className={ol}>
        <li>
          Sign in at{" "}
          <a href="https://pif.today" className={link}>
            pif.today
          </a>{" "}
          or in the app.
        </li>
        <li>Go to Profile → Settings → Danger Zone.</li>
        <li>Choose "Delete my account" and confirm.</li>
      </ol>
      <p className={p}>The account is deleted straight away.</p>

      <h2 className={h2}>Or ask us to delete it</h2>
      <p className={p}>
        Email{" "}
        <a href="mailto:hej@pif.community?subject=Delete%20my%20account" className={link}>
          hej@pif.community
        </a>{" "}
        from the email address the account is registered with, and say you want it deleted. We
        delete the account within 30 days and confirm by email.
      </p>

      <h2 className={h2}>What is deleted</h2>
      <ul className={ul}>
        <li>Your profile data (name, email, profile photo, address) is permanently deleted.</li>
        <li>Your pifs, wishes and drafts that were never completed are deleted, with their photos.</li>
      </ul>

      <h2 className={h2}>What is anonymised</h2>
      <ul className={ul}>
        <li>
          Completed pifs and wishes, and your messages, are shown with "Deleted user" so the other
          person keeps their history.
        </li>
        <li>Your ratings count anonymously towards the other person's average, with no link to you.</li>
      </ul>

      <p className={p}>
        More about how we handle personal data is in our{" "}
        <Link to="/privacy" className={link}>
          privacy policy
        </Link>
        .
      </p>
    </article>
  );
}

export default function DeleteAccountInfo() {
  const { i18n } = useTranslation();
  const isSwedish = i18n.language?.startsWith("sv");

  return (
    <div className="min-h-screen bg-background py-8 px-4 sm:px-6 pb-24 text-left">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <LegalBackButton label={isSwedish ? "Tillbaka" : "Back"} />
          <LanguageSelector />
        </div>
        {isSwedish ? <Swedish /> : <English />}
      </div>
    </div>
  );
}
