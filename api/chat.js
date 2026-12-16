// Vercel Serverless Function: veilige doorgeefluik naar de Anthropic API.
// De API-sleutel staat ENKEL hier op de server (omgevingsvariabele ANTHROPIC_API_KEY),
// nooit in de website-code. Zet in Vercel > Settings > Environment Variables:
//   ANTHROPIC_API_KEY = sk-ant-...            (verplicht)
//   ANTHROPIC_MODEL   = claude-sonnet-4-6     (optioneel)
//   ALLOWED_ORIGIN    = https://jouwdomein.be (optioneel, beperkt wie de functie mag oproepen)
// en in je build-instellingen: VITE_CHAT_PROXY_URL = /api/chat

export default async function handler(req, res) {
  const allowed = process.env.ALLOWED_ORIGIN;
  if (allowed && req.headers.origin && req.headers.origin !== allowed) {
    return res.status(403).json({ error: "Niet toegestaan" });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Enkel POST" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: "ANTHROPIC_API_KEY ontbreekt" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const messages = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
  if (!messages.length) return res.status(400).json({ error: "Geen berichten" });
  const totaleLengte = JSON.stringify(messages).length;
  if (totaleLengte > 60000) return res.status(413).json({ error: "Bericht te lang" });

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6",
      max_tokens: Math.min(Number(body.max_tokens) || 1000, 4000),
      messages,
    }),
  });
  const data = await upstream.json();
  return res.status(upstream.status).json(data);
}
