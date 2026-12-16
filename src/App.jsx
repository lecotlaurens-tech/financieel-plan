import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Building2, Landmark, Wallet, Calculator, PiggyBank,
  Plus, Trash2, LayoutDashboard, ChevronRight, Loader2, Save,
  FileText, ClipboardList, Scale, ScrollText,
  MessageCircle, Send, Shuffle,
  ArrowRight, ShieldCheck, X, CalendarCheck,
  Upload, Sparkles, FileSpreadsheet, Check, AlertTriangle,
} from "lucide-react";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend,
} from "recharts";

// Deze app draait normaal in een omgeving die window.storage aanbiedt.
// Op een gewone website bestaat dat niet, dus simuleren we dezelfde API met localStorage
// zodat elk bezoek op dat toestel/die browser het plan onthoudt.
if (typeof window !== "undefined" && !window.storage) {
  window.storage = {
    async get(key) {
      const v = localStorage.getItem(key);
      if (v === null) throw new Error("not found");
      return { key, value: v, shared: false };
    },
    async set(key, value) {
      localStorage.setItem(key, value);
      return { key, value, shared: false };
    },
    async delete(key) {
      localStorage.removeItem(key);
      return { key, deleted: true, shared: false };
    },
    async list(prefix) {
      const keys = Object.keys(localStorage).filter((k) => !prefix || k.startsWith(prefix));
      return { keys, shared: false };
    },
  };
}

const STORAGE_KEY = "financieel-plan-v1";

// De chatvakjes en het eerste voorstel op het Start-tabblad roepen normaal een Claude-verbinding aan die
// alleen binnen Claude.ai zonder eigen API-sleutel werkt. Op een eigen website heb je daarvoor
// een kleine backend (serverless function) nodig die jouw Anthropic API-sleutel verbergt en
// doorstuurt naar api.anthropic.com. Zet de URL van die backend hier in je .env als
// VITE_CHAT_PROXY_URL=https://jouw-backend.example.com/chat — zonder deze instelling blijft
// de chat netjes uitgeschakeld i.p.v. foutmeldingen te tonen. Zie README.md.
// Standaard: de meegeleverde Vercel-functie api/chat.js. Zet VITE_CHAT_PROXY_URL op een lege waarde om de AI volledig uit te zetten.
const CHAT_PROXY_URL = import.meta.env.VITE_CHAT_PROXY_URL ?? "/api/chat";

// Vertaalt een fout van de AI-backend naar een begrijpelijke melding.
async function aiFoutmelding(res) {
  let detail = "";
  try { const j = await res.json(); detail = (j && (j.error && (j.error.message || j.error))) || ""; } catch {}
  if (/ANTHROPIC_API_KEY/.test(String(detail))) return "De AI-koppeling is nog niet ingesteld: de API-sleutel ontbreekt op de server.";
  if (res.status === 404) return "De AI-koppeling is op deze website niet beschikbaar.";
  if (res.status === 401) return "De API-sleutel op de server is ongeldig.";
  if (res.status === 403) return "Deze website mag de AI-koppeling niet gebruiken (controleer ALLOWED_ORIGIN).";
  if (res.status === 429 || res.status === 529) return "De AI-dienst is even overbelast. Probeer het over een minuutje opnieuw.";
  return "De AI-dienst gaf een fout (" + res.status + (detail ? ": " + String(detail).slice(0, 120) : "") + ").";
}


const INVEST_CATS = [
  "Oprichtingskosten",
  "Immateriële vaste activa",
  "Terreinen en gebouwen",
  "Installaties, machines en uitrusting",
  "Meubilair en rollend materieel",
  "Informatica & software",
  "Leasing en soortgelijke rechten",
  "Andere materiële vaste activa",
  "Vaste activa in aanbouw en vooruitbetalingen",
  "Waarborgen",
  "Voorraad opstart",
  "Kasprovisie",
];
const NIET_AFSCHRIJFBAAR = new Set(["Waarborgen", "Voorraad opstart", "Kasprovisie"]);

const EIGEN_INBRENG = "Eigen inbreng";
const FIN_CATS = [
  EIGEN_INBRENG,
  "Achtergestelde lening (familie/vrienden)",
  "Bancaire lening lange termijn",
  "Leasing",
  "Kaskrediet / lening korte termijn",
  "Subsidie / steunmaatregel",
];
const LENING_CATS = new Set([
  "Achtergestelde lening (familie/vrienden)",
  "Bancaire lening lange termijn",
  "Leasing",
  "Kaskrediet / lening korte termijn",
]);
const MATERIEEL_CATS = new Set([
  "Terreinen en gebouwen",
  "Installaties, machines en uitrusting",
  "Meubilair en rollend materieel",
  "Informatica & software",
  "Leasing en soortgelijke rechten",
  "Andere materiële vaste activa",
  "Vaste activa in aanbouw en vooruitbetalingen",
]);
const AANKOOP_OPTIES = ["Bij opstart", "Jaar 2", "Jaar 3"];
const AANKOOP_JAARNUMMER = { "Bij opstart": 0, "Jaar 2": 2, "Jaar 3": 3 };

const MAANDEN = ["Jan","Feb","Mrt","Apr","Mei","Jun","Jul","Aug","Sep","Okt","Nov","Dec"];

const eur = (n) =>
  new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0
  );
const pct = (n) => `${(Number.isFinite(n) ? n : 0).toFixed(1)}%`;
const uid = () => Math.random().toString(36).slice(2, 10);

function loadScript(src, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const s = document.createElement("script");
    s.src = src;
    const t = setTimeout(() => reject(new Error("Timeout bij laden van " + src)), timeoutMs);
    s.onload = () => { clearTimeout(t); resolve(); };
    s.onerror = () => { clearTimeout(t); reject(new Error("Kon " + src + " niet laden")); };
    document.body.appendChild(s);
  });
}

// Personenbelasting (eenmanszaak) - progressieve schijven aanslagjaar 2027 (inkomsten 2026).
// Bron: FOD Financiën / art. 130-131 WIB 1992, geïndexeerde bedragen AJ 2027. Schijfgrenzen worden jaarlijks geïndexeerd.
const PB_AANSLAGJAAR = "2027 (inkomsten 2026)";
const PB_SCHIJVEN = [
  [0, 16720, 0.25],
  [16720, 29510, 0.40],
  [29510, 51070, 0.45],
  [51070, Infinity, 0.50],
];
const PB_BELASTINGVRIJE_SOM = 11550;
// Geeft { federaal, gemeente, totaal } terug. Gemeentebelasting = % van de federale personenbelasting.
function personenbelasting(belastbaarResultaat, gemeentePct = 0) {
  const inkomen = Number(belastbaarResultaat) || 0;
  if (inkomen <= 0) return 0;
  let belasting = 0;
  for (const [ondergrens, bovengrens, tarief] of PB_SCHIJVEN) {
    if (inkomen > ondergrens) belasting += (Math.min(inkomen, bovengrens) - ondergrens) * tarief;
  }
  const korting = PB_BELASTINGVRIJE_SOM * 0.25;
  const federaal = Math.max(belasting - korting, 0);
  return federaal * (1 + (Number(gemeentePct) || 0) / 100);
}

// Sociale bijdragen zelfstandige in hoofdberoep - parameters 2026 (bron: FOD Sociale Zekerheid, bijdragennota 2026).
// 20,5% tot €75.024,54, 14,16% tussen €75.024,54 en €110.562,42, vrijgesteld daarboven.
// Minimumbijdrage: €890,42/kwartaal (regulier), €459,82/kwartaal (primostarter). Maximum: €5.103,05/kwartaal.
// De basis is het NETTO belastbaar beroepsinkomen, dus ná aftrek van de betaalde bijdragen zelf:
// I = winst − bijdragen(I). Die vergelijking wordt hieronder iteratief opgelost (± 17% van de brutowinst).
// Beheerskosten van het sociaal verzekeringsfonds (± 3 à 4%) zijn niet inbegrepen.
const SB = { grens1: 75024.54, grens2: 110562.42, t1: 0.205, t2: 0.1416, minKw: 890.42, minKwPrimo: 459.82, maxKw: 5103.05 };
function sbOpInkomen(I) {
  if (I <= SB.grens1) return I * SB.t1;
  return SB.grens1 * SB.t1 + (Math.min(I, SB.grens2) - SB.grens1) * SB.t2;
}
function socialeBijdragenZelfstandige(winstVoorBijdragen, isEersteJaar) {
  const winst = Math.max(Number(winstVoorBijdragen) || 0, 0);
  let bijdrage = 0;
  for (let i = 0; i < 60; i++) bijdrage = sbOpInkomen(Math.max(winst - bijdrage, 0));
  bijdrage = Math.min(bijdrage, SB.maxKw * 4);
  const minimum = (isEersteJaar ? SB.minKwPrimo : SB.minKw) * 4;
  return Math.max(bijdrage, minimum);
}

// Vennootschapsbelasting: 25%, of 20% op de eerste €100.000 voor een kleine vennootschap (art. 215 WIB 1992).
// De voorwaarde van minimumbezoldiging van een bedrijfsleider geldt niet in de eerste vier belastbare tijdperken.
function vennootschapsbelasting(basis, verlaagdTarief) {
  if (basis <= 0) return 0;
  if (!verlaagdTarief) return basis * 0.25;
  return Math.min(basis, 100000) * 0.20 + Math.max(basis - 100000, 0) * 0.25;
}

// Aflossingsschema van een lening: geeft per jaar (1..4) rente, aflossing en saldo einde jaar.
function leningSchema(r) {
  const P = Number(r.bedrag) || 0;
  const n = Math.max(0, Math.round(Number(r.looptijd) || 0));
  const i = (Number(r.rente) || 0) / 100;
  const jaren = [];
  let saldo = P;
  const annuiteit = r.aflossingswijze === "Annuïteit";
  const A = n > 0 ? (i > 0 ? (P * i) / (1 - Math.pow(1 + i, -n)) : P / n) : 0;
  for (let jaar = 1; jaar <= 4; jaar++) {
    const rente = saldo * i;
    let aflossing = 0;
    if (n > 0 && jaar <= n) aflossing = Math.min(saldo, annuiteit ? A - rente : P / n);
    if (n > 0 && jaar === n) aflossing = saldo; // afronding: laatste jaar alles af
    saldo = Math.max(saldo - aflossing, 0);
    jaren.push({ rente, aflossing, saldo });
  }
  return { start: P, jaren };
}

const VENNOOTSCHAPSVORMEN = new Set(["BV", "CV", "NV"]);
const RECHTSVORMEN = ["Eenmanszaak", "BV", "CV", "NV"];

function defaultData() {
  return {
    bedrijf: {
      naam: "", vorm: "Eenmanszaak", start: "", sector: "",
      activiteiten: "",
      financieringToelichting: "",
      zetelStraat: "", zetelPostcode: "", zetelGemeente: "", zetelLand: "België",
      deskundigeNaam: "",
    },
    assumpties: [
      { id: uid(), tekst: "Omzetgroei is gebaseerd op een geleidelijke opbouw van het klantenbestand vanaf de start." },
      { id: uid(), tekst: "Er wordt geen dividend uitgekeerd tijdens de eerste 3 jaar. De vergoeding van de ondernemer is opgenomen als bezoldiging bedrijfsleider (vennootschap) of als privé-opnames (eenmanszaak)." },
      { id: uid(), tekst: "Prijzen en kosten zijn geraamd in huidige euro's, zonder indexering." },
    ],
    werkkapitaal: { klantenkredietDagen: 30, leverancierskredietDagen: 30, opstartMaanden: 2 },
    fiscaal: { verlaagdTarief: true, gemeentebelastingPct: 7 },
    scenarios: { optimistischOmzetPct: 15, pessimistischOmzetPct: -15, optimistischKostenPct: -5, pessimistischKostenPct: 10 },
    investeringen: [
      { id: uid(), categorie: "Oprichtingskosten", omschrijving: "Notaris & inschrijving KBO", bedrag: 1200, jaren: 0, wanneer: "Bij opstart" },
      { id: uid(), categorie: "Informatica & software", omschrijving: "Laptop & boekhoudsoftware", bedrag: 2500, jaren: 3, wanneer: "Bij opstart" },
      { id: uid(), categorie: "Meubilair en rollend materieel", omschrijving: "Inrichting", bedrag: 6000, jaren: 5, wanneer: "Bij opstart" },
      { id: uid(), categorie: "Kasprovisie", omschrijving: "Startkas", bedrag: 3000, jaren: 0, wanneer: "Bij opstart" },
    ],
    financiering: [
      { id: uid(), categorie: EIGEN_INBRENG, omschrijving: "Eigen spaargeld", bedrag: 6000, rente: 0, looptijd: 0 },
      { id: uid(), categorie: "Bancaire lening lange termijn", omschrijving: "Investeringskrediet", bedrag: 6700, rente: 5.5, looptijd: 5, aflossingswijze: "Annuïteit" },
    ],
    exploitatie: [
      { jaar: 1, omzet: 60000, cogsPct: 30, bezoldigingen: 0, overige: 4000, bedrijfsleider: 18000, priveOpnames: 12000 },
      { jaar: 2, omzet: 78000, cogsPct: 30, bezoldigingen: 12000, overige: 4500, bedrijfsleider: 24000, priveOpnames: 15000 },
      { jaar: 3, omzet: 95000, cogsPct: 28, bezoldigingen: 24000, overige: 5000, bedrijfsleider: 30000, priveOpnames: 18000 },
    ],
    dienstenPosten: [
      { id: uid(), omschrijving: "Huur en huurlasten", jaar1: 1200, jaar2: 1300, jaar3: 1350 },
      { id: uid(), omschrijving: "Verzekeringen (BA, omzet, rechtsbijstand…)", jaar1: 800, jaar2: 850, jaar3: 900 },
      { id: uid(), omschrijving: "Erelonen boekhouder", jaar1: 1500, jaar2: 1600, jaar3: 1700 },
      { id: uid(), omschrijving: "Kantoorkosten & -benodigdheden", jaar1: 900, jaar2: 950, jaar3: 1000 },
      { id: uid(), omschrijving: "GSM- en internetabonnement", jaar1: 600, jaar2: 620, jaar3: 640 },
      { id: uid(), omschrijving: "Voertuigkosten (brandstof, onderhoud, parking)", jaar1: 0, jaar2: 0, jaar3: 0 },
      { id: uid(), omschrijving: "Marketing, representatie & relatiegeschenken", jaar1: 700, jaar2: 800, jaar3: 900 },
      { id: uid(), omschrijving: "Diverse diensten en goederen", jaar1: 300, jaar2: 380, jaar3: 510 },
    ],
  };
}

const INVEST_CAT_MIGRATIE = {
  "Gebouwen & inrichting": "Terreinen en gebouwen",
  "Machines & uitrusting": "Installaties, machines en uitrusting",
  "Meubilair & rollend materieel": "Meubilair en rollend materieel",
};

function mergeWithDefaults(loaded) {
  const def = defaultData();
  const investeringen = Array.isArray(loaded.investeringen) && loaded.investeringen.length
    ? loaded.investeringen.map((r) => ({
        ...r,
        categorie: INVEST_CAT_MIGRATIE[r.categorie] || r.categorie,
        wanneer: AANKOOP_OPTIES.includes(r.wanneer) ? r.wanneer : "Bij opstart",
      }))
    : def.investeringen;
  const hadOudeDiensten = Array.isArray(loaded.exploitatie) && loaded.exploitatie.some((r) => r && r.diensten != null);
  const dienstenPosten = Array.isArray(loaded.dienstenPosten) && loaded.dienstenPosten.length
    ? loaded.dienstenPosten
    : hadOudeDiensten
      ? [{
          id: uid(), omschrijving: "Diensten en diverse goederen (voorheen ingevoerd)",
          jaar1: Number(loaded.exploitatie[0]?.diensten) || 0,
          jaar2: Number(loaded.exploitatie[1]?.diensten) || 0,
          jaar3: Number(loaded.exploitatie[2]?.diensten) || 0,
        }]
      : def.dienstenPosten;
  return {
    ...def,
    ...loaded,
    bedrijf: { ...def.bedrijf, ...(loaded.bedrijf || {}), vorm: RECHTSVORMEN.includes(loaded.bedrijf?.vorm) ? loaded.bedrijf.vorm : (loaded.bedrijf?.vorm ? "BV" : def.bedrijf.vorm) },
    werkkapitaal: { ...def.werkkapitaal, ...(loaded.werkkapitaal || {}) },
    fiscaal: { ...def.fiscaal, ...(loaded.fiscaal || {}) },
    scenarios: { ...def.scenarios, ...(loaded.scenarios || {}) },
    assumpties: Array.isArray(loaded.assumpties) && loaded.assumpties.length ? loaded.assumpties : def.assumpties,
    investeringen,
    financiering: Array.isArray(loaded.financiering) && loaded.financiering.length
      ? loaded.financiering.map((r) => ({
          ...r,
          categorie: r.categorie === "Eigen inbreng (kapitaal)" ? EIGEN_INBRENG : r.categorie,
          aflossingswijze: r.aflossingswijze === "Annuïteit" ? "Annuïteit" : "Lineair",
        }))
      : def.financiering,
    exploitatie: Array.isArray(loaded.exploitatie) && loaded.exploitatie.length === 3
      ? loaded.exploitatie.map((r) => ({ bedrijfsleider: 0, priveOpnames: 0, ...r }))
      : def.exploitatie,
    dienstenPosten,
  };
}

function berekenPlan(data, omzetFactor = 1, kostenFactor = 1) {
  const fiscaal = data.fiscaal || {};
  const totalInvestOpstart = data.investeringen
    .filter((r) => (r.wanneer || "Bij opstart") === "Bij opstart")
    .reduce((s, r) => s + (Number(r.bedrag) || 0), 0);
  const totalInvestAlle = data.investeringen.reduce((s, r) => s + (Number(r.bedrag) || 0), 0);
  const totalFin = data.financiering.reduce((s, r) => s + (Number(r.bedrag) || 0), 0);
  const gap = totalFin - totalInvestOpstart;
  const somCat = (lijst, cat) => lijst.filter((r) => r.categorie === cat).reduce((s, r) => s + (Number(r.bedrag) || 0), 0);
  const kasprovisieBedrag = somCat(data.investeringen, "Kasprovisie");
  const voorraadBedrag = somCat(data.investeringen, "Voorraad opstart");
  const kapitaalBedrag = somCat(data.financiering, EIGEN_INBRENG);
  const subsidieBedrag = somCat(data.financiering, "Subsidie / steunmaatregel");

  // Afschrijvingen per jaar (1,2,3). Afschrijvingsduur 0 = volledig ten laste in het jaar van aankoop
  // (bv. oprichtingskosten die niet geactiveerd worden).
  const eersteJaar = (r) => { const a = AANKOOP_JAARNUMMER[r.wanneer] ?? 0; return a === 0 ? 1 : a; };
  const afschrijvingPerJaarArr = [1, 2, 3].map((n) =>
    data.investeringen.reduce((s, r) => {
      if (NIET_AFSCHRIJFBAAR.has(r.categorie)) return s;
      const bedrag = Number(r.bedrag) || 0;
      const jarenAfschr = Number(r.jaren) || 0;
      const start = eersteJaar(r);
      if (n < start) return s;
      if (jarenAfschr <= 0) return n === start ? s + bedrag : s;
      if (n - start >= jarenAfschr) return s;
      return s + bedrag / jarenAfschr;
    }, 0)
  );
  const investeringenTijdensJaar = [1, 2, 3].map((n) =>
    data.investeringen.filter((r) => AANKOOP_JAARNUMMER[r.wanneer] === n).reduce((s, r) => s + (Number(r.bedrag) || 0), 0)
  );

  // Leningen: rente en aflossing volgens lineair of annuïtair schema
  const leningen = data.financiering.filter((r) => LENING_CATS.has(r.categorie)).map((r) => ({ r, schema: leningSchema(r) }));
  const financieleKosten = [0, 1, 2].map((k) => leningen.reduce((s, l) => s + l.schema.jaren[k].rente, 0));
  const aflossingPerJaar = [0, 1, 2].map((k) => leningen.reduce((s, l) => s + l.schema.jaren[k].aflossing, 0));

  const isEenmanszaak = data.bedrijf.vorm === "Eenmanszaak";
  const verlaagdTarief = fiscaal.verlaagdTarief !== false;
  const gemeentePct = Number(fiscaal.gemeentebelastingPct ?? 7) || 0;
  const dienstenPerJaar = [1, 2, 3].map((n) =>
    data.dienstenPosten.reduce((s, p) => s + (Number(p[`jaar${n}`]) || 0), 0)
  );

  let overgedragenVerlies = 0;
  const jaren = data.exploitatie.map((r, idx) => {
    const n = idx + 1;
    const omzet = (Number(r.omzet) || 0) * omzetFactor;
    const cogs = (omzet * (Number(r.cogsPct) || 0)) / 100;
    const diensten = dienstenPerJaar[idx] * kostenFactor;
    const bezoldigingWerknemers = (Number(r.bezoldigingen) || 0) * kostenFactor;
    const bezoldigingBedrijfsleider = isEenmanszaak ? 0 : Math.max(Number(r.bedrijfsleider) || 0, 0);
    const bezoldigingen = bezoldigingWerknemers + bezoldigingBedrijfsleider;
    const overige = (Number(r.overige) || 0) * kostenFactor;
    const afschrijvingen = afschrijvingPerJaarArr[idx];
    const finKost = financieleKosten[idx];
    const totaleKosten = cogs + diensten + bezoldigingen + overige + afschrijvingen + finKost;
    const resultaatVoorBelasting = omzet - totaleKosten;
    const socialeBijdragen = isEenmanszaak ? socialeBijdragenZelfstandige(resultaatVoorBelasting, n === 1) : 0;
    // Fiscale verliesoverdracht (vereenvoudigd: geen beperkingen)
    const belastbaarVoorVerlies = resultaatVoorBelasting - socialeBijdragen;
    const verrekendVerlies = belastbaarVoorVerlies > 0 ? Math.min(overgedragenVerlies, belastbaarVoorVerlies) : 0;
    const belastbareBasis = Math.max(belastbaarVoorVerlies - verrekendVerlies, 0);
    overgedragenVerlies = overgedragenVerlies - verrekendVerlies + (belastbaarVoorVerlies < 0 ? -belastbaarVoorVerlies : 0);
    const belasting = isEenmanszaak
      ? personenbelasting(belastbareBasis, gemeentePct)
      : vennootschapsbelasting(belastbareBasis, verlaagdTarief);
    const resultaatNaBelasting = resultaatVoorBelasting - belasting;
    const nettoresultaat = resultaatNaBelasting - socialeBijdragen;
    const priveOpnames = isEenmanszaak ? Math.max(Number(r.priveOpnames) || 0, 0) : 0;
    const vasteKosten = diensten + bezoldigingen + overige + afschrijvingen + finKost;
    const varRatio = omzet > 0 ? cogs / omzet : 0;
    const breakEven = varRatio < 1 ? vasteKosten / (1 - varRatio) : null;
    return {
      jaar: n, omzet, cogs, diensten, bezoldigingen, bezoldigingWerknemers, bezoldigingBedrijfsleider, overige,
      afschrijvingen, financieleKosten: finKost, aflossing: aflossingPerJaar[idx],
      totaleKosten, resultaatVoorBelasting, socialeBijdragen, verrekendVerlies, overgedragenVerlies,
      belasting, resultaatNaBelasting, nettoresultaat, priveOpnames, breakEven, vasteKosten,
    };
  });

  // --- Werkkapitaal: klanten- en leverancierskrediet ---
  const dso = Number(data.werkkapitaal?.klantenkredietDagen) || 0;
  const dpo = Number(data.werkkapitaal?.leverancierskredietDagen) || 0;
  const vorderingenPerJaar = [0, ...jaren.map((j) => (j.omzet * dso) / 365)];
  const schuldenLeveranciersPerJaar = [0, ...jaren.map((j) => (j.cogs * dpo) / 365)];

  const openingCash = kasprovisieBedrag + gap;
  const nettoKasstroom = jaren.map((j, k) =>
    j.nettoresultaat + j.afschrijvingen - j.aflossing
    - (vorderingenPerJaar[k + 1] - vorderingenPerJaar[k])
    + (schuldenLeveranciersPerJaar[k + 1] - schuldenLeveranciersPerJaar[k])
    - investeringenTijdensJaar[k] - j.priveOpnames
  );
  const liquidePerJaar = [openingCash];
  nettoKasstroom.forEach((c, k) => liquidePerJaar.push(liquidePerJaar[k] + c));

  // --- Liquiditeitsplan per maand over 24 maanden ---
  // Jaar 1: omzet (min kostprijs) bouwt op tijdens de opstartmaanden; het jaartotaal blijft gelijk.
  const opstartMaanden = Math.min(Math.max(Math.round(Number(data.werkkapitaal?.opstartMaanden) || 0), 0), 11);
  const ramp = Array.from({ length: 12 }, (_, k) => (opstartMaanden > 0 ? Math.min(1, (k + 1) / (opstartMaanden + 1)) : 1));
  const rampSom = ramp.reduce((s, w) => s + w, 0);
  const gewichten = ramp.map((w) => (w * 12) / rampSom);
  const startDatum = data.bedrijf.start ? new Date(data.bedrijf.start) : null;
  const geldigeStart = startDatum && !isNaN(startDatum.getTime());
  const maandLabel = (k) => {
    if (!geldigeStart) return `M${k + 1}`;
    const m = (startDatum.getMonth() + k) % 12;
    const jaar = startDatum.getFullYear() + Math.floor((startDatum.getMonth() + k) / 12);
    return `${MAANDEN[m]} ${String(jaar).slice(2)}`;
  };
  let cum = openingCash;
  const cashflow = [];
  for (let k = 0; k < 24; k++) {
    const j = k < 12 ? 0 : 1;
    const jr = jaren[j];
    let maandStroom = nettoKasstroom[j] / 12;
    if (j === 0) {
      const bijdrage = jr.omzet - jr.cogs;
      maandStroom = (nettoKasstroom[0] - bijdrage) / 12 + (bijdrage * gewichten[k]) / 12;
    }
    cum += maandStroom;
    cashflow.push({ maand: maandLabel(k), saldo: Math.round(cum), jaar: j + 1 });
  }

  // --- Balans (BEGAAP) ---
  const boekwaardeGroep = (cats, n) =>
    data.investeringen
      .filter((r) => cats.has(r.categorie))
      .reduce((s, r) => {
        const bedrag = Number(r.bedrag) || 0;
        const jarenAfschr = Number(r.jaren) || 0;
        const aankoopJaar = AANKOOP_JAARNUMMER[r.wanneer] ?? 0;
        if (aankoopJaar > 0 && n < aankoopJaar) return s;
        if (NIET_AFSCHRIJFBAAR.has(r.categorie)) return s + bedrag;
        const jarenElapsed = aankoopJaar === 0 ? n : (n - aankoopJaar + 1);
        if (jarenAfschr <= 0) return s + (jarenElapsed >= 1 ? 0 : bedrag);
        const afgeschreven = Math.min(bedrag, (bedrag / jarenAfschr) * jarenElapsed);
        return s + (bedrag - afgeschreven);
      }, 0);

  let cumNetto = 0, cumOpnames = 0;
  const eigenVermogenPerJaar = [kapitaalBedrag];
  for (let n = 1; n <= 3; n++) {
    cumNetto += jaren[n - 1].nettoresultaat;
    cumOpnames += jaren[n - 1].priveOpnames;
    eigenVermogenPerJaar.push(kapitaalBedrag + cumNetto - cumOpnames);
  }

  const schuldenPerJaar = [0, 1, 2, 3].map((n) => {
    let lt = 0, kt = 0;
    leningen.forEach(({ r, schema }) => {
      const openstaand = n === 0 ? schema.start : schema.jaren[n - 1].saldo;
      const looptijd = Number(r.looptijd) || 0;
      if (looptijd > 0) {
        const ktPortie = Math.min(openstaand, schema.jaren[n] ? schema.jaren[n].aflossing : openstaand);
        kt += ktPortie;
        lt += openstaand - ktPortie;
      } else if (r.categorie === "Kaskrediet / lening korte termijn") {
        kt += openstaand;
      } else {
        lt += openstaand;
      }
    });
    return { lt, kt, totaal: lt + kt };
  });

  const balans = [0, 1, 2, 3].map((n) => {
    const oprichtingskosten = boekwaardeGroep(new Set(["Oprichtingskosten"]), n);
    const immaterieel = boekwaardeGroep(new Set(["Immateriële vaste activa"]), n);
    const materieel = boekwaardeGroep(MATERIEEL_CATS, n);
    const financieel = boekwaardeGroep(new Set(["Waarborgen"]), n);
    const vasteActiva = oprichtingskosten + immaterieel + materieel + financieel;
    const liquideMiddelen = liquidePerJaar[n];
    const vorderingen = vorderingenPerJaar[n];
    const vlottendeActiva = voorraadBedrag + vorderingen + liquideMiddelen;
    const totaalActiva = vasteActiva + vlottendeActiva;
    const eigenVermogen = eigenVermogenPerJaar[n];
    const schulden = schuldenPerJaar[n];
    const schuldenLeveranciers = schuldenLeveranciersPerJaar[n];
    const totaalPassiva = eigenVermogen + subsidieBedrag + schulden.totaal + schuldenLeveranciers;
    return {
      jaar: n, oprichtingskosten, immaterieel, materieel, financieel, vasteActiva,
      voorraad: voorraadBedrag, vorderingen, liquideMiddelen, vlottendeActiva, totaalActiva,
      kapitaal: kapitaalBedrag, overgedragenResultaat: eigenVermogen - kapitaalBedrag, eigenVermogen,
      subsidies: subsidieBedrag, schuldenLT: schulden.lt, schuldenKT: schulden.kt, schuldenLeveranciers,
      totaalSchulden: schulden.totaal + schuldenLeveranciers, totaalPassiva,
    };
  });

  return {
    totalInvest: totalInvestOpstart, totalInvestAlle, totalFin, gap,
    afschrijvingPerJaar: afschrijvingPerJaarArr, financieleKosten, aflossingPerJaar, jaren,
    cashflow, openingCash, balans, kasprovisieBedrag, voorraadBedrag, kapitaalBedrag, subsidieBedrag,
    vorderingenPerJaar, schuldenLeveranciersPerJaar, investeringenTijdensJaar, liquidePerJaar,
  };
}

