// Vercel Serverless Function: veilig doorgeefluik naar de Anthropic API.
// De API-sleutel staat ENKEL hier op de server (omgevingsvariabele ANTHROPIC_API_KEY),
// nooit in de website-code. Zet in Vercel > Settings > Environment Variables:
//   ANTHROPIC_API_KEY = sk-ant-...            (verplicht)
//   ANTHROPIC_MODEL   = claude-sonnet-5-5     (optioneel)
//   ALLOWED_ORIGIN    = https://www.jouwdomein.be,https://jouwdomein.be
//                       (optioneel, kommagescheiden: beperkt welke websites de functie mogen oproepen)

export default async function handler(req, res) {
  const allowed = (process.env.ALLOWED_ORIGIN || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  if (allowed.length && req.headers.origin && !allowed.includes(req.headers.origin)) {
    return res.status(403).json({ error: "Niet toegestaan" });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Enkel POST" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: "ANTHROPIC_API_KEY ontbreekt" });

  let body;
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  } catch {
    return res.status(400).json({ error: "Ongeldige aanvraag" });
  }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
  if (!messages.length) return res.status(400).json({ error: "Geen berichten" });
  if (JSON.stringify(messages).length > 60000) return res.status(413).json({ error: "Bericht te lang" });

  try {
    const upstream = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: Math.min(Number(body.max_tokens) || 1000, 8000),
        messages,
      }),
    });
    const data = await upstream.json();
    return res.status(upstream.status).json(data);
  } catch (e) {
    return res.status(502).json({ error: "AI-dienst niet bereikbaar" });
  }
}
