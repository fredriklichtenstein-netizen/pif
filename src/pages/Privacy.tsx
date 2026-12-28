import { useTranslation } from "react-i18next";
import { LegalBackButton } from "@/components/legal/LegalBackButton";
import { Link } from "react-router-dom";
import { LanguageSelector } from "@/components/common/LanguageSelector";

// Shared typography classes
const h1 = "text-3xl sm:text-4xl font-bold text-center mb-8 mt-2";
const h2 = "text-xl sm:text-2xl font-semibold mt-10 mb-3 text-foreground";
const p = "text-base leading-relaxed text-foreground/90 mb-4";
const ul = "list-disc pl-6 mb-4 space-y-1.5 text-foreground/90";
const block = "bg-muted/40 border border-border rounded-lg p-4 mb-6 leading-relaxed";
const tableWrap = "overflow-x-auto mb-6 border border-border rounded-lg";
const table = "w-full text-left text-sm";
const th = "px-4 py-2 bg-muted font-semibold border-b border-border";
const td = "px-4 py-3 border-b border-border last:border-b-0 align-top";

function SwedishPolicy() {
  return (
    <article className="text-left">
      <h1 className={h1}>Integritetspolicy</h1>
      <p className={p}>
        <strong>PIF App AB</strong> ("PIF", "vi", "oss") värnar om din integritet. Denna
        integritetspolicy förklarar hur vi samlar in, använder och skyddar dina personuppgifter
        när du använder vår tjänst på app.pif.community.
      </p>
      <p className={p}>
        Vad som gäller när du använder PIF står i våra{" "}
        <Link to="/villkor" className="text-primary underline">användarvillkor</Link>.
      </p>
      <div className={block}>
        <strong>Personuppgiftsansvarig</strong>
        <br />PIF App AB
        <br />Kristinebergs slottsväg 3
        <br />112 14 Stockholm, Sverige
        <br />Org.nr: 559129-3690
        <br />E-post: hej@pif.community
      </div>

      <h2 className={h2}>1. Vilka uppgifter vi samlar in</h2>
      <p className={p}><strong>Uppgifter du lämnar:</strong></p>
      <ul className={ul}>
        <li>Namn, e-postadress och profilbild vid registrering</li>
        <li>Adress och upphämtningspreferenser i profilinställningar</li>
        <li>Innehåll du publicerar (piffar, önskningar, bilder, beskrivningar)</li>
        <li>Meddelanden du skickar till andra användare</li>
        <li>Betyg och kommentarer du lämnar efter genomförda utbyten</li>
      </ul>
      <p className={p}>
        Om du loggar in med Google får vi ditt namn, din e-postadress och din profilbild från ditt
        Google-konto. Vi får inte ditt Google-lösenord eller tillgång till något annat i kontot.
      </p>
      <p className={p}>
        Om du loggar in med Apple i PIF-appen för iPhone får vi en identifierare för ditt konto och
        den e-postadress du väljer att dela. Väljer du att dölja din e-postadress får vi en adress
        från Apple som vidarebefordrar till din riktiga. Första gången kan Apple också dela ditt
        namn. Vi får inte ditt Apple-lösenord eller tillgång till något annat i kontot.
      </p>
      <p className={p}><strong>Uppgifter vi samlar in automatiskt:</strong></p>
      <ul className={ul}>
        <li>Din position, om du tillåter det: den används för att visa avstånd till inlägg och för att fylla i en adress, och sparas bara på din enhet, inte hos oss</li>
        <li>Teknisk information såsom enhetstyp och webbläsare för att säkerställa att tjänsten fungerar korrekt</li>
      </ul>
      <p className={p}>
        <strong>Så visas din adress:</strong> Andra användare ser aldrig din exakta adress. Dina
        inlägg och din profil visar bara området, till exempel stadsdelen, och en kartnål som ligger
        150–500 meter från den riktiga platsen. Den du väljer som mottagare av en piff får
        upphämtningsadressen och de uppgifter du själv väljer att skicka med (till exempel portkod
        eller våning), eller får välja bland adresser som du erbjuder.
      </p>

      <h2 className={h2}>2. Hur vi använder dina uppgifter</h2>
      <p className={p}>Vi behandlar dina personuppgifter för följande ändamål:</p>
      <div className={tableWrap}>
        <table className={table}>
          <thead>
            <tr><th className={th}>Ändamål</th><th className={th}>Rättslig grund</th></tr>
          </thead>
          <tbody>
            <tr><td className={td}>Tillhandahålla och driva tjänsten</td><td className={td}>Fullgörande av avtal (GDPR art. 6.1.b)</td></tr>
            <tr><td className={td}>Matcha piffar och önskningar mellan användare</td><td className={td}>Fullgörande av avtal (GDPR art. 6.1.b)</td></tr>
            <tr><td className={td}>Skicka aviseringar om aktivitet som rör dig</td><td className={td}>Fullgörande av avtal (GDPR art. 6.1.b)</td></tr>
            <tr><td className={td}>Skicka vårt nyhetsbrev (du kan avsluta det i varje utskick och under Inställningar)</td><td className={td}>Berättigat intresse (GDPR art. 6.1.f)</td></tr>
            <tr><td className={td}>Visa vad som finns i PIF: bilder och rubriker från offentliga inlägg kan visas i vårt nyhetsbrev och när vi berättar om PIF i sociala medier (aldrig din adress eller ditt namn)</td><td className={td}>Berättigat intresse (GDPR art. 6.1.f)</td></tr>
            <tr><td className={td}>Hantera anmälningar och säkerhet</td><td className={td}>Berättigat intresse (GDPR art. 6.1.f)</td></tr>
            <tr><td className={td}>Förbättra tjänsten</td><td className={td}>Berättigat intresse (GDPR art. 6.1.f)</td></tr>
          </tbody>
        </table>
      </div>
      <p className={p}>Vi säljer aldrig dina personuppgifter till tredje part.</p>

      <h2 className={h2}>3. Delning av uppgifter</h2>
      <p className={p}>Vi delar dina uppgifter med följande kategorier av mottagare:</p>
      <ul className={ul}>
        <li><strong>Supabase Ireland Ltd</strong> — databaslagring och autentisering (EU-server)</li>
        <li><strong>Mapbox Inc</strong> — karttjänst för att visa ungefärliga platser</li>
        <li><strong>Resend Inc</strong> — e-postutskick för aviseringar, anmälningar och nyhetsbrevet (för nyhetsbrevet lagras din e-postadress, ditt namn och ditt språkval hos Resend)</li>
        <li><strong>Cloudflare Inc</strong> — drift av webbplatsen, länkförhandsvisningar och anonym besöksstatistik</li>
        <li><strong>GitHub Inc</strong> — versionshantering av applikationskod</li>
        <li><strong>Google Ireland Ltd</strong> — inloggning med Google, om du väljer det. Google hanterar själva inloggningen enligt sin egen integritetspolicy</li>
        <li><strong>Apple Distribution International Ltd</strong> — inloggning med Apple i PIF-appen för iPhone, om du väljer det. Apple hanterar själva inloggningen enligt sin egen integritetspolicy</li>
        <li><strong>Anthropic PBC</strong> — AI-analys av bilder: när du ber om ett textförslag till ett inlägg, och en kontroll av nya profilbilder (om bilden ser ut som ett foto av en person). Bilden skickas utan ditt namn eller andra uppgifter om dig, används inte för att träna AI-modeller och raderas hos Anthropic efter högst 30 dagar</li>
      </ul>
      <p className={p}>
        Alla leverantörer behandlar uppgifter enligt gällande dataskyddslagstiftning. Våra
        primära datalagringsleverantörer använder EU-baserade servrar.
      </p>

      <h2 className={h2}>4. Lagring och radering</h2>
      <p className={p}>Vi lagrar dina personuppgifter så länge ditt konto är aktivt.</p>
      <p className={p}><strong>När du raderar ditt konto:</strong></p>
      <ul className={ul}>
        <li>Dina profiluppgifter (namn, e-post, profilbild, adress) raderas permanent</li>
        <li>Dina publicerade piffar och önskningar som aldrig slutförts raderas</li>
        <li>Piffar och önskningar som slutförts anonymiseras — de visas med "Borttagen användare" som avsändare för att bevara transaktionshistoriken för den andra parten</li>
        <li>Dina meddelanden anonymiseras och visas med "Borttagen användare" som avsändare</li>
        <li>Dina betyg bidrar anonymt till mottagarens genomsnittsbetyg utan koppling till dig</li>
      </ul>
      <p className={p}>
        Så raderar du kontot, i appen, på webben eller via e-post:{" "}
        <Link to="/radera-konto" className="text-primary underline">pif.today/radera-konto</Link>
      </p>

      <h2 className={h2}>5. Dina rättigheter</h2>
      <p className={p}>Du har rätt att:</p>
      <ul className={ul}>
        <li><strong>Få tillgång</strong> till de personuppgifter vi behandlar om dig</li>
        <li><strong>Rätta</strong> felaktiga uppgifter</li>
        <li><strong>Radera</strong> ditt konto och dina uppgifter (se avsnitt 4)</li>
        <li><strong>Invända</strong> mot behandling baserad på berättigat intresse</li>
        <li><strong>Begränsa</strong> behandlingen av dina uppgifter</li>
        <li><strong>Dataportabilitet</strong> — få ut dina uppgifter i ett strukturerat format</li>
        <li><strong>Klaga</strong> till Integritetsskyddsmyndigheten (IMY) på imy.se</li>
      </ul>
      <p className={p}>För att utöva dina rättigheter, kontakta oss på hej@pif.community. Vi svarar inom 30 dagar.</p>

      <h2 className={h2}>6. Cookies och spårning</h2>
      <p className={p}>
        PIF använder enbart funktionella cookies och sessionscookies som är nödvändiga för att
        tjänsten ska fungera. Vi använder inga spårnings- eller reklamcookies.
      </p>
      <p className={p}>
        För att förstå hur tjänsten används mäter vi besök med Cloudflare Web Analytics. Det sätter
        inga cookies, använder inte din IP-adress för att spåra dig och följer dig inte mellan
        webbplatser — vi ser bara
        sammanlagd statistik, till exempel antal besök per sida.
      </p>
      <p className={p}>
        På webben visar inloggningssidan Googles knapp för inloggning med Google. Den laddas från Google, som
        kan använda sina egna cookies för att visa vilket Google-konto du är inloggad med. PIF får
        inga uppgifter från Google förrän du själv väljer att logga in med Google.
      </p>
      <p className={p}>
        I vårt nyhetsbrev mäter vi om det öppnas och vilka länkar som klickas, med en liten bild
        och länkar som går via vår e-posttjänst Resend. Vi använder det bara för att förstå vad
        som är intressant och göra nyhetsbrevet bättre. Övriga mejl från PIF, som aviseringar och
        inloggningsmejl, mäts inte på det sättet. Du kan när som helst avsluta nyhetsbrevet.
      </p>
      <p className={p}>
        Länkarna i nyhetsbrevet och i våra mejl om nyheter i PIF är märkta med vilket utskick de
        kommer från. Om du klickar på en sådan länk sparar vi, kopplat till ditt konto, att du kom
        in i appen från det utskicket, och om du inom 30 dagar skapar ett konto, lägger upp ditt
        första inlägg, visar intresse eller sparar ett inlägg. Har du anmält dig till nyhetsbrevet
        innan du skapade ett konto kan vi också se att du har gått med. Vi tittar bara på
        sammanlagda siffror per utskick, till exempel hur många som kom in i appen eller skapade ett
        konto efter ett visst utskick, för att förstå vilka utskick som gör nytta.
      </p>
      <p className={p}>
        Du kan bjuda in vänner med en personlig länk från startsidan eller Inställningar. Länken
        innehåller en slumpad kod, inte ditt namn. Om någon öppnar din länk och skapar ett konto
        inom 30 dagar räknar vi det på samma sätt som ovan, och du ser hur många som har gått med
        via din länk – aldrig vilka.
      </p>

      <h2 className={h2}>7. Åldersgräns</h2>
      <p className={p}>
        PIF är avsedd för användare som är 16 år eller äldre. Vi samlar inte medvetet in
        personuppgifter från personer under 16 år. Om vi får kännedom om att en användare är
        under 16 år raderar vi kontot omgående.
      </p>

      <h2 className={h2}>8. Säkerhet</h2>
      <p className={p}>
        Vi vidtar tekniska och organisatoriska åtgärder för att skydda dina personuppgifter,
        inklusive krypterad dataöverföring (HTTPS), krypterad datalagring och åtkomstkontroll.
        Vid en personuppgiftsincident som kan påverka dig meddelar vi dig och
        Integritetsskyddsmyndigheten inom de tidsramar som krävs enligt GDPR.
      </p>

      <h2 className={h2}>9. Ändringar i denna policy</h2>
      <p className={p}>
        Vi kan komma att uppdatera denna integritetspolicy. Vid väsentliga ändringar meddelar vi
        dig via e-post eller ett tydligt meddelande i appen minst 30 dagar innan ändringen
        träder i kraft.
      </p>

      <h2 className={h2}>10. Kontakt</h2>
      <div className={block}>
        Har du frågor om hur vi behandlar dina personuppgifter?
        <br />Kontakta oss på: hej@pif.community
        <br />PIF App AB, Kristinebergs slottsväg 3, 112 14 Stockholm
      </div>
      <p className="text-sm text-muted-foreground italic mt-8">Senast uppdaterad: december 2026</p>
    </article>
  );
}

