// Stockage des prises.
// Sans config Supabase : IndexedDB sur le téléphone. Avec config : base partagée entre amis.
const CFG = window.POKEDEX_CONFIG || {};
const DB = 'pokedex', ST = 'prises';
const open = () => new Promise((ok, ko) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const tx = async (mode, fn) => { const db = await open(); return new Promise((ok, ko) => { const t = db.transaction(ST, mode), s = t.objectStore(ST), r = fn(s); t.oncomplete = () => ok(r?.result); t.onerror = () => ko(t.error); }); };
const sortC = r => (r || []).sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));

// Chaque prise a une liste de photos (c.photos). Les fonctions addPhoto/removePhoto modifient la prise reçue.
const local = {
  shared: false,
  ready: async () => true,
  // Anciennes prises à une seule photo (c.photo) : converties en liste
  all: () => tx('readonly', s => s.getAll()).then(r => sortC(r).map(c => { if (!c.photos) { c.photos = c.photo ? [c.photo] : []; delete c.photo; } return c; })),
  add: c => tx('readwrite', s => s.put(c)),
  remove: id => tx('readwrite', s => s.delete(id)),
  async addPhoto(c, data) { c.photos = [...c.photos, data]; await tx('readwrite', s => s.put(c)); },
  async removePhoto(c, k) { c.photos = c.photos.filter((_, i) => i !== k); await tx('readwrite', s => s.put(c)); },
  // Couverture : la photo k passe en tête de sa prise, et cette prise devient la seule « couverture » de l'espèce
  async setCover(c, k, same) {
    c.photos.unshift(...c.photos.splice(k, 1));
    for (const x of same) if (x !== c && x.couverture) { x.couverture = false; await tx('readwrite', s => s.put(x)); }
    c.couverture = true; await tx('readwrite', s => s.put(c));
  },
  async setLegende(c, txt) { c.legende = txt || null; await tx('readwrite', s => s.put(c)); },
  leaderboard: async () => []
};

