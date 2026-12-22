// Back-office des comptes : réservé aux membres de la table public.admins.
// Actions : lister, creer {email, password, pseudo}, mdp {user_id, password}, supprimer {user_id}.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Qui appelle ?
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error: ue } = await admin.auth.getUser(jwt);
  if (ue || !u?.user) return json({ erreur: "Non connecté" }, 401);
  const { data: est } = await admin.from("admins").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!est) return json({ erreur: "Réservé à l'administrateur" }, 403);

  let b: Record<string, string>;
  try { b = await req.json(); } catch { return json({ erreur: "Requête invalide" }, 400); }
  const mdpOk = (p?: string) => typeof p === "string" && p.length >= 8 && p.length <= 72;

  try {
    if (b.action === "lister") {
      const { data, error } = await admin.auth.admin.listUsers({ perPage: 200 });
      if (error) throw error;
      const { data: prof } = await admin.from("profils").select("id,pseudo");
      const { data: adm } = await admin.from("admins").select("user_id");
      const ps = Object.fromEntries((prof || []).map((p) => [p.id, p.pseudo]));
      const ad = new Set((adm || []).map((a) => a.user_id));
      return json({
        comptes: data.users
          .map((x) => ({ id: x.id, email: x.email, pseudo: ps[x.id] || null, admin: ad.has(x.id), cree_le: x.created_at, vu_le: x.last_sign_in_at }))
          .sort((a, c) => a.cree_le.localeCompare(c.cree_le)),
      });
    }

    if (b.action === "creer") {
      const email = String(b.email || "").trim().toLowerCase();
      const pseudo = String(b.pseudo || "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ erreur: "Adresse e-mail invalide" }, 400);
      if (!mdpOk(b.password)) return json({ erreur: "Mot de passe : 8 caractères minimum" }, 400);
      if (pseudo.length < 2 || pseudo.length > 24) return json({ erreur: "Pseudo : 2 à 24 caractères" }, 400);
      const { data, error } = await admin.auth.admin.createUser({ email, password: b.password, email_confirm: true });
      if (error) return json({ erreur: /already|exists/i.test(error.message) ? "Ce compte existe déjà" : error.message }, 400);
      const { error: pe } = await admin.from("profils").insert({ id: data.user.id, pseudo });
      if (pe) return json({ erreur: "Compte créé, mais pseudo refusé : " + pe.message }, 400);
      return json({ ok: true, id: data.user.id });
    }

    if (b.action === "mdp") {
      if (!mdpOk(b.password)) return json({ erreur: "Mot de passe : 8 caractères minimum" }, 400);
      const { error } = await admin.auth.admin.updateUserById(String(b.user_id), { password: b.password });
      if (error) throw error;
      return json({ ok: true });
    }

    if (b.action === "supprimer") {
      if (b.user_id === u.user.id) return json({ erreur: "Tu ne peux pas supprimer ton propre compte" }, 400);
      const id = String(b.user_id);
      // Photos d'abord (le stockage ne se vide pas tout seul), puis le compte : prises et profil suivent en cascade.
      const { data: f } = await admin.storage.from("photos").list(id, { limit: 1000 });
      if (f?.length) await admin.storage.from("photos").remove(f.map((x) => `${id}/${x.name}`));
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ erreur: "Action inconnue" }, 400);
  } catch (e) {
    return json({ erreur: (e as Error).message || "Erreur serveur" }, 500);
  }
});
