import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LegalBackButton } from "@/components/legal/LegalBackButton";
import { LanguageSelector } from "@/components/common/LanguageSelector";

// Child safety standards (Google Play's child safety standards declaration
// requires a public page that names child sexual abuse and exploitation).
// Same typography as the terms (src/pages/Terms.tsx).
const h1 = "text-3xl sm:text-4xl font-bold text-center mb-2 mt-2";
const meta = "text-sm text-muted-foreground text-center mb-8";
const h2 = "text-xl sm:text-2xl font-semibold mt-10 mb-3 text-foreground";
const p = "text-base leading-relaxed text-foreground/90 mb-4";
const ul = "list-disc pl-6 mb-4 space-y-1.5 text-foreground/90";
const link = "text-primary underline";

const EFFECTIVE = { sv: "11 december 2026", en: "11 December 2026" };

function Swedish() {
  return (
    <article className="text-left">
      <h1 className={h1}>Barnsäkerhet i PIF</h1>
      <p className={meta}>Gäller från {EFFECTIVE.sv}</p>

      <p className={p}>
        PIF drivs av PIF App AB, org.nr 559129-3690. Den här sidan beskriver hur vi arbetar mot
        sexuella övergrepp på och sexuell exploatering av barn. Den gäller tillsammans med våra{" "}
        <Link to="/villkor" className={link}>
          användarvillkor
        </Link>
        .
      </p>

      <h2 className={h2}>1. Nolltolerans</h2>
      <p className={p}>
        PIF har nolltolerans mot sexuella övergrepp på och sexuell exploatering av barn. Det är
        förbjudet att i PIF:
      </p>
      <ul className={ul}>
        <li>lägga upp, skicka, efterfråga eller länka till material som visar sexuella övergrepp på barn;</li>
        <li>
          kontakta barn i sexuellt syfte (grooming), eller försöka få ett barn att träffas, skicka bilder
          eller flytta kontakten till en annan tjänst i sådant syfte;
        </li>
        <li>sexualisera barn i text, bilder eller kommentarer;</li>
        <li>använda PIF för att handla med, utnyttja eller utpressa barn.</li>
      </ul>

      <h2 className={h2}>2. Åldersgräns</h2>
      <p className={p}>
        Du måste vara minst 16 år för att använda PIF, och bekräftar det när du skapar konto. Får vi
        veta att någon under 16 år har ett konto stänger vi av det.
      </p>

      <h2 className={h2}>3. Så anmäler du</h2>
      <ul className={ul}>
        <li>
          I appen: välj "Anmäl" i menyn på ett inlägg, en kommentar, ett chattmeddelande eller en
          persons profil. Du kan också blockera personen.
        </li>
        <li>
          Via e-post:{" "}
          <a href="mailto:hej@pif.community" className={link}>
            hej@pif.community
          </a>
          .
        </li>
        <li>
          Är ett barn i akut fara, ring 112. Du kan också anmäla direkt till{" "}
          <a href="https://polisen.se" className={link} target="_blank" rel="noopener noreferrer">
            Polisen
          </a>
          .
        </li>
      </ul>

      <h2 className={h2}>4. Det här gör vi</h2>
      <ul className={ul}>
        <li>Vi går igenom anmälningar inom 24 timmar.</li>
        <li>Vi tar bort innehållet och stänger av kontot direkt.</li>
        <li>Vi anmäler det till Polisen och samarbetar med dem.</li>
        <li>Kontot får inte komma tillbaka.</li>
      </ul>

      <h2 className={h2}>5. Lagar</h2>
      <p className={p}>
        Vi följer svensk lag och EU-lagstiftning om skydd av barn, och de krav som appbutikerna ställer.
      </p>

      <h2 className={h2}>6. Kontakt</h2>
      <p className={p}>
        Ansvarig för barnsäkerhet i PIF är PIF App AB. Kontakt:{" "}
        <a href="mailto:hej@pif.community" className={link}>
          hej@pif.community
        </a>
      </p>
    </article>
  );
}

function English() {
  return (
    <article className="text-left">
      <h1 className={h1}>Child safety in PIF</h1>
      <p className={meta}>Effective from {EFFECTIVE.en}</p>

      <p className={p}>
        PIF is run by PIF App AB, company reg. no. 559129-3690. This page describes how we work against
        child sexual abuse and exploitation (CSAE). It applies together with our{" "}
        <Link to="/villkor" className={link}>
          terms of use
        </Link>
        .
      </p>

      <h2 className={h2}>1. Zero tolerance</h2>
      <p className={p}>
        PIF has zero tolerance for child sexual abuse and exploitation. In PIF it is forbidden to:
      </p>
      <ul className={ul}>
        <li>post, send, ask for or link to child sexual abuse material (CSAM);</li>
        <li>
          contact children for sexual purposes (grooming), or try to get a child to meet, send photos or
          move the conversation to another service for such purposes;
        </li>
        <li>sexualise children in text, photos or comments;</li>
        <li>use PIF to traffic, exploit or extort children.</li>
      </ul>

      <h2 className={h2}>2. Age limit</h2>
      <p className={p}>
        You must be at least 16 years old to use PIF, and you confirm this when you create an account.
        If we learn that someone under 16 has an account, we close it.
      </p>

      <h2 className={h2}>3. How to report</h2>
      <ul className={ul}>
        <li>
          In the app: choose "Report" in the menu of a post, a comment, a chat message or a person's
          profile. You can also block the person.
        </li>
        <li>
          By email:{" "}
          <a href="mailto:hej@pif.community" className={link}>
            hej@pif.community
          </a>
          .
        </li>
        <li>
          If a child is in immediate danger, call 112. You can also report directly to the{" "}
          <a href="https://polisen.se/en" className={link} target="_blank" rel="noopener noreferrer">
            Swedish Police
          </a>
          .
        </li>
      </ul>

      <h2 className={h2}>4. What we do</h2>
      <ul className={ul}>
        <li>We review reports within 24 hours.</li>
        <li>We remove the content and suspend the account immediately.</li>
        <li>We report it to the police and cooperate with them.</li>
        <li>The account is not allowed back.</li>
      </ul>

      <h2 className={h2}>5. Laws</h2>
      <p className={p}>
        We comply with Swedish and EU law on child protection, and with the app stores' requirements.
      </p>

      <h2 className={h2}>6. Contact</h2>
      <p className={p}>
        PIF App AB is responsible for child safety in PIF. Contact:{" "}
        <a href="mailto:hej@pif.community" className={link}>
          hej@pif.community
        </a>
      </p>
    </article>
  );
}

export default function ChildSafety() {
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
