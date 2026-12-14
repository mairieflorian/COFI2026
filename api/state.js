// api/state.js — Fonction Serverless Vercel connectée à Upstash Redis (KV_REST_API_URL / KV_REST_API_TOKEN)
const crypto = require("crypto");

const ADMIN_PASSWORD_HASH = "2febc439212dd689b43e2987add2286bcd533e94d7d3dba3aa5433584f5cc550";
const REDIS_KEY = "cloture_eple_state_v1";

function sha256(str) {
  return crypto.createHash("sha256").update(String(str || ""), "utf8").digest("hex");
}

function getRedisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return { url, token };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  const { url, token } = getRedisConfig();

  if (!url || !token) {
    return res.status(503).json({
      error: "Base Upstash Redis non configurée sur Vercel (variables KV_REST_API_URL / KV_REST_API_TOKEN manquantes)."
    });
  }

  // LECTURE PUBLIQUE (Établissements & Agence)
  if (req.method === "GET") {
    try {
      const response = await fetch(`${url}/get/${REDIS_KEY}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      if (!data.result) {
        return res.status(200).json({ state: null });
      }
      const parsedState = typeof data.result === "string" ? JSON.parse(data.result) : data.result;
      return res.status(200).json({ state: parsedState });
    } catch (err) {
      console.error("Erreur lecture Redis:", err);
      return res.status(500).json({ error: "Erreur lors de la lecture des données en ligne." });
    }
  }

  // ÉCRITURE PROTÉGÉE (Agence comptable uniquement)
  if (req.method === "POST") {
    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const { password, state, verifyOnly } = body;

      if (!password || sha256(password) !== ADMIN_PASSWORD_HASH) {
        return res.status(401).json({ error: "Mot de passe Agence Comptable incorrect." });
      }

      // Simple vérification du mot de passe à la connexion
      if (verifyOnly) {
        return res.status(200).json({ ok: true });
      }

      if (!state || !Array.isArray(state.establishments) || !Array.isArray(state.operations)) {
        return res.status(400).json({ error: "Format de données invalide." });
      }

      state.publishedAt = new Date().toISOString();

      const response = await fetch(`${url}/set/${REDIS_KEY}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(JSON.stringify(state))
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      return res.status(200).json({ ok: true, publishedAt: state.publishedAt });
    } catch (err) {
      console.error("Erreur écriture Redis:", err);
      return res.status(500).json({ error: "Erreur lors de l'enregistrement en ligne." });
    }
  }

  return res.status(405).json({ error: "Méthode non autorisée." });
};
