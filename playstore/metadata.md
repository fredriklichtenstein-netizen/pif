# PIF – Google Play-uppgifter (utkast 2026-12-11)

Utkast att godkänna. Texterna är anpassade från de godkända App Store-texterna (`appstore/metadata.md` på `main`), och svaren bygger på samma genomgång av vad appen lagrar. Play Console → PIF Pay it Forward (`community.pif.pif`).

## Status
- Identitetskontrollen är godkänd (2026-12-11).
- Barnsäkerhet: https://pif.today/barnsakerhet. Hälsa: "inga hälsofunktioner".
- Ny uppladdningsnyckel skickad via "Request reset" (2026-12-11), väntar på Google.

## Huvudsaklig butiksinformation (Grow → Store presence → Main store listing)

Standardspråk: **svenska (sv-SE)**. Lägg till engelska (en-GB) som översättning.

- **Appens namn (30):** PIF – Ge och ta emot
  (Play har ingen underrubrik, så den får stå i namnet. Vill ni ha det kort: "PIF".)
- **Kort beskrivning (80):** Ge bort det du inte behöver och önska det du saknar – gratis i ditt närområde.
  (78 tecken)
- **Fullständig beskrivning (4000):** samma som App Store-beskrivningen, ordagrant (avsnittet "Beskrivning" i `appstore/metadata.md`). Play tillåter inte emoji eller versaler för att locka uppmärksamhet i överdrift, men våra rubriker i versaler (GE BORT EN PIFF osv.) är vanliga och godtas.
- **Appikon (512×512 PNG):** genereras från `brand/` när vi gör grafiken.
- **Feature graphic (1024×500):** gör vi tillsammans med skärmdumparna när gränssnittet är klart.
- **Skärmdumpar, telefon:** minst 2, högst 8, 9:16, minst 1080 px på kortsidan. Tas när gränssnittet är klart (som för App Store).
- **Skärmdumpar, surfplatta 7" och 10":** valfria, men krävs för att synas som "designad för surfplattor".

### English (en-GB)
- **App name:** PIF – Give and receive
- **Short description (80):** Give away what you don't need and wish for what you're missing – free, nearby.
  (78 characters)
- **Full description:** the English App Store description, word for word.

## App-kategori och kontakt (Store settings)
- **Apptyp:** App · **Kategori:** Shopping (samma som App Store). Alternativ: Livsstil.
- **Taggar:** välj upp till 5 som passar, t.ex. "Begagnat", "Lokalt", "Gratis".
- **E-post:** hej@pif.community · **Webbplats:** https://pif.today · **Telefon:** lämna tomt.
- **Integritetspolicy:** https://pif.today/privacy

## App-innehåll (Policy → App content)

| Deklaration | Svar |
|---|---|
| Integritetspolicy | https://pif.today/privacy |
| Annonser | **Nej**, appen innehåller inga annonser |
| Appåtkomst | **Alla eller vissa funktioner är begränsade** → lägg till demokontot (e-post + lösenord fyller du i själv). Instruktion: "Sign in with email. Swedish UI; English available under Profil → Inställningar." |
| Innehållsklassning (IARC) | Se nedan |
| Målgrupp | **16–17 och 18+**. Inte under 16. Appen riktar sig inte till barn. |
| Nyhetsapp | Nej |
| Covid-19 | Nej |
| Datasäkerhet | Se nedan |
| Myndighetsapp | Nej |
| Finansiella funktioner | Inga |
| Hälsa | Inga hälsofunktioner |
| Barnsäkerhet | https://pif.today/barnsakerhet, anmälan i appen, kontakt hej@pif.community |
| Radera konto | https://pif.today/radera-konto (se nedan) |

### Innehållsklassning (IARC-enkäten)
- Kategori: **Social eller kommunikation** (eller "Alla andra apptyper" om Social inte passar).
- Våld, sex, svordomar, droger, spel om pengar: **nej** (inget sådant innehåll från oss; användarinnehåll modereras).
- **Interagerar användare med varandra?** Ja (chatt, kommentarer).
- **Delar appen användarens plats med andra?** Ja, ungefärligt: andra ser område och en förskjuten punkt, inte adressen. Svara ja.
- **Kan användare köpa digitala varor?** Nej.
- Väntat resultat: ungefär PEGI 12 / Teen, med "Användare interagerar" och "Delar plats".