function EnglishPolicy() {
  return (
    <article className="text-left">
      <h1 className={h1}>Privacy Policy</h1>
      <p className={p}>
        <strong>PIF App AB</strong> ("PIF", "we", "us") respects your privacy. This privacy
        policy explains how we collect, use, and protect your personal data when you use our
        service at app.pif.community.
      </p>
      <p className={p}>
        The rules for using PIF are in our{" "}
        <Link to="/villkor" className="text-primary underline">terms of use</Link>.
      </p>
      <div className={block}>
        <strong>Data Controller</strong>
        <br />PIF App AB
        <br />Kristinebergs slottsväg 3
        <br />112 14 Stockholm, Sweden
        <br />Company reg. no: 559129-3690
        <br />Email: hej@pif.community
      </div>

      <h2 className={h2}>1. Data We Collect</h2>
      <p className={p}><strong>Data you provide:</strong></p>
      <ul className={ul}>
        <li>Name, email address and profile photo upon registration</li>
        <li>Address and pickup preferences in profile settings</li>
        <li>Content you publish (pifs, wishes, images, descriptions)</li>
        <li>Messages you send to other users</li>
        <li>Ratings and comments you leave after completed exchanges</li>
      </ul>
      <p className={p}>
        If you sign in with Google, we receive your name, email address and profile photo from your
        Google account. We don't receive your Google password or access to anything else in the account.
      </p>
      <p className={p}>
        If you sign in with Apple in the PIF app for iPhone, we receive an identifier for your account
        and the email address you choose to share. If you choose to hide your email address, we
        receive an address from Apple that forwards to your real one. The first time, Apple may also
        share your name. We don't receive your Apple password or access to anything else in the account.
      </p>
      <p className={p}><strong>Data we collect automatically:</strong></p>
      <ul className={ul}>
        <li>Your position, if you allow it: it is used to show distances to posts and to fill in an address, and is only stored on your device, not with us</li>
        <li>Technical information such as device type and browser to ensure the service works correctly</li>
      </ul>
      <p className={p}>
        <strong>How your address is shown:</strong> Other users never see your exact address. Your
        posts and your profile only show the area, such as the neighbourhood, and a map pin placed
        150–500 metres from the real spot. The person you choose as the receiver of a pif gets the
        pickup address and the details you choose to send (such as a door code or floor), or gets
        to choose among addresses you offer.
      </p>

      <h2 className={h2}>2. How We Use Your Data</h2>
      <p className={p}>We process your personal data for the following purposes:</p>
      <div className={tableWrap}>
        <table className={table}>
          <thead>
            <tr><th className={th}>Purpose</th><th className={th}>Legal basis</th></tr>
          </thead>
          <tbody>
            <tr><td className={td}>Providing and operating the service</td><td className={td}>Performance of contract (GDPR art. 6.1.b)</td></tr>
            <tr><td className={td}>Matching pifs and wishes between users</td><td className={td}>Performance of contract (GDPR art. 6.1.b)</td></tr>
            <tr><td className={td}>Sending notifications about activity relevant to you</td><td className={td}>Performance of contract (GDPR art. 6.1.b)</td></tr>
            <tr><td className={td}>Sending our newsletter (you can unsubscribe in every issue and under Settings)</td><td className={td}>Legitimate interest (GDPR art. 6.1.f)</td></tr>
            <tr><td className={td}>Showing what's on PIF: photos and titles from public posts may appear in our newsletter and when we talk about PIF on social media (never your address or your name)</td><td className={td}>Legitimate interest (GDPR art. 6.1.f)</td></tr>
            <tr><td className={td}>Managing reports and security</td><td className={td}>Legitimate interest (GDPR art. 6.1.f)</td></tr>
            <tr><td className={td}>Improving the service</td><td className={td}>Legitimate interest (GDPR art. 6.1.f)</td></tr>
          </tbody>
        </table>
      </div>
      <p className={p}>We never sell your personal data to third parties.</p>

      <h2 className={h2}>3. Sharing of Data</h2>
      <p className={p}>We share your data with the following categories of recipients:</p>
      <ul className={ul}>
        <li><strong>Supabase Ireland Ltd</strong> — database storage and authentication (EU servers)</li>
        <li><strong>Mapbox Inc</strong> — map service for displaying approximate locations</li>
        <li><strong>Resend Inc</strong> — email delivery for notifications, reports and the newsletter (for the newsletter, your email address, name and language are stored with Resend)</li>
        <li><strong>Cloudflare Inc</strong> — website hosting, link previews and anonymous visitor statistics</li>
        <li><strong>GitHub Inc</strong> — version control for application code</li>
        <li><strong>Google Ireland Ltd</strong> — sign-in with Google, if you choose it. Google handles the sign-in itself under its own privacy policy</li>
        <li><strong>Apple Distribution International Ltd</strong> — sign-in with Apple in the PIF app for iPhone, if you choose it. Apple handles the sign-in itself under its own privacy policy</li>
        <li><strong>Anthropic PBC</strong> — AI analysis of photos: when you ask for a suggested text for a post, and a check of new profile pictures (whether the picture looks like a photo of a person). The photo is sent without your name or other details about you, isn't used to train AI models and is deleted by Anthropic within 30 days</li>
      </ul>
      <p className={p}>
        All providers process data in accordance with applicable data protection legislation.
        Our primary data storage providers use EU-based servers.
      </p>

      <h2 className={h2}>4. Retention and Deletion</h2>
      <p className={p}>We store your personal data for as long as your account is active.</p>
      <p className={p}><strong>When you delete your account:</strong></p>
      <ul className={ul}>
        <li>Your profile data (name, email, profile photo, address) is permanently deleted</li>
        <li>Your published pifs and wishes that were never completed are deleted</li>
        <li>Pifs and wishes that were completed are anonymised — they are shown with "Deleted user" as the author to preserve the transaction history for the other party</li>
        <li>Your messages are anonymised and shown with "Deleted user" as the sender</li>
        <li>Your ratings contribute anonymously to the recipient's average rating with no link back to you</li>
      </ul>
      <p className={p}>
        How to delete your account, in the app, on the web or by email:{" "}
        <Link to="/radera-konto" className="text-primary underline">pif.today/radera-konto</Link>
      </p>

      <h2 className={h2}>5. Your Rights</h2>
      <p className={p}>You have the right to:</p>
      <ul className={ul}>
        <li><strong>Access</strong> the personal data we process about you</li>
        <li><strong>Rectify</strong> inaccurate data</li>
        <li><strong>Delete</strong> your account and data (see section 4)</li>
        <li><strong>Object</strong> to processing based on legitimate interest</li>
        <li><strong>Restrict</strong> the processing of your data</li>
        <li><strong>Data portability</strong> — receive your data in a structured format</li>
        <li><strong>Lodge a complaint</strong> with the Swedish Authority for Privacy Protection (IMY) at imy.se</li>
      </ul>
      <p className={p}>To exercise your rights, contact us at hej@pif.community. We respond within 30 days.</p>

      <h2 className={h2}>6. Cookies and Tracking</h2>
      <p className={p}>
        PIF uses only functional cookies and session cookies that are necessary for the service
        to work. We do not use tracking or advertising cookies.
      </p>
      <p className={p}>
        To understand how the service is used, we measure visits with Cloudflare Web Analytics. It
        sets no cookies, does not use your IP address to track you and does not follow you across
        websites — we only
        see aggregated statistics, such as the number of visits per page.
      </p>
      <p className={p}>
        On the web, the sign-in page shows Google's "Sign in with Google" button. It is loaded from Google, which
        may use its own cookies to show which Google account you are signed in with. PIF receives no
        data from Google unless you choose to sign in with Google.
      </p>
      <p className={p}>
        In our newsletter we measure whether it is opened and which links are clicked, using a
        small image and links that pass through our email service Resend. We use this only to
        understand what is interesting and to improve the newsletter. Other emails from PIF, such
        as notifications and sign-in emails, are not measured in that way. You can unsubscribe at any time.
      </p>
      <p className={p}>
        Links in the newsletter and in our emails about what's new in PIF are tagged with the email
        they come from. If you click such a link, we store, linked to your account, that you came
        into the app from that email, and whether within 30 days you create an account, post for
        the first time, show interest or save a post. If you signed up for the newsletter before
        creating an account, we can also see that you have joined. We only look at totals per
        email, for example how many people came into the app or created an account after a given
        email, to understand which emails are useful.
      </p>
      <p className={p}>
        You can invite friends with a personal link from the home page or Settings. The link
        contains a random code, not your name. If someone opens your link and creates an account
        within 30 days, we count it in the same way as above, and you can see how many people have
        joined through your link – never who.
      </p>

      <h2 className={h2}>7. Age Restriction</h2>
      <p className={p}>
        PIF is intended for users aged 16 and over. We do not knowingly collect personal data
        from persons under 16. If we become aware that a user is under 16, we will delete the
        account promptly.
      </p>

      <h2 className={h2}>8. Security</h2>
      <p className={p}>
        We implement technical and organisational measures to protect your personal data,
        including encrypted data transfer (HTTPS), encrypted data storage, and access controls.
        In the event of a personal data breach that may affect you, we will notify you and the
        Swedish Authority for Privacy Protection within the timeframes required by GDPR.
      </p>

      <h2 className={h2}>9. Changes to This Policy</h2>
      <p className={p}>
        We may update this privacy policy. For material changes, we will notify you by email or
        a clear in-app message at least 30 days before the change takes effect.
      </p>

      <h2 className={h2}>10. Contact</h2>
      <div className={block}>
        Questions about how we handle your personal data?
        <br />Contact us at: hej@pif.community
        <br />PIF App AB, Kristinebergs slottsväg 3, 112 14 Stockholm, Sweden
      </div>
      <p className="text-sm text-muted-foreground italic mt-8">Last updated: December 2026</p>
    </article>
  );
}

/** The policy text in the current language, without the page frame (used in dialogs). */
export function PrivacyContent() {
  const { i18n } = useTranslation();
  return i18n.language?.startsWith("sv") ? <SwedishPolicy /> : <EnglishPolicy />;
}

export default function Privacy() {
  const { i18n } = useTranslation();
  const isSwedish = i18n.language?.startsWith("sv");

  return (
    <div className="min-h-screen bg-background py-8 px-4 sm:px-6 pb-24 text-left">
      {/* App-wide width sweep: nudged from a bespoke 700px to the app's
          max-w-3xl (768px) standard for exact consistency. See Feed.tsx. */}
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <LegalBackButton label={isSwedish ? "Tillbaka" : "Back"} />
          <LanguageSelector />
        </div>
        {isSwedish ? <SwedishPolicy /> : <EnglishPolicy />}
      </div>
    </div>
  );
}