// Toelichting bij de fiscale berekening (gebruikt in tool en PDF)
function fiscaleToelichting(data) {
  const f = data.fiscaal || {};
  if (data.bedrijf.vorm === "Eenmanszaak") {
    return `Als eenmanszaak wordt de belasting geraamd via de progressieve personenbelasting (aanslagjaar ${PB_AANSLAGJAAR}: schijven van 25% tot 50%, belastingvrije som €${PB_BELASTINGVRIJE_SOM.toLocaleString("nl-BE")}), verhoogd met ${Number(f.gemeentebelastingPct ?? 7)}% aanvullende gemeentebelasting. De sociale bijdragen als zelfstandige (parameters 2026) worden berekend op het netto belastbaar beroepsinkomen — dus na aftrek van de bijdragen zelf — en zijn fiscaal aftrekbaar; beheerskosten van het sociaal verzekeringsfonds zijn niet inbegrepen. Fiscale verliezen worden overgedragen naar de volgende jaren. Andere inkomsten, het huwelijksquotiënt en belastingverminderingen zijn niet meegenomen. Privé-opnames zijn geen kost: ze verminderen de kas en het eigen vermogen.`;
  }
  const tarief = f.verlaagdTarief !== false
    ? "Vennootschapsbelasting: 20% op de eerste €100.000 en 25% daarboven (verlaagd tarief voor kleine vennootschappen, art. 215 WIB 1992; in de eerste vier belastbare tijdperken geldt de voorwaarde van minimumbezoldiging van een bedrijfsleider niet)."
    : "Vennootschapsbelasting: standaardtarief van 25%.";
  return `${tarief} Fiscale verliezen worden overgedragen naar de volgende jaren; verworpen uitgaven en voorafbetalingen zijn niet meegenomen. De bezoldiging van de bedrijfsleider is opgenomen onder rubriek 62; de sociale bijdragen die hij als zelfstandige betaalt, zijn zijn persoonlijke last, tenzij de vennootschap ze ten laste neemt (neem ze dan op in het bedrag).`;
}

function liquiditeitToelichting(data, calc) {
  const wk = data.werkkapitaal || {};
  return `Startkas: ${eur(calc.openingCash)}. Houdt rekening met klanten- en leverancierskrediet (${wk.klantenkredietDagen ?? 0}/${wk.leverancierskredietDagen ?? 0} dagen), aflossingen, vervolginvesteringen${data.bedrijf.vorm === "Eenmanszaak" ? ", privé-opnames" : ""} en een opstartperiode van ${wk.opstartMaanden ?? 0} maanden waarin de omzet geleidelijk opbouwt (het jaartotaal blijft gelijk). Bedragen exclusief btw; de voorfinanciering van btw en de timing van belastingen zijn niet apart gemodelleerd.`;
}

// Label voor de eigen-vermogenspost op de balans, afhankelijk van de rechtsvorm
function inbrengLabel(vorm) {
  if (vorm === "NV") return { code: "10", label: "Kapitaal" };
  if (vorm === "Eenmanszaak") return { code: "10", label: "Eigen vermogen bij de start (inbreng)" };
  return { code: "11", label: "Inbreng" };
}

function BtwPage({ onBack, onStart, onContact, onPrivacy }) {
  return (
    <div className="fp-home">
      <header className="fp-home-hero fp-home-hero-sub">
        <div className="fp-home-hero-inner">
          <button type="button" className="fp-back-link" onClick={onBack}>← Terug naar startpagina</button>
          <div className="fp-home-eyebrow"><ShieldCheck size={16} strokeWidth={1.75} /> BTW voor starters</div>
          <h1>Wat je moet weten over je BTW-nummer</h1>
          <p>Van activering tot aangifte: de belangrijkste keuzes en verplichtingen rond btw wanneer je een onderneming opstart in België.</p>
        </div>
      </header>

      <section className="fp-home-section">
        <div className="fp-home-section-inner">
          <h2>Je btw-nummer is je ondernemingsnummer</h2>
          <p>
            Bij de inschrijving in de Kruispuntbank van Ondernemingen (KBO) krijg je een uniek ondernemingsnummer van tien
            cijfers. Ben je btw-plichtig, dan wordt exact datzelfde nummer — voorafgegaan door de landcode <strong>BE</strong> —
            je btw-nummer (bv. <span className="fp-mono">BE 0123.456.789</span>). Je krijgt dus geen apart nummer, maar de
            btw-activering gebeurt <strong>niet automatisch</strong>: je vraagt ze aan bij de FOD Financiën, via je
            ondernemingsloket (meestal tegen betaling) of zelf via MyMinfin. Doe dat vóór je eerste factuur.
          </p>
        </div>
      </section>

      <section className="fp-home-section alt">
        <div className="fp-home-section-inner">
          <h2>Twee regimes: welk kies je?</h2>
          <div className="fp-btw-cards">
            <div className="fp-btw-card">
              <div className="fp-btw-card-title">Vrijstellingsregeling kleine onderneming</div>
              <p>
                Beschikbaar als je jaaromzet (excl. btw) niet meer bedraagt dan <strong>€25.000</strong>. Je rekent geen btw aan
                op je verkopen, maar kan ook geen btw recupereren op je aankopen en investeringen. Minder administratie
                (geen periodieke btw-aangiftes), maar ook geen recht op aftrek.
              </p>
              <p className="fp-btw-card-note">Interessant bij lage kosten/investeringen en klanten die zelf geen btw kunnen recupereren (particulieren).</p>
            </div>
            <div className="fp-btw-card">
              <div className="fp-btw-card-title">Normale regeling</div>
              <p>
                Je rekent btw aan aan je klanten (meestal 21%, met verlaagde tarieven van 6% of 12% voor bepaalde sectoren), en
                kan de btw op je eigen aankopen en investeringen recupereren. Vereist periodieke btw-aangiftes (maandelijks of
                per kwartaal) en een btw-boekhouding.
              </p>
              <p className="fp-btw-card-note">Verplicht boven de vrijstellingsdrempel, en vaak voordeliger bij hoge opstartinvesteringen (je recupereert dan de btw daarop). De vroegere forfaitaire regeling staat sinds 1 januari 2022 niet meer open voor nieuwe ondernemingen en verdwijnt volledig op 1 januari 2028.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="fp-home-section">
        <div className="fp-home-section-inner">
          <h2>Periodiciteit van de aangifte</h2>
          <ul className="fp-home-list">
            <li><span className="fp-home-num">1</span>Standaard dien je <strong>maandelijks</strong> een btw-aangifte in, telkens tegen de 20e van de volgende maand. Het zomeruitstel is afgeschaft.</li>
            <li><span className="fp-home-num">2</span>Blijft je jaaromzet onder <strong>€2.500.000</strong>, dan kan je kiezen voor <strong>kwartaalaangiftes</strong>, in te dienen tegen de 25e van de maand na het kwartaal. Tussentijdse voorschotten bestaan niet meer, op het decembervoorschot na (te betalen tegen 24 december).</li>
            <li><span className="fp-home-num">3</span>Bij de vrijstellingsregeling kleine onderneming vervalt de periodieke aangifte, maar dien je jaarlijks wél een klantenlisting in, ook als die leeg is, met vermelding van je omzet.</li>
          </ul>
        </div>
      </section>

      <section className="fp-home-section alt">
        <div className="fp-home-section-inner">
          <h2>Andere zaken om rekening mee te houden</h2>
          <ul className="fp-home-list">
            <li><span className="fp-home-num">1</span><strong>Intracommunautaire handel:</strong> koop of verkoop je binnen de EU, dan heb je een geldig btw-nummer nodig en gelden specifieke regels (bv. verlegging van heffing, intracommunautaire listing).</li>
            <li><span className="fp-home-num">2</span><strong>Voorfinanciering:</strong> in de normale regeling betaal je btw op aankopen en investeringen vooraf, en recupereer je die pas bij je volgende aangifte — hou hier rekening mee in je liquiditeitsplan.</li>
            <li><span className="fp-home-num">3</span><strong>E-facturatie:</strong> sinds 1 januari 2026 zijn gestructureerde elektronische facturen (via het Peppol-netwerk) verplicht tussen Belgische btw-plichtige ondernemingen, met enkele uitzonderingen. Facturen aan particulieren vallen er niet onder.</li>
            <li><span className="fp-home-num">4</span><strong>Wijzigen van regime</strong> kan later nog, maar is aan voorwaarden en termijnen gebonden — bespreek je verwachte omzet daarom vooraf met je boekhouder.</li>
          </ul>
          <p className="fp-home-note">
            Welk regime en welke periodiciteit het best bij jouw situatie past, hangt af van je verwachte omzet, je klanten
            (particulieren vs. btw-plichtige ondernemingen) en je opstartinvesteringen. Dit is een van de zaken die je best
            vooraf met een boekhouder of accountant doorneemt.
          </p>
        </div>
      </section>

      <section className="fp-home-section fp-home-final">
        <div className="fp-home-section-inner">
          <div className="fp-home-cta">
            <button className="fp-btn-primary" onClick={onStart}>Maak je financieel plan op <ArrowRight size={16} /></button>
            <button className="fp-btn-secondary" onClick={onContact}><CalendarCheck size={16} /> Vraag een vrijblijvend gesprek met een accountant</button>
          </div>
        </div>
      </section>
      <WettelijkeVermeldingen onPrivacy={onPrivacy} />
    </div>
  );
}