### Datasäkerhet (Data safety)

Grundfrågor:
- **Samlar appen in eller delar någon av de obligatoriska datatyperna?** Ja.
- **Krypteras all data under överföring?** Ja (HTTPS).
- **Kan användare begära att deras data raderas?** Ja, i appen (Profil → Inställningar → Farozon → Radera mitt konto) och via webbsidan nedan.
- **Delning med tredje part:** **ingen**. Google räknar inte tjänsteleverantörer som behandlar data åt oss (Supabase, Resend, Cloudflare, Mapbox) som delning.

Insamlat, alla kopplade till användaren, inget valfritt om inte annat står:

| Googles kategori → typ | Vad det är i PIF | Syfte | Valfritt? |
|---|---|---|---|
| Personlig information → **Namn** | Profilnamn (även från Apple/Google) | Appfunktioner; Marknadsföring (nyhetsbrevets hälsning) | Nej |
| Personlig information → **E-postadress** | Kontots e-post, nyhetsbrevet | Appfunktioner; Kontohantering; Marknadsföring | Nej |
| Personlig information → **Användar-ID** | Konto-ID | Appfunktioner; Analys; Kontohantering | Nej |
| Personlig information → **Adress** | Profil- och upphämtningsadress (bara vald mottagare ser den) | Appfunktioner | Ja |
| Personlig information → **Telefonnummer** | I upphämtningsuppgifter | Appfunktioner | Ja |
| Plats → **Ungefärlig plats** | Område på profil och inlägg | Appfunktioner | Nej |
| Plats → **Exakt plats** | Koordinater för adressen; avstånd till inlägg | Appfunktioner | Ja |
| Meddelanden → **Andra meddelanden i appen** | Chatt | Appfunktioner | Nej |
| Foton och videor → **Foton** | Inläggsbilder, profilbild | Appfunktioner; Marknadsföring (offentliga inlägg i nyhetsbrev/sociala medier) | Nej |
| Appaktivitet → **Annat användargenererat innehåll** | Inlägg, kommentarer, betyg, feedback, anmälningar | Appfunktioner; Marknadsföring (titlar på offentliga inlägg) | Nej |
| Appaktivitet → **Appinteraktioner** | Kampanjattribution efter nyhetsbrevslänk (konto skapat, första inlägg/intresse/sparning) | Analys | Nej |

**Inte insamlat:** ekonomisk information, hälsa, kontakter, kalender, filer och dokument, ljud, webbhistorik, sökhistorik, installerade appar, kraschloggar, diagnostik, enhets- eller annonserings-ID.
- **När Android-push läggs till** (Firebase) tillkommer en push-token. Google kräver normalt inte att den deklareras om den bara används för att leverera notiser, men kontrollera formuläret igen då.

### Radera konto: https://pif.today/radera-konto
Play kräver en **webbadress** där man kan be om att få kontot raderat utan att installera appen. `/account-settings` kräver inloggning och duger inte ensam.

Förslag: en kort offentlig sida, **https://pif.today/radera-konto** (sv + en), som säger:
1. Så raderar du kontot själv: logga in på pif.today eller i appen → Profil → Inställningar → Farozon → Radera mitt konto.
2. Eller mejla hej@pif.community från kontots e-postadress, så raderar vi det inom 30 dagar.
3. Vad som raderas och vad som anonymiseras (samma som integritetspolicyns avsnitt 4: profil, adress och ej slutförda inlägg raderas; slutförda utbyten och meddelanden visas som "Borttagen användare").

## Testning och utgivning
- Organisationskonto: inget krav på sluten test med 12 testare i 14 dagar.
- Ordning: intern testning (version 2.0.0, versionCode 38) → produktion.
- Länder: Sverige (som App Store).