let sb = null, me = null, everyone = [], pseudos = null;
const toB = d => fetch(d).then(r => r.blob());
const remote = {
  shared: true,
  async ready() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
    sb = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
    const { data } = await sb.auth.getSession();
    me = data.session?.user || null;
    sb.auth.onAuthStateChange((_e, s) => { const was = me?.id; me = s?.user || null; if (was !== me?.id) location.reload(); });
    return !!me;
  },
  user: () => me,
  // Comptes créés par l'administrateur uniquement (inscriptions publiques coupées) : aucun e-mail envoyé.
  async login(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(/invalid login/i.test(error.message) ? 'E-mail ou mot de passe incorrect.' : error.message);
  },
  async logout() { await sb.auth.signOut(); },
  async setPassword(password) { const { error } = await sb.auth.updateUser({ password }); if (error) throw error; },
  async isAdmin() { const { data } = await sb.from('admins').select('user_id').eq('user_id', me.id).maybeSingle(); return !!data; },
  // Back-office : fonction Edge « comptes » (lister, creer, mdp, supprimer), vérifie elle-même le rôle admin.
  async admin(action, body = {}) {
    const { data, error } = await sb.functions.invoke('comptes', { body: { action, ...body } });
    if (error) { let m = error.message; try { m = (await error.context.json()).erreur || m; } catch {} throw new Error(m); }
    return data;
  },
  async profile() { const { data } = await sb.from('profils').select('pseudo').eq('id', me.id).maybeSingle(); return data; },
  async setPseudo(p) { const { error } = await sb.from('profils').upsert({ id: me.id, pseudo: p }); if (error) throw error; },
  // c.photo_paths : chemins dans le bucket ; c.photos : URLs signées (ou data: juste après l'ajout), même ordre.
  async all() {
    const { data, error } = await sb.from('prises').select('*').order('date').order('id');
    if (error) throw error;
    const paths = data.flatMap(c => c.photos || []);
    const urls = {};
    if (paths.length) { const { data: s } = await sb.storage.from('photos').createSignedUrls(paths, 3600 * 12); (s || []).forEach(x => urls[x.path] = x.signedUrl); }
    everyone = data.map(c => ({ ...c, photo_paths: c.photos || [], photos: (c.photos || []).map(p => urls[p] || ''), taille: c.taille == null ? null : +c.taille, poids: c.poids == null ? null : +c.poids }));
    return everyone.filter(c => c.user_id === me.id);
  },
  everyone: () => everyone,
  async upload(data) {
    const path = `${me.id}/${crypto.randomUUID()}.jpg`;
    const { error } = await sb.storage.from('photos').upload(path, await toB(data), { contentType: 'image/jpeg' });
    if (error) throw error;
    return path;
  },
  async add(c) {
    const paths = [];
    try { for (const p of c.photos) paths.push(await remote.upload(p)); }
    catch (e) { if (paths.length) await sb.storage.from('photos').remove(paths); throw e; }
    const row = { id: c.id, num: c.num, date: c.date, zone: c.zone, taille: c.taille ?? null, poids: c.poids ?? null, lat: c.lat, lon: c.lon, photos: paths, legende: c.legende || null };
    const { error } = await sb.from('prises').insert(row);
    if (error) { if (paths.length) await sb.storage.from('photos').remove(paths); throw error; }
    Object.assign(c, { user_id: me.id, photo_paths: paths, cree_le: new Date().toISOString() });
    everyone.push(c);
  },
  async addPhoto(c, data) {
    const path = await remote.upload(data), next = [...c.photo_paths, path];
    const { error } = await sb.from('prises').update({ photos: next }).eq('id', c.id);
    if (error) { await sb.storage.from('photos').remove([path]); throw error; }
    c.photo_paths = next; c.photos = [...c.photos, data];
  },
  async removePhoto(c, k) {
    const path = c.photo_paths[k], next = c.photo_paths.filter((_, i) => i !== k);
    const { error } = await sb.from('prises').update({ photos: next }).eq('id', c.id);
    if (error) throw error;
    c.photo_paths = next; c.photos = c.photos.filter((_, i) => i !== k);
    if (path) await sb.storage.from('photos').remove([path]);
  },
  async setCover(c, k, same) {
    const paths = [...c.photo_paths]; paths.unshift(...paths.splice(k, 1));
    // D'abord retirer l'ancienne couverture (index unique par membre et espèce), puis poser la nouvelle
    const { error: e1 } = await sb.from('prises').update({ couverture: false }).eq('user_id', me.id).eq('num', c.num).eq('couverture', true).neq('id', c.id);
    if (e1) throw e1;
    const { error: e2 } = await sb.from('prises').update({ photos: paths, couverture: true }).eq('id', c.id);
    if (e2) throw e2;
    same.forEach(x => { if (x !== c) x.couverture = false; });
    c.photo_paths = paths; c.photos.unshift(...c.photos.splice(k, 1)); c.couverture = true;
  },
  // Identification par photo : fonction Edge « identifier » (session du membre, plafonds de dépense côté serveur)
  async identify(image) {
    const { data, error } = await sb.functions.invoke('identifier', { body: { image } });
    if (error) throw error;
    return data;
  },
  async remove(id) {
    const c = everyone.find(x => x.id === id);
    const { error } = await sb.from('prises').delete().eq('id', id); if (error) throw error;
    if (c?.photo_paths?.length) await sb.storage.from('photos').remove(c.photo_paths);
    everyone = everyone.filter(x => x.id !== id);
  },
  async setLegende(c, txt) {
    const { error } = await sb.from('prises').update({ legende: txt || null }).eq('id', c.id);
    if (error) throw error;
    c.legende = txt || null;
  },
  // Pseudos des membres (id -> pseudo), lus une fois par session
  async pseudos() {
    if (!pseudos) { const { data, error } = await sb.from('profils').select('id,pseudo'); if (error) throw error; pseudos = Object.fromEntries(data.map(p => [p.id, p.pseudo])); }
    return pseudos;
  },
  // Commentaires du fil
  async comments(ids) {
    if (!ids.length) return [];
    const { data, error } = await sb.from('commentaires').select('*').in('prise_id', ids).order('cree_le');
    if (error) throw error;
    return data;
  },
  async addComment(prise_id, texte) {
    const { data, error } = await sb.from('commentaires').insert({ prise_id, texte }).select().single();
    if (error) throw error;
    return data;
  },
  async removeComment(id) { const { error } = await sb.from('commentaires').delete().eq('id', id); if (error) throw error; },
  // Classement : points calculés avec le même barème pour chaque membre
  async leaderboard(S, ptsFor) {
    const ps = await remote.pseudos();
    const byUser = {}; everyone.forEach(c => (byUser[c.user_id] ||= []).push(c));
    return Object.entries(ps).map(([id, pseudo]) => { const list = byUser[id] || []; return { id, nom: pseudo, toi: id === me.id, points: ptsFor(list), prises: list.length, especes: new Set(list.filter(c => !S.find(s => s.num === c.num)?.protege).map(c => c.num)).size }; }).sort((a, b) => b.points - a.points || b.especes - a.especes);
  }
};

export const store = CFG.supabaseUrl && CFG.supabaseAnonKey ? remote : local;