function HomePage({ onStart, onContact, onOpenBtw, onPrivacy }) {


  const vereisten = [
    "Een nauwkeurige beschrijving van de voorgenomen activiteiten.",
    "Een overzicht van alle financieringsbronnen bij oprichting, inclusief eventuele zekerheden.",
    "Een openingsbalans, en geprojecteerde balansen na twaalf en vierentwintig maanden.",
    "Een geprojecteerde resultatenrekening na twaalf en vierentwintig maanden.",
    "Een begroting van de verwachte inkomsten en uitgaven over minstens twee jaar.",
    "Een beschrijving van de aannames voor je omzet- en winstverwachtingen.",
    "In voorkomend geval: de naam van de externe deskundige die bij de opmaak heeft geholpen. Een deskundige inschakelen is niet verplicht, wel sterk aan te raden.",
  ];
  const stappen = [
    { title: "Rechtsvorm kiezen", tekst: "Eenmanszaak, BV, CV of NV — bepaalt onder meer je aansprakelijkheid, je belastingregime en de vraag of je langs de notaris moet." },
    { title: "Financieel plan opmaken", tekst: "Wettelijk verplicht bij een BV, CV of NV, en sowieso een gezonde oefening voor elke starter. Onderbouwt hoeveel aanvangsvermogen je nodig hebt." },
    { title: "Bankrekening openen", tekst: "Een professionele rekening op naam van de onderneming. Bij een vennootschap stort je de inbreng in geld eerst op een bijzondere (geblokkeerde) rekening." },
    { title: "Langs de notaris (BV/CV/NV)", tekst: "De notaris verlijdt de oprichtingsakte, bewaart het financieel plan en zorgt voor de neerlegging en publicatie van de akte." },
    {
      title: "Inschrijving KBO",
      tekst: "Via een erkend ondernemingsloket, dat controleert of je onderneming aan de gestelde vereisten voldoet — hier kies je ook je NACE-code(s). Je ondernemingsnummer telt tien cijfers en is hetzelfde nummer als je latere btw-nummer.",
      link: { url: "https://economie.fgov.be/nl/themas/ondernemingen/een-onderneming-oprichten/belangrijkste-stappen-om-een/te-ondernemen-stappen-bij-een", label: "Kies een erkend ondernemingsloket" },
    },
    { title: "Btw-nummer laten activeren", tekst: "Het nummer is je ondernemingsnummer, maar de activering gebeurt niet vanzelf: vraag ze aan via het ondernemingsloket of zelf via MyMinfin, en kies het juiste btw-regime.", page: { id: "btw", label: "Meer uitleg over btw" } },
    {
      title: "Aansluiten bij een sociaal verzekeringsfonds",
      tekst: "Verplicht voor elke zelfstandige, ook in bijberoep. Bepaalt je sociale bijdragen.",
      link: { url: "https://socialsecurity.belgium.be/nl/sociaal-beleid-mee-vorm-geven/zelfstandigen/lijst-van-sociale-verzekeringsfondsen", label: "Kies een sociaal verzekeringsfonds" },
    },
    { title: "UBO-register (vennootschap)", tekst: "Registreer de uiteindelijke begunstigden van je vennootschap binnen één maand na de oprichting in het UBO-register (via MyMinfin), en hou dat actueel." },
    { title: "E-facturatie via Peppol", tekst: "Sinds 1 januari 2026 zijn gestructureerde elektronische facturen tussen Belgische btw-plichtige ondernemingen verplicht (met enkele uitzonderingen). Kies meteen software die via Peppol kan factureren en ontvangen." },
    { title: "Verzekeringen afsluiten", tekst: "Beroepsaansprakelijkheid is vaak verplicht per sector; arbeidsongevallenverzekering zodra je personeel aanwerft." },
  ];
  return (
    <div className="fp-home">
      <header className="fp-home-hero">
        <div className="fp-home-hero-inner">
          <div className="fp-home-eyebrow"><PiggyBank size={16} strokeWidth={1.75} /> Financieel Plan</div>
          <h1>Een financieel plan opmaken, stap voor stap.</h1>
          <p>Voor de Belgische ondernemer die een onderneming opstart: wettelijk onderbouwd, in BEGAAP-schema, en zonder dat je een boekhoudopleiding nodig hebt om het te begrijpen.</p>
          <div className="fp-home-cta">
            <button className="fp-btn-primary" onClick={onStart}>Maak je financieel plan op <ArrowRight size={16} /></button>
            <button className="fp-btn-secondary" onClick={onContact}><CalendarCheck size={16} /> Vraag een vrijblijvend gesprek met een accountant</button>
          </div>
        </div>
      </header>

      <section className="fp-home-section">
        <div className="fp-home-section-inner">
          <div className="fp-home-eyebrow"><ShieldCheck size={15} strokeWidth={1.75} /> Wettelijk kader</div>
          <h2>Waarom is een financieel plan verplicht?</h2>
          <p>
            Richt je een <strong>BV</strong>, <strong>NV</strong> of <strong>CV</strong> op, dan verplicht het Wetboek van
            vennootschappen en verenigingen je om vóór de oprichting een financieel plan op te stellen. Deze verplichting bestond
            al langer, maar werd met de wet van 23 maart 2019 tot invoering van het Wetboek van vennootschappen en verenigingen
            en houdende diverse bepalingen gehandhaafd en versterkt (art. 5:3 en 5:4 WVV voor een BV, art. 7:3 WVV voor een NV, en
            art. 6:5 WVV voor een CV). De notaris bewaart dit plan, maar legt het niet neer bij de oprichtingsakte — het is
            dus niet openbaar. Bij een faillissement kan het wel aan de rechtbank worden bezorgd.
          </p>
          <p>
            Het doel: aantonen dat de vennootschap bij de oprichting over een toereikend aanvangsvermogen beschikt om de
            voorgenomen activiteit minstens twee jaar normaal uit te oefenen. Een BV en een CV hebben sinds het WVV geen
            minimumkapitaal meer; het aanvangsvermogen — eigen inbreng, maar ook leningen en andere middelen — moet gewoon
            volstaan voor wat je van plan bent. Lees hieronder wat er gebeurt als dat achteraf niet zo blijkt te zijn.
          </p>
          <p className="fp-home-note">
            Start je een <strong>eenmanszaak</strong>? Dan is een financieel plan niet wettelijk verplicht, maar minstens even
            verstandig: het dwingt je om vooraf na te denken over startmiddelen, omzet en kosten, en is vaak een vereiste als je
            een banklening of subsidie aanvraagt.
          </p>
          <p className="fp-home-note">
            Werk je hiervoor samen met een boekhouder of accountant, dan is een <strong>opdrachtbrief</strong> steeds verplicht:
            een schriftelijke overeenkomst die de opdracht, de wederzijdse verantwoordelijkheden en het ereloon vastlegt, vóór de
            werkzaamheden van start gaan.
          </p>
        </div>
      </section>

      <section className="fp-home-section alt">
        <div className="fp-home-section-inner">
          <h2>Wat moet er minimaal in staan?</h2>
          <p>Volgens art. 5:4 §2 WVV omvat een financieel plan minstens:</p>
          <ul className="fp-home-list">
            {vereisten.map((v, i) => (
              <li key={i}><span className="fp-home-num">{i + 1}</span>{v}</li>
            ))}
          </ul>
          <p className="fp-home-note">Deze tool doorloopt elk van deze onderdelen — van de activiteitenbeschrijving tot de BEGAAP-balans en de naam van je boekhouder.</p>
        </div>
      </section>

      <section className="fp-home-section">
        <div className="fp-home-section-inner">
          <div className="fp-home-eyebrow"><ShieldCheck size={15} strokeWidth={1.75} /> Oprichtersaansprakelijkheid</div>
          <h2>Wat als het aanvangsvermogen onvoldoende blijkt?</h2>
          <p>
            Gaat de vennootschap <strong>binnen drie jaar na de oprichting failliet</strong>, en was het aanvangsvermogen bij de
            oprichting <strong>kennelijk ontoereikend</strong> voor de normale uitoefening van de voorgenomen activiteit gedurende
            minstens twee jaar, dan kunnen de curator of de schuldeisers de oprichters aansprakelijk stellen (art. 5:16 WVV voor de
            BV, art. 6:17 voor de CV en art. 7:18 voor de NV).
          </p>
          <ul className="fp-home-list-plain">
            <li><strong>Persoonlijk en hoofdelijk.</strong> De oprichters kunnen hoofdelijk aansprakelijk worden gesteld voor de schulden van de vennootschap, voor het deel of het geheel dat de rechter bepaalt — met hun privévermogen. De beperkte aansprakelijkheid van de vennootschap beschermt je dan niet.</li>
            <li><strong>Beoordeeld met de kennis van toen.</strong> Een faillissement op zich volstaat niet. De rechter kijkt of een normaal zorgvuldige oprichter, met de informatie die hij bij de oprichting had, redelijkerwijs mocht aannemen dat het vermogen volstond.</li>
            <li><strong>Het financieel plan is het centrale bewijsstuk.</strong> Een ontbrekend, onvolledig of onrealistisch plan maakt je verdediging zwak. Realistische, onderbouwde en verdedigbare hypotheses zijn je beste bescherming — de cijfers hoeven achteraf niet exact uit te komen.</li>
            <li><strong>Wie is oprichter?</strong> De personen die als oprichter in de oprichtingsakte verschijnen. Wie louter geld inbrengt zonder als oprichter op te treden, valt daar niet onder.</li>
            <li><strong>Daarnaast</strong> kunnen bestuurders aansprakelijk zijn als een kennelijk grove fout heeft bijgedragen tot het faillissement. En bij een eenmanszaak sta je altijd onbeperkt in met je privévermogen.</li>
          </ul>
          <p className="fp-home-note">Twijfel je of je aanvangsvermogen volstaat? Laat je plan nalezen vóór de oprichting — achteraf corrigeren kan niet meer.</p>
        </div>
      </section>

      <section className="fp-home-section alt">
        <div className="fp-home-section-inner">
          <h2>Een onderneming opstarten in België — de grote stappen</h2>
          <div className="fp-home-steps">
            {stappen.map((s, i) => (
              <div className="fp-home-step" key={i}>
                <div className="fp-home-step-num">{i + 1}</div>
                <div>
                  <div className="fp-home-step-title">{s.title}</div>
                  <div className="fp-home-step-tekst">{s.tekst}</div>
                  {s.link && (
                    <a className="fp-home-step-link" href={s.link.url} target="_blank" rel="noopener noreferrer">
                      {s.link.label} <ArrowRight size={12} />
                    </a>
                  )}
                  {s.page && (
                    <button type="button" className="fp-home-step-link fp-home-step-link-btn" onClick={() => onOpenBtw(s.page.id)}>
                      {s.page.label} <ArrowRight size={12} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="fp-home-section fp-home-final">
        <div className="fp-home-section-inner">
          <h2>Klaar om te beginnen?</h2>
          <p>Vul je investeringen, financiering en verwachte cijfers in — de tool berekent automatisch je resultatenrekening, balans, liquiditeitsplan en break-even, en exporteert alles naar een PDF die je kan delen met je bank of boekhouder.</p>
          <div className="fp-home-cta">
            <button className="fp-btn-primary" onClick={onStart}>Maak je financieel plan op <ArrowRight size={16} /></button>
            <button className="fp-btn-secondary" onClick={onContact}><CalendarCheck size={16} /> Liever eerst even overleggen? Plan een gesprek</button>
          </div>
          <p className="fp-itaa-badge fp-itaa-badge-center"><ShieldCheck size={11} strokeWidth={1.75} /> {PRAKTIJK_BADGE}</p>
          <p className="fp-home-disclaimer">Deze tool geeft een onderbouwde raming, geen fiscaal of juridisch advies. Laat je financieel plan, zeker bij oprichting van een BV, CV of NV, steeds nalezen door een boekhouder of accountant.</p>
        </div>
      </section>
      <WettelijkeVermeldingen onPrivacy={onPrivacy} />
    </div>
  );
}

// Gegevens van de praktijk. Pas titel en nummer aan na de eedaflegging en inschrijving in het openbaar register van het ITAA.
// Lege velden (adres, ondernemingsnummer) worden niet getoond — vul ze in voor je de site online zet (art. III.74 WER).
const PRAKTIJK = {
  naam: "Laurens Lecot",
  titel: "Stagiair-accountant (ITAA)",
  nummerLabel: "stagenummer",
  nummer: "10.768.717",
  adres: "",
  ondernemingsnummer: "",
  email: "lecot.laurens@gmail.com",
};
const ACCOUNTANT_EMAIL = PRAKTIJK.email;
const ACCOUNTANT_ITAA = PRAKTIJK.nummer;
const PRAKTIJK_BADGE = `${PRAKTIJK.titel} — ${PRAKTIJK.nummerLabel} ${PRAKTIJK.nummer}`;

function WettelijkeVermeldingen({ onPrivacy }) {
  return (
    <footer className="fp-legal">
      <div className="fp-legal-inner">
        <span>{PRAKTIJK.naam} — {PRAKTIJK_BADGE}</span>
        {PRAKTIJK.adres && <span>{PRAKTIJK.adres}</span>}
        {PRAKTIJK.ondernemingsnummer && <span>Ondernemingsnummer {PRAKTIJK.ondernemingsnummer}</span>}
        <span><a href={`mailto:${PRAKTIJK.email}`}>{PRAKTIJK.email}</a></span>
        <span>Beroepsorganisatie: <a href="https://www.itaa.be" target="_blank" rel="noopener noreferrer">Instituut van de Belastingadviseurs en de Accountants (ITAA)</a>, onderworpen aan de deontologische regels van het ITAA</span>
        <button type="button" className="fp-legal-link" onClick={onPrivacy}>Privacyverklaring</button>
      </div>
    </footer>
  );
}

function PrivacyModal({ open, onClose }) {
  if (!open) return null;
  return (
    <div className="fp-modal-overlay" onClick={onClose}>
      <div className="fp-modal fp-modal-wide" onClick={(e) => e.stopPropagation()}>
        <button className="fp-modal-close" onClick={onClose} aria-label="Sluiten"><X size={18} /></button>
        <h2 className="fp-modal-title">Privacyverklaring</h2>
        <div className="fp-privacy">
          <p><strong>Verwerkingsverantwoordelijke:</strong> {PRAKTIJK.naam}, {PRAKTIJK.titel}{PRAKTIJK.adres ? `, ${PRAKTIJK.adres}` : ""} — {PRAKTIJK.email}.</p>
          <p><strong>Je financieel plan.</strong> Wat je in de tool invult, wordt enkel in je eigen browser bewaard. Het wordt niet naar een server van deze website gestuurd. Wis je browsergegevens, dan verdwijnt ook je plan.</p>
          <p><strong>AI-functies.</strong> Gebruik je de chatvakken of het eerste voorstel op het Start-tabblad, dan worden je vraag, de relevante cijfers en de inhoud van een opgeladen bestand doorgestuurd naar een externe AI-dienstverlener (Anthropic) om een antwoord te genereren. Laad geen bestanden op met persoonsgegevens van derden die je niet mag delen.</p>
          <p><strong>Contact.</strong> Het contactformulier opent je eigen e-mailprogramma. De gegevens die je zo bezorgt (naam, e-mail, telefoon, bericht) gebruik ik enkel om je aanvraag te beantwoorden en eventueel een opdracht voor te bereiden. Ze worden niet doorgegeven aan derden en niet langer bewaard dan nodig.</p>
          <p><strong>Je rechten.</strong> Je kan je gegevens inzien, laten verbeteren of wissen en je verzetten tegen de verwerking door te mailen naar {PRAKTIJK.email}. Je kan ook klacht indienen bij de Gegevensbeschermingsautoriteit (www.gegevensbeschermingsautoriteit.be).</p>
        </div>
      </div>
    </div>
  );
}

function ContactModal({ open, onClose }) {
  const [naam, setNaam] = useState("");
  const [email, setEmail] = useState("");
  const [telefoon, setTelefoon] = useState("");
  const [bericht, setBericht] = useState("Ik zou graag een vrijblijvend gesprek inplannen over mijn financieel plan.");
  const [sent, setSent] = useState(false);

  if (!open) return null;

  const verstuur = () => {
    const subject = encodeURIComponent("Aanvraag vrijblijvend gesprek — Financieel Plan");
    const bodyLines = [
      bericht, "",
      `Naam: ${naam || "—"}`,
      `E-mail: ${email || "—"}`,
      telefoon ? `Telefoon: ${telefoon}` : null,
    ].filter(Boolean);
    const body = encodeURIComponent(bodyLines.join("\n"));
    window.location.href = `mailto:${ACCOUNTANT_EMAIL}?subject=${subject}&body=${body}`;
    setSent(true);
  };

  return (
    <div className="fp-modal-overlay" onClick={onClose}>
      <div className="fp-modal" onClick={(e) => e.stopPropagation()}>
        <button className="fp-modal-close" onClick={onClose}><X size={18} /></button>
        <div className="fp-home-eyebrow"><CalendarCheck size={15} strokeWidth={1.75} /> Vrijblijvend gesprek</div>
        <h2 className="fp-modal-title">Contact met een accountant</h2>
        <div className="fp-itaa-badge"><ShieldCheck size={11} strokeWidth={1.75} /> {PRAKTIJK_BADGE}</div>
        {sent ? (
          <p className="fp-modal-sent">Je e-mailprogramma werd geopend met een vooringevulde aanvraag naar {ACCOUNTANT_EMAIL}. Kijk het bericht na en verstuur het.</p>
        ) : (
          <>
            <p className="fp-modal-lead">We openen je e-mailprogramma met een vooringevulde aanvraag naar <strong>{ACCOUNTANT_EMAIL}</strong>. Vul hieronder je gegevens aan.</p>
            <div className="fp-modal-field">
              <label>Je naam</label>
              <input value={naam} onChange={(e) => setNaam(e.target.value)} placeholder="Voornaam en naam" />
            </div>
            <div className="fp-modal-field">
              <label>Je e-mailadres</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jij@voorbeeld.be" />
            </div>
            <div className="fp-modal-field">
              <label>Je telefoonnummer (optioneel)</label>
              <input value={telefoon} onChange={(e) => setTelefoon(e.target.value)} placeholder="+32 …" />
            </div>
            <div className="fp-modal-field">
              <label>Bericht</label>
              <textarea rows={3} value={bericht} onChange={(e) => setBericht(e.target.value)} />
            </div>
            <button className="fp-btn-primary fp-modal-send" onClick={verstuur}>
              <Send size={15} /> Open e-mail en verstuur aanvraag
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function FinancieelPlan() {

  const [data, setData] = useState(null);
  const [tab, setTab] = useState("start");
  const [status, setStatus] = useState("idle"); // idle | loading | saving | saved
  const [view, setView] = useState("home"); // home | btw | tool
  const [contactOpen, setContactOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    (async () => {
      setStatus("loading");
      try {
        const res = await window.storage.get(STORAGE_KEY, false);
        const loaded = res && res.value ? JSON.parse(res.value) : null;
        setData(loaded ? mergeWithDefaults(loaded) : defaultData());
      } catch {
        setData(defaultData());
      }
      setStatus("idle");
    })();
  }, []);

  useEffect(() => {
    if (!data) return;
    const t = setTimeout(async () => {
      setStatus("saving");
      try {
        await window.storage.set(STORAGE_KEY, JSON.stringify(data), false);
        setStatus("saved");
      } catch {
        setStatus("idle");
      }
    }, 500);
    return () => clearTimeout(t);
  }, [data]);

  const calc = useMemo(() => {
    if (!data) return null;
    const basis = berekenPlan(data, 1, 1);
    const s = data.scenarios || {};
    const optimistisch = berekenPlan(data, 1 + (Number(s.optimistischOmzetPct) || 0) / 100, 1 + (Number(s.optimistischKostenPct) || 0) / 100);
    const pessimistisch = berekenPlan(data, 1 + (Number(s.pessimistischOmzetPct) || 0) / 100, 1 + (Number(s.pessimistischKostenPct) || 0) / 100);
    return { ...basis, scenarioResultaten: { realistisch: basis, optimistisch, pessimistisch } };
  }, [data]);


  const upd = useCallback((path, value) => {
    setData((d) => {
      const next = structuredClone(d);
      let obj = next;
      for (let i = 0; i < path.length - 1; i++) obj = obj[path[i]];
      obj[path[path.length - 1]] = value;
      return next;
    });
  }, []);

  const updRow = useCallback((section, id, field, value) => {
    setData((d) => {
      const next = structuredClone(d);
      const row = next[section].find((r) => r.id === id);
      if (row) row[field] = value;
      return next;
    });
  }, []);

  const addRow = useCallback((section, template) => {
    setData((d) => {
      const next = structuredClone(d);
      next[section].push({ id: uid(), ...template });
      return next;
    });
  }, []);

  const delRow = useCallback((section, id) => {
    setData((d) => {
      const next = structuredClone(d);
      next[section] = next[section].filter((r) => r.id !== id);
      return next;
    });
  }, []);

  const exportToPdfViaLibrary = useCallback(async () => {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf-autotable.min.js");
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("jsPDF niet beschikbaar na laden");

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const marginX = 14;
    const INK = [27, 42, 74], GOLD = [200, 155, 60], SOFT = [92, 107, 138], PAPER2 = [239, 234, 224], RUST = [176, 80, 63], GOOD = [47, 111, 78];
    let y = 18;

    const ensure = (needed) => {
      if (y + needed > pageH - 14) { doc.addPage(); y = 18; }
    };
    const heading = (num, text) => {
      ensure(14);
      doc.setFont("helvetica", "bold"); doc.setFontSize(12.5); doc.setTextColor(...INK);
      doc.text(`${num}. ${text}`, marginX, y);
      doc.setDrawColor(...GOLD); doc.setLineWidth(0.4);
      doc.line(marginX, y + 1.6, pageW - marginX, y + 1.6);
      y += 8;
    };
    const paragraph = (text) => {
      doc.setFont("times", "normal"); doc.setFontSize(10); doc.setTextColor(...INK);
      const lines = doc.splitTextToSize(text || "—", pageW - marginX * 2);
      lines.forEach((line) => { ensure(5); doc.text(line, marginX, y); y += 4.8; });
      y += 2;
    };
    const footnote = (text) => {
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...SOFT);
      const lines = doc.splitTextToSize(text, pageW - marginX * 2);
      lines.forEach((line) => { ensure(4); doc.text(line, marginX, y); y += 3.6; });
      y += 3;
    };
    const table = (head, body, opts = {}) => {
      doc.autoTable({
        head: [head], body, startY: y, margin: { left: marginX, right: marginX },
        theme: "grid", styles: { font: "helvetica", fontSize: 8, textColor: INK, lineColor: [180, 180, 180], cellPadding: 1.6 },
        headStyles: { fillColor: PAPER2, textColor: INK, fontStyle: "bold" },
        columnStyles: opts.columnStyles || {},
        didParseCell: (d) => { if (opts.boldRows && opts.boldRows.includes(d.row.index) && d.section === "body") d.cell.styles.fontStyle = "bold"; },
      });
      y = doc.lastAutoTable.finalY + 6;
    };
    const chartTitle = (text) => {
      doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...INK);
      doc.text(text, marginX, y); y += 5.5;
    };
    // Gegroepeerd staafdiagram — geen externe libraries nodig, puur jsPDF-vectoren.
    const barChart = (categories, series, colors) => {
      const w = pageW - marginX * 2, h = 46, plotH = h - 8;
      ensure(h + 20);
      const legendY = y;
      let lx = marginX;
      doc.setFontSize(8);
      series.forEach((s, si) => {
        doc.setFillColor(...colors[si]);
        doc.rect(lx, legendY - 2.6, 2.6, 2.6, "F");
        doc.setTextColor(...INK); doc.setFont("helvetica", "normal");
        doc.text(s.name, lx + 4, legendY);
        lx += 4 + doc.getTextWidth(s.name) + 7;
      });
      y += 5;
      const plotY = y;
      doc.setDrawColor(220, 220, 220); doc.setLineWidth(0.15);
      [1, 2, 3].forEach((i) => { const gy = plotY + (plotH * i) / 4; doc.line(marginX, gy, marginX + w, gy); });
      const maxVal = Math.max(1, ...series.flatMap((s) => s.values.map((v) => Math.abs(v))));
      const groupW = w / categories.length;
      const barGap = 1.4;
      const barW = (groupW - barGap * (series.length + 1)) / series.length;
      categories.forEach((cat, ci) => {
        const groupX = marginX + ci * groupW;
        series.forEach((s, si) => {
          const val = s.values[ci];
          const barH = Math.max((Math.abs(val) / maxVal) * (plotH - 4), 0.3);
          const bx = groupX + barGap + si * (barW + barGap);
          doc.setFillColor(...colors[si]);
          doc.rect(bx, plotY + plotH - barH, barW, barH, "F");
        });
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...SOFT);
        doc.text(cat, groupX + groupW / 2, plotY + plotH + 5, { align: "center" });
      });
      doc.setDrawColor(...INK); doc.setLineWidth(0.3);
      doc.line(marginX, plotY + plotH, marginX + w, plotY + plotH);
      y = plotY + plotH + 10;
    };
    // Lijngrafiek — voor de maandelijkse kaspositie.
    const lineChart = (labels, values, color) => {
      const w = pageW - marginX * 2, h = 42;
      ensure(h + 14);
      const plotY = y, plotH = h;
      const maxVal = Math.max(...values, 0), minVal = Math.min(...values, 0);
      const range = maxVal - minVal || 1;
      doc.setDrawColor(220, 220, 220); doc.setLineWidth(0.15);
      [1, 2, 3].forEach((i) => { const gy = plotY + (plotH * i) / 4; doc.line(marginX, gy, marginX + w, gy); });
      if (minVal < 0 && maxVal > 0) {
        const zeroY = plotY + plotH - ((0 - minVal) / range) * plotH;
        doc.setDrawColor(...RUST); doc.setLineWidth(0.25);
        doc.line(marginX, zeroY, marginX + w, zeroY);
      }
      const stepX = w / (values.length - 1);
      doc.setDrawColor(...color); doc.setLineWidth(0.7);
      for (let i = 0; i < values.length - 1; i++) {
        const x1 = marginX + i * stepX, y1 = plotY + plotH - ((values[i] - minVal) / range) * plotH;
        const x2 = marginX + (i + 1) * stepX, y2 = plotY + plotH - ((values[i + 1] - minVal) / range) * plotH;
        doc.line(x1, y1, x2, y2);
      }
      doc.setFillColor(...INK);
      values.forEach((v, i) => {
        const px = marginX + i * stepX, py = plotY + plotH - ((v - minVal) / range) * plotH;
        doc.circle(px, py, 0.6, "F");
      });
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.5); doc.setTextColor(...SOFT);
      labels.forEach((lab, i) => { if (labels.length > 12 && i % 2) return; doc.text(lab, marginX + i * stepX, plotY + plotH + 5, { align: "center" }); });
      doc.setDrawColor(...INK); doc.setLineWidth(0.3);
      doc.line(marginX, plotY + plotH, marginX + w, plotY + plotH);
      y = plotY + plotH + 10;
    };

    // --- Titelblok ---
    doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...INK);
    doc.text("Financieel Plan", marginX, y); y += 7;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...SOFT);
    doc.text(`${data.bedrijf.naam || "Naam onderneming niet ingevuld"} — ${data.bedrijf.vorm}${data.bedrijf.start ? " — start op " + data.bedrijf.start : ""}`, marginX, y); y += 5;
    doc.text([data.bedrijf.zetelStraat, [data.bedrijf.zetelPostcode, data.bedrijf.zetelGemeente].filter(Boolean).join(" "), data.bedrijf.zetelLand].filter(Boolean).join(", ") || "Maatschappelijke zetel niet ingevuld", marginX, y); y += 5;
    if (data.bedrijf.deskundigeNaam) { doc.text(`Externe deskundige: ${data.bedrijf.deskundigeNaam}`, marginX, y); y += 5; } y += 5;

    const jr = calc.jaren;
    const bl = calc.balans;
    const isEZ = data.bedrijf.vorm === "Eenmanszaak";
    const bedrijfsresultaat = jr.map((j) => j.resultaatVoorBelasting + j.financieleKosten);

    // Kerncijfers
    const kern = [
      ["Investering bij opstart", eur(calc.totalInvest)],
      ["Totale financiering", eur(calc.totalFin)],
      [calc.gap >= 0 ? "Financieringsoverschot" : "Financieringstekort", eur(Math.abs(calc.gap))],
      ["Break-even omzet jaar 1", jr[0].breakEven != null ? eur(jr[0].breakEven) : "—"],
    ];
    table(["Kerncijfer", "Bedrag"], kern, { columnStyles: { 1: { halign: "right" } } });

    chartTitle("Omzet, kosten & resultaat — 3 jaar");
    barChart(
      ["Jaar 1", "Jaar 2", "Jaar 3"],
      [
        { name: "Omzet", values: jr.map((j) => j.omzet) },
        { name: "Kosten", values: jr.map((j) => j.totaleKosten) },
        { name: "Resultaat", values: jr.map((j) => j.nettoresultaat) },
      ],
      [INK, RUST, GOLD]
    );

    heading(1, "Omschrijving van de activiteiten");
    paragraph(data.bedrijf.activiteiten);

    heading(2, "Financieringsplan — toelichting");
    paragraph(data.bedrijf.financieringToelichting);

    heading(3, "Assumpties");
    (data.assumpties.length ? data.assumpties : [{ tekst: "—" }]).forEach((a, i) => paragraph(`${i + 1}. ${a.tekst || "—"}`));

    heading(4, "Investeringsplan");
    table(
      ["Categorie", "Omschrijving", "Bedrag", "Afschr. (jr)", "Wanneer"],
      [
        ...data.investeringen.map((r) => [r.categorie, r.omschrijving, eur(Number(r.bedrag) || 0), String(r.jaren || 0), r.wanneer || "Bij opstart"]),
        ["Waarvan bij opstart (te financieren)", "", eur(calc.totalInvest), "", ""],
        ["Totaal investeringsplan (incl. jaar 2 & 3)", "", eur(calc.totalInvestAlle), "", ""],
      ],
      { columnStyles: { 2: { halign: "right" } }, boldRows: [data.investeringen.length, data.investeringen.length + 1] }
    );

    heading(5, "Financieringsplan");
    table(
      ["Categorie", "Omschrijving", "Bedrag", "Rente %", "Looptijd (jr)"],
      [
        ...data.financiering.map((r) => [r.categorie, r.omschrijving, eur(Number(r.bedrag) || 0), String(r.rente || 0), String(r.looptijd || 0)]),
        ["Totaal", "", eur(calc.totalFin), "", ""],
      ],
      { columnStyles: { 2: { halign: "right" } }, boldRows: [data.financiering.length] }
    );
    paragraph(calc.gap >= 0
      ? `De financiering dekt het investeringsplan, met een buffer van ${eur(calc.gap)}.`
      : `Er is een tekort van ${eur(Math.abs(calc.gap))} om het investeringsplan volledig te dekken.`);

    doc.addPage(); y = 18;
    heading(6, "Resultatenrekening (BEGAAP)");
    const rrBody = [
      ["70", "Omzet", eur(jr[0].omzet), eur(jr[1].omzet), eur(jr[2].omzet)],
      ["60", "Handelsgoederen, grond- en hulpstoffen", eur(-jr[0].cogs), eur(-jr[1].cogs), eur(-jr[2].cogs)],
      ["61", "Diensten en diverse goederen", eur(-jr[0].diensten), eur(-jr[1].diensten), eur(-jr[2].diensten)],
      ...data.dienstenPosten.map((p) => ["", `  ${p.omschrijving || "—"}`, eur(-(Number(p.jaar1) || 0)), eur(-(Number(p.jaar2) || 0)), eur(-(Number(p.jaar3) || 0))]),
      ["62", "Bezoldigingen, sociale lasten en pensioenen", eur(-jr[0].bezoldigingen), eur(-jr[1].bezoldigingen), eur(-jr[2].bezoldigingen)],
      ...(!isEZ ? [["", "  waarvan bezoldiging bedrijfsleider", eur(-jr[0].bezoldigingBedrijfsleider), eur(-jr[1].bezoldigingBedrijfsleider), eur(-jr[2].bezoldigingBedrijfsleider)]] : []),
      ["630", "Afschrijvingen", eur(-jr[0].afschrijvingen), eur(-jr[1].afschrijvingen), eur(-jr[2].afschrijvingen)],
      ["64", "Andere bedrijfskosten", eur(-jr[0].overige), eur(-jr[1].overige), eur(-jr[2].overige)],
      ["9901", "Bedrijfswinst (verlies)", eur(bedrijfsresultaat[0]), eur(bedrijfsresultaat[1]), eur(bedrijfsresultaat[2])],
      ["65", "Financiële kosten", eur(-jr[0].financieleKosten), eur(-jr[1].financieleKosten), eur(-jr[2].financieleKosten)],
      ["9903", "Winst (verlies) vóór belasting", eur(jr[0].resultaatVoorBelasting), eur(jr[1].resultaatVoorBelasting), eur(jr[2].resultaatVoorBelasting)],
      ["67", isEZ ? "Geraamde personenbelasting" : "Vennootschapsbelasting", eur(-jr[0].belasting), eur(-jr[1].belasting), eur(-jr[2].belasting)],
      ["9904", "Winst (verlies) van het boekjaar", eur(jr[0].resultaatNaBelasting), eur(jr[1].resultaatNaBelasting), eur(jr[2].resultaatNaBelasting)],
    ];
    if (isEZ) {
      rrBody.push(["", "Geraamde sociale bijdragen als zelfstandige", eur(-jr[0].socialeBijdragen), eur(-jr[1].socialeBijdragen), eur(-jr[2].socialeBijdragen)]);
      rrBody.push(["", "Netto beschikbaar voor de ondernemer", eur(jr[0].nettoresultaat), eur(jr[1].nettoresultaat), eur(jr[2].nettoresultaat)]);
      rrBody.push(["", "Privé-opnames (levensonderhoud)", eur(-jr[0].priveOpnames), eur(-jr[1].priveOpnames), eur(-jr[2].priveOpnames)]);
      rrBody.push(["", "Blijft in de zaak", eur(jr[0].nettoresultaat - jr[0].priveOpnames), eur(jr[1].nettoresultaat - jr[1].priveOpnames), eur(jr[2].nettoresultaat - jr[2].priveOpnames)]);
    }
    const boldIdx = [];
    rrBody.forEach((r, i) => { if (["9901", "9903", "9904"].includes(r[0]) || r[1] === "Netto beschikbaar voor de ondernemer") boldIdx.push(i); });
    table(["Code", "Post", "Jaar 1", "Jaar 2", "Jaar 3"], rrBody, { columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } }, boldRows: boldIdx });
    footnote(fiscaleToelichting(data) + " Raadpleeg een boekhouder voor de exacte berekening.");

    heading(7, "Balans (BEGAAP) — Activa");
    table(
      ["Code", "Post", "Bij opstart", "Einde jr 1", "Einde jr 2", "Einde jr 3"],
      [
        ["20", "Oprichtingskosten", ...bl.map((r) => eur(r.oprichtingskosten))],
        ["21", "Immateriële vaste activa", ...bl.map((r) => eur(r.immaterieel))],
        ["22/27", "Materiële vaste activa", ...bl.map((r) => eur(r.materieel))],
        ["28", "Financiële vaste activa", ...bl.map((r) => eur(r.financieel))],
        ["20/28", "Vaste activa", ...bl.map((r) => eur(r.vasteActiva))],
        ["3", "Voorraden", ...bl.map((r) => eur(r.voorraad))],
        ["40/41", "Handelsvorderingen", ...bl.map((r) => eur(r.vorderingen))],
        ["50/58", "Liquide middelen", ...bl.map((r) => eur(r.liquideMiddelen))],
        ["29/58", "Vlottende activa", ...bl.map((r) => eur(r.vlottendeActiva))],
        ["20/58", "Totaal der activa", ...bl.map((r) => eur(r.totaalActiva))],
      ],
      { columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } }, boldRows: [4, 8, 9] }
    );
    heading(7, "Balans (BEGAAP) — Passiva");
    table(
      ["Code", "Post", "Bij opstart", "Einde jr 1", "Einde jr 2", "Einde jr 3"],
      [
        [inbrengLabel(data.bedrijf.vorm).code, inbrengLabel(data.bedrijf.vorm).label, ...bl.map((r) => eur(r.kapitaal))],
        ["14", "Overgedragen resultaat", ...bl.map((r) => eur(r.overgedragenResultaat))],
        ["10/15", "Eigen vermogen", ...bl.map((r) => eur(r.eigenVermogen))],
        ["15", "Kapitaalsubsidies", ...bl.map((r) => eur(r.subsidies))],
        ["17", "Schulden op meer dan 1 jaar", ...bl.map((r) => eur(r.schuldenLT))],
        ["42/48", "Schulden op ten hoogste 1 jaar", ...bl.map((r) => eur(r.schuldenKT))],
        ["44", "Handelsschulden (leveranciers)", ...bl.map((r) => eur(r.schuldenLeveranciers))],
        ["17/49", "Schulden", ...bl.map((r) => eur(r.totaalSchulden))],
        ["10/49", "Totaal der passiva", ...bl.map((r) => eur(r.totaalPassiva))],
      ],
      { columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } }, boldRows: [2, 7, 8] }
    );
    footnote("Handelsvorderingen en -schulden zijn afgeleid uit het klanten-/leverancierskrediet; overlopende rekeningen zijn niet opgenomen. Nettoresultaat wordt volledig gereserveerd.");

    doc.addPage(); y = 18;
    heading(8, "Liquiditeitsplan — 24 maanden");
    chartTitle("Maandelijkse kaspositie");
    lineChart(calc.cashflow.map((c) => c.maand), calc.cashflow.map((c) => c.saldo), GOLD);
    table(["Maand", "Kassaldo jaar 1", "Maand", "Kassaldo jaar 2"],
      calc.cashflow.slice(0, 12).map((c, i) => [c.maand, eur(c.saldo), calc.cashflow[i + 12].maand, eur(calc.cashflow[i + 12].saldo)]),
      { columnStyles: { 1: { halign: "right" }, 3: { halign: "right" } } });
    footnote(liquiditeitToelichting(data, calc));

    heading(9, "Break-even analyse — jaar 1");
    table(["Post", "Waarde"], [
      ["Vaste kosten", eur(jr[0].vasteKosten)],
      ["Variabele kosten ratio", jr[0].omzet > 0 ? pct((jr[0].cogs / jr[0].omzet) * 100) : "—"],
      ["Break-even omzet", jr[0].breakEven != null ? eur(jr[0].breakEven) : "—"],
    ], { columnStyles: { 1: { halign: "right" } }, boldRows: [2] });

    doc.addPage(); y = 18;
    heading(10, "Scenario's — optimistisch / pessimistisch");
    const { realistisch, optimistisch, pessimistisch } = calc.scenarioResultaten;
    chartTitle("Nettoresultaat per scenario");
    barChart(
      ["Jaar 1", "Jaar 2", "Jaar 3"],
      [
        { name: "Pessimistisch", values: pessimistisch.jaren.map((j) => j.nettoresultaat) },
        { name: "Realistisch", values: realistisch.jaren.map((j) => j.nettoresultaat) },
        { name: "Optimistisch", values: optimistisch.jaren.map((j) => j.nettoresultaat) },
      ],
      [RUST, INK, GOOD]
    );
    table(
      ["Post", "Jaar", "Pessimistisch", "Realistisch", "Optimistisch"],
      [
        ...[1, 2, 3].map((n) => ["Omzet", `Jaar ${n}`, eur(pessimistisch.jaren[n - 1].omzet), eur(realistisch.jaren[n - 1].omzet), eur(optimistisch.jaren[n - 1].omzet)]),
        ...[1, 2, 3].map((n) => ["Nettoresultaat", `Jaar ${n}`, eur(pessimistisch.jaren[n - 1].nettoresultaat), eur(realistisch.jaren[n - 1].nettoresultaat), eur(optimistisch.jaren[n - 1].nettoresultaat)]),
      ],
      { columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } } }
    );
    footnote(`Optimistisch: omzet ${data.scenarios.optimistischOmzetPct >= 0 ? "+" : ""}${data.scenarios.optimistischOmzetPct}%, kosten ${data.scenarios.optimistischKostenPct >= 0 ? "+" : ""}${data.scenarios.optimistischKostenPct}% t.o.v. het basisplan. Pessimistisch: omzet ${data.scenarios.pessimistischOmzetPct}%, kosten ${data.scenarios.pessimistischKostenPct >= 0 ? "+" : ""}${data.scenarios.pessimistischKostenPct}%. Afschrijvingen en financiële kosten blijven in beide scenario's gelijk aan het basisplan.`);

    const naam = (data.bedrijf.naam || "financieel-plan").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    doc.save(`${naam}.pdf`);
  }, [data, calc]);

  const exportToPdfViaHtmlDownload = useCallback(() => {
    const jr = calc.jaren;
    const bl = calc.balans;
    const isEZ = data.bedrijf.vorm === "Eenmanszaak";
    const bedrijfsresultaat = jr.map((j) => j.resultaatVoorBelasting + j.financieleKosten);
    const row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
    const headRow = (cells) => `<tr>${cells.map((c) => `<th>${c}</th>`).join("")}</tr>`;

    const svgBarChart = (categories, series, colors, w = 520, h = 190) => {
      const padL = 4, padR = 4, padT = 18, padB = 22;
      const plotW = w - padL - padR, plotH = h - padT - padB;
      const maxVal = Math.max(1, ...series.flatMap((s) => s.values.map((v) => Math.abs(v))));
      const groupW = plotW / categories.length;
      const barGap = 6;
      const barW = (groupW - barGap * (series.length + 1)) / series.length;
      let bars = "";
      categories.forEach((cat, ci) => {
        const gx = padL + ci * groupW;
        series.forEach((s, si) => {
          const val = s.values[ci];
          const barH = Math.max((Math.abs(val) / maxVal) * plotH, 1);
          const bx = gx + barGap + si * (barW + barGap);
          bars += `<rect x="${bx.toFixed(1)}" y="${(padT + plotH - barH).toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" fill="${colors[si]}" rx="1.2"/>`;
        });
        bars += `<text x="${(gx + groupW / 2).toFixed(1)}" y="${h - 6}" font-size="9" fill="#5C6B8A" text-anchor="middle" font-family="Arial">${cat}</text>`;
      });
      let legend = "", lx = padL;
      series.forEach((s, si) => {
        legend += `<rect x="${lx}" y="2" width="8" height="8" fill="${colors[si]}" rx="1.5"/><text x="${lx + 11}" y="9.5" font-size="8.5" fill="#1B2A4A" font-family="Arial">${s.name}</text>`;
        lx += 11 + s.name.length * 5 + 12;
      });
      const grid = [1, 2, 3].map((i) => { const gy = padT + (plotH * i) / 4; return `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="#DAD4C5" stroke-width="0.5"/>`; }).join("");
      return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;">${legend}${grid}<line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#1B2A4A" stroke-width="0.8"/>${bars}</svg>`;
    };
    const svgLineChart = (labels, values, color, w = 520, h = 170) => {
      const padL = 4, padR = 4, padT = 10, padB = 22;
      const plotW = w - padL - padR, plotH = h - padT - padB;
      const maxVal = Math.max(...values, 0), minVal = Math.min(...values, 0);
      const range = (maxVal - minVal) || 1;
      const stepX = plotW / (values.length - 1);
      const pts = values.map((v, i) => [padL + i * stepX, padT + plotH - ((v - minVal) / range) * plotH]);
      const path = pts.map((p, i) => (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
      const zeroY = padT + plotH - ((0 - minVal) / range) * plotH;
      const zeroLine = minVal < 0 && maxVal > 0 ? `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="#B0503F" stroke-width="0.6" stroke-dasharray="2,2"/>` : "";
      const dots = pts.map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2" fill="#1B2A4A"/>`).join("");
      const grid = [1, 2, 3].map((i) => { const gy = padT + (plotH * i) / 4; return `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="#DAD4C5" stroke-width="0.5"/>`; }).join("");
      const xlabels = labels.map((lab, i) => (labels.length > 12 && i % 2) ? "" : `<text x="${(padL + i * stepX).toFixed(1)}" y="${h - 6}" font-size="7.5" fill="#5C6B8A" text-anchor="middle" font-family="Arial">${lab}</text>`).join("");
      return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;">${grid}<line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#1B2A4A" stroke-width="0.8"/>${zeroLine}<path d="${path}" fill="none" stroke="${color}" stroke-width="2"/>${dots}${xlabels}</svg>`;
    };
    const { realistisch, optimistisch, pessimistisch } = calc.scenarioResultaten;

    const html = `
      <!DOCTYPE html>
      <html lang="nl">
      <head>
        <meta charset="utf-8">
        <title>Financieel Plan${data.bedrijf.naam ? " — " + data.bedrijf.naam : ""}</title>
        <style>
          @page { size: A4; margin: 16mm 14mm; }
          * { box-sizing: border-box; }
          body { font-family: Georgia, 'Times New Roman', serif; font-size: 10.5pt; color: #1B2A4A; margin: 0; }
          h1 { font-size: 20pt; margin: 0 0 2px; font-family: Arial, sans-serif; }
          h2 { font-size: 13pt; margin: 20px 0 6px; font-family: Arial, sans-serif; border-bottom: 1px solid #C89B3C; padding-bottom: 3px; page-break-after: avoid; }
          p { line-height: 1.5; margin: 4px 0; }
          .sub { color: #5C6B8A; font-family: Arial, sans-serif; font-size: 9.5pt; margin: 1px 0; }
          table { border-collapse: collapse; width: 100%; margin: 4px 0 8px; font-size: 9.5pt; page-break-inside: avoid; }
          th, td { border: 1px solid #999; padding: 3px 7px; text-align: left; font-family: Arial, sans-serif; }
          th { background: #EFEAE0; font-weight: bold; }
          td:not(:first-child):not(:nth-child(2)) { text-align: right; font-family: 'Courier New', monospace; }
          .foot { font-size: 8.5pt; color: #777; font-family: Arial, sans-serif; margin: 2px 0 4px; }
          ol { margin: 4px 0; padding-left: 20px; }
          .pagebreak { page-break-before: always; }
          .chartbox { border: 1px solid #DAD4C5; border-radius: 4px; background: #F7F5EF; padding: 10px 8px 4px; margin: 10px 0; page-break-inside: avoid; }
          .chartbox-title { font-family: Arial, sans-serif; font-size: 10pt; font-weight: bold; color: #1B2A4A; margin: 0 0 4px 4px; }
        </style>
      </head>
      <body>
        <h1>Financieel Plan</h1>
        <p class="sub">${data.bedrijf.naam || "Naam onderneming niet ingevuld"} — ${data.bedrijf.vorm}${data.bedrijf.start ? " — start op " + data.bedrijf.start : ""}</p>
        <p class="sub">${[data.bedrijf.zetelStraat, [data.bedrijf.zetelPostcode, data.bedrijf.zetelGemeente].filter(Boolean).join(" "), data.bedrijf.zetelLand].filter(Boolean).join(", ") || "Maatschappelijke zetel niet ingevuld"}</p>
        ${data.bedrijf.deskundigeNaam ? `<p class="sub">Externe deskundige: ${data.bedrijf.deskundigeNaam}</p>` : ""}

        <div class="chartbox">
          <div class="chartbox-title">Omzet, kosten & resultaat — 3 jaar</div>
          ${svgBarChart(
            ["Jaar 1", "Jaar 2", "Jaar 3"],
            [
              { name: "Omzet", values: jr.map((j) => j.omzet) },
              { name: "Kosten", values: jr.map((j) => j.totaleKosten) },
              { name: "Resultaat", values: jr.map((j) => j.nettoresultaat) },
            ],
            ["#1B2A4A", "#B0503F", "#C89B3C"]
          )}
        </div>

        <h2>1. Omschrijving van de activiteiten</h2>
        <p>${(data.bedrijf.activiteiten || "—").replace(/\n/g, "<br>")}</p>

        <h2>2. Financieringsplan — toelichting</h2>
        <p>${(data.bedrijf.financieringToelichting || "—").replace(/\n/g, "<br>")}</p>

        <h2>3. Assumpties</h2>
        <ol>${data.assumpties.length ? data.assumpties.map((a) => `<li>${a.tekst || "—"}</li>`).join("") : "<li>—</li>"}</ol>

        <h2>4. Investeringsplan</h2>
        <table>
          ${headRow(["Categorie", "Omschrijving", "Bedrag", "Afschrijving (jaar)", "Wanneer"])}
          ${data.investeringen.map((r) => row([r.categorie, r.omschrijving, eur(Number(r.bedrag) || 0), r.jaren || 0, r.wanneer || "Bij opstart"])).join("")}
          ${row(["<b>Waarvan bij opstart (te financieren)</b>", "", `<b>${eur(calc.totalInvest)}</b>`, "", ""])}
          ${row(["<b>Totaal investeringsplan (incl. jaar 2 &amp; 3)</b>", "", `<b>${eur(calc.totalInvestAlle)}</b>`, "", ""])}
        </table>

        <h2>5. Financieringsplan</h2>
        <table>
          ${headRow(["Categorie", "Omschrijving", "Bedrag", "Rente %", "Looptijd (jaar)"])}
          ${data.financiering.map((r) => row([r.categorie, r.omschrijving, eur(Number(r.bedrag) || 0), r.rente || 0, r.looptijd || 0])).join("")}
          ${row(["<b>Totaal</b>", "", `<b>${eur(calc.totalFin)}</b>`, "", ""])}
        </table>
        <p>${calc.gap >= 0
          ? `De financiering dekt het investeringsplan, met een buffer van ${eur(calc.gap)}.`
          : `Er is een tekort van ${eur(Math.abs(calc.gap))} om het investeringsplan volledig te dekken.`}</p>

        <div class="pagebreak"></div>
        <h2>6. Resultatenrekening (BEGAAP)</h2>
        <table>
          ${headRow(["Code", "Post", "Jaar 1", "Jaar 2", "Jaar 3"])}
          ${row(["70", "Omzet", eur(jr[0].omzet), eur(jr[1].omzet), eur(jr[2].omzet)])}
          ${row(["60", "Handelsgoederen, grond- en hulpstoffen", eur(-jr[0].cogs), eur(-jr[1].cogs), eur(-jr[2].cogs)])}
          ${row(["61", "Diensten en diverse goederen", eur(-jr[0].diensten), eur(-jr[1].diensten), eur(-jr[2].diensten)])}
          ${data.dienstenPosten.map((p) => row(["", `&nbsp;&nbsp;${p.omschrijving || "—"}`, eur(-(Number(p.jaar1) || 0)), eur(-(Number(p.jaar2) || 0)), eur(-(Number(p.jaar3) || 0))])).join("")}
          ${row(["62", "Bezoldigingen, sociale lasten en pensioenen", eur(-jr[0].bezoldigingen), eur(-jr[1].bezoldigingen), eur(-jr[2].bezoldigingen)])}
          ${!isEZ ? row(["", "&nbsp;&nbsp;waarvan bezoldiging bedrijfsleider", eur(-jr[0].bezoldigingBedrijfsleider), eur(-jr[1].bezoldigingBedrijfsleider), eur(-jr[2].bezoldigingBedrijfsleider)]) : ""}
          ${row(["630", "Afschrijvingen", eur(-jr[0].afschrijvingen), eur(-jr[1].afschrijvingen), eur(-jr[2].afschrijvingen)])}
          ${row(["64", "Andere bedrijfskosten", eur(-jr[0].overige), eur(-jr[1].overige), eur(-jr[2].overige)])}
          ${row(["<b>9901</b>", "<b>Bedrijfswinst (verlies)</b>", `<b>${eur(bedrijfsresultaat[0])}</b>`, `<b>${eur(bedrijfsresultaat[1])}</b>`, `<b>${eur(bedrijfsresultaat[2])}</b>`])}
          ${row(["65", "Financiële kosten", eur(-jr[0].financieleKosten), eur(-jr[1].financieleKosten), eur(-jr[2].financieleKosten)])}
          ${row(["9903", "Winst (verlies) vóór belasting", eur(jr[0].resultaatVoorBelasting), eur(jr[1].resultaatVoorBelasting), eur(jr[2].resultaatVoorBelasting)])}
          ${row(["67", isEZ ? "Geraamde personenbelasting" : "Vennootschapsbelasting", eur(-jr[0].belasting), eur(-jr[1].belasting), eur(-jr[2].belasting)])}
          ${row(["<b>9904</b>", "<b>Winst (verlies) van het boekjaar</b>", `<b>${eur(jr[0].resultaatNaBelasting)}</b>`, `<b>${eur(jr[1].resultaatNaBelasting)}</b>`, `<b>${eur(jr[2].resultaatNaBelasting)}</b>`])}
          ${isEZ ? row(["", "Geraamde sociale bijdragen als zelfstandige", eur(-jr[0].socialeBijdragen), eur(-jr[1].socialeBijdragen), eur(-jr[2].socialeBijdragen)]) : ""}
          ${isEZ ? row(["", "<b>Netto beschikbaar voor de ondernemer</b>", `<b>${eur(jr[0].nettoresultaat)}</b>`, `<b>${eur(jr[1].nettoresultaat)}</b>`, `<b>${eur(jr[2].nettoresultaat)}</b>`]) : ""}
          ${isEZ ? row(["", "Privé-opnames (levensonderhoud)", eur(-jr[0].priveOpnames), eur(-jr[1].priveOpnames), eur(-jr[2].priveOpnames)]) : ""}
          ${isEZ ? row(["", "Blijft in de zaak", eur(jr[0].nettoresultaat - jr[0].priveOpnames), eur(jr[1].nettoresultaat - jr[1].priveOpnames), eur(jr[2].nettoresultaat - jr[2].priveOpnames)]) : ""}
        </table>
        <p class="foot">${fiscaleToelichting(data)} Raadpleeg een boekhouder voor de exacte berekening.</p>

        <h2>7. Balans (BEGAAP)</h2>
        <p><b>Activa</b></p>
        <table>
          ${headRow(["Code", "Post", "Bij opstart", "Einde jaar 1", "Einde jaar 2", "Einde jaar 3"])}
          ${row(["20", "Oprichtingskosten", ...bl.map((r) => eur(r.oprichtingskosten))])}
          ${row(["21", "Immateriële vaste activa", ...bl.map((r) => eur(r.immaterieel))])}
          ${row(["22/27", "Materiële vaste activa", ...bl.map((r) => eur(r.materieel))])}
          ${row(["28", "Financiële vaste activa", ...bl.map((r) => eur(r.financieel))])}
          ${row(["<b>20/28</b>", "<b>Vaste activa</b>", ...bl.map((r) => `<b>${eur(r.vasteActiva)}</b>`)])}
          ${row(["3", "Voorraden", ...bl.map((r) => eur(r.voorraad))])}
          ${row(["40/41", "Handelsvorderingen", ...bl.map((r) => eur(r.vorderingen))])}
          ${row(["50/58", "Liquide middelen", ...bl.map((r) => eur(r.liquideMiddelen))])}
          ${row(["<b>29/58</b>", "<b>Vlottende activa</b>", ...bl.map((r) => `<b>${eur(r.vlottendeActiva)}</b>`)])}
          ${row(["<b>20/58</b>", "<b>Totaal der activa</b>", ...bl.map((r) => `<b>${eur(r.totaalActiva)}</b>`)])}
        </table>
        <p><b>Passiva</b></p>
        <table>
          ${headRow(["Code", "Post", "Bij opstart", "Einde jaar 1", "Einde jaar 2", "Einde jaar 3"])}
          ${row([inbrengLabel(data.bedrijf.vorm).code, inbrengLabel(data.bedrijf.vorm).label, ...bl.map((r) => eur(r.kapitaal))])}
          ${row(["14", "Overgedragen resultaat", ...bl.map((r) => eur(r.overgedragenResultaat))])}
          ${row(["<b>10/15</b>", "<b>Eigen vermogen</b>", ...bl.map((r) => `<b>${eur(r.eigenVermogen)}</b>`)])}
          ${row(["15", "Kapitaalsubsidies", ...bl.map((r) => eur(r.subsidies))])}
          ${row(["17", "Schulden op meer dan 1 jaar", ...bl.map((r) => eur(r.schuldenLT))])}
          ${row(["42/48", "Schulden op ten hoogste 1 jaar", ...bl.map((r) => eur(r.schuldenKT))])}
          ${row(["44", "Handelsschulden (leveranciers)", ...bl.map((r) => eur(r.schuldenLeveranciers))])}
          ${row(["<b>17/49</b>", "<b>Schulden</b>", ...bl.map((r) => `<b>${eur(r.totaalSchulden)}</b>`)])}
          ${row(["<b>10/49</b>", "<b>Totaal der passiva</b>", ...bl.map((r) => `<b>${eur(r.totaalPassiva)}</b>`)])}
        </table>
        <p class="foot">Handelsvorderingen en -schulden zijn afgeleid uit het klanten-/leverancierskrediet; overlopende rekeningen zijn niet opgenomen. Nettoresultaat wordt volledig gereserveerd.</p>

        <div class="pagebreak"></div>
        <h2>8. Liquiditeitsplan — 24 maanden</h2>
        <div class="chartbox">
          <div class="chartbox-title">Maandelijkse kaspositie</div>
          ${svgLineChart(calc.cashflow.map((c) => c.maand), calc.cashflow.map((c) => c.saldo), "#C89B3C")}
        </div>
        <table>
          ${headRow(["Jaar 1", ...calc.cashflow.slice(0, 12).map((c) => c.maand)])}
          ${row(["Kassaldo", ...calc.cashflow.slice(0, 12).map((c) => eur(c.saldo))])}
          ${headRow(["Jaar 2", ...calc.cashflow.slice(12).map((c) => c.maand)])}
          ${row(["Kassaldo", ...calc.cashflow.slice(12).map((c) => eur(c.saldo))])}
        </table>
        <p class="foot">${liquiditeitToelichting(data, calc)}</p>

        <h2>9. Break-even analyse — jaar 1</h2>
        <table style="width:60%;">
          ${row(["Vaste kosten", eur(jr[0].vasteKosten)])}
          ${row(["Variabele kosten ratio", jr[0].omzet > 0 ? pct((jr[0].cogs / jr[0].omzet) * 100) : "—"])}
          ${row(["<b>Break-even omzet</b>", jr[0].breakEven != null ? `<b>${eur(jr[0].breakEven)}</b>` : "—"])}
        </table>

        <div class="pagebreak"></div>
        <h2>10. Scenario's — optimistisch / pessimistisch</h2>
        <div class="chartbox">
          <div class="chartbox-title">Nettoresultaat per scenario</div>
          ${svgBarChart(
            ["Jaar 1", "Jaar 2", "Jaar 3"],
            [
              { name: "Pessimistisch", values: pessimistisch.jaren.map((j) => j.nettoresultaat) },
              { name: "Realistisch", values: realistisch.jaren.map((j) => j.nettoresultaat) },
              { name: "Optimistisch", values: optimistisch.jaren.map((j) => j.nettoresultaat) },
            ],
            ["#B0503F", "#1B2A4A", "#2F6F4E"]
          )}
        </div>
        <table>
          ${headRow(["Post", "Jaar", "Pessimistisch", "Realistisch", "Optimistisch"])}
          ${[1, 2, 3].map((n) => row(["Omzet", `Jaar ${n}`, eur(pessimistisch.jaren[n - 1].omzet), eur(realistisch.jaren[n - 1].omzet), eur(optimistisch.jaren[n - 1].omzet)])).join("")}
          ${[1, 2, 3].map((n) => row(["Nettoresultaat", `Jaar ${n}`, eur(pessimistisch.jaren[n - 1].nettoresultaat), eur(realistisch.jaren[n - 1].nettoresultaat), eur(optimistisch.jaren[n - 1].nettoresultaat)])).join("")}
        </table>
        <p class="foot">Optimistisch: omzet ${data.scenarios.optimistischOmzetPct >= 0 ? "+" : ""}${data.scenarios.optimistischOmzetPct}%, kosten ${data.scenarios.optimistischKostenPct >= 0 ? "+" : ""}${data.scenarios.optimistischKostenPct}% t.o.v. het basisplan. Pessimistisch: omzet ${data.scenarios.pessimistischOmzetPct}%, kosten ${data.scenarios.pessimistischKostenPct >= 0 ? "+" : ""}${data.scenarios.pessimistischKostenPct}%. Afschrijvingen en financiële kosten blijven in beide scenario's gelijk aan het basisplan.</p>
      </body>
      </html>`;

    const naam = (data.bedrijf.naam || "financieel-plan").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${naam}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [data, calc]);

  const exportToPdf = useCallback(async () => {
    if (!data || !calc) return;
    setPdfBusy(true);
    try {
      await exportToPdfViaLibrary();
    } catch {
      // Externe bibliotheek kon niet geladen worden (bv. door netwerkbeperkingen in deze
      // preview-omgeving) — val terug op een rechtstreekse bestandsdownload, die geen externe
      // bestanden of browser-toestemmingen nodig heeft en dus altijd werkt.
      exportToPdfViaHtmlDownload();
      alert('Je plan werd gedownload als HTML-bestand (met printopmaak). Open het bestand en kies in je browser "Afdrukken" → "Opslaan als PDF" om er een PDF-bestand van te maken.');
    } finally {
      setPdfBusy(false);
    }
  }, [data, calc, exportToPdfViaLibrary, exportToPdfViaHtmlDownload]);

  if (!data || !calc) {
    return (
      <div className="fp-root fp-loading">
        <style>{CSS}</style>
        <Loader2 className="fp-spin" size={28} />
        <span>Plan wordt geladen…</span>
      </div>
    );
  }

  if (view === "home" || view === "btw") {
    return (
      <div className="fp-root fp-home-root">
        <style>{CSS}</style>
        {view === "home" ? (
          <HomePage onStart={() => setView("tool")} onContact={() => setContactOpen(true)} onOpenBtw={() => setView("btw")} onPrivacy={() => setPrivacyOpen(true)} />
        ) : (
          <BtwPage onBack={() => setView("home")} onStart={() => setView("tool")} onContact={() => setContactOpen(true)} onPrivacy={() => setPrivacyOpen(true)} />
        )}
        <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
        <PrivacyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
      </div>
    );
  }

  const TABS = [
    { id: "start", label: "Start", icon: Sparkles },
    { id: "dashboard", label: "Overzicht", icon: LayoutDashboard },
    { id: "toelichting", label: "Toelichting", icon: ClipboardList },
    { id: "investeringen", label: "Investeringsplan", icon: Building2 },
    { id: "financiering", label: "Financieringsplan", icon: Landmark },
    { id: "resultatenrekening", label: "Resultatenrekening", icon: ScrollText },
    { id: "balans", label: "Balans", icon: Scale },
    { id: "liquiditeit", label: "Liquiditeitsplan", icon: Wallet },
    { id: "breakeven", label: "Break-even", icon: Calculator },
    { id: "scenarios", label: "Scenario's", icon: Shuffle },
  ];

  return (
    <div className="fp-root">
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
      <PrivacyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
      <style>{CSS}</style>

      <aside className="fp-side">
        <div className="fp-brand">
          <PiggyBank size={22} strokeWidth={1.75} />
          <div>
            <div className="fp-brand-title">Financieel Plan</div>
            <div className="fp-brand-sub">voor de Belgische ondernemer</div>
          </div>
        </div>
        <button className="fp-home-link" onClick={() => setView("home")}>← Terug naar startpagina</button>

        <div className="fp-bedrijf">
          <label>Naam onderneming</label>
          <input
            placeholder="bv. Atelier Van Damme"
            value={data.bedrijf.naam}
            onChange={(e) => upd(["bedrijf", "naam"], e.target.value)}
          />
          <label>Rechtsvorm</label>
          <select value={data.bedrijf.vorm} onChange={(e) => upd(["bedrijf", "vorm"], e.target.value)}>
            {RECHTSVORMEN.map((v) => <option key={v}>{v}</option>)}
          </select>
          {data.bedrijf.vorm === "Eenmanszaak" ? (
            <>
              <label>Gemeentebelasting</label>
              <span className="fp-input-wrap fp-side-num">
                <input type="number" min="0" max="12" step="0.1" value={data.fiscaal.gemeentebelastingPct}
                  onChange={(e) => upd(["fiscaal", "gemeentebelastingPct"], Number(e.target.value))} />
                <span className="fp-input-suffix">%</span>
              </span>
            </>
          ) : (
            <label className="fp-side-check">
              <input type="checkbox" checked={data.fiscaal.verlaagdTarief !== false}
                onChange={(e) => upd(["fiscaal", "verlaagdTarief"], e.target.checked)} />
              Kleine vennootschap: 20% op eerste €100.000
            </label>
          )}
          <label>Startdatum</label>
          <input type="date" value={data.bedrijf.start} onChange={(e) => upd(["bedrijf", "start"], e.target.value)} />
        </div>

        <nav className="fp-nav">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} className={"fp-nav-btn" + (tab === t.id ? " active" : "")} onClick={() => setTab(t.id)}>
                <Icon size={17} strokeWidth={1.75} />
                <span>{t.label}</span>
                <ChevronRight size={14} className="fp-chev" />
              </button>
            );
          })}
        </nav>

        <div className="fp-export">
          <div className="fp-export-label">Exporteren</div>
          <button className="fp-export-btn" onClick={exportToPdf} disabled={pdfBusy}>
            {pdfBusy ? <Loader2 size={15} className="fp-spin" /> : <FileText size={15} />}
            {pdfBusy ? "PDF wordt gemaakt…" : "PDF downloaden"}
          </button>
          <p className="fp-export-hint"><button type="button" className="fp-legal-link" onClick={() => setPrivacyOpen(true)}>Privacyverklaring</button></p>
          <p className="fp-export-hint">Downloadt een PDF. Lukt dat niet, dan krijg je automatisch een HTML-bestand dat je zelf als PDF kan opslaan (afdrukken → "Opslaan als PDF").</p>
        </div>

        <div className="fp-save">
          {status === "saving" ? (
            <><Loader2 size={13} className="fp-spin" /> Opslaan…</>
          ) : (
            <><Save size={13} /> Automatisch bewaard</>
          )}
        </div>
      </aside>

      <main className="fp-main">
        <div className="fp-strip">
          <StripItem label="Totale investering" value={eur(calc.totalInvest)} />
          <StripItem label="Totale financiering" value={eur(calc.totalFin)} />
          <StripItem
            label={calc.gap >= 0 ? "Financieringsoverschot" : "Financieringstekort"}
            value={eur(Math.abs(calc.gap))}
            tone={calc.gap >= 0 ? "good" : "bad"}
          />
          <StripItem
            label="Netto resultaat jaar 1"
            value={eur(calc.jaren[0]?.nettoresultaat)}
            tone={calc.jaren[0]?.nettoresultaat >= 0 ? "good" : "bad"}
          />
        </div>

        {tab === "start" && <StartTab data={data} setData={setData} onKlaar={() => setTab("dashboard")} onGeenData={() => setTab("toelichting")} />}
        {tab === "dashboard" && <Dashboard data={data} calc={calc} />}
        {tab === "toelichting" && <ToelichtingTab data={data} upd={upd} updRow={updRow} addRow={addRow} delRow={delRow} />}
        {tab === "investeringen" && (
          <InvestTab rows={data.investeringen} updRow={updRow} addRow={addRow} delRow={delRow} totaal={calc.totalInvest} totaalAlle={calc.totalInvestAlle} />
        )}
        {tab === "financiering" && (
          <FinTab rows={data.financiering} updRow={updRow} addRow={addRow} delRow={delRow} totaal={calc.totalFin} gap={calc.gap} totalInvest={calc.totalInvest} />
        )}
        {tab === "resultatenrekening" && <ResultatenrekeningTab data={data} calc={calc} upd={upd} updRow={updRow} addRow={addRow} delRow={delRow} />}
        {tab === "balans" && <BalansTab calc={calc} data={data} />}
        {tab === "liquiditeit" && <LiquiditeitTab data={data} calc={calc} upd={upd} />}
        {tab === "breakeven" && <BreakEvenTab calc={calc} />}
        {tab === "scenarios" && <ScenariosTab data={data} calc={calc} upd={upd} />}
      </main>
    </div>
  );
}

function StripItem({ label, value, tone }) {
  return (
    <div className="fp-strip-item">
      <div className="fp-strip-label">{label}</div>
      <div className={"fp-strip-value" + (tone ? " " + tone : "")}>{value}</div>
    </div>
  );
}

function Dashboard({ data, calc }) {
  const barData = calc.jaren.map((j) => ({ naam: `Jaar ${j.jaar}`, Omzet: Math.round(j.omzet), Kosten: Math.round(j.totaleKosten), Resultaat: Math.round(j.nettoresultaat) }));
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="01 — Samenvatting" title="De stand van zaken" />
      <p className="fp-lead">
        {data.bedrijf.naam ? `${data.bedrijf.naam} — ` : ""}
        Dit overzicht toont de kern van het financieel plan: hoeveel er nodig is om te starten, hoe dat wordt gefinancierd, en
        wat de onderneming de eerste drie jaar kan opbrengen.
      </p>

      <div className="fp-cards">
        <div className="fp-card">
          <div className="fp-card-label">Afschrijvingen jaar 1</div>
          <div className="fp-card-value">{eur(calc.afschrijvingPerJaar[0])}</div>
        </div>
        <div className="fp-card">
          <div className="fp-card-label">Financiële kosten jaar 1</div>
          <div className="fp-card-value">{eur(calc.financieleKosten[0])}</div>
        </div>
        <div className="fp-card">
          <div className="fp-card-label">Break-even omzet jaar 1</div>
          <div className="fp-card-value">{calc.jaren[0]?.breakEven != null ? eur(calc.jaren[0].breakEven) : "—"}</div>
        </div>
        <div className="fp-card">
          <div className="fp-card-label">Kaspositie einde jaar 1</div>
          <div className={"fp-card-value" + (calc.cashflow[11].saldo >= 0 ? " good" : " bad")}>
            {eur(calc.cashflow[11].saldo)}
          </div>
        </div>
      </div>

      <div className="fp-chart-block">
        <div className="fp-chart-title">Omzet, kosten & resultaat — 3 jaar</div>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--rule)" vertical={false} />
            <XAxis dataKey="naam" tick={{ fill: "var(--ink-soft)", fontSize: 12, fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} />
            <YAxis tick={{ fill: "var(--ink-soft)", fontSize: 11, fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} tickFormatter={(v) => `€${Math.round(v/1000)}k`} />
            <Tooltip formatter={(v) => eur(v)} contentStyle={{ background: "var(--paper)", border: "1px solid var(--rule)", borderRadius: 4, fontFamily: "var(--font-body)", fontSize: 13 }} />
            <Legend wrapperStyle={{ fontSize: 12, fontFamily: "var(--font-body)" }} />
            <Bar dataKey="Omzet" fill="var(--ink)" radius={[2,2,0,0]} />
            <Bar dataKey="Kosten" fill="var(--rust)" radius={[2,2,0,0]} />
            <Bar dataKey="Resultaat" fill="var(--gold)" radius={[2,2,0,0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ====================================================================
   START-TAB: beschrijving + bestand → eerste voorstel
   ==================================================================== */

// ---- 1. Excel/CSV inlezen zonder externe bibliotheek ------------------
async function inflateRaw(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzipBestanden(buf, gewenst) {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Geen geldig xlsx-bestand (zip niet herkend).");
  const aantal = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder("utf-8");
  const uit = {};
  for (let k = 0; k < aantal; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const methode = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nLen = dv.getUint16(p + 28, true);
    const eLen = dv.getUint16(p + 30, true);
    const cLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const naam = dec.decode(u8.subarray(p + 46, p + 46 + nLen));
    p += 46 + nLen + eLen + cLen;
    if (!gewenst(naam)) continue;
    const ln = dv.getUint16(localOff + 26, true);
    const le = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + ln + le;
    const raw = u8.subarray(start, start + compSize);
    const bytes = methode === 0 ? raw : methode === 8 ? await inflateRaw(raw) : null;
    if (bytes) uit[naam] = dec.decode(bytes);
  }
  return uit;
}

function kolomIndex(ref) {
  const letters = (ref.match(/^[A-Z]+/) || ["A"])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function leesXlsx(buf) {
  const bestanden = await unzipBestanden(buf, (n) =>
    n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels" || n === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const parse = (s) => new DOMParser().parseFromString(s, "application/xml");
  const shared = [];
  if (bestanden["xl/sharedStrings.xml"]) {
    parse(bestanden["xl/sharedStrings.xml"]).querySelectorAll("si").forEach((si) => {
      shared.push(Array.from(si.querySelectorAll("t")).map((t) => t.textContent).join(""));
    });
  }
  const rels = {};
  if (bestanden["xl/_rels/workbook.xml.rels"]) {
    parse(bestanden["xl/_rels/workbook.xml.rels"]).querySelectorAll("Relationship").forEach((r) => {
      rels[r.getAttribute("Id")] = r.getAttribute("Target");
    });
  }
  const bladen = [];
  if (bestanden["xl/workbook.xml"]) {
    parse(bestanden["xl/workbook.xml"]).querySelectorAll("sheet").forEach((s) => {
      const rid = s.getAttribute("r:id") || s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      let doel = rels[rid] || "";
      doel = doel.replace(/^\/?(xl\/)?/, "xl/");
      bladen.push({ naam: s.getAttribute("name"), pad: doel });
    });
  }
  if (!bladen.length) throw new Error("Geen werkbladen gevonden in het bestand.");
  let tekst = "";
  for (const b of bladen) {
    const xml = bestanden[b.pad];
    if (!xml) continue;
    const doc = parse(xml);
    const regels = [];
    doc.querySelectorAll("row").forEach((row) => {
      const cellen = [];
      row.querySelectorAll("c").forEach((c) => {
        const idx = kolomIndex(c.getAttribute("r") || "A1");
        if (idx > 15) return;
        const t = c.getAttribute("t");
        const v = c.querySelector("v");
        let waarde = "";
        if (t === "s" && v) waarde = shared[Number(v.textContent)] || "";
        else if (t === "inlineStr") waarde = Array.from(c.querySelectorAll("t")).map((x) => x.textContent).join("");
        else if (v) waarde = v.textContent;
        waarde = String(waarde).replace(/\s+/g, " ").trim();
        if (waarde !== "") cellen[idx] = waarde;
      });
      if (cellen.some((x) => x !== undefined)) {
        regels.push(Array.from(cellen, (x) => (x === undefined ? "" : x)).join("\t"));
      }
    });
    if (regels.length) tekst += `### Werkblad: ${b.naam}\n${regels.slice(0, 150).join("\n")}\n\n`;
  }
  return tekst;
}

async function leesBestand(file) {
  const naam = file.name.toLowerCase();
  if (naam.endsWith(".xlsx") || naam.endsWith(".xlsm")) {
    if (typeof DecompressionStream === "undefined") throw new Error("Deze browser kan xlsx niet inlezen. Sla het bestand op als CSV.");
    return (await leesXlsx(await file.arrayBuffer())).slice(0, 20000);
  }
  if (naam.endsWith(".xls")) throw new Error("Oud .xls-formaat wordt niet ondersteund. Sla het bestand op als .xlsx of .csv.");
  if (naam.endsWith(".csv") || naam.endsWith(".txt") || naam.endsWith(".tsv")) {
    const t = await file.text();
    return t.replace(/;/g, "\t").slice(0, 20000);
  }
  throw new Error("Bestandstype niet ondersteund. Gebruik .xlsx of .csv.");
}

// ---- 2. Hulpfuncties ----------------------------------------------------
function parseGetal(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v == null) return null;
  let s = String(v).replace(/[€\s]/g, "");
  if (!/^-?[\d.,]+%?$/.test(s)) return null;
  s = s.replace("%", "");
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const klem = (n, min, max) => Math.min(max, Math.max(min, n));
const tekstVeld = (s, max = 1500) => (typeof s === "string" ? s.trim().slice(0, max) : "");
const bronTag = (b) => (b === "bestand" ? "bestand" : "assumptie");

// ---- 3. Eenvoudige herkenning zonder AI -------------------------------
function heuristischVoorstel(bestandTekst) {
  const v = { bedrijf: {}, investeringen: [], financiering: [], exploitatie: null, dienstenPosten: [], assumpties: [], werkkapitaal: null, verbeterpunten: [] };
  const omzet = [], lonen = [];
  bestandTekst.split("\n").forEach((lijn) => {
    if (lijn.startsWith("###")) return;
    const cellen = lijn.split("\t");
    const label = (cellen.find((c) => c && parseGetal(c) === null) || "").trim();
    const nums = cellen.map(parseGetal).filter((n) => n !== null);
    if (!label || !nums.length) return;
    const l = label.toLowerCase();
    const jr = [nums[0] || 0, nums[1] ?? nums[0] ?? 0, nums[2] ?? nums[1] ?? nums[0] ?? 0];
    if (/^(totaal|total|subtotaal)/.test(l)) return;
    if (/omzet|verkopen|inkomsten/.test(l) && !omzet.length) omzet.push(...jr);
    else if (/loon|lonen|bezoldig|personeel/.test(l) && !lonen.length) lonen.push(...jr);
    else if (/kapitaal|eigen inbreng|eigen middelen|spaargeld/.test(l)) v.financiering.push({ categorie: EIGEN_INBRENG, omschrijving: label, bedrag: nums[0], rente: 0, looptijd: 0, bron: "bestand" });
    else if (/lening|krediet/.test(l)) v.financiering.push({ categorie: "Bancaire lening lange termijn", omschrijving: label, bedrag: nums[0], rente: nums[1] > 0 && nums[1] < 20 ? nums[1] : 5, looptijd: nums[2] > 0 && nums[2] <= 30 ? nums[2] : 5, bron: "bestand" });
    else if (/machine|installatie/.test(l)) v.investeringen.push({ categorie: "Installaties, machines en uitrusting", omschrijving: label, bedrag: nums[0], jaren: 5, wanneer: "Bij opstart", bron: "bestand" });
    else if (/laptop|computer|software|informatica/.test(l)) v.investeringen.push({ categorie: "Informatica & software", omschrijving: label, bedrag: nums[0], jaren: 3, wanneer: "Bij opstart", bron: "bestand" });
    else if (/meubilair|inrichting|voertuig|wagen/.test(l) && /invest|aankoop|inrichting|meubilair|wagen/.test(l)) v.investeringen.push({ categorie: "Meubilair en rollend materieel", omschrijving: label, bedrag: nums[0], jaren: 5, wanneer: "Bij opstart", bron: "bestand" });
    else if (/oprichting|notaris/.test(l)) v.investeringen.push({ categorie: "Oprichtingskosten", omschrijving: label, bedrag: nums[0], jaren: 0, wanneer: "Bij opstart", bron: "bestand" });
    else if (/huur|verzekering|boekhoud|telefoon|gsm|internet|kantoor|marketing|reclame|brandstof|energie|elektriciteit/.test(l)) v.dienstenPosten.push({ omschrijving: label, jaar1: jr[0], jaar2: jr[1], jaar3: jr[2], bron: "bestand" });
  });
  if (omzet.length) {
    v.exploitatie = [0, 1, 2].map((i) => ({ jaar: i + 1, omzet: omzet[i], cogsPct: 30, bezoldigingen: lonen[i] || 0, bedrijfsleider: 0, priveOpnames: 0, overige: 0, bron: "bestand" }));
    v.verbeterpunten.push("Het % kostprijs verkochte goederen is op 30% gezet omdat het niet uit het bestand kon worden afgeleid — pas dit aan.");
  }
  v.verbeterpunten.push("Dit voorstel is gemaakt met eenvoudige herkenning van labels (de AI-koppeling was niet beschikbaar). Controleer elke rij.");
  return v;
}

// ---- 4. AI-voorstel ------------------------------------------------------
const AI_SCHEMA = `{
  "bedrijf": { "naam": "", "vorm": "Eenmanszaak|BV|CV|NV", "sector": "", "activiteiten": "korte omschrijving (2-5 zinnen)", "financieringToelichting": "korte uitleg hoe de financiering tot stand komt" },
  "investeringen": [ { "categorie": "<uit lijst>", "omschrijving": "", "bedrag": 0, "jaren": 0, "wanneer": "Bij opstart|Jaar 2|Jaar 3", "bron": "bestand|assumptie" } ],
  "financiering": [ { "categorie": "<uit lijst>", "omschrijving": "", "bedrag": 0, "rente": 0, "looptijd": 0, "bron": "bestand|assumptie" } ],
  "exploitatie": [ { "jaar": 1, "omzet": 0, "cogsPct": 0, "bezoldigingen": 0, "bedrijfsleider": 0, "priveOpnames": 0, "overige": 0, "bron": "bestand|assumptie" } ],
  "dienstenPosten": [ { "omschrijving": "", "jaar1": 0, "jaar2": 0, "jaar3": 0, "bron": "bestand|assumptie" } ],
  "werkkapitaal": { "klantenkredietDagen": 30, "leverancierskredietDagen": 30 },
  "assumpties": [ "korte zin" ],
  "verbeterpunten": [ "wat ontbreekt of moet de ondernemer nog verifiëren" ],
  "vragen": [ { "vraag": "korte, gerichte bijvraag", "waarom": "wat het antwoord verandert aan het plan" } ]
}`;

async function vraagAiVoorstel(beschrijving, bestandTekst, antwoorden = []) {
  const prompt = `Je helpt een Belgische starter bij het opstellen van een eerste concept van een financieel plan (BEGAAP, 3 jaar).
Je krijgt een vrije omschrijving van de onderneming en/of de inhoud van een Excel-bestand met cijfers. Maak een eerste voorstel en antwoord UITSLUITEND met één JSON-object volgens dit schema (geen uitleg, geen markdown):

${AI_SCHEMA}

Regels:
- Alle bedragen in euro, excl. btw, jaarbasis. Getallen zijn getallen, geen tekst.
- Gebruik voor "investeringen.categorie" uitsluitend: ${INVEST_CATS.join(" | ")}.
- Gebruik voor "financiering.categorie" uitsluitend: ${FIN_CATS.join(" | ")}. Rente in % per jaar, looptijd in jaren (0 bij eigen inbreng/subsidie).
- "jaren" = afschrijvingsduur (bv. IT 3, meubilair/machines 5, gebouwinrichting 10; 0 voor niet-afschrijfbare posten zoals waarborg, startvoorraad, kasprovisie). 0 bij andere posten betekent: volledig ten laste in het jaar van aankoop (gebruikelijk voor oprichtingskosten).
- "exploitatie": precies 3 jaren. "cogsPct" = aankoopkost handelsgoederen/grondstoffen als % van de omzet. "bezoldigingen" = loonkosten van werknemers. "bedrijfsleider" = bruto jaarbezoldiging van de zaakvoerder/bestuurder (enkel bij BV/CV/NV, anders 0). "priveOpnames" = wat de ondernemer jaarlijks uit de zaak haalt om van te leven (enkel bij eenmanszaak, anders 0). "overige" = overige bedrijfskosten (rubriek 64: bv. taksen, kleine diverse kosten).
- "dienstenPosten" = diensten en diverse goederen (rubriek 61): huur, verzekeringen, boekhouder, energie, kantoor, telefoon/internet, marketing, voertuigkosten, enz.
- Zet "bron":"bestand" enkel als de waarde letterlijk of door eenvoudige optelling uit het bestand komt; anders "assumptie" (je eigen redelijke schatting op basis van de tekst en gangbare Belgische sectorwaarden). Verzin niets wat niet nodig is, maar zorg dat het voorstel als geheel sluitend is (financiering ≈ investeringen + startkas).
- Als het bestand een historiek of begroting bevat, neem die over en extrapoleer enkel waar jaren ontbreken.
- Maak ALTIJD een volledig plan, ook als je enkel een korte omschrijving krijgt: vul investeringen, financiering, 3 jaren exploitatie, rubriek 61 (minstens huur of kantoor, verzekeringen, boekhouder/accountant, telefoon/internet, IT/software, marketing en waar relevant voertuigkosten), werkkapitaal en de bedrijfsgegevens in. Wat de ondernemer niet vermeldt, raam je zelf met realistische Belgische sectorwaarden en markeer je als "assumptie". Licht elke belangrijke assumptie toe in "assumpties" (max. 12, kort).
- Rekent de ondernemer per maand (bv. "11.200 euro omzet per maand"), reken dan om naar jaarbedragen (× 12). Houd voor jaar 1 rekening met een opstartperiode als dat realistisch is, en laat jaar 2 en 3 matig groeien (tenzij de tekst iets anders zegt).
- Bij een BV/CV/NV: voorzie een realistische bruto bezoldiging voor de bedrijfsleider die de vennootschap kan dragen (zeker als er genoeg winst is: denk aan de voorwaarde voor het verlaagd tarief vennootschapsbelasting na de startjaren). Bij een eenmanszaak: voorzie realistische privé-opnames.
- Financiering: zorg dat eigen inbreng + leningen de investeringen plus een redelijke startkas (bv. 2 à 3 maanden vaste kosten) dekken. Vermeldt de ondernemer geen financiering, ga dan uit van een eigen inbreng (bij een vennootschap: een geloofwaardig aanvangsvermogen) en vul aan met een banklening indien nodig.
- Laat onbekende tekstvelden (naam, adres) leeg in plaats van ze te verzinnen. Gebruik bij "verbeterpunten" 2–6 concrete aandachtspunten.
- "vragen": stel maximaal 3 korte, gerichte bijvragen, ENKEL over gegevens die je niet redelijk kan afleiden en die het plan sterk veranderen (bv. startdatum, eigen inbreng, personeel, pand huren of kopen, grote investeringen, wie de klanten zijn). Stel geen vraag die al beantwoord is in de omschrijving of in de antwoorden hieronder. Zijn er geen zulke hiaten, geef dan een lege lijst. Vul het plan hoe dan ook volledig in met assumpties; de vragen dienen enkel om het nauwkeuriger te maken.
- Schrijf alle tekst in het Nederlands (Vlaams).

=== OMSCHRIJVING VAN DE ONDERNEMER ===
${beschrijving.trim() || "(geen omschrijving gegeven)"}

=== INHOUD VAN HET BESTAND ===
${bestandTekst.trim() || "(geen bestand geüpload)"}

=== ANTWOORDEN OP EERDERE BIJVRAGEN ===
${antwoorden.length ? antwoorden.map((x) => `Vraag: ${x.vraag}\nAntwoord: ${x.antwoord}`).join("\n\n") : "(geen)"}`;

  if (!CHAT_PROXY_URL) throw new Error("De AI-koppeling staat uit op deze website.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    const res = await fetch(CHAT_PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ max_tokens: 8000, messages: [{ role: "user", content: prompt }] }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(await aiFoutmelding(res));
    const json = await res.json();
    const txt = (json.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    const a = txt.indexOf("{"), b = txt.lastIndexOf("}");
    if (a < 0 || b < a) throw new Error("Geen bruikbaar antwoord ontvangen.");
    return JSON.parse(txt.slice(a, b + 1));
  } finally {
    clearTimeout(timer);
  }
}

// ---- 5. Opschonen en valideren van een voorstel -----------------------
function schoonVoorstel(raw) {
  const r = raw || {};
  const uit = { bedrijf: {}, investeringen: [], financiering: [], exploitatie: null, dienstenPosten: [], assumpties: [], werkkapitaal: null, verbeterpunten: [], vragen: [] };

  const b = r.bedrijf || {};
  ["naam", "sector"].forEach((k) => { const t = tekstVeld(b[k], 200); if (t) uit.bedrijf[k] = t; });
  ["activiteiten", "financieringToelichting"].forEach((k) => { const t = tekstVeld(b[k]); if (t) uit.bedrijf[k] = t; });
  if (RECHTSVORMEN.includes(b.vorm)) uit.bedrijf.vorm = b.vorm;

  (Array.isArray(r.investeringen) ? r.investeringen : []).slice(0, 40).forEach((x) => {
    const bedrag = parseGetal(x && x.bedrag);
    if (bedrag === null || bedrag <= 0) return;
    const categorie = INVEST_CATS.includes(x.categorie) ? x.categorie : "Andere materiële vaste activa";
    const jarenRaw = Math.round(parseGetal(x.jaren) ?? 5);
    uit.investeringen.push({
      categorie,
      omschrijving: tekstVeld(x.omschrijving, 120) || categorie,
      bedrag: Math.round(bedrag),
      jaren: NIET_AFSCHRIJFBAAR.has(categorie) ? 0 : klem(jarenRaw, 0, 40),
      wanneer: AANKOOP_OPTIES.includes(x.wanneer) ? x.wanneer : "Bij opstart",
      bron: bronTag(x.bron),
    });
  });

  (Array.isArray(r.financiering) ? r.financiering : []).slice(0, 20).forEach((x) => {
    const bedrag = parseGetal(x && x.bedrag);
    if (bedrag === null || bedrag <= 0) return;
    let categorie = FIN_CATS.includes(x.categorie) ? x.categorie : null;
    if (!categorie) categorie = /kapitaal|eigen/i.test(String(x.categorie)) ? FIN_CATS[0] : "Bancaire lening lange termijn";
    const lening = LENING_CATS.has(categorie);
    uit.financiering.push({
      categorie,
      omschrijving: tekstVeld(x.omschrijving, 120) || categorie,
      bedrag: Math.round(bedrag),
      rente: lening ? klem(parseGetal(x.rente) ?? 5, 0, 20) : 0,
      looptijd: lening ? klem(Math.round(parseGetal(x.looptijd) ?? 5), 0, 30) : 0,
      bron: bronTag(x.bron),
    });
  });

  if (Array.isArray(r.exploitatie) && r.exploitatie.length) {
    const rijen = [];
    for (let i = 0; i < 3; i++) {
      const x = r.exploitatie.find((e) => Number(e && e.jaar) === i + 1) || r.exploitatie[i];
      if (x && parseGetal(x.omzet) !== null) {
        rijen.push({
          jaar: i + 1,
          omzet: Math.round(Math.max(0, parseGetal(x.omzet))),
          cogsPct: klem(parseGetal(x.cogsPct) ?? 0, 0, 100),
          bezoldigingen: Math.round(Math.max(0, parseGetal(x.bezoldigingen) ?? 0)),
          bedrijfsleider: Math.round(Math.max(0, parseGetal(x.bedrijfsleider) ?? 0)),
          priveOpnames: Math.round(Math.max(0, parseGetal(x.priveOpnames) ?? 0)),
          overige: Math.round(Math.max(0, parseGetal(x.overige) ?? 0)),
          bron: bronTag(x.bron),
        });
      } else if (rijen.length) {
        const p = rijen[rijen.length - 1];
        rijen.push({ ...p, jaar: i + 1, omzet: Math.round(p.omzet * 1.15), bron: "assumptie" });
        uit.verbeterpunten.push(`Omzet jaar ${i + 1} ontbrak en is automatisch op +15% t.o.v. het vorige jaar gezet.`);
      }
    }
    if (rijen.length === 3 && rijen[0].omzet > 0) uit.exploitatie = rijen;
  }

  (Array.isArray(r.dienstenPosten) ? r.dienstenPosten : []).slice(0, 30).forEach((x) => {
    const j = [1, 2, 3].map((n) => Math.round(Math.max(0, parseGetal(x && x[`jaar${n}`]) ?? 0)));
    if (!tekstVeld(x && x.omschrijving, 120) || j.every((n) => n === 0)) return;
    uit.dienstenPosten.push({ omschrijving: tekstVeld(x.omschrijving, 120), jaar1: j[0], jaar2: j[1], jaar3: j[2], bron: bronTag(x.bron) });
  });

  if (r.werkkapitaal) {
    const k = parseGetal(r.werkkapitaal.klantenkredietDagen), l = parseGetal(r.werkkapitaal.leverancierskredietDagen);
    if (k !== null && l !== null) uit.werkkapitaal = { klantenkredietDagen: klem(Math.round(k), 0, 180), leverancierskredietDagen: klem(Math.round(l), 0, 180) };
  }
  (Array.isArray(r.assumpties) ? r.assumpties : []).slice(0, 12).forEach((a) => { const t = tekstVeld(typeof a === "string" ? a : a && a.tekst, 300); if (t) uit.assumpties.push(t); });
  (Array.isArray(r.verbeterpunten) ? r.verbeterpunten : []).slice(0, 8).forEach((a) => { const t = tekstVeld(a, 300); if (t) uit.verbeterpunten.push(t); });
  (Array.isArray(r.vragen) ? r.vragen : []).slice(0, 3).forEach((q) => {
    const vraag = tekstVeld(typeof q === "string" ? q : q && q.vraag, 250);
    if (vraag) uit.vragen.push({ vraag, waarom: tekstVeld(q && q.waarom, 250) || "" });
  });
  return uit;
}

// ---- 6. Voorstel toepassen op data ---------------------------------------
function pasVoorstelToe(data, voorstel, keuze) {
  const next = structuredClone(data);
  const zonderBron = ({ bron, ...rest }) => rest;
  if (keuze.bedrijf && Object.keys(voorstel.bedrijf).length) next.bedrijf = { ...next.bedrijf, ...voorstel.bedrijf };
  if (keuze.investeringen && voorstel.investeringen.length) next.investeringen = voorstel.investeringen.map((x) => ({ id: uid(), ...zonderBron(x) }));
  if (keuze.financiering && voorstel.financiering.length) next.financiering = voorstel.financiering.map((x) => ({ id: uid(), ...zonderBron(x) }));
  if (keuze.exploitatie && voorstel.exploitatie) next.exploitatie = voorstel.exploitatie.map(zonderBron);
  if (keuze.dienstenPosten && voorstel.dienstenPosten.length) next.dienstenPosten = voorstel.dienstenPosten.map((x) => ({ id: uid(), ...zonderBron(x) }));
  if (keuze.werkkapitaal && voorstel.werkkapitaal) next.werkkapitaal = { ...next.werkkapitaal, ...voorstel.werkkapitaal };
  if (keuze.assumpties && voorstel.assumpties.length) {
    const bestaand = new Set((next.assumpties || []).map((a) => a.tekst));
    voorstel.assumpties.forEach((t) => { if (!bestaand.has(t)) next.assumpties.push({ id: uid(), tekst: t }); });
  }
  return next;
}

// ---- 7. Het tabblad zelf ---------------------------------------------------
function BronBadge({ bron }) {
  return <span className={"fp-bron " + (bron === "bestand" ? "fp-bron-file" : bron === "aangepast" ? "fp-bron-edit" : "fp-bron-ass")}>{bron === "bestand" ? "uit bestand" : bron === "aangepast" ? "aangepast" : "assumptie"}</span>;
}

function StartTab({ data, setData, onKlaar, onGeenData }) {
  const [beschrijving, setBeschrijving] = useState("");
  const [bestand, setBestand] = useState(null); // { naam, tekst }
  const [fout, setFout] = useState("");
  const [bezig, setBezig] = useState(false);
  const [voorstel, setVoorstel] = useState(null);
  const [keuze, setKeuze] = useState({});
  const [melding, setMelding] = useState("");
  const [aiGebruikt, setAiGebruikt] = useState(true);
  const [qa, setQa] = useState([]); // eerder beantwoorde bijvragen [{ vraag, antwoord }]
  const [antwoorden, setAntwoorden] = useState({}); // antwoorden op de huidige bijvragen, per index
  const fileRef = useRef(null);

  const kiesBestand = async (file) => {
    if (!file) return;
    setFout("");
    try {
      const tekst = await leesBestand(file);
      if (!tekst.trim()) throw new Error("Het bestand lijkt leeg.");
      setBestand({ naam: file.name, tekst });
    } catch (e) {
      setBestand(null);
      setFout(e.message || "Het bestand kon niet worden gelezen.");
    }
  };

  const genereer = async (qaLijst = []) => {
    setFout(""); setMelding("");
    if (!beschrijving.trim() && !bestand) { setFout("Beschrijf je onderneming of upload een bestand om te starten."); return; }
    setBezig(true);
    let v = null, ai = true;
    try {
      v = schoonVoorstel(await vraagAiVoorstel(beschrijving, bestand ? bestand.tekst : "", qaLijst));
      setQa(qaLijst);
      setAntwoorden({});
    } catch (e) {
      ai = false;
      if (bestand) {
        v = schoonVoorstel(heuristischVoorstel(bestand.tekst));
        v.verbeterpunten.unshift("De AI-koppeling was niet beschikbaar; dit voorstel komt enkel uit eenvoudige herkenning in je bestand. Je omschrijving is niet gebruikt.");
      } else {
        const reden = e && e.name === "AbortError" ? "De AI deed er te lang over." : (e && e.message) || "De AI-koppeling is momenteel niet beschikbaar.";
        setFout(reden + " Zonder AI kan ik uit enkel een tekst geen voorstel maken. Probeer het later opnieuw, upload een Excel/CSV of vul het plan manueel in.");
      }
    }
    setBezig(false);
    if (!v) return;
    const leeg = !v.investeringen.length && !v.financiering.length && !v.exploitatie && !v.dienstenPosten.length && !Object.keys(v.bedrijf).length;
    if (leeg) { setFout("Er kon geen bruikbaar voorstel worden opgemaakt. Voeg meer details toe (sector, verwachte omzet, investeringen, financiering) en probeer opnieuw."); return; }
    setAiGebruikt(ai);
    setVoorstel(v);
    setKeuze({
      bedrijf: Object.keys(v.bedrijf).length > 0, investeringen: v.investeringen.length > 0, financiering: v.financiering.length > 0,
      exploitatie: !!v.exploitatie, dienstenPosten: v.dienstenPosten.length > 0, werkkapitaal: !!v.werkkapitaal, assumpties: v.assumpties.length > 0,
    });
  };

  const wijzig = (sleutel, i, veld, waarde) => setVoorstel((v) => ({ ...v, [sleutel]: v[sleutel].map((r, j) => (j === i ? { ...r, [veld]: waarde, bron: "assumptie" === r.bron ? r.bron : "bestand" === r.bron ? "aangepast" : r.bron } : r)) }));
  const verwijder = (sleutel, i) => setVoorstel((v) => ({ ...v, [sleutel]: v[sleutel].filter((_, j) => j !== i) }));
  const wijzigExpl = (i, veld, waarde) => setVoorstel((v) => ({ ...v, exploitatie: v.exploitatie.map((r, j) => (j === i ? { ...r, [veld]: waarde, bron: r.bron === "bestand" ? "aangepast" : r.bron } : r)) }));
  const wijzigBedrijf = (k, waarde) => setVoorstel((v) => ({ ...v, bedrijf: { ...v.bedrijf, [k]: waarde } }));
  const wijzigAss = (i, waarde) => setVoorstel((v) => ({ ...v, assumpties: v.assumpties.map((t, j) => (j === i ? waarde : t)) }));
  const wijzigKrediet = (k, waarde) => setVoorstel((v) => ({ ...v, werkkapitaal: { ...v.werkkapitaal, [k]: waarde } }));
  const getal = (e) => (e.target.value === "" ? 0 : Number(e.target.value));
  const naarTekst = (e) => e.target.value;

  const kandidaat = useMemo(() => (voorstel && data ? pasVoorstelToe(data, voorstel, keuze) : null), [voorstel, keuze, data]);
  const kandCalc = useMemo(() => {
    if (!kandidaat) return null;
    try { return berekenPlan(kandidaat, 1, 1); } catch { return null; }
  }, [kandidaat]);

  const waarschuwingen = useMemo(() => {
    if (!kandCalc || !kandidaat) return [];
    const w = [];
    if (kandCalc.gap < 0) w.push(`Financieringstekort van ${eur(Math.abs(kandCalc.gap))}: de investeringen en startkas zijn hoger dan de voorgestelde financiering.`);
    if (kandCalc.gap > 0.25 * (kandCalc.totalInvest || 1)) w.push(`Financieringsoverschot van ${eur(kandCalc.gap)}: er is meer financiering dan nodig — dit blijft als liquiditeit op de balans.`);
    if (kandCalc.jaren[0] && kandCalc.jaren[0].resultaatVoorBelasting < 0) w.push("Het eerste jaar sluit met verlies — normaal voor een starter, maar toon in de toelichting hoe de kas dat opvangt.");
    const e = kandidaat.exploitatie;
    if (e[0].omzet > 0 && e[1].omzet / e[0].omzet > 2) w.push("De omzet verdubbelt (of meer) tussen jaar 1 en jaar 2: banken vragen hier vaak extra onderbouwing.");
    if (kandCalc.cashflow && Math.min(...kandCalc.cashflow.map((c) => c.saldo)) < 0) w.push("In het liquiditeitsplan komt de kas in minstens één maand onder nul. Verhoog de startkas of de financiering.");
    if (!kandidaat.bedrijf.zetelStraat) w.push("Maatschappelijke zetel nog niet ingevuld (tab Toelichting).");
    if (!kandidaat.bedrijf.deskundigeNaam && VENNOOTSCHAPSVORMEN.has(kandidaat.bedrijf.vorm)) w.push("Heeft een externe deskundige meegewerkt? Vermeld dan zijn of haar naam (tab Toelichting).");
    if (kandidaat.bedrijf.vorm === "Eenmanszaak" && e.every((r) => !(Number(r.priveOpnames) > 0))) w.push("Er zijn geen privé-opnames voorzien: waar leef je van? Vul ze in bij de resultatenrekening.");
    if (VENNOOTSCHAPSVORMEN.has(kandidaat.bedrijf.vorm) && e.every((r) => !(Number(r.bedrijfsleider) > 0))) w.push("Er is geen bezoldiging voor de bedrijfsleider voorzien. Klopt dat?");
    return w;
  }, [kandCalc, kandidaat]);

  const toepassen = () => {
    setData(kandidaat);
    setMelding("Voorstel overgenomen. Loop de tabbladen na en pas aan waar nodig.");
    setVoorstel(null);
    onKlaar();
  };

  const sectie = (sleutel, titel, aantalTekst, inhoud) => (
    <div className={"fp-prop-sec" + (keuze[sleutel] ? "" : " fp-prop-off")}>
      <label className="fp-prop-head">
        <input type="checkbox" checked={!!keuze[sleutel]} onChange={(e) => setKeuze((k) => ({ ...k, [sleutel]: e.target.checked }))} />
        <span className="fp-prop-title">{titel}</span>
        <span className="fp-prop-count">{aantalTekst}</span>
      </label>
      {inhoud}
    </div>
  );

  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="Beginnen" title="Start met een eerste voorstel" />
      <p className="fp-lead">
        Vertel kort wat je gaat doen en/of upload een Excel-bestand met je cijfers. Ik maak een eerste concept van je plan:
        cijfers uit het bestand worden overgenomen, de rest wordt geraamd op basis van je tekst en gangbare waarden. Je ziet eerst een
        voorstel en beslist zelf wat je overneemt.
      </p>

      <div className="fp-field-block">
        <label>Beschrijf je (nieuwe) onderneming</label>
        <p className="fp-field-hint">Hoe meer details, hoe beter: wat verkoop je, aan wie, in welke rechtsvorm, waar, welke investeringen verwacht je, hoeveel eigen geld kan je inbrengen, verwachte omzet, personeel…</p>
        <textarea rows={7} value={beschrijving} onChange={(e) => setBeschrijving(e.target.value)}
          placeholder="Bv. Ik start in april een BV met een koffiebar in Gent. Ik verwacht 150.000 euro omzet in het eerste jaar, ik breng 30.000 euro eigen geld in en vraag 50.000 euro bankkrediet. Ik investeer in een espressomachine en de inrichting van het pand, en neem een halftijdse medewerker aan…" />
      </div>

      <div className="fp-field-block">
        <label>Of laad een Excel-/CSV-bestand met je cijfers</label>
        <p className="fp-field-hint">Ondersteund: .xlsx en .csv (bv. een bestaande begroting, een jaarrekening, een lijst met investeringen en kosten). Het bestand wordt enkel gebruikt om dit voorstel te maken.</p>
        <div className="fp-upload-row">
          <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" style={{ display: "none" }} onChange={(e) => kiesBestand(e.target.files && e.target.files[0])} />
          <button type="button" className="fp-btn-secondary" onClick={() => fileRef.current && fileRef.current.click()}><Upload size={16} /> Kies bestand</button>
          {bestand ? (
            <span className="fp-file-chip"><FileSpreadsheet size={15} /> {bestand.naam}
              <button type="button" className="fp-icon-btn" aria-label="Bestand verwijderen" onClick={() => { setBestand(null); if (fileRef.current) fileRef.current.value = ""; }}><X size={14} /></button>
            </span>
          ) : <span className="fp-field-hint" style={{ margin: 0 }}>Nog geen bestand gekozen</span>}
        </div>
      </div>

      {fout && <div className="fp-alert fp-alert-bad"><AlertTriangle size={16} /> <span>{fout}</span></div>}
      {melding && <div className="fp-alert fp-alert-good"><Check size={16} /> <span>{melding}</span></div>}

      <div className="fp-start-actions">
        <button className="fp-btn-primary" onClick={() => genereer([])} disabled={bezig}>
          {bezig ? <><Loader2 size={16} className="fp-spin" /> Voorstel wordt opgemaakt…</> : <><Sparkles size={16} /> {voorstel ? "Maak een nieuw voorstel" : "Maak een eerste voorstel"}</>}
        </button>
        <button className="fp-btn-secondary" onClick={onGeenData}>Ik vul alles zelf in</button>
      </div>

      {voorstel && kandCalc && (
        <div className="fp-proposal">
          <h3 className="fp-prop-h">Voorstel — kijk na en kies wat je overneemt</h3>
          <p className="fp-field-hint">
            Alle bedragen en teksten hieronder kan je hier al aanpassen; de totalen worden meteen herberekend. Aangevinkte onderdelen vervangen de huidige inhoud van dat tabblad (assumpties worden aangevuld).
            {!aiGebruikt && " (Beperkte herkenning zonder AI.)"}
          </p>

          {voorstel.vragen && voorstel.vragen.length > 0 && (
            <div className="fp-prop-sec fp-prop-vragen">
              <div className="fp-prop-head"><span className="fp-prop-title">Nog {voorstel.vragen.length === 1 ? "een vraag" : voorstel.vragen.length + " vragen"} om je plan nauwkeuriger te maken</span></div>
              <p className="fp-field-hint">Het voorstel hieronder is al volledig ingevuld met assumpties. Beantwoord deze vragen als je wil, dan werk ik het voorstel bij. Je mag ze ook overslaan.</p>
              {voorstel.vragen.map((q, i) => (
                <div key={i} className="fp-vraag">
                  <label>{q.vraag}</label>
                  {q.waarom && <p className="fp-field-hint" style={{ margin: "2px 0 6px" }}>{q.waarom}</p>}
                  <input type="text" value={antwoorden[i] || ""} onChange={(e) => setAntwoorden((a) => ({ ...a, [i]: e.target.value }))} placeholder="Je antwoord" />
                </div>
              ))}
              <button className="fp-btn-primary" disabled={bezig || !Object.values(antwoorden).some((t) => t && t.trim())}
                onClick={() => genereer([...qa, ...voorstel.vragen.map((q, i) => ({ vraag: q.vraag, antwoord: (antwoorden[i] || "").trim() })).filter((x) => x.antwoord)])}>
                {bezig ? <><Loader2 size={16} className="fp-spin" /> Voorstel wordt bijgewerkt…</> : <><Sparkles size={16} /> Werk het voorstel bij met mijn antwoorden</>}
              </button>
            </div>
          )}

          <div className="fp-prop-summary">
            <div><span>Investeringen bij opstart</span><b>{eur(kandCalc.totalInvest)}</b></div>
            <div><span>Financiering</span><b>{eur(kandCalc.totalFin)}</b></div>
            <div><span>Netto resultaat jaar 1 / 2 / 3</span><b>{kandCalc.jaren.map((j) => eur(j.nettoresultaat)).join(" / ")}</b></div>
          </div>

          {waarschuwingen.length > 0 && (
            <div className="fp-alert fp-alert-warn">
              <AlertTriangle size={16} />
              <ul>{waarschuwingen.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          )}

          {Object.keys(voorstel.bedrijf).length > 0 && sectie("bedrijf", "Bedrijfsgegevens & toelichting", "", (
            <dl className="fp-prop-dl">
              {Object.entries(voorstel.bedrijf).map(([k, v]) => (
                <React.Fragment key={k}><dt>{({ naam: "Naam", vorm: "Rechtsvorm", sector: "Sector", activiteiten: "Activiteiten", financieringToelichting: "Financiering" })[k] || k}</dt>
                  <dd>{k === "vorm" ? (
                    <select value={v} onChange={(e) => wijzigBedrijf(k, naarTekst(e))}>{RECHTSVORMEN.map((o) => <option key={o}>{o}</option>)}</select>
                  ) : (k === "activiteiten" || k === "financieringToelichting") ? (
                    <textarea rows={4} value={v} onChange={(e) => wijzigBedrijf(k, naarTekst(e))} />
                  ) : <input value={v} onChange={(e) => wijzigBedrijf(k, naarTekst(e))} />}</dd></React.Fragment>
              ))}
            </dl>
          ))}

          {voorstel.investeringen.length > 0 && sectie("investeringen", "Investeringsplan", `${voorstel.investeringen.length} rijen`, (
            <table className="fp-table"><thead><tr><th>Categorie</th><th>Omschrijving</th><th className="num">Bedrag</th><th className="num">Jaren</th><th>Wanneer</th><th>Bron</th><th></th></tr></thead>
              <tbody>{voorstel.investeringen.map((x, i) => (
                <tr key={i}>
                  <td><select value={x.categorie} onChange={(e) => wijzig("investeringen", i, "categorie", naarTekst(e))}>{INVEST_CATS.map((c) => <option key={c}>{c}</option>)}</select></td>
                  <td><input value={x.omschrijving} onChange={(e) => wijzig("investeringen", i, "omschrijving", naarTekst(e))} /></td>
                  <td className="num"><input type="number" min="0" value={x.bedrag} onChange={(e) => wijzig("investeringen", i, "bedrag", getal(e))} /></td>
                  <td className="num"><input type="number" min="0" value={x.jaren} onChange={(e) => wijzig("investeringen", i, "jaren", getal(e))} /></td>
                  <td><select value={x.wanneer} onChange={(e) => wijzig("investeringen", i, "wanneer", naarTekst(e))}>{AANKOOP_OPTIES.map((o) => <option key={o}>{o}</option>)}</select></td>
                  <td><BronBadge bron={x.bron} /></td>
                  <td><button type="button" className="fp-icon-btn" aria-label="Rij verwijderen" onClick={() => verwijder("investeringen", i)}><Trash2 size={15} /></button></td>
                </tr>
              ))}</tbody></table>
          ))}

          {voorstel.financiering.length > 0 && sectie("financiering", "Financieringsplan", `${voorstel.financiering.length} rijen`, (
            <table className="fp-table"><thead><tr><th>Categorie</th><th>Omschrijving</th><th className="num">Bedrag</th><th className="num">Rente</th><th className="num">Looptijd (j)</th><th>Bron</th><th></th></tr></thead>
              <tbody>{voorstel.financiering.map((x, i) => (
                <tr key={i}>
                  <td><select value={x.categorie} onChange={(e) => wijzig("financiering", i, "categorie", naarTekst(e))}>{FIN_CATS.map((c) => <option key={c}>{c}</option>)}</select></td>
                  <td><input value={x.omschrijving} onChange={(e) => wijzig("financiering", i, "omschrijving", naarTekst(e))} /></td>
                  <td className="num"><input type="number" min="0" value={x.bedrag} onChange={(e) => wijzig("financiering", i, "bedrag", getal(e))} /></td>
                  <td className="num"><input type="number" min="0" step="0.1" disabled={!LENING_CATS.has(x.categorie)} value={x.rente} onChange={(e) => wijzig("financiering", i, "rente", getal(e))} /></td>
                  <td className="num"><input type="number" min="0" disabled={!LENING_CATS.has(x.categorie)} value={x.looptijd} onChange={(e) => wijzig("financiering", i, "looptijd", getal(e))} /></td>
                  <td><BronBadge bron={x.bron} /></td>
                  <td><button type="button" className="fp-icon-btn" aria-label="Rij verwijderen" onClick={() => verwijder("financiering", i)}><Trash2 size={15} /></button></td>
                </tr>
              ))}</tbody></table>
          ))}

          {voorstel.exploitatie && sectie("exploitatie", "Omzet en kosten (3 jaar)", "", (
            <table className="fp-table"><thead><tr><th>Jaar</th><th className="num">Omzet</th><th className="num">Kostprijs %</th><th className="num">Personeel</th><th className="num">{(keuze.bedrijf && voorstel.bedrijf.vorm ? voorstel.bedrijf.vorm : data.bedrijf.vorm) === "Eenmanszaak" ? "Privé-opnames" : "Bedrijfsleider"}</th><th className="num">Overige kosten</th><th>Bron</th></tr></thead>
              <tbody>{voorstel.exploitatie.map((x, i) => (
                <tr key={x.jaar}><td>Jaar {x.jaar}</td>
                  {["omzet", "cogsPct", "bezoldigingen", (keuze.bedrijf && voorstel.bedrijf.vorm ? voorstel.bedrijf.vorm : data.bedrijf.vorm) === "Eenmanszaak" ? "priveOpnames" : "bedrijfsleider", "overige"].map((f) => (
                    <td key={f} className="num"><input type="number" min="0" value={x[f]} onChange={(e) => wijzigExpl(i, f, getal(e))} /></td>
                  ))}
                  <td><BronBadge bron={x.bron} /></td></tr>
              ))}</tbody></table>
          ))}

          {voorstel.dienstenPosten.length > 0 && sectie("dienstenPosten", "Diensten en diverse goederen (rubriek 61)", `${voorstel.dienstenPosten.length} posten`, (
            <table className="fp-table"><thead><tr><th>Omschrijving</th><th className="num">Jaar 1</th><th className="num">Jaar 2</th><th className="num">Jaar 3</th><th>Bron</th><th></th></tr></thead>
              <tbody>{voorstel.dienstenPosten.map((x, i) => (
                <tr key={i}>
                  <td><input value={x.omschrijving} onChange={(e) => wijzig("dienstenPosten", i, "omschrijving", naarTekst(e))} /></td>
                  {["jaar1", "jaar2", "jaar3"].map((f) => (
                    <td key={f} className="num"><input type="number" min="0" value={x[f]} onChange={(e) => wijzig("dienstenPosten", i, f, getal(e))} /></td>
                  ))}
                  <td><BronBadge bron={x.bron} /></td>
                  <td><button type="button" className="fp-icon-btn" aria-label="Rij verwijderen" onClick={() => verwijder("dienstenPosten", i)}><Trash2 size={15} /></button></td>
                </tr>
              ))}</tbody></table>
          ))}

          {voorstel.werkkapitaal && sectie("werkkapitaal", "Klanten-/leverancierskrediet", "", (
            <p className="fp-prop-line">Klanten betalen na <input className="fp-inline-num" type="number" min="0" value={voorstel.werkkapitaal.klantenkredietDagen} onChange={(e) => wijzigKrediet("klantenkredietDagen", getal(e))} /> dagen · leveranciers worden betaald na <input className="fp-inline-num" type="number" min="0" value={voorstel.werkkapitaal.leverancierskredietDagen} onChange={(e) => wijzigKrediet("leverancierskredietDagen", getal(e))} /> dagen</p>
          ))}

          {voorstel.assumpties.length > 0 && sectie("assumpties", "Assumpties", `${voorstel.assumpties.length}`, (
            <div className="fp-prop-ass">{voorstel.assumpties.map((t, i) => (
              <div key={i} className="fp-prop-ass-row">
                <textarea rows={2} value={t} onChange={(e) => wijzigAss(i, naarTekst(e))} />
                <button type="button" className="fp-icon-btn" aria-label="Assumptie verwijderen" onClick={() => setVoorstel((v) => ({ ...v, assumpties: v.assumpties.filter((_, j) => j !== i) }))}><Trash2 size={15} /></button>
              </div>
            ))}</div>
          ))}

          {voorstel.verbeterpunten.length > 0 && (
            <div className="fp-prop-sec">
              <div className="fp-prop-head"><span className="fp-prop-title">Aandachtspunten om na te gaan</span></div>
              <ul className="fp-prop-list">{voorstel.verbeterpunten.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          )}

          <div className="fp-start-actions">
            <button className="fp-btn-primary" onClick={toepassen} disabled={!Object.values(keuze).some(Boolean)}><Check size={16} /> Neem voorstel over</button>
            <button className="fp-btn-secondary" onClick={() => setVoorstel(null)}>Verwerp voorstel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SectionTitle({ eyebrow, title }) {
  return (
    <div className="fp-section-title">
      <div className="fp-eyebrow">{eyebrow}</div>
      <h2>{title}</h2>
    </div>
  );
}

function NACE_LIJST() {
  const [open, setOpen] = useState(false);
  const secties = [
    ["A", "Landbouw, bosbouw en visserij"],
    ["C", "Industrie (bv. voeding, kleding, meubelen, drukwerk)"],
    ["F", "Bouwnijverheid (aannemers, installatie, afwerking)"],
    ["G", "Groot- en kleinhandel; onderhoud en reparatie van voertuigen"],
    ["H", "Vervoer en opslag"],
    ["I", "Horeca (restaurants, cafés, logies)"],
    ["J", "Informatie en communicatie (IT, software, media)"],
    ["K", "Financiële activiteiten en verzekeringen"],
    ["L", "Exploitatie van en handel in onroerend goed"],
    ["M", "Vrije beroepen en wetenschappelijke/technische activiteiten (advies, recht, boekhouding, architectuur, marketing)"],
    ["N", "Administratieve en ondersteunende diensten (uitzendkrachten, schoonmaak, evenementen)"],
    ["P", "Onderwijs"],
    ["Q", "Menselijke gezondheidszorg en maatschappelijke dienstverlening"],
    ["R", "Kunst, amusement en recreatie"],
    ["S", "Overige diensten (kappers, schoonheidsverzorging, reparatie van consumentengoederen)"],
  ];
  return (
    <div className="fp-nace">
      <button type="button" className="fp-nace-toggle" onClick={() => setOpen((o) => !o)}>
        {open ? "Verberg NACE-codes" : "Twijfel je over je activiteit? Raadpleeg de NACE-hoofdsecties"}
      </button>
      {open && (
        <div className="fp-nace-body">
          <p className="fp-field-hint">
            NACE-BEL is de officiële activiteitenclassificatie die je bij inschrijving in de Kruispuntbank van Ondernemingen (KBO)
            moet opgeven. Dit zijn de hoofdsecties ter oriëntatie — de volledige, gedetailleerde lijst vind je op de website van Statbel of via je ondernemingsloket.
          </p>
          <table className="fp-nace-table">
            <tbody>
              {secties.map(([code, label]) => (
                <tr key={code}><td className="fp-code">{code}</td><td>{label}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ToelichtingTab({ data, upd, updRow, addRow, delRow }) {
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="00 — Context bij de cijfers" title="Toelichting" />
      <p className="fp-lead">Een goed financieel plan legt uit wat de onderneming doet, hoe de financiering tot stand komt en op welke veronderstellingen de cijfers steunen — net zo belangrijk voor de bank als de tabellen zelf.</p>

      <div className="fp-field-block">
        <label>Maatschappelijke zetel in België</label>
        <p className="fp-field-hint">Het adres waar de onderneming officieel gevestigd is (zoals opgegeven bij de KBO).</p>
        <div className="fp-zetel-grid">
          <input placeholder="Straat en nummer" value={data.bedrijf.zetelStraat} onChange={(e) => upd(["bedrijf", "zetelStraat"], e.target.value)} />
          <input placeholder="Postcode" value={data.bedrijf.zetelPostcode} onChange={(e) => upd(["bedrijf", "zetelPostcode"], e.target.value)} />
          <input placeholder="Gemeente" value={data.bedrijf.zetelGemeente} onChange={(e) => upd(["bedrijf", "zetelGemeente"], e.target.value)} />
          <input placeholder="Land" value={data.bedrijf.zetelLand} onChange={(e) => upd(["bedrijf", "zetelLand"], e.target.value)} />
        </div>
      </div>

      <div className="fp-field-block">
        <label>Naam externe deskundige (indien van toepassing)</label>
        <p className="fp-field-hint">Heeft een externe deskundige (bv. boekhouder, accountant) geholpen bij de opmaak, dan moet zijn of haar naam in het plan staan (art. 5:4 §2 WVV). Een deskundige inschakelen is niet verplicht, wel aan te raden.</p>
        <input
          placeholder="Naam en functie, bv. Jan Peeters, erkend boekhouder"
          value={data.bedrijf.deskundigeNaam}
          onChange={(e) => upd(["bedrijf", "deskundigeNaam"], e.target.value)}
        />
      </div>

      <div className="fp-field-block">
        <label>Omschrijving van de activiteiten</label>
        <textarea
          rows={5}
          placeholder="Wat doet de onderneming, voor wie, en wat maakt het aanbod onderscheidend? (product/dienst, doelmarkt, verkoopkanalen…)"
          value={data.bedrijf.activiteiten}
          onChange={(e) => upd(["bedrijf", "activiteiten"], e.target.value)}
        />
        <NACE_LIJST />
      </div>

      <div className="fp-field-block">
        <label>Hoe komt de financiering tot stand?</label>
        <textarea
          rows={5}
          placeholder="Bv. hoe de eigen inbreng wordt samengesteld, met welke bank(en) gesprekken lopen, welke zekerheden worden geboden, timing van een lening of subsidie…"
          value={data.bedrijf.financieringToelichting}
          onChange={(e) => upd(["bedrijf", "financieringToelichting"], e.target.value)}
        />
      </div>

      <div className="fp-field-block">
        <label>Assumpties</label>
        <p className="fp-field-hint">De veronderstellingen waarop de ramingen in dit plan zijn gebaseerd — zodat een lezer kan inschatten hoe realistisch de cijfers zijn.</p>
        <div className="fp-assump-list">
          {data.assumpties.map((a, i) => (
            <div className="fp-assump-row" key={a.id}>
              <span className="fp-assump-num">{i + 1}</span>
              <textarea
                rows={2}
                value={a.tekst}
                placeholder="Beschrijf een assumptie…"
                onChange={(e) => updRow("assumpties", a.id, "tekst", e.target.value)}
              />
              <button className="fp-icon-btn" onClick={() => delRow("assumpties", a.id)}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
        <button className="fp-add" onClick={() => addRow("assumpties", { tekst: "" })}>
          <Plus size={15} /> Assumptie toevoegen
        </button>
      </div>
    </div>
  );
}

function ResultatenrekeningTab({ data, calc, upd, updRow, addRow, delRow }) {
  const jr = calc.jaren;
  const [dienstenOpen, setDienstenOpen] = useState(false);
  const bedrijfsresultaat = jr.map((j) => j.resultaatVoorBelasting + j.financieleKosten);
  const R = (code, label, values, opts = {}) => (
    <tr className={opts.total ? "fp-total" + (opts.strong ? " strong" : "") : opts.subtle ? "fp-subtle" : ""}>
      <td className="fp-code">{code}</td>
      <td>{label}</td>
      {values.map((v, i) => <td className={"num" + (opts.sign ? (v >= 0 ? " good" : " bad") : "")} key={i}>{eur(v)}</td>)}
      <td></td>
    </tr>
  );
  const Rinput = (code, label, field, suffix) => (
    <tr>
      <td className="fp-code">{code}</td>
      <td>{label}</td>
      {data.exploitatie.map((r, i) => (
        <td className="num" key={r.jaar}>
          <span className="fp-input-wrap">
            <input type="number" value={r[field]} onChange={(e) => upd(["exploitatie", i, field], Number(e.target.value))} />
            {suffix ? <span className="fp-input-suffix">{suffix}</span> : null}
          </span>
        </td>
      ))}
      <td></td>
    </tr>
  );
  const isEZ = data.bedrijf.vorm === "Eenmanszaak";
  const dienstenTotaal = [1, 2, 3].map((n) => data.dienstenPosten.reduce((s, p) => s + (Number(p[`jaar${n}`]) || 0), 0));
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="BEGAAP — verkort schema" title="Resultatenrekening" />
      <p className="fp-lead">De geraamde resultatenrekening volgens het Belgische boekhoudschema (BEGAAP). Omzet, kostprijs en kosten zijn invulbaar; afschrijvingen en financiële kosten worden automatisch berekend uit het investerings- en financieringsplan.</p>
      <table className="fp-table fp-table-begaap">
        <thead>
          <tr><th style={{width:"56px"}}>Code</th><th>Post</th>{jr.map((j) => <th className="num" key={j.jaar}>Jaar {j.jaar}</th>)}<th style={{width:"36px"}}></th></tr>
        </thead>
        <tbody>
          {Rinput("70", "Omzet", "omzet")}
          {Rinput("60", "Kostprijs verkopen (% omzet)", "cogsPct", "%")}
          <tr className="fp-subtle">
            <td className="fp-code"></td><td>&nbsp;&nbsp;waarvan kostprijs (€)</td>
            {jr.map((j) => <td className="num" key={j.jaar}>{eur(j.cogs)}</td>)}
            <td></td>
          </tr>

          <tr className={"fp-total fp-row-toggle" + (dienstenOpen ? " fp-row-toggle-open" : "")} onClick={() => setDienstenOpen((o) => !o)}>
            <td className="fp-code">61</td>
            <td>
              <ChevronRight size={13} className={"fp-chev fp-chev-inline" + (dienstenOpen ? " fp-chev-open" : "")} />
              Diensten en diverse goederen
            </td>
            {dienstenTotaal.map((v, i) => <td className="num" key={i}>{eur(v)}</td>)}
            <td></td>
          </tr>
          {dienstenOpen && data.dienstenPosten.map((p) => (
            <tr key={p.id}>
              <td className="fp-code"></td>
              <td>&nbsp;&nbsp;<input value={p.omschrijving} placeholder="Omschrijving" onChange={(e) => updRow("dienstenPosten", p.id, "omschrijving", e.target.value)} /></td>
              {[1, 2, 3].map((n) => (
                <td className="num" key={n}>
                  <input type="number" value={p[`jaar${n}`]} onChange={(e) => updRow("dienstenPosten", p.id, `jaar${n}`, Number(e.target.value))} />
                </td>
              ))}
              <td><button className="fp-icon-btn" onClick={() => delRow("dienstenPosten", p.id)}><Trash2 size={15} /></button></td>
            </tr>
          ))}
          {dienstenOpen && (
          <tr>
            <td className="fp-code"></td>
            <td colSpan={4}>
              <button className="fp-add fp-add-inline" onClick={() => addRow("dienstenPosten", { omschrijving: "", jaar1: 0, jaar2: 0, jaar3: 0 })}>
                <Plus size={14} /> Kostenpost toevoegen
              </button>
            </td>
            <td></td>
          </tr>
          )}

          {Rinput("62", "Bezoldigingen werknemers (loonkost incl. RSZ)", "bezoldigingen")}
          {!isEZ && Rinput("62", "Bezoldiging bedrijfsleider (bruto)", "bedrijfsleider")}
          {!isEZ && R("62", "Totaal bezoldigingen", jr.map((j) => -j.bezoldigingen), { subtle: true })}
          {Rinput("64", "Andere bedrijfskosten", "overige")}
          {R("630", "Afschrijvingen op oprichtingskosten en vaste activa", jr.map((j) => -j.afschrijvingen), { subtle: true })}
          {R("9901", "Bedrijfswinst (verlies)", bedrijfsresultaat, { total: true, strong: true, sign: true })}
          {R("65", "Financiële kosten", jr.map((j) => -j.financieleKosten), { subtle: true })}
          {R("9903", "Winst (verlies) vóór belasting", jr.map((j) => j.resultaatVoorBelasting), { total: true })}
          {R("67", isEZ ? "Geraamde personenbelasting" : "Vennootschapsbelasting", jr.map((j) => -j.belasting), { subtle: true })}
          {R("9904", "Winst (verlies) van het boekjaar", jr.map((j) => j.resultaatNaBelasting), { total: true, strong: true, sign: true })}
          {isEZ && R("", "Geraamde sociale bijdragen als zelfstandige", jr.map((j) => -j.socialeBijdragen), { subtle: true })}
          {isEZ && R("", "Netto beschikbaar voor de ondernemer", jr.map((j) => j.nettoresultaat), { total: true, strong: true, sign: true })}
          {isEZ && Rinput("", "Privé-opnames (levensonderhoud)", "priveOpnames")}
          {isEZ && R("", "Blijft in de zaak", jr.map((j) => j.nettoresultaat - j.priveOpnames), { total: true, sign: true })}
        </tbody>
      </table>
      <p className="fp-footnote">
        Verkort schema conform het Belgisch genormaliseerd rekeningenstelsel (BEGAAP). Codes 70/64 = bedrijfsopbrengsten/-kosten, 65 = financiële kosten, 67 = belastingen. {isEZ ? "Bij een eenmanszaak is je eigen vergoeding geen kost maar een privé-opname; vul die hieronder in, anders lijkt de zaak rijker dan ze is." : "Vergeet je eigen bezoldiging als bedrijfsleider niet: zonder die post lijkt de vennootschap winstgevender dan ze is."} Rubriek 61 (diensten en diverse goederen) is uitgesplitst in de typische kostenposten van een vennootschap — huur, verzekeringen, erelonen boekhouder, kantoorkosten, voertuigkosten, marketing en diverse diensten — pas ze gerust aan of voeg een post toe.{" "}
        {fiscaleToelichting(data)}
        {" "}Raadpleeg een boekhouder voor de exacte berekening.
      </p>
    </div>
  );
}

function BalansTab({ calc, data }) {
  const inbreng = inbrengLabel(data.bedrijf.vorm);
  const b = calc.balans; // [jaar0, jaar1, jaar2, jaar3]
  const labels = ["Bij opstart", "Einde jaar 1", "Einde jaar 2", "Einde jaar 3"];
  const R = (code, label, get, opts = {}) => (
    <tr className={opts.total ? "fp-total" + (opts.strong ? " strong" : "") : opts.subtle ? "fp-subtle" : ""}>
      <td className="fp-code">{code}</td>
      <td>{label}</td>
      {b.map((row) => <td className="num" key={row.jaar}>{eur(get(row))}</td>)}
    </tr>
  );
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="BEGAAP — verkort schema" title="Balans" />
      <p className="fp-lead">De geraamde balans op vier momenten, afgeleid uit het investerings-, financierings- en resultatenrekeningsplan. Activa en passiva sluiten per constructie op elkaar aan.</p>

      <h3 className="fp-subhead">Activa</h3>
      <table className="fp-table fp-table-begaap">
        <thead><tr><th style={{width:"56px"}}>Code</th><th>Post</th>{labels.map((l) => <th className="num" key={l}>{l}</th>)}</tr></thead>
        <tbody>
          {R("20", "Oprichtingskosten", (r) => r.oprichtingskosten)}
          {R("21", "Immateriële vaste activa", (r) => r.immaterieel)}
          {R("22/27", "Materiële vaste activa", (r) => r.materieel)}
          {R("28", "Financiële vaste activa", (r) => r.financieel)}
          {R("20/28", "Vaste activa", (r) => r.vasteActiva, { total: true })}
          {R("3", "Voorraden", (r) => r.voorraad, { subtle: true })}
          {R("40/41", "Handelsvorderingen", (r) => r.vorderingen, { subtle: true })}
          {R("50/58", "Liquide middelen", (r) => r.liquideMiddelen, { subtle: true })}
          {R("29/58", "Vlottende activa", (r) => r.vlottendeActiva, { total: true })}
          {R("20/58", "Totaal der activa", (r) => r.totaalActiva, { total: true, strong: true })}
        </tbody>
      </table>

      <h3 className="fp-subhead">Passiva</h3>
      <table className="fp-table fp-table-begaap">
        <thead><tr><th style={{width:"56px"}}>Code</th><th>Post</th>{labels.map((l) => <th className="num" key={l}>{l}</th>)}</tr></thead>
        <tbody>
          {R(inbreng.code, inbreng.label, (r) => r.kapitaal)}
          {R("14", "Overgedragen resultaat", (r) => r.overgedragenResultaat, { subtle: true })}
          {R("10/15", "Eigen vermogen", (r) => r.eigenVermogen, { total: true })}
          {R("15", "Kapitaalsubsidies", (r) => r.subsidies, { subtle: true })}
          {R("17", "Schulden op meer dan 1 jaar", (r) => r.schuldenLT)}
          {R("42/48", "Schulden op ten hoogste 1 jaar", (r) => r.schuldenKT)}
          {R("44", "Handelsschulden (leveranciers)", (r) => r.schuldenLeveranciers, { subtle: true })}
          {R("17/49", "Schulden", (r) => r.totaalSchulden, { total: true })}
          {R("10/49", "Totaal der passiva", (r) => r.totaalPassiva, { total: true, strong: true })}
        </tbody>
      </table>
      <p className="fp-footnote">
        Verkort schema conform BEGAAP. Handelsvorderingen en -schulden zijn afgeleid uit het klanten-/leverancierskrediet op het liquiditeitsplan; overlopende rekeningen zijn niet opgenomen. Nettoresultaat wordt volledig gereserveerd (geen uitkering verondersteld){data.bedrijf.vorm === "Eenmanszaak" ? "; privé-opnames verminderen het eigen vermogen" : ""}. {data.bedrijf.vorm === "BV" || data.bedrijf.vorm === "CV" ? "Een BV of CV heeft sinds het WVV geen kapitaal meer: de inbreng staat onder 'Inbreng'." : ""}
      </p>
    </div>
  );
}

function ChatBox({ title, placeholder, context }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const logRef = useRef(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, loading]);

  const send = async () => {
    const text = input.trim();
    if (!text || loading || !CHAT_PROXY_URL) return;
    const history = [...messages, { role: "user", content: text }];
    setMessages(history);
    setInput("");
    setLoading(true);
    try {
      const apiMessages = history.map((m, i) =>
        i === 0 ? { role: "user", content: `${context}\n\nVraag van de ondernemer: ${m.content}` } : { role: m.role, content: m.content }
      );
      const res = await fetch(CHAT_PROXY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ max_tokens: 1000, messages: apiMessages }),
      });
      if (!res.ok) throw new Error(await aiFoutmelding(res));
      const json = await res.json();
      const textOut = (json.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
      setMessages((m) => [...m, { role: "assistant", content: textOut || "Sorry, daar kwam geen antwoord uit. Probeer het opnieuw." }]);
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", content: (e && e.message) || "Er ging iets mis bij het ophalen van een antwoord. Probeer het later opnieuw." }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fp-chat">
      <button type="button" className="fp-chat-toggle" onClick={() => setOpen((o) => !o)}>
        <MessageCircle size={16} strokeWidth={1.75} />
        <span>{title}</span>
        <ChevronRight size={14} className={"fp-chev" + (open ? " fp-chev-open" : "")} />
      </button>
      {open && !CHAT_PROXY_URL && (
        <div className="fp-chat-body">
          <p className="fp-chat-empty">Deze functie staat uit op deze website. Zie README.md ("AI-functies") om ze aan te zetten.</p>
        </div>
      )}
      {open && CHAT_PROXY_URL && (
        <div className="fp-chat-body">
          <div className="fp-chat-log" ref={logRef}>
            {messages.length === 0 && <p className="fp-chat-empty">{placeholder}</p>}
            {messages.map((m, i) => (
              <div key={i} className={"fp-chat-msg " + m.role}>{m.content}</div>
            ))}
            {loading && (
              <div className="fp-chat-msg assistant fp-chat-loading"><Loader2 size={13} className="fp-spin" /> aan het antwoorden…</div>
            )}
          </div>
          <div className="fp-chat-input-row">
            <input
              value={input}
              placeholder="Stel je vraag…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            />
            <button className="fp-chat-send" onClick={send} disabled={loading || !input.trim()}>
              <Send size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function InvestTab({ rows, updRow, addRow, delRow, totaal, totaalAlle }) {
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="02 — Wat heb je nodig" title="Investeringsplan" />
      <p className="fp-lead">Alles wat je moet aankopen of betalen vóór en bij de opstart, én eventuele vervolginvesteringen in jaar 2 en jaar 3.</p>
      <table className="fp-table">
        <thead>
          <tr>
            <th style={{width:"26%"}}>Categorie</th>
            <th>Omschrijving</th>
            <th style={{width:"12%"}}>Bedrag</th>
            <th style={{width:"11%"}}>Afschr. (jaar)</th>
            <th style={{width:"13%"}}>Wanneer</th>
            <th style={{width:"36px"}}></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <select value={r.categorie} onChange={(e) => updRow("investeringen", r.id, "categorie", e.target.value)}>
                  {INVEST_CATS.map((c) => <option key={c}>{c}</option>)}
                </select>
              </td>
              <td><input value={r.omschrijving} onChange={(e) => updRow("investeringen", r.id, "omschrijving", e.target.value)} placeholder="Omschrijving" /></td>
              <td className="num"><input type="number" value={r.bedrag} onChange={(e) => updRow("investeringen", r.id, "bedrag", Number(e.target.value))} /></td>
              <td className="num">
                <input type="number" value={r.jaren} disabled={NIET_AFSCHRIJFBAAR.has(r.categorie)}
                  onChange={(e) => updRow("investeringen", r.id, "jaren", Number(e.target.value))} />
              </td>
              <td>
                <select value={r.wanneer || "Bij opstart"} onChange={(e) => updRow("investeringen", r.id, "wanneer", e.target.value)}>
                  {AANKOOP_OPTIES.map((o) => <option key={o}>{o}</option>)}
                </select>
              </td>
              <td><button className="fp-icon-btn" onClick={() => delRow("investeringen", r.id)}><Trash2 size={15} /></button></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Waarvan bij opstart (te financieren)</td>
            <td className="num strong">{eur(totaal)}</td>
            <td></td><td></td><td></td>
          </tr>
          <tr>
            <td colSpan={2}>Totaal investeringsplan (incl. jaar 2 &amp; 3)</td>
            <td className="num strong">{eur(totaalAlle)}</td>
            <td></td><td></td><td></td>
          </tr>
        </tfoot>
      </table>
      <button className="fp-add" onClick={() => addRow("investeringen", { categorie: INVEST_CATS[0], omschrijving: "", bedrag: 0, jaren: 3, wanneer: "Bij opstart" })}>
        <Plus size={15} /> Rij toevoegen
      </button>
      <p className="fp-footnote">Afschrijvingsduur 0 = volledig ten laste in het jaar van aankoop (bv. oprichtingskosten die je niet activeert; activeer je ze wel, dan schrijf je ze af over maximaal 5 jaar). Investeringen "Bij opstart" tellen mee voor het bedrag dat de financiering moet dekken. Vervolginvesteringen in jaar 2 of 3 worden verondersteld zelf gefinancierd te worden uit de cashflow van dat jaar (zie liquiditeitsplan), en beginnen pas vanaf hun aankoopjaar af te schrijven.</p>
      <ChatBox
        title="Vragen over het investeringsplan?"
        placeholder="Bv. Wat reken ik onder materiële vaste activa? Hoort mijn website bij immateriële vaste activa? Hoe lang moet ik een laptop afschrijven?"
        context="Je bent een behulpzame Belgische boekhoudkundige assistent die een startende ondernemer helpt bij het invullen van het INVESTERINGSPLAN van een financieel plan volgens BEGAAP-normen (Belgische boekhoudwetgeving). Het investeringsplan bevat categorieën als oprichtingskosten, immateriële vaste activa, materiële vaste activa (terreinen en gebouwen, installaties/machines/uitrusting, meubilair en rollend materieel, informatica & software, leasing en soortgelijke rechten, andere materiële vaste activa, vaste activa in aanbouw en vooruitbetalingen), financiële vaste activa (waarborgen), voorraad opstart en kasprovisie — elk met een bedrag, een afschrijvingstermijn en het moment van aankoop (bij opstart, jaar 2 of jaar 3). Geef beknopte, praktische antwoorden in het Nederlands met concrete voorbeelden, en help de ondernemer inschatten welke investeringen ze over het hoofd zouden kunnen zien, inclusief vervolginvesteringen naarmate de zaak groeit. Vermeld dat cijfers indicatief zijn en dat een boekhouder de definitieve indeling en afschrijvingstermijnen moet bevestigen."
      />
    </div>
  );
}

function FinTab({ rows, updRow, addRow, delRow, totaal, gap, totalInvest }) {
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="03 — Hoe je het betaalt" title="Financieringsplan" />
      <p className="fp-lead">Eigen inbreng, leningen, leasing en eventuele subsidies moeten samen minstens het investeringsplan dekken.</p>
      <table className="fp-table">
        <thead>
          <tr>
            <th style={{width:"24%"}}>Categorie</th>
            <th>Omschrijving</th>
            <th style={{width:"13%"}}>Bedrag</th>
            <th style={{width:"10%"}}>Rente %</th>
            <th style={{width:"11%"}}>Looptijd (jaar)</th>
            <th style={{width:"13%"}}>Aflossing</th>
            <th style={{width:"36px"}}></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isLening = LENING_CATS.has(r.categorie);
            return (
              <tr key={r.id}>
                <td>
                  <select value={r.categorie} onChange={(e) => updRow("financiering", r.id, "categorie", e.target.value)}>
                    {FIN_CATS.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </td>
                <td><input value={r.omschrijving} onChange={(e) => updRow("financiering", r.id, "omschrijving", e.target.value)} placeholder="Omschrijving" /></td>
                <td className="num"><input type="number" value={r.bedrag} onChange={(e) => updRow("financiering", r.id, "bedrag", Number(e.target.value))} /></td>
                <td className="num"><input type="number" step="0.1" disabled={!isLening} value={r.rente} onChange={(e) => updRow("financiering", r.id, "rente", Number(e.target.value))} /></td>
                <td className="num"><input type="number" disabled={!isLening} value={r.looptijd} onChange={(e) => updRow("financiering", r.id, "looptijd", Number(e.target.value))} /></td>
                <td>
                  <select disabled={!isLening || !(Number(r.looptijd) > 0)} value={r.aflossingswijze || "Lineair"} onChange={(e) => updRow("financiering", r.id, "aflossingswijze", e.target.value)}>
                    <option>Annuïteit</option>
                    <option>Lineair</option>
                  </select>
                </td>
                <td><button className="fp-icon-btn" onClick={() => delRow("financiering", r.id)}><Trash2 size={15} /></button></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Totaal financieringsplan</td>
            <td className="num strong">{eur(totaal)}</td>
            <td colSpan={4}></td>
          </tr>
        </tfoot>
      </table>
      <button className="fp-add" onClick={() => addRow("financiering", { categorie: FIN_CATS[0], omschrijving: "", bedrag: 0, rente: 0, looptijd: 0, aflossingswijze: "Annuïteit" })}>
        <Plus size={15} /> Rij toevoegen
      </button>

      <div className={"fp-callout" + (gap >= 0 ? " good" : " bad")}>
        {gap >= 0
          ? <>De financiering dekt het investeringsplan ({eur(totalInvest)}) met een buffer van <strong>{eur(gap)}</strong>.</>
          : <>Er is nog een tekort van <strong>{eur(Math.abs(gap))}</strong> om het investeringsplan van {eur(totalInvest)} volledig te dekken.</>}
      </div>
      <p className="fp-footnote">Annuïteit: elk jaar hetzelfde bedrag (rente + aflossing), zoals banken meestal rekenen. Lineair: elk jaar een gelijke kapitaalaflossing, dus dalende lasten. Een kaskrediet zonder looptijd wordt als doorlopend krediet behandeld (enkel rente). De rente wordt berekend op het openstaande saldo bij het begin van elk jaar.</p>
      <ChatBox
        title="Vragen over het financieringsplan?"
        placeholder="Bv. Hoeveel eigen inbreng verwacht een bank meestal? Wat is het verschil tussen een achtergestelde lening en een gewone banklening? Komt mijn subsidie in aanmerking?"
        context="Je bent een behulpzame Belgische boekhoudkundige assistent die een startende ondernemer helpt bij het invullen van het FINANCIERINGSPLAN van een financieel plan volgens BEGAAP-normen (Belgische boekhoudwetgeving). Het financieringsplan bevat categorieën als eigen inbreng (bij een BV/CV 'inbreng', bij een NV 'kapitaal'), achtergestelde leningen, bancaire leningen op lange termijn, leasing, kaskrediet en subsidies/steunmaatregelen, elk met een bedrag, rentevoet en looptijd waar relevant. Geef beknopte, praktische antwoorden in het Nederlands met concrete voorbeelden (bv. typische verhouding eigen inbreng/vreemd vermogen, wat banken verwachten, Vlaamse/Waalse/Brusselse steunmaatregelen in algemene termen). Vermeld dat concrete voorwaarden per bank en regio verschillen en dat de ondernemer die het best navraagt bij de bank of het ondernemingsloket."
      />
    </div>
  );
}

function LiquiditeitTab({ data, calc, upd }) {
  const jaar1 = calc.cashflow.slice(0, 12), jaar2 = calc.cashflow.slice(12);
  const minimum = Math.min(...calc.cashflow.map((c) => c.saldo));
  const KasRij = ({ titel, rij }) => (
    <table className="fp-table fp-table-cash">
      <thead><tr><th>{titel}</th>{rij.map((c) => <th className="num" key={c.maand}>{c.maand}</th>)}</tr></thead>
      <tbody>
        <tr>
          <td>Kassaldo</td>
          {rij.map((c) => <td className={"num" + (c.saldo >= 0 ? " good" : " bad")} key={c.maand}>{eur(c.saldo)}</td>)}
        </tr>
      </tbody>
    </table>
  );
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="05 — Cash in de bank" title="Liquiditeitsplan — 24 maanden" />
      <p className="fp-lead">Startkas ({eur(calc.openingCash)}) plus de netto kasstroom per maand over de eerste twee jaar, zoals het WVV vraagt (begroting van inkomsten en uitgaven over minstens twee jaar). Vul een startdatum in (links) om de echte maanden te zien.</p>

      <div className="fp-wk-block">
        <div className="fp-wk-item">
          <label>Klantenkrediet (dagen)</label>
          <p className="fp-field-hint">Hoe lang klanten gemiddeld doen om te betalen na facturatie.</p>
          <input type="number" value={data.werkkapitaal.klantenkredietDagen} onChange={(e) => upd(["werkkapitaal", "klantenkredietDagen"], Number(e.target.value))} />
        </div>
        <div className="fp-wk-item">
          <label>Leverancierskrediet (dagen)</label>
          <p className="fp-field-hint">Hoe lang je gemiddeld doet om leveranciers te betalen.</p>
          <input type="number" value={data.werkkapitaal.leverancierskredietDagen} onChange={(e) => upd(["werkkapitaal", "leverancierskredietDagen"], Number(e.target.value))} />
        </div>
        <div className="fp-wk-item">
          <label>Opstartperiode (maanden)</label>
          <p className="fp-field-hint">Aantal maanden waarin de omzet geleidelijk opbouwt in jaar 1. 0 = vanaf dag één op kruissnelheid.</p>
          <input type="number" min="0" max="11" value={data.werkkapitaal.opstartMaanden} onChange={(e) => upd(["werkkapitaal", "opstartMaanden"], Number(e.target.value))} />
        </div>
      </div>

      {minimum < 0 && (
        <div className="fp-callout bad">De kas komt onder nul (laagste punt: <strong>{eur(minimum)}</strong>). Voorzie extra eigen inbreng, een (kas)krediet of een hogere startkas.</div>
      )}

      <div className="fp-chart-block">
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={calc.cashflow} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--rule)" vertical={false} />
            <XAxis dataKey="maand" interval={1} tick={{ fill: "var(--ink-soft)", fontSize: 11, fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} />
            <YAxis tick={{ fill: "var(--ink-soft)", fontSize: 11, fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} tickFormatter={(v) => `€${Math.round(v/1000)}k`} />
            <Tooltip formatter={(v) => eur(v)} contentStyle={{ background: "var(--paper)", border: "1px solid var(--rule)", borderRadius: 4, fontFamily: "var(--font-body)", fontSize: 13 }} />
            <Line type="monotone" dataKey="saldo" stroke="var(--gold)" strokeWidth={2.5} dot={{ r: 2.5, fill: "var(--ink)" }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="fp-table-scroll"><KasRij titel="Jaar 1" rij={jaar1} /></div>
      <div className="fp-table-scroll"><KasRij titel="Jaar 2" rij={jaar2} /></div>
      <p className="fp-footnote">{liquiditeitToelichting(data, calc)} Voor seizoensgebonden activiteiten hou je best ook rekening met pieken en dalen per maand.</p>
    </div>
  );
}

function ScenariosTab({ data, calc, upd }) {
  const { realistisch, optimistisch, pessimistisch } = calc.scenarioResultaten;
  const s = data.scenarios;
  const barData = [1, 2, 3].map((n) => ({
    naam: `Jaar ${n}`,
    Pessimistisch: Math.round(pessimistisch.jaren[n - 1].nettoresultaat),
    Realistisch: Math.round(realistisch.jaren[n - 1].nettoresultaat),
    Optimistisch: Math.round(optimistisch.jaren[n - 1].nettoresultaat),
  }));
  const MetricTable = (title, getValue) => (
    <div className="fp-scn-block">
      <div className="fp-scn-title">{title}</div>
      <table className="fp-table">
        <thead>
          <tr><th>Jaar</th><th className="num">Pessimistisch</th><th className="num">Realistisch</th><th className="num">Optimistisch</th></tr>
        </thead>
        <tbody>
          {[1, 2, 3].map((n) => (
            <tr key={n}>
              <td>Jaar {n}</td>
              <td className="num">{eur(getValue(pessimistisch, n))}</td>
              <td className="num strong">{eur(getValue(realistisch, n))}</td>
              <td className="num">{eur(getValue(optimistisch, n))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="07 — Wat als het anders loopt" title="Scenario's" />
      <p className="fp-lead">Een optimistisch en pessimistisch scenario naast het realistische basisplan, zodat je (en de bank) zien hoe gevoelig het plan is voor tegenvallers of meevallers.</p>

      <div className="fp-scn-inputs">
        <div className="fp-scn-input-group">
          <div className="fp-scn-input-label good">Optimistisch</div>
          <label>Omzet t.o.v. basisplan
            <span className="fp-input-wrap"><input type="number" value={s.optimistischOmzetPct} onChange={(e) => upd(["scenarios", "optimistischOmzetPct"], Number(e.target.value))} /><span className="fp-input-suffix">%</span></span>
          </label>
          <label>Kosten (diensten/bezoldigingen/overige) t.o.v. basisplan
            <span className="fp-input-wrap"><input type="number" value={s.optimistischKostenPct} onChange={(e) => upd(["scenarios", "optimistischKostenPct"], Number(e.target.value))} /><span className="fp-input-suffix">%</span></span>
          </label>
        </div>
        <div className="fp-scn-input-group">
          <div className="fp-scn-input-label bad">Pessimistisch</div>
          <label>Omzet t.o.v. basisplan
            <span className="fp-input-wrap"><input type="number" value={s.pessimistischOmzetPct} onChange={(e) => upd(["scenarios", "pessimistischOmzetPct"], Number(e.target.value))} /><span className="fp-input-suffix">%</span></span>
          </label>
          <label>Kosten (diensten/bezoldigingen/overige) t.o.v. basisplan
            <span className="fp-input-wrap"><input type="number" value={s.pessimistischKostenPct} onChange={(e) => upd(["scenarios", "pessimistischKostenPct"], Number(e.target.value))} /><span className="fp-input-suffix">%</span></span>
          </label>
        </div>
      </div>

      <div className="fp-chart-block">
        <div className="fp-chart-title">Nettoresultaat per scenario</div>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--rule)" vertical={false} />
            <XAxis dataKey="naam" tick={{ fill: "var(--ink-soft)", fontSize: 12, fontFamily: "var(--font-mono)" }} axisLine={{ stroke: "var(--rule)" }} tickLine={false} />
            <YAxis tick={{ fill: "var(--ink-soft)", fontSize: 11, fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} tickFormatter={(v) => `€${Math.round(v/1000)}k`} />
            <Tooltip formatter={(v) => eur(v)} contentStyle={{ background: "var(--paper)", border: "1px solid var(--rule)", borderRadius: 4, fontFamily: "var(--font-body)", fontSize: 13 }} />
            <Legend wrapperStyle={{ fontSize: 12, fontFamily: "var(--font-body)" }} />
            <Bar dataKey="Pessimistisch" fill="var(--rust)" radius={[2,2,0,0]} />
            <Bar dataKey="Realistisch" fill="var(--ink)" radius={[2,2,0,0]} />
            <Bar dataKey="Optimistisch" fill="var(--good)" radius={[2,2,0,0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {MetricTable("Omzet", (sc, n) => sc.jaren[n - 1].omzet)}
      {MetricTable("Nettoresultaat", (sc, n) => sc.jaren[n - 1].nettoresultaat)}
      {MetricTable("Kaspositie einde jaar", (sc, n) => sc.balans[n].liquideMiddelen)}

      <p className="fp-footnote">Optimistisch/pessimistisch passen omzet en de belangrijkste kostenposten (diensten, bezoldigingen, overige bedrijfskosten) proportioneel aan. Afschrijvingen en financiële kosten blijven gelijk aan het basisplan, omdat die vastliggen in het investerings- en financieringsplan. Belasting (personenbelasting of vennootschapsbelasting) en, voor een eenmanszaak, sociale bijdragen worden per scenario opnieuw berekend.</p>
    </div>
  );
}

function BreakEvenTab({ calc }) {

  const j1 = calc.jaren[0];
  return (
    <div className="fp-panel">
      <SectionTitle eyebrow="06 — Het omslagpunt" title="Break-even analyse — jaar 1" />
      <p className="fp-lead">De omzet die nodig is om alle vaste en variabele kosten te dekken, zodat het resultaat nul is.</p>
      <div className="fp-cards">
        <div className="fp-card"><div className="fp-card-label">Vaste kosten jaar 1</div><div className="fp-card-value">{eur(j1.vasteKosten)}</div></div>
        <div className="fp-card"><div className="fp-card-label">Variabele kosten ratio</div><div className="fp-card-value">{j1.omzet > 0 ? pct((j1.cogs / j1.omzet) * 100) : "—"}</div></div>
        <div className="fp-card"><div className="fp-card-label">Break-even omzet</div><div className="fp-card-value">{j1.breakEven != null ? eur(j1.breakEven) : "—"}</div></div>
        <div className="fp-card">
          <div className="fp-card-label">Marge t.o.v. geraamde omzet</div>
          <div className={"fp-card-value" + (j1.omzet - (j1.breakEven || 0) >= 0 ? " good" : " bad")}>
            {j1.breakEven != null ? eur(j1.omzet - j1.breakEven) : "—"}
          </div>
        </div>
      </div>
      <p className="fp-footnote">
        Formule: vaste kosten ÷ (1 − variabele kosten ratio). Vaste kosten = diensten &amp; diverse goederen, bezoldigingen,
        overige bedrijfskosten, afschrijvingen en financiële kosten. Variabele kosten = kostprijs verkochte goederen.
      </p>
    </div>
  );
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap');

.fp-root{
  --ink:#1B2A4A; --ink-soft:#5C6B8A; --paper:#F7F5EF; --paper-2:#EFEAE0;
  --rule:#DAD4C5; --gold:#C89B3C; --rust:#B0503F; --good:#2F6F4E; --bad:#B0503F;
  --font-display:'Fraunces',serif; --font-body:'Inter',sans-serif; --font-mono:'IBM Plex Mono',monospace;
  display:flex; min-height:100%; background:var(--paper); color:var(--ink);
  font-family:var(--font-body); font-size:14px;
}
.fp-loading{ align-items:center; justify-content:center; gap:10px; padding:60px; color:var(--ink-soft); }
.fp-spin{ animation:fp-spin 1s linear infinite; }
@keyframes fp-spin{ to{ transform:rotate(360deg); } }

.fp-side{
  width:250px; flex-shrink:0; background:var(--paper-2); border-right:1px solid var(--rule);
  display:flex; flex-direction:column; padding:20px 16px;
}
.fp-brand{ display:flex; align-items:center; gap:10px; padding-bottom:16px; border-bottom:1px solid var(--rule); margin-bottom:16px; }
.fp-brand-title{ font-family:var(--font-display); font-weight:600; font-size:16px; line-height:1.15; }
.fp-brand-sub{ font-size:11px; color:var(--ink-soft); margin-top:1px; }

.fp-bedrijf{ display:flex; flex-direction:column; gap:4px; margin-bottom:18px; }
.fp-bedrijf label{ font-size:10.5px; text-transform:uppercase; letter-spacing:.05em; color:var(--ink-soft); margin-top:8px; }
.fp-bedrijf input, .fp-bedrijf select{
  font-family:var(--font-body); font-size:13px; padding:7px 8px; border:1px solid var(--rule); border-radius:3px;
  background:var(--paper); color:var(--ink);
}
.fp-bedrijf input:focus, .fp-bedrijf select:focus{ outline:2px solid var(--gold); outline-offset:-1px; }

.fp-nav{ display:flex; flex-direction:column; gap:2px; flex:1; }
.fp-nav-btn{
  display:flex; align-items:center; gap:9px; padding:9px 10px; border-radius:4px; border:none; background:none;
  color:var(--ink-soft); font-family:var(--font-body); font-size:13.5px; cursor:pointer; text-align:left;
}
.fp-nav-btn:hover{ background:rgba(27,42,74,0.06); color:var(--ink); }
.fp-nav-btn.active{ background:var(--ink); color:var(--paper); }
.fp-nav-btn .fp-chev{ margin-left:auto; opacity:.5; }
.fp-nav-btn span{ flex:1; }

.fp-export{ padding-top:12px; border-top:1px solid var(--rule); display:flex; flex-direction:column; gap:6px; }
.fp-export-label{ font-size:10.5px; text-transform:uppercase; letter-spacing:.05em; color:var(--ink-soft); margin-bottom:2px; }
.fp-export-btn{
  display:flex; align-items:center; gap:8px; background:var(--paper); border:1px solid var(--rule); border-radius:4px;
  padding:8px 10px; font-family:var(--font-body); font-size:13px; color:var(--ink); cursor:pointer;
}
.fp-export-btn:hover{ border-color:var(--gold); background:var(--paper-2); }
.fp-export-btn:disabled{ opacity:.6; cursor:default; }
.fp-export-hint{ font-size:10.5px; color:var(--ink-soft); line-height:1.4; margin:2px 0 0; }

.fp-save{ display:flex; align-items:center; gap:6px; font-size:11px; color:var(--ink-soft); padding-top:12px; border-top:1px solid var(--rule); margin-top:12px; }

.fp-main{ flex:1; min-width:0; padding:22px 32px 60px; overflow-y:auto; }

.fp-strip{ display:grid; grid-template-columns:repeat(4,1fr); gap:1px; background:var(--rule); border:1px solid var(--rule); border-radius:6px; overflow:hidden; margin-bottom:26px; }
.fp-strip-item{ background:var(--paper); padding:14px 16px; }
.fp-strip-label{ font-size:11px; color:var(--ink-soft); text-transform:uppercase; letter-spacing:.04em; margin-bottom:5px; }
.fp-strip-value{ font-family:var(--font-mono); font-size:19px; font-weight:500; }
.fp-strip-value.good{ color:var(--good); }
.fp-strip-value.bad{ color:var(--bad); }

.fp-panel{ max-width:920px; }
.fp-section-title{ margin-bottom:14px; }
.fp-eyebrow{ font-family:var(--font-mono); font-size:11px; color:var(--gold); letter-spacing:.06em; margin-bottom:4px; }
.fp-section-title h2{ font-family:var(--font-display); font-weight:600; font-size:26px; margin:0; }
.fp-lead{ color:var(--ink-soft); max-width:640px; line-height:1.55; margin-bottom:22px; font-size:14px; }

.fp-cards{ display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-bottom:26px; }
.fp-card{ background:var(--paper-2); border:1px solid var(--rule); border-radius:6px; padding:14px; }
.fp-card-label{ font-size:11.5px; color:var(--ink-soft); margin-bottom:6px; }
.fp-card-value{ font-family:var(--font-mono); font-size:18px; font-weight:500; }
.fp-card-value.good{ color:var(--good); }
.fp-card-value.bad{ color:var(--bad); }

.fp-chart-block{ background:var(--paper-2); border:1px solid var(--rule); border-radius:6px; padding:16px 8px 8px; margin-bottom:24px; }
.fp-chart-title{ font-family:var(--font-display); font-size:15px; font-weight:600; padding-left:8px; margin-bottom:8px; }

.fp-table{ width:100%; border-collapse:collapse; margin-bottom:12px; font-size:13.5px; }
.fp-table th{ text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:.03em; color:var(--ink-soft); border-bottom:1px solid var(--rule); padding:6px 8px; }
.fp-table td{ border-bottom:1px solid var(--rule); padding:5px 8px; vertical-align:middle; }
.fp-table .num{ text-align:right; font-family:var(--font-mono); }
.fp-table th.num{ text-align:right; }
.fp-table input, .fp-table select{
  width:100%; font-family:var(--font-body); font-size:13px; padding:6px 7px; border:1px solid transparent; border-radius:3px;
  background:transparent; color:var(--ink);
}
.fp-table td .num, .fp-table input[type=number]{ font-family:var(--font-mono); text-align:right; }
.fp-table input:hover, .fp-table select:hover{ border-color:var(--rule); background:var(--paper); }
.fp-table input:focus, .fp-table select:focus{ outline:none; border-color:var(--gold); background:var(--paper); }
.fp-table input:disabled{ color:var(--rule); }
.fp-table tfoot td{ border-top:2px solid var(--ink); border-bottom:none; font-weight:600; padding-top:9px; }
.fp-table .strong{ font-weight:700; }
.fp-table .fp-subtle td{ color:var(--ink-soft); font-size:12.5px; }
.fp-table .fp-total td{ border-top:1px solid var(--ink); font-weight:600; }
.fp-table .good{ color:var(--good); }
.fp-table .bad{ color:var(--bad); }
.fp-table-exploit td:first-child{ min-width:220px; }
.fp-input-suffix{ font-size:11px; color:var(--ink-soft); margin-left:2px; }
.fp-input-wrap{ display:flex; align-items:center; justify-content:flex-end; gap:2px; }
.fp-input-wrap input{ text-align:right; min-width:0; }

.fp-icon-btn{ background:none; border:none; color:var(--ink-soft); cursor:pointer; padding:4px; border-radius:3px; }
.fp-icon-btn:hover{ color:var(--rust); background:rgba(176,80,63,0.1); }

.fp-add{
  display:inline-flex; align-items:center; gap:6px; background:none; border:1px dashed var(--rule); color:var(--ink-soft);
  font-family:var(--font-body); font-size:13px; padding:7px 12px; border-radius:4px; cursor:pointer; margin-bottom:20px;
}
.fp-add:hover{ border-color:var(--gold); color:var(--ink); }
.fp-add-inline{ margin:6px 0; padding:5px 10px; font-size:12px; }

.fp-scn-inputs{ display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:24px; }
.fp-scn-input-group{ background:var(--paper-2); border:1px solid var(--rule); border-radius:6px; padding:14px 16px; display:flex; flex-direction:column; gap:10px; }
.fp-scn-input-label{ font-family:var(--font-display); font-weight:600; font-size:14px; }
.fp-scn-input-label.good{ color:var(--good); }
.fp-scn-input-label.bad{ color:var(--bad); }
.fp-scn-input-group label{ font-size:12.5px; color:var(--ink-soft); display:flex; flex-direction:column; gap:4px; }
.fp-scn-input-group .fp-input-wrap{ justify-content:flex-start; }
.fp-scn-input-group input{
  width:90px; font-family:var(--font-mono); font-size:14px; padding:7px 9px; border:1px solid var(--rule); border-radius:5px;
  background:var(--paper); color:var(--ink); text-align:right;
}
.fp-scn-input-group input:focus{ outline:none; border-color:var(--gold); }
.fp-scn-block{ margin-bottom:20px; }
.fp-scn-title{ font-family:var(--font-display); font-weight:600; font-size:15px; margin-bottom:8px; }

.fp-callout{ border-left:3px solid var(--good); background:rgba(47,111,78,0.08); padding:12px 14px; border-radius:0 4px 4px 0; font-size:13.5px; }
.fp-callout.bad{ border-left-color:var(--bad); background:rgba(176,80,63,0.08); }

.fp-footnote{ font-size:12px; color:var(--ink-soft); line-height:1.5; margin-top:8px; }

.fp-field-block{ margin-bottom:26px; }
.fp-field-block label{ display:block; font-family:var(--font-display); font-weight:600; font-size:15px; margin-bottom:6px; }
.fp-field-hint{ font-size:12.5px; color:var(--ink-soft); margin:-2px 0 10px; }
.fp-field-block textarea{
  width:100%; font-family:var(--font-body); font-size:13.5px; line-height:1.5; padding:10px 12px; border:1px solid var(--rule);
  border-radius:5px; background:var(--paper-2); color:var(--ink); resize:vertical; box-sizing:border-box;
}
.fp-field-block textarea:focus{ outline:none; border-color:var(--gold); background:var(--paper); }
.fp-field-block > input{
  width:100%; font-family:var(--font-body); font-size:13.5px; padding:9px 12px; border:1px solid var(--rule);
  border-radius:5px; background:var(--paper-2); color:var(--ink); box-sizing:border-box;
}
.fp-field-block > input:focus{ outline:none; border-color:var(--gold); background:var(--paper); }

.fp-wk-block{ display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:20px; }
.fp-wk-item label{ display:block; font-family:var(--font-display); font-weight:600; font-size:14px; margin-bottom:4px; }
.fp-wk-item input{
  width:100%; font-family:var(--font-mono); font-size:14px; padding:8px 10px; border:1px solid var(--rule);
  border-radius:5px; background:var(--paper-2); color:var(--ink); box-sizing:border-box;
}
.fp-wk-item input:focus{ outline:none; border-color:var(--gold); background:var(--paper); }

.fp-assump-list{ display:flex; flex-direction:column; gap:8px; margin-bottom:10px; }
.fp-assump-row{ display:flex; align-items:flex-start; gap:8px; }
.fp-assump-num{
  font-family:var(--font-mono); font-size:12px; color:var(--gold); background:var(--paper-2); border:1px solid var(--rule);
  border-radius:50%; width:22px; height:22px; flex-shrink:0; display:flex; align-items:center; justify-content:center; margin-top:6px;
}
.fp-assump-row textarea{ flex:1; }

.fp-subhead{ font-family:var(--font-display); font-weight:600; font-size:16px; margin:22px 0 10px; }
.fp-table-begaap .fp-code{ font-family:var(--font-mono); font-size:11.5px; color:var(--gold); }
.fp-table-begaap td:nth-child(2){ min-width:220px; }
.fp-row-toggle{ cursor:pointer; user-select:none; }
.fp-row-toggle:hover{ background:rgba(200,155,60,0.08); }
.fp-chev-inline{ display:inline-block; vertical-align:-2px; margin-right:4px; opacity:.6; transition:transform .15s ease; }
.fp-chev-inline.fp-chev-open{ transform:rotate(90deg); }

.fp-zetel-grid{ display:grid; grid-template-columns:2fr 1fr 1.4fr 1fr; gap:8px; }
.fp-zetel-grid input{
  font-family:var(--font-body); font-size:13.5px; padding:9px 10px; border:1px solid var(--rule); border-radius:5px;
  background:var(--paper-2); color:var(--ink); box-sizing:border-box;
}
.fp-zetel-grid input:focus{ outline:none; border-color:var(--gold); background:var(--paper); }

.fp-nace{ margin-top:8px; }
.fp-nace-toggle{
  background:none; border:none; color:var(--ink-soft); font-family:var(--font-body); font-size:12.5px; text-decoration:underline;
  text-underline-offset:2px; cursor:pointer; padding:2px 0;
}
.fp-nace-toggle:hover{ color:var(--gold); }
.fp-nace-body{ margin-top:8px; background:var(--paper-2); border:1px solid var(--rule); border-radius:6px; padding:12px 14px; }
.fp-nace-table{ width:100%; border-collapse:collapse; font-size:12.5px; margin-top:6px; }
.fp-nace-table td{ padding:3px 8px 3px 0; vertical-align:top; border:none; }
.fp-nace-table .fp-code{ font-family:var(--font-mono); color:var(--gold); width:24px; }

.fp-chat{ margin-top:22px; border:1px solid var(--rule); border-radius:6px; overflow:hidden; }
.fp-chat-toggle{
  width:100%; display:flex; align-items:center; gap:8px; background:var(--paper-2); border:none; padding:11px 14px;
  font-family:var(--font-body); font-size:13.5px; font-weight:500; color:var(--ink); cursor:pointer; text-align:left;
}
.fp-chat-toggle:hover{ background:var(--rule); }
.fp-chat-toggle span{ flex:1; }
.fp-chat-toggle .fp-chev{ transition:transform .15s ease; opacity:.6; }
.fp-chat-toggle .fp-chev-open{ transform:rotate(90deg); }
.fp-chat-body{ background:var(--paper); border-top:1px solid var(--rule); }
.fp-chat-log{ max-height:280px; overflow-y:auto; padding:14px; display:flex; flex-direction:column; gap:10px; }
.fp-chat-empty{ font-size:12.5px; color:var(--ink-soft); font-style:italic; margin:0; }
.fp-chat-msg{ font-size:13.5px; line-height:1.5; padding:9px 12px; border-radius:8px; max-width:88%; white-space:pre-wrap; }
.fp-chat-msg.user{ align-self:flex-end; background:var(--ink); color:var(--paper); border-bottom-right-radius:2px; }
.fp-chat-msg.assistant{ align-self:flex-start; background:var(--paper-2); border:1px solid var(--rule); border-bottom-left-radius:2px; }
.fp-chat-msg.fp-chat-loading{ display:flex; align-items:center; gap:6px; color:var(--ink-soft); font-style:italic; }
.fp-chat-input-row{ display:flex; gap:8px; padding:10px 14px 14px; border-top:1px solid var(--rule); }
.fp-chat-input-row input{
  flex:1; font-family:var(--font-body); font-size:13.5px; padding:9px 11px; border:1px solid var(--rule); border-radius:5px;
  background:var(--paper-2); color:var(--ink);
}
.fp-chat-input-row input:focus{ outline:none; border-color:var(--gold); background:var(--paper); }
.fp-chat-send{
  display:flex; align-items:center; justify-content:center; width:36px; height:36px; flex-shrink:0; border:none; border-radius:5px;
  background:var(--ink); color:var(--paper); cursor:pointer;
}
.fp-chat-send:disabled{ opacity:.4; cursor:default; }
.fp-chat-send:not(:disabled):hover{ background:var(--gold); }

/* --- Home link in sidebar --- */
.fp-home-link{
  background:none; border:none; color:var(--ink-soft); font-family:var(--font-body); font-size:12px; text-align:left;
  cursor:pointer; padding:0 0 16px; text-decoration:underline; text-underline-offset:2px;
}
.fp-home-link:hover{ color:var(--gold); }

/* --- Buttons --- */
.fp-home-list-plain{ list-style:disc; padding-left:20px; margin:0 0 12px; }
.fp-home-list-plain li{ margin-bottom:10px; line-height:1.55; color:var(--ink-soft); font-size:14.5px; }
.fp-home-list-plain strong{ color:var(--ink); }
.fp-btn-primary{
  display:inline-flex; align-items:center; gap:8px; background:var(--ink); color:var(--paper); border:none; border-radius:6px;
  padding:13px 20px; font-family:var(--font-body); font-size:14.5px; font-weight:600; cursor:pointer;
}
.fp-btn-primary:hover{ background:var(--gold); }
.fp-btn-primary:disabled{ opacity:.45; cursor:default; }
.fp-btn-secondary{
  display:inline-flex; align-items:center; gap:8px; background:transparent; color:var(--ink); border:1.5px solid var(--ink);
  border-radius:6px; padding:12px 20px; font-family:var(--font-body); font-size:14.5px; font-weight:600; cursor:pointer;
}
.fp-btn-secondary:hover{ background:var(--paper-2); border-color:var(--gold); }

/* --- Homepage --- */
.fp-home-root{ display:block; overflow-y:auto; }
.fp-home{ width:100%; background:var(--paper); }
.fp-home-hero{ background:var(--paper-2); border-bottom:1px solid var(--rule); padding:64px 24px 56px; }
.fp-home-hero-inner{ max-width:720px; margin:0 auto; text-align:center; }
.fp-home-eyebrow{
  display:inline-flex; align-items:center; gap:7px; font-family:var(--font-mono); font-size:12px; color:var(--gold);
  letter-spacing:.06em; text-transform:uppercase; margin-bottom:14px;
}
.fp-home-hero h1{ font-family:var(--font-display); font-weight:600; font-size:36px; line-height:1.15; margin:0 0 14px; }
.fp-home-hero p{ color:var(--ink-soft); font-size:16px; line-height:1.6; max-width:560px; margin:0 auto 28px; }
.fp-home-cta{ display:flex; align-items:center; justify-content:center; gap:14px; flex-wrap:wrap; }

.fp-home-section{ padding:56px 24px; border-bottom:1px solid var(--rule); }
.fp-home-section.alt{ background:var(--paper-2); }
.fp-home-section-inner{ max-width:680px; margin:0 auto; }
.fp-home-section h2{ font-family:var(--font-display); font-weight:600; font-size:25px; margin:0 0 16px; }
.fp-home-section p{ color:var(--ink-soft); font-size:15px; line-height:1.65; margin:0 0 14px; }
.fp-home-section p strong{ color:var(--ink); }
.fp-home-note{
  border-left:3px solid var(--gold); background:rgba(200,155,60,0.08); padding:12px 16px; border-radius:0 4px 4px 0;
  font-size:14px !important; color:var(--ink) !important;
}

.fp-home-list{ list-style:none; margin:0 0 12px; padding:0; display:flex; flex-direction:column; gap:10px; }
.fp-home-list li{ display:flex; align-items:flex-start; gap:12px; color:var(--ink-soft); font-size:14.5px; line-height:1.5; }
.fp-home-num{
  flex-shrink:0; width:24px; height:24px; border-radius:50%; background:var(--ink); color:var(--paper); font-family:var(--font-mono);
  font-size:12px; display:flex; align-items:center; justify-content:center; margin-top:1px;
}

.fp-home-steps{ display:flex; flex-direction:column; gap:18px; }
.fp-home-step{ display:flex; gap:16px; align-items:flex-start; }
.fp-home-step-num{
  flex-shrink:0; width:30px; height:30px; border-radius:50%; border:1.5px solid var(--gold); color:var(--gold);
  font-family:var(--font-mono); font-size:13px; display:flex; align-items:center; justify-content:center; font-weight:600;
}
.fp-home-step-title{ font-family:var(--font-display); font-weight:600; font-size:15.5px; margin-bottom:2px; }
.fp-home-step-tekst{ color:var(--ink-soft); font-size:13.5px; line-height:1.55; }
.fp-home-step-link{
  display:inline-flex; align-items:center; gap:4px; margin-top:6px; font-family:var(--font-body); font-size:12.5px;
  font-weight:600; color:var(--gold); text-decoration:none;
}
.fp-home-step-link:hover{ text-decoration:underline; color:var(--ink); }
.fp-home-step-link-btn{ background:none; border:none; padding:0; cursor:pointer; font-family:var(--font-body); }

.fp-back-link{
  display:inline-block; background:none; border:none; color:var(--ink-soft); font-family:var(--font-body); font-size:13px;
  cursor:pointer; padding:0; margin-bottom:18px; text-decoration:underline; text-underline-offset:2px;
}
.fp-back-link:hover{ color:var(--gold); }
.fp-home-hero-sub{ padding-top:40px; }
.fp-home-hero-sub .fp-home-hero-inner{ text-align:left; max-width:680px; margin:0; }
.fp-home-hero-sub h1{ font-size:30px; }
.fp-home-hero-sub p{ margin-left:0; }

.fp-mono{ font-family:var(--font-mono); }
.fp-btw-cards{ display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-top:8px; }
.fp-btw-card{ background:var(--paper); border:1px solid var(--rule); border-radius:8px; padding:18px; }
.fp-btw-card-title{ font-family:var(--font-display); font-weight:600; font-size:15.5px; margin-bottom:8px; color:var(--ink); }
.fp-btw-card p{ font-size:13.5px !important; margin:0 0 8px !important; }
.fp-btw-card-note{ font-size:12px !important; color:var(--gold) !important; font-style:italic; }

.fp-home-final{ border-bottom:none; text-align:center; }
.fp-home-final .fp-home-section-inner{ text-align:center; }
.fp-home-final p{ margin-left:auto; margin-right:auto; }
.fp-home-disclaimer{ font-size:12px !important; color:var(--ink-soft); margin-top:24px !important; }

/* --- Wettelijke vermeldingen & privacy --- */
.fp-legal{ border-top:1px solid var(--rule); padding:18px 16px 26px; }
.fp-legal-inner{ max-width:920px; margin:0 auto; display:flex; flex-wrap:wrap; gap:6px 18px; font-size:11.5px; color:var(--ink-soft); line-height:1.5; }
.fp-legal a{ color:var(--ink-soft); }
.fp-legal-link{ background:none; border:none; padding:0; font:inherit; font-size:11.5px; color:var(--ink-soft); text-decoration:underline; cursor:pointer; }
.fp-modal-wide{ max-width:620px; max-height:85vh; overflow-y:auto; }
.fp-privacy p{ font-size:13.5px; line-height:1.55; margin:0 0 10px; color:var(--ink); }

/* --- Contact modal --- */
.fp-modal-overlay{
  position:fixed; inset:0; background:rgba(27,42,74,0.45); display:flex; align-items:center; justify-content:center;
  padding:20px; z-index:50;
}
.fp-modal{
  background:var(--paper); border-radius:10px; max-width:460px; width:100%; padding:28px 28px 24px; position:relative;
  max-height:90vh; overflow-y:auto; box-shadow:0 20px 60px rgba(27,42,74,0.3);
}
.fp-modal-close{
  position:absolute; top:16px; right:16px; background:none; border:none; color:var(--ink-soft); cursor:pointer; padding:4px;
}
.fp-modal-close:hover{ color:var(--ink); }
.fp-modal-title{ font-family:var(--font-display); font-weight:600; font-size:22px; margin:0 0 10px; }
.fp-modal-lead{ color:var(--ink-soft); font-size:13.5px; line-height:1.55; margin:0 0 18px; }
.fp-modal-field{ margin-bottom:12px; }
.fp-modal-field label{ display:block; font-size:11.5px; color:var(--ink-soft); text-transform:uppercase; letter-spacing:.03em; margin-bottom:4px; }
.fp-modal-field input, .fp-modal-field textarea{
  width:100%; font-family:var(--font-body); font-size:13.5px; padding:9px 11px; border:1px solid var(--rule); border-radius:5px;
  background:var(--paper-2); color:var(--ink); box-sizing:border-box; resize:vertical;
}
.fp-modal-field input:focus, .fp-modal-field textarea:focus{ outline:none; border-color:var(--gold); background:var(--paper); }
.fp-modal-send{ width:100%; justify-content:center; margin-top:8px; }
.fp-modal-hint{ font-size:11.5px; color:var(--ink-soft); margin-top:12px; text-align:center; }

.fp-itaa-badge{
  display:inline-block; font-family:var(--font-body); font-size:9px; color:var(--ink-soft);
  opacity:.6; margin:0 0 12px; letter-spacing:.01em;
}
.fp-itaa-badge svg{ display:none; }
.fp-itaa-badge-center{ width:fit-content; margin:10px auto 0; text-align:center; }
.fp-modal-sent{ color:var(--good); font-size:14px; line-height:1.55; }

/* --- Start-tab --- */
.fp-upload-row{ display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
.fp-file-chip{ display:inline-flex; align-items:center; gap:8px; background:var(--paper-2); border:1px solid var(--rule); border-radius:999px; padding:5px 8px 5px 12px; font-size:13px; }
.fp-start-actions{ display:flex; gap:12px; flex-wrap:wrap; margin:18px 0 8px; }
.fp-alert{ display:flex; gap:10px; align-items:flex-start; border-radius:6px; padding:11px 14px; font-size:13.5px; line-height:1.5; margin:12px 0; }
.fp-alert ul{ margin:0; padding-left:18px; }
.fp-alert svg{ flex-shrink:0; margin-top:2px; }
.fp-alert-bad{ background:#F6E4DF; color:#7A2E22; }
.fp-alert-good{ background:#E1EFE7; color:#1F5238; }
.fp-alert-warn{ background:#F7EDD2; color:#6B4E10; }
.fp-proposal{ margin-top:30px; border-top:2px solid var(--ink); padding-top:20px; }
.fp-prop-h{ font-family:var(--font-display); font-size:20px; margin:0 0 6px; }
.fp-prop-summary{ display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:12px; margin:14px 0; }
.fp-prop-summary div{ background:var(--paper-2); border-radius:6px; padding:10px 14px; }
.fp-prop-summary span{ display:block; font-size:11.5px; color:var(--ink-soft); margin-bottom:3px; }
.fp-prop-summary b{ font-family:var(--font-mono); font-size:14px; font-weight:600; }
.fp-prop-sec{ border:1px solid var(--rule); border-radius:6px; padding:12px 14px; margin:12px 0; overflow-x:auto; }
.fp-prop-off{ opacity:.5; }
.fp-prop-head{ display:flex; align-items:center; gap:10px; cursor:pointer; margin-bottom:8px; }
.fp-prop-title{ font-family:var(--font-display); font-weight:600; font-size:15px; }
.fp-prop-count{ font-size:12px; color:var(--ink-soft); }
.fp-prop-dl{ display:grid; grid-template-columns:150px 1fr; gap:6px 14px; margin:0; font-size:13.5px; }
.fp-prop-dl dt{ color:var(--ink-soft); } .fp-prop-dl dd{ margin:0; }
.fp-prop-vragen{ border-color:var(--gold, #b8893b); background:rgba(184,137,59,.06); }
.fp-vraag{ margin:10px 0 12px; }
.fp-vraag label{ display:block; font-weight:600; font-size:14px; }
.fp-vraag input{ width:100%; box-sizing:border-box; }
.fp-prop-list{ margin:0; padding-left:18px; font-size:13.5px; line-height:1.55; }
.fp-prop-line{ margin:0; font-size:13.5px; }
.fp-bron{ font-size:11px; padding:2px 8px; border-radius:999px; white-space:nowrap; }
.fp-bron-file{ background:#E1EFE7; color:#1F5238; }
.fp-bron-ass{ background:#F7EDD2; color:#6B4E10; }
.fp-table-scroll{ overflow-x:auto; margin-bottom:8px; }
.fp-table-cash td, .fp-table-cash th{ white-space:nowrap; }
.fp-side-num{ display:flex; max-width:110px; }
.fp-side-check{ display:flex !important; gap:8px; align-items:flex-start; font-size:12.5px; line-height:1.35; cursor:pointer; margin-top:6px; }
.fp-side-check input{ width:auto !important; margin-top:2px; }
.fp-bron-edit{ background:#DDE5F3; color:#1B2A4A; }
.fp-prop-dl input, .fp-prop-dl select, .fp-prop-dl textarea, .fp-prop-ass textarea{ width:100%; font:inherit; font-size:13.5px; padding:6px 8px; border:1px solid var(--rule); border-radius:4px; background:var(--paper); box-sizing:border-box; }
.fp-prop-dl textarea, .fp-prop-ass textarea{ resize:vertical; line-height:1.45; }
.fp-prop-ass-row{ display:flex; gap:8px; align-items:flex-start; margin-bottom:8px; }
.fp-inline-num{ width:64px; font:inherit; font-family:var(--font-mono); padding:4px 6px; border:1px solid var(--rule); border-radius:4px; background:var(--paper); text-align:right; }
.fp-proposal .fp-table input, .fp-proposal .fp-table select{ border-color:var(--rule); background:var(--paper); min-width:64px; }
.fp-proposal .fp-table input:disabled{ opacity:.4; }
`;
