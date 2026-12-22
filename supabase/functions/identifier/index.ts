// Identification de l'espèce sur une photo de prise, avec l'API Claude (vision).
// Entrée : POST { image: "data:image/jpeg;base64,..." }, par un membre connecté.
// Sortie : { candidats: [{ num, confiance }] } (au plus 3, du plus probable au moins probable),
//          ou { candidats: [], raison } quand l'identification est indisponible : l'appli passe alors au choix manuel.
//
// Budget : chaque appel est noté dans public.identifications avec son coût. Au-delà de BUDGET_MOIS_USD
// dans le mois, ou de MAX_PAR_JOUR appels par membre et par jour, la fonction refuse sans appeler l'API.
// Secret requis (Supabase > Edge Functions > Secrets) : ANTHROPIC_API_KEY.
import Anthropic from "npm:@anthropic-ai/sdk@1.24.0";
import { betaZodOutputFormat } from "npm:@anthropic-ai/sdk@1.24.0/helpers/beta/zod";
import { z } from "npm:zod@4.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { ESPECES } from "./especes.ts";

const MODELE = "claude-opus-5-6";
const BUDGET_MOIS_USD = 4.9;   // marge sous les 5 $ du plafond fixé chez Anthropic
const MAX_PAR_JOUR = 25;       // par membre
// Tarif par token, volontairement arrondi au-dessus (un repli sur Claude Opus 5 coûte 5 $ / 25 $ par million)
const PRIX_ENTREE = 5 / 1e6, PRIX_SORTIE = 25 / 1e6;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const indispo = (raison: string) => json({ candidats: [], raison });

const NUMS = new Set<number>(ESPECES.map((e) => e.num));
const LISTE = ESPECES.map((e) =>
  `${e.num}. ${e.nom} (${e.latin}, pt : ${e.nom_pt}) : ${e.signes}. Confusion possible : ${e.confusion}.${e.protege ? " [protégée]" : ""}`
).join("\n");

const SYSTEME = `Tu identifies l'espèce d'un poisson, céphalopode ou crustacé sur une photo prise par un chasseur sous-marin, sur la côte atlantique autour de Lisbonne (Portugal).

Réponds uniquement avec des espèces de cette liste, désignées par leur numéro :
${LISTE}

Règles :
- Donne au plus 3 candidats, du plus probable au moins probable, avec une confiance entre 0 et 1 (la somme ne dépasse pas 1).
- Appuie-toi sur les signes distinctifs de la liste (bandes, taches, forme, couleur) et pense aux confusions possibles.
- Si plusieurs animaux sont visibles, identifie le plus grand ou le plus net.
- Si la photo ne montre aucun animal de la liste, ou si elle est trop floue pour juger, rends une liste vide.`;

const Reponse = z.object({
  candidats: z.array(z.object({ num: z.number().int(), confiance: z.number() })),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Membre connecté uniquement (la clé publique du site ne suffit pas)
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json({ erreur: "Non connecté" }, 401);

  let image = "";
  try { image = String((await req.json()).image || ""); } catch { return json({ erreur: "Requête invalide" }, 400); }
  const m = image.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[1].length > 3_000_000) return json({ erreur: "Photo JPEG attendue (moins de 2 Mo)" }, 400);

  if (!Deno.env.get("ANTHROPIC_API_KEY")) return indispo("non_configure");

  // Plafonds : mois (tout le groupe) puis jour (ce membre)
  const { data: totalMois, error: te } = await db.rpc("identifications_total_mois");
  if (te) return indispo("erreur");
  if (Number(totalMois) >= BUDGET_MOIS_USD) return indispo("budget_mois");
  const depuis = new Date(); depuis.setUTCHours(0, 0, 0, 0);
  const { count } = await db.from("identifications").select("id", { count: "exact", head: true })
    .eq("user_id", u.user.id).gte("cree_le", depuis.toISOString());
  if ((count ?? 0) >= MAX_PAR_JOUR) return indispo("limite_jour");

  const client = new Anthropic();
  let rep;
  try {
    rep = await client.beta.messages.parse({
      model: MODELE,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // si un filtre de sécurité refuse, l'API réessaie sur un modèle de repli
      output_config: { effort: "low", format: betaZodOutputFormat(Reponse) },
      system: SYSTEME,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: m[1] } },
          { type: "text", text: "Quelle espèce de la liste est sur cette photo ?" },
        ],
      }],
    });
  } catch (e) {
    console.error("API Claude :", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    return indispo("erreur");
  }

  const ti = rep.usage?.input_tokens ?? 0, ts = rep.usage?.output_tokens ?? 0;
  const ok = rep.stop_reason === "end_turn" && !!rep.parsed_output;
  await db.from("identifications").insert({
    user_id: u.user.id, modele: rep.model, tokens_entree: ti, tokens_sortie: ts,
    cout_usd: ti * PRIX_ENTREE + ts * PRIX_SORTIE, ok,
  });
  // refusal, schema_enforcement_failed, max_tokens… : on laisse choisir à la main
  if (!ok) { console.warn("Arrêt :", rep.stop_reason); return indispo("sans_reponse"); }

  const candidats = rep.parsed_output!.candidats
    .filter((c) => NUMS.has(c.num))
    .map((c) => ({ num: c.num, confiance: Math.min(1, Math.max(0, c.confiance)) }))
    .slice(0, 3);
  return json({ candidats });
});
