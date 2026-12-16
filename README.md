# Financieel Plan

Een interactieve tool voor Belgische ondernemers om een financieel plan op te maken
(investeringsplan, financieringsplan, resultatenrekening en balans volgens BEGAAP,
liquiditeitsplan, break-even, scenario's) en te exporteren als PDF.

Dit is een gewoon React-project (gebouwd met [Vite](https://vitejs.dev)). Hieronder vind je
hoe je het lokaal test en op het internet zet.

## 1. Lokaal uitproberen

Je hebt [Node.js](https://nodejs.org) nodig (versie 18 of hoger).

```bash
npm install
npm run dev
```

Dit opent de site lokaal (meestal op `http://localhost:5173`). Wijzigingen aan de code
worden meteen zichtbaar.

## 2. Live zetten — drie eenvoudige opties

Je site heeft **geen eigen server of database** nodig — het is een "statische" site die na
`npm run build` bestaat uit gewone HTML/CSS/JS-bestanden. Elk van onderstaande platformen
host dat gratis.

### Optie A — Netlify (makkelijkst, geen account nodig om te starten)

1. Voer lokaal uit: `npm install && npm run build`. Dit maakt een map `dist/` aan.
2. Ga naar [app.netlify.com/drop](https://app.netlify.com/drop).
3. Sleep de `dist/`-map in het venster.
4. Klaar — je krijgt meteen een live URL (bv. `iets-random.netlify.app`). Via
   "Domain settings" kan je nadien een eigen domeinnaam koppelen.

### Optie B — Vercel (goed als je de code op GitHub zet)

1. Zet dit project in een GitHub-repository (zie stap 3 hieronder).
2. Ga naar [vercel.com](https://vercel.com), maak een gratis account, klik "Add New Project"
   en kies je repository.
3. Vercel herkent automatisch dat het een Vite-project is (Build command: `npm run build`,
   Output directory: `dist`). Klik "Deploy".
4. Elke keer dat je nadien naar GitHub pusht, wordt de site automatisch opnieuw gebouwd.

### Optie C — Cloudflare Pages

Zelfde principe als Vercel: koppel je GitHub-repository op
[pages.cloudflare.com](https://pages.cloudflare.com), build command `npm run build`,
output directory `dist`.

## 3. (Optioneel) Je code op GitHub zetten

Nodig voor optie B en C, en sowieso handig als back-up.

```bash
git init
git add .
git commit -m "Eerste versie financieel plan"
```

Maak dan een nieuwe, lege repository aan op [github.com](https://github.com/new) en volg de
instructies die GitHub toont om je lokale project ernaartoe te pushen.

## Een eigen domeinnaam

Elk van de drie platformen hierboven laat toe om, na het aankopen van een domeinnaam (bv. via
combell.com of namecheap.com), die te koppelen via "Domain settings" — je krijgt dan
duidelijke DNS-instructies te zien.

## Belangrijk om te weten

- **Opslag is per toestel/browser.** Een ingevuld plan wordt bewaard in de browser van de
  bezoeker zelf (via `localStorage`), niet in een centrale database. Wist iemand zijn
  browsergegevens, of opent hij de site op een ander toestel, dan begint hij opnieuw. Voor
  gedeelde opslag tussen meerdere gebruikers of toestellen heb je een echte backend/database
  nodig — dat gaat verder dan wat deze site standaard doet.
- **PDF-export** werkt overal zoals in Claude: bij het klikken op "PDF downloaden" laadt de
  site kort de (gratis, open-source) bibliotheek jsPDF in en downloadt automatisch een
  `.pdf`-bestand. Hiervoor is een internetverbinding nodig.
- **Contactformulier** ("Vraag een vrijblijvend gesprek") opent het eigen e-mailprogramma van
  de bezoeker met een vooringevulde aanvraag naar het e-mailadres dat in `src/App.jsx` is
  ingesteld in het object `PRAKTIJK`. Pas dat adres, je titel en je ITAA-nummer aan naar wens.

### AI-functies: chatvakjes en "eerste voorstel"

De chatvakjes ("Vragen over …") en het eerste voorstel op het Start-tabblad gebruiken de
meegeleverde Vercel-functie `api/chat.js`. Die houdt je Anthropic API-sleutel op de server:
**een API-sleutel mag nooit rechtstreeks in website-code staan.**

Op het Start-tabblad maakt de AI uit een korte omschrijving een volledig plan (investeringen,
financiering, 3 jaar resultatenrekening, rubriek 61, werkkapitaal). Wat ontbreekt, vult hij in met
assumpties. Mist er iets belangrijks, dan stelt hij maximaal drie gerichte bijvragen; met de
antwoorden wordt het voorstel bijgewerkt.

Aanzetten op Vercel:

1. Maak een API-sleutel aan op [console.anthropic.com](https://console.anthropic.com) en zet er
   een maandlimiet op.
2. Ga in Vercel naar *Settings → Environment Variables* en voeg toe:
   - `ANTHROPIC_API_KEY` = je sleutel (verplicht)
   - `ALLOWED_ORIGIN` = `https://www.financieelplan.be,https://financieelplan.be` (aanbevolen)
3. Ga naar *Deployments*, klik bij de bovenste op `⋯` → *Redeploy*.

Zonder sleutel tonen de AI-functies een duidelijke melding en valt het Start-tabblad terug op
eenvoudige herkenning van labels in een opgeladen Excel/CSV-bestand. Elke vraag kost een klein
bedrag op je Anthropic-account.

## Voor je de site online zet

- Vul in `src/App.jsx` het object `PRAKTIJK` aan (zoek op "const PRAKTIJK"): je titel en ITAA-nummer na de
  eedaflegging, je adres en je ondernemingsnummer. Die verschijnen in de wettelijke
  vermeldingen onderaan de site (art. III.74 Wetboek van economisch recht). Lege velden worden
  niet getoond.
- Lees de privacyverklaring (component `PrivacyModal`) na en pas ze aan je situatie aan,
  zeker als je de AI-functies aanzet.

## Disclaimer

Deze tool geeft een onderbouwde raming volgens BEGAAP-schema's, geen fiscaal of juridisch
advies. Laat een financieel plan, zeker bij oprichting van een BV, CV of NV, steeds nalezen door
een boekhouder of accountant.
