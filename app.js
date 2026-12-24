// Pokédex sous-marin : application (mode local par défaut, Supabase quand configuré)
import { store } from './store.js';

const CFG = window.POKEDEX_CONFIG || {};
const R = [
  { n: 'Commun', c: 'var(--r0)', p: 10 }, { n: 'Peu commun', c: 'var(--r1)', p: 25 },
  { n: 'Rare', c: 'var(--r2)', p: 60 }, { n: 'Très rare', c: 'var(--r3)', p: 150 },
  { n: 'Légendaire', c: 'var(--r4)', p: 400 }, { n: 'Protégée', c: 'var(--r5)', p: 0 }];
const rIdx = n => R.findIndex(r => r.n === n);
const ZONES = [
  { id: 'ericeira-sintra', n: 'Ericeira et Sintra', poly: [[39.05, -9.43], [39.05, -9.62], [38.76, -9.62], [38.76, -9.49], [38.80, -9.50], [38.93, -9.43]] },
  { id: 'cascais', n: 'Cascais', poly: [[38.76, -9.49], [38.76, -9.62], [38.64, -9.62], [38.64, -9.30], [38.68, -9.30], [38.69, -9.40], [38.71, -9.48]] },
  { id: 'caparica-espichel', n: 'Caparica et Cabo Espichel', poly: [[38.68, -9.25], [38.64, -9.30], [38.64, -9.62], [38.40, -9.62], [38.40, -9.21], [38.42, -9.22], [38.60, -9.22]] }];
const FORBIDDEN = { n: 'Parc de l\'Arrábida : chasse interdite', poly: [[38.44, -9.21], [38.40, -9.21], [38.40, -8.85], [38.48, -8.85], [38.47, -9.10]] };

let S = [], C = [], view = 'feed', feedN = 15, CM = {}, PS = {}, filt = -1, q = '', zone = 'cascais', pend = null, map = null, ADMIN = false;
// Mot de passe provisoire lisible (sans 0/O, 1/l/I) pour les comptes créés par l'admin
const genPw = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint32Array(10)); return [...r].map(x => a[x % a.length]).join('').replace(/(.{5})/, '$1-'); };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmt = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const zn = id => ZONES.find(z => z.id === id)?.n || '';
const fmtT = t => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// Toutes les prises visibles : celles du groupe en mode partagé, les miennes en mode local
const allC = () => store.everyone ? store.everyone() : C;
const myId = () => store.shared ? store.user()?.id : undefined;
const who = c => store.shared ? (PS[c.user_id] || 'Membre') : 'Moi';
const ofUser = c => store.shared ? allC().filter(x => x.user_id === c.user_id) : C;

function fish(s, size = 56, ghost) {
  const c = ghost ? '#7fa3b1' : s.couleur, k = ghost ? '#5c8291' : '#0002';
  let b;
  if (s.forme === 'o') b = `<ellipse cx="50" cy="34" rx="22" ry="18" fill="${c}"/><path d="M32 44q-10 18 -4 30M40 48q-4 18 2 28M50 50q0 18 4 28M60 48q4 18 0 28M68 44q10 16 6 30" stroke="${c}" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="42" cy="32" r="3" fill="#123"/><circle cx="58" cy="32" r="3" fill="#123"/>`;
  else if (s.forme === 'c') b = `<ellipse cx="50" cy="52" rx="24" ry="17" fill="${c}"/><path d="M28 48q-14-8-12-22M72 48q14-8 12-22M30 58l-16 10M30 62l-12 16M70 58l16 10M70 62l12 16" stroke="${c}" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="16" cy="24" r="7" fill="${c}"/><circle cx="84" cy="24" r="7" fill="${c}"/><circle cx="44" cy="44" r="2.5" fill="#123"/><circle cx="56" cy="44" r="2.5" fill="#123"/>`;
  else if (s.forme === 'e') b = `<path d="M8 52q20-18 42-4t44-6q-18 18-44 12T8 56z" fill="${c}"/><circle cx="16" cy="51" r="2.5" fill="#123"/>`;
  else { const h = s.forme === 'f' ? 22 : 14; b = `<path d="M10 50 Q38 ${50 - h * 1.4} 72 50 Q38 ${50 + h * 1.4} 10 50z" fill="${c}"/><path d="M68 50 L92 ${50 - h} L86 50 L92 ${50 + h}z" fill="${c}"/><path d="M14 50 Q38 ${50 + h * 1.2} 70 51 Q40 ${50 + h * .5} 14 50z" fill="${k}"/><circle cx="22" cy="${50 - h * .3}" r="3" fill="#123"/>`; }
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">${b}</svg>`;
}

// ---- points ----
const caught = n => C.filter(c => c.num === n);
const MAXP = 6; // photos par prise (même limite que la base)
// Couverture d'une espèce : 1re photo de la prise choisie (★), sinon de la prise la plus récente qui a une photo
const coverOf = g => g.find(c => c.couverture && c.photos?.[0]) || [...g].reverse().find(c => c.photos?.[0]);
const mainPhoto = g => coverOf(g)?.photos[0];
const isWeight = s => /g$/.test(s.taille_min);
function under(s, c) {
  if (isWeight(s)) return c.poids && c.poids < parseFloat(s.taille_min);
  return s.taille_min_cm && c.taille && c.taille < s.taille_min_cm;
}
const pts = c => ptsIn(C, c);
const ptsFor = list => list.reduce((a, c) => a + ptsIn(list, c), 0);
function ptsIn(L, c) {
  const s = S.find(x => x.num === c.num); if (!s || s.protege || under(s, c)) return 0;
  const p = R[rIdx(s.rarete)].p, t = tier(L, c);
  // Seule la 1re prise légale d'une espèce rapporte ses points ; le bonus de taille va à la plus grosse du membre
  const before = L.some(x => x.num === c.num && x.date + x.id < c.date + c.id && !under(s, x));
  return (before ? 0 : p) + (t ? Math.round(p * t.b) : 0);
}
// Bonus de taille : rang de la plus grosse prise d'un membre parmi toutes les prises légales du groupe pour cette espèce
const TIERS = [{ t: 'Top 1', b: 1.5 }, { t: 'Top 1 %', b: 1, q: .01 }, { t: 'Top 10 %', b: .5, q: .1 }, { t: 'Top 50 %', b: .25, q: .5 }];
const size = (s, c) => (isWeight(s) ? c.poids : c.taille) || 0;
function tier(L, c) {
  const s = S.find(x => x.num === c.num), m = size(s, c); if (!m) return null;
  const mine = L.filter(x => x.num === c.num && !under(s, x) && size(s, x));
  const best = mine.reduce((a, x) => size(s, x) > size(s, a) || (size(s, x) === size(s, a) && x.date + x.id < a.date + a.id) ? x : a);
  if (best !== c) return null;
  const all = (store.everyone ? store.everyone() : C).filter(x => x.num === c.num && !under(s, x) && size(s, x));
  const n = all.length, k = 1 + all.filter(x => size(s, x) > m).length;
  if (k === 1 && n > 1) return TIERS[0];
  return TIERS.slice(1).find(x => k / n <= x.q) || null;
}
const total = () => C.reduce((a, c) => a + pts(c), 0);
const collectable = () => S.filter(s => !s.protege);

function header(t) {
  const got = new Set(C.filter(c => pts(c) > 0 || caught(c.num).length).map(c => c.num)).size;
  return `<div class="top"><div class="row"><h2>${t}</h2><div class="score">${total()} <small>pts</small></div></div>
  <div class="prog"><i style="width:${got / collectable().length * 100}%"></i></div>
  <div class="sub">${got} espèce${got > 1 ? "s" : ""} sur ${collectable().length} débloquées</div></div>`;
}

// ---- vues ----
const views = {
  col() {
    const list = S.filter(s => (filt < 0 || rIdx(s.rarete) === filt) && (!q || (s.nom + s.nom_pt + s.latin).toLowerCase().includes(q)));
    return header('Ma collection') + `<div class="body">
    <input class="search" id="q" type="search" placeholder="Chercher une espèce" value="${esc(q)}" aria-label="Chercher une espèce">
    <div class="filters" role="group" aria-label="Filtrer par rareté"><button data-f="-1" aria-pressed="${filt < 0}">Toutes</button>${R.map((r, i) => `<button data-f="${i}" aria-pressed="${filt === i}">${r.n}</button>`).join('')}</div>
    <div class="grid">${list.map(s => {
      const g = caught(s.num), img = mainPhoto(g), known = g.length || s.protege;
      return `<button class="cell ${known ? '' : 'lock'} ${s.protege ? 'prot' : ''}" data-s="${s.num}" aria-label="${known ? esc(s.nom) : 'Espèce non découverte'}">
      <span class="num">${String(s.num).padStart(3, '0')}</span><span class="dot" style="background:${R[rIdx(s.rarete)].c}"></span>
      <div class="pic">${img ? `<img src="${img}" alt="" loading="lazy">` : fish(s, 64, !known)}</div><b>${known ? esc(s.nom) : '???'}</b></button>`;
    }).join('') || '<p class="note">Aucune espèce ne correspond.</p>'}</div></div>`;
  },
  map() {
    const z = ZONES.find(z => z.id === zone);
    const all = store.everyone ? store.everyone() : C, here = all.filter(c => c.zone === zone);
    const counts = {}; here.forEach(c => counts[c.num] = (counts[c.num] || 0) + 1);
    const rows = collectable().map(s => ({ s, n: counts[s.num] || 0 })).sort((a, b) => b.n - a.n || rIdx(a.s.rarete) - rIdx(b.s.rarete) || b.s.part - a.s.part);
    const max = Math.max(1, ...rows.map(r => r.n));
    return header('Carte des zones') + `<div class="body"><div id="map" aria-label="Carte de la côte de Lisbonne"></div>
    <h3 style="margin-top:14px;font-size:22px">${esc(z.n)}</h3>
    <p class="note" style="margin:2px 0 0">Touche une zone sur la carte. Les espèces sont classées par prises dans la zone, puis de la plus commune à la plus rare dans la région.</p>
    <ul class="list">${rows.map(({ s, n }) => `<li><span>${fish(s, 40, !caught(s.num).length)}</span><span><b>${caught(s.num).length ? esc(s.nom) : '???'}</b> <span class="tag" style="background:${R[rIdx(s.rarete)].c};font-size:12px;padding:0 8px">${s.rarete}</span><div class="bar"><i style="width:${n / max * 100}%"></i></div></span><span class="note">${n ? `${n} prise${n > 1 ? 's' : ''}${store.shared ? ' du groupe' : ''}` : ''}</span></li>`).join('')}</ul></div>`;
  },
  feed() {
    const list = [...allC()].sort((a, b) => ((b.cree_le || b.date) + b.id).localeCompare((a.cree_le || a.date) + a.id));
    return header('Fil du groupe') + `<div class="body">${list.slice(0, feedN).map(post).join('') || `<p class="note">Aucune prise pour l'instant.</p><button class="btn" data-v="add">Ajouter la première</button>`}
    ${list.length > feedN ? '<button class="btn alt" id="more">Voir les prises plus anciennes</button>' : ''}</div>`;
  },
  rank() {
    return header('Classement') + `<div class="body">
    <div class="card"><h3>Classement entre amis</h3>${store.shared ? '<div id="board" class="note">Chargement…</div>' : '<p class="note" style="margin:0">Le classement s\'activera quand la base partagée sera branchée.</p>'}</div>
    <div class="card"><h3>Records du groupe</h3><p class="note" style="margin:0 0 6px">Plus grosse prise légale de chaque espèce${store.shared ? ', tous membres confondus' : ''}.</p>${records()}</div>
    <p class="note">Points : chaque espèce compte une fois, plus un bonus pour ta plus grosse prise de chaque espèce (détail dans Profil > Barème).</p></div>`;
  },
  add() { return header('Nouvelle prise') + `<div class="body" id="addb">${step0()}</div>`; },
  pro() {
    const by = R.slice(0, 5).map((r, i) => ({ r, all: S.filter(s => rIdx(s.rarete) === i).length, got: S.filter(s => rIdx(s.rarete) === i && caught(s.num).length).length }));
    const recs = S.filter(s => caught(s.num).some(c => c.taille)).map(s => ({ s, t: Math.max(...caught(s.num).map(c => c.taille || 0)) })).sort((a, b) => b.t - a.t);
    return header('Mon profil') + `<div class="body">
    <div class="facts"><div><small>Score total</small><strong>${total()}</strong></div><div><small>Prises</small><strong>${C.length}</strong></div></div>
    <div class="card"><h3>Progression par rareté</h3>${by.map(b => `<div class="rrow"><span>${b.r.n}</span><div class="bar"><i style="width:${b.all ? b.got / b.all * 100 : 0}%;background:${b.r.c}"></i></div><span>${b.got}/${b.all}</span></div>`).join('')}</div>
    <div class="card"><h3>Records de taille</h3>${recs.map(x => `<div class="rrow" style="grid-template-columns:minmax(0,1fr) auto"><span>${esc(x.s.nom)}</span><b>${x.t} cm</b></div>`).join('') || '<p class="note" style="margin:0">Pas encore de record.</p>'}</div>
    <div class="card"><h3>Barème</h3>${R.slice(0, 5).map(r => `<div class="rrow"><span class="tag" style="background:${r.c}">${r.n}</span><span></span><b>${r.p}</b></div>`).join('')}
    <p class="note" style="margin:8px 0 0">Chaque espèce rapporte ses points une seule fois, à sa première capture. Bonus de taille sur ta plus grosse prise de chaque espèce, comparée à toutes les prises du groupe : Top 50 % +25 %, Top 10 % +50 %, Top 1 % +100 %, plus grosse du groupe +150 % des points de l'espèce. Le bonus bouge si quelqu'un fait mieux. Une prise sous la taille minimale légale ne compte pas.</p></div>
    <div class="card"><h3>Rappel des règles</h3><p class="note" style="margin:0">Licence obligatoire, apnée uniquement, 15 kg par jour plus le plus gros exemplaire. Chasse interdite dans tout le parc de l'Arrábida. Mérou, homard et langouste interdits. Source : DGRM, à vérifier avant chaque saison.</p></div>
    ${ADMIN ? `<div class="card"><h3>Comptes du groupe</h3><div id="accts" class="note">Chargement…</div>
    <form id="acctf"><label class="f" for="ae">E-mail de l'ami<input id="ae" type="email" required autocomplete="off" inputmode="email"></label>
    <label class="f" for="ap">Pseudo<input id="ap" required minlength="2" maxlength="24" autocomplete="off"></label>
    <label class="f" for="aw">Mot de passe provisoire<input id="aw" required minlength="8" maxlength="72" autocomplete="off" value="${genPw()}"></label>
    <button class="btn" type="submit">Créer le compte</button></form><p class="note" id="acctn">Envoie-lui l'adresse du site, son e-mail et ce mot de passe : il pourra le changer dans son profil.</p></div>` : ''}
    ${store.shared ? `<div class="card"><h3>Mon mot de passe</h3><form id="pwf"><label class="f" for="npw">Nouveau mot de passe<input id="npw" type="password" required minlength="8" maxlength="72" autocomplete="new-password"></label>
    <button class="btn alt" type="submit">Changer mon mot de passe</button></form><p class="note" id="pwn"></p></div>
    <button class="btn alt" id="logout">Se déconnecter</button>` : ''}
    </div>`;
  },
  login() {
    return `<div class="top"><h2>Pokédex sous-marin</h2><div class="sub">Collectionne tes prises de la côte de Lisbonne avec tes amis.</div></div>
    <div class="body"><div class="hero" style="aspect-ratio:16/9">${fish({ forme: 'f', couleur: '#ff5a36' }, 150)}</div>
    <form id="loginf"><label class="f" for="email">Adresse e-mail<input id="email" type="email" required autocomplete="username" inputmode="email"></label>
    <label class="f" for="pw">Mot de passe<input id="pw" type="password" required autocomplete="current-password"></label>
    <button class="btn" type="submit">Se connecter</button></form><p class="note" id="loginn">Pas encore de compte ? Demande à l'organisateur du groupe de t'en créer un.</p></div>`;
  },
  pseudo() {
    return `<div class="top"><h2>Bienvenue !</h2><div class="sub">Choisis le nom que tes amis verront dans le classement.</div></div>
    <div class="body"><form id="pseudof"><label class="f" for="ps">Pseudo<input id="ps" required minlength="2" maxlength="24" autocomplete="nickname"></label>
    <button class="btn" type="submit">C'est parti</button></form><p class="note" id="psn"></p></div>`;
  }
};

// ---- fil ----
function post(c) {
  const s = S.find(x => x.num === c.num); if (!s) return '';
  const L = ofUser(c), p = ptsIn(L, c), t = tier(L, c), n = who(c), mine = !store.shared || c.user_id === myId();
  const m = c.taille ? c.taille + ' cm' : c.poids ? c.poids + ' g' : '';
  return `<article class="post" aria-label="${esc(s.nom)}, prise de ${esc(n)}">
  <div class="ph-h"><span class="av" aria-hidden="true">${esc(n.slice(0, 1).toUpperCase())}</span><span><b>${esc(n)}</b><br><span class="note">${fmt(c.date)} · ${esc(zn(c.zone))}</span></span></div>
  <div class="pscroll">${c.photos?.length ? c.photos.map((u, k) => `<img src="${u}" alt="${k ? `Photo ${k + 1}` : esc(s.nom)}" loading="lazy">`).join('') : `<div class="nofish">${fish(s, 140)}</div>`}</div>
  <div class="pb"><b style="font-family:Fredoka;font-size:19px">${esc(s.nom)}</b> <span class="tag" style="background:${R[rIdx(s.rarete)].c};font-size:12px;padding:0 8px">${s.rarete}</span>
  <div class="note">${[m, p ? `<b style="color:var(--acc)">+${p} pts</b>` : '', t ? t.t + ' du groupe' : '', c.photos?.length > 1 ? `${c.photos.length} photos, fais glisser` : ''].filter(Boolean).join(' · ')}</div>
  <div id="lg-${c.id}">${legHtml(c, mine)}</div>
  ${store.shared ? `<div class="cms" id="cm-${c.id}">${cmHtml(c)}</div>
  <form class="cmf" data-id="${c.id}"><input maxlength="500" required placeholder="Ajouter un commentaire…" aria-label="Commenter la prise de ${esc(n)}" autocomplete="off"><button class="mini" type="submit">Envoyer</button></form>` : ''}</div></article>`;
}
const legHtml = (c, mine) => `${c.legende ? `<p class="lg">${esc(c.legende)}</p>` : ''}${mine ? `<button class="lnk" data-elg="${c.id}">${c.legende ? 'Modifier mon commentaire' : 'Ajouter un commentaire sur ma prise'}</button>` : ''}`;
const legForm = c => `<form class="lgf" data-id="${c.id}"><label class="f" for="lgt-${c.id}">Ton commentaire<textarea id="lgt-${c.id}" maxlength="280" rows="3">${esc(c.legende || '')}</textarea></label>
  <div style="display:flex;gap:8px;margin-top:6px"><button class="mini" type="submit">Enregistrer</button><button class="mini" type="button" data-clg="${c.id}">Annuler</button></div><p class="note" role="status"></p></form>`;
function cmHtml(c) {
  const list = CM[c.id]; if (!list) return '';
  const own = c.user_id === myId();
  return list.map(k => `<p class="cm"><b>${esc(PS[k.user_id] || 'Membre')}</b> ${esc(k.texte)} <span class="note">${fmtT(k.cree_le)}</span>${own || k.user_id === myId() ? ` <button data-dcm="${k.id}" data-p="${c.id}" aria-label="Supprimer ce commentaire">Supprimer</button>` : ''}</p>`).join('');
}
// Charge les commentaires des prises affichées, puis remplit leurs blocs
async function loadCm() {
  if (!store.shared) return;
  const ids = [...document.querySelectorAll('.cmf')].map(f => f.dataset.id);
  try {
    const rows = await store.comments(ids);
    ids.forEach(id => CM[id] = []); rows.forEach(k => CM[k.prise_id].push(k));
    ids.forEach(id => { const el = document.getElementById('cm-' + id), c = allC().find(x => x.id === id); if (el && c) el.innerHTML = cmHtml(c); });
  } catch {}
}
// En arrivant sur le fil : recharge les prises du groupe et réaffiche si quelque chose a changé
async function refreshFeed() {
  if (!store.shared) return;
  const sig = () => allC().map(c => c.id + (c.legende || '')).join();
  const before = sig();
  try { C = await store.all(); } catch { return; }
  if (view === 'feed' && sig() !== before && !document.activeElement?.closest('.post')) render();
}
function records() {
  const rows = collectable().map(s => {
    const L = allC().filter(c => c.num === s.num && !under(s, c) && size(s, c));
    if (!L.length) return null;
    const b = L.reduce((a, x) => size(s, x) > size(s, a) || (size(s, x) === size(s, a) && x.date + x.id < a.date + a.id) ? x : a);
    return { s, b, n: L.length };
  }).filter(Boolean);
  return rows.map(({ s, b, n }) => `<div class="rrow" style="grid-template-columns:minmax(0,1fr) auto"><span><b>${esc(s.nom)}</b><br><span class="note">${esc(who(b))} · ${fmt(b.date)}${n > 1 ? ` · ${n} prises mesurées` : ''}</span></span><b>${size(s, b)} ${isWeight(s) ? 'g' : 'cm'}</b></div>`).join('') || '<p class="note" style="margin:0">Pas encore de prise mesurée.</p>';
}

const step0 = () => `<label class="drop" for="ph">${fish({ forme: 'f', couleur: '#7fa3b1' }, 70)}<b style="font-family:Fredoka;font-size:19px">Prendre ou choisir une photo</b><span class="note">Photo de ta prise, hors de l'eau de préférence.</span><input type="file" id="ph" accept="image/*" capture="environment"></label>
<label class="f" for="zn">Zone<select id="zn">${ZONES.map(z => `<option value="${z.id}" ${z.id === zone ? 'selected' : ''}>${z.n}</option>`).join('')}</select></label>
<button class="btn alt" id="gps" type="button">Me localiser</button><p class="note" id="gpsn"></p>`;

function step1(cands, raison) {
  const list = cands?.length ? cands : null;
  return `<div id="pphotos">${pendPhotos()}</div>
  ${list ? `<h3 style="margin-top:14px;font-size:19px">Espèces proposées</h3>${list.map((c, k) => { const s = S.find(x => x.num === c.num); return `<button class="opt" data-c="${s.num}" aria-pressed="${k === 0}"><span>${fish(s, 40)}</span><span><b>${esc(s.nom)}</b><br><span class="note">${esc(s.latin)}</span></span><b>${Math.round(c.confiance * 100)} %</b></button>`; }).join('')}<p class="note">Pas la bonne ? Choisis dans la liste ci-dessous.</p>` : `<h3 style="margin-top:14px;font-size:19px">Quelle espèce ?</h3><p class="note" style="margin:0">${RAISONS[raison] || 'Aucune espèce de la liste reconnue sur la photo : choisis dans la liste.'}</p>`}
  <input class="search" id="pq" type="search" placeholder="Chercher (sar, bar, poulpe…)" aria-label="Chercher une espèce" style="margin-top:8px">
  <div class="picklist" id="pick">${pickList('')}</div>
  <div id="sizebox"></div><div id="chk"></div>
  <label class="f" for="lg">Ton commentaire (facultatif)<textarea id="lg" maxlength="280" rows="2" placeholder="Conditions, profondeur, anecdote…"></textarea></label>
  <button class="btn" id="save" disabled>Enregistrer la prise</button>`;
}
// Photos de la prise en cours : la première est la photo principale
// Vignettes : toucher une photo l'ouvre en grand (openViewer) avec les actions. o.ctx : attributs qui disent à qui elle appartient ;
// o.on : la photo n° 0 est la couverture (badge ★) ; o.add : bouton « + »
const thumbs = (list, o) => `<div class="thumbs">${list.map((u, k) => { const on = k === 0 && o.on; return `<button class="th${on ? ' cov' : ''}" ${o.ctx} data-view="${k}" aria-label="Photo ${k + 1}${on ? ', ' + o.onLabel : ''} : ouvrir"><img src="${u}" alt="">${on ? '<span class="badge" aria-hidden="true">★</span>' : ''}</button>`; }).join('')}</div>${list.length < MAXP ? o.add : ''}`;
const pendPhotos = () => `${pend.photos.length ? `<div class="hero" style="aspect-ratio:4/3"><img src="${pend.photos[0]}" alt="Photo principale"></div>` : ''}
  ${thumbs(pend.photos, { ctx: 'data-pend="1"', on: true, onLabel: 'photo principale', add: `<label class="addph">+ Ajouter une photo<input type="file" id="ph2" accept="image/*" hidden></label>` })}
  <p class="note" style="margin:4px 0 0">${pend.photos.length ? `${pend.photos.length}/${MAXP} photos · ★ = photo principale. Touche une photo pour la changer ou la retirer.` : 'Aucune photo : tu peux en ajouter une.'}</p>`;
const pickList = f => S.filter(s => !f || (s.nom + s.nom_pt).toLowerCase().includes(f)).map(s => `<button class="opt" data-c="${s.num}" aria-pressed="${pend?.num === s.num}"><span>${fish(s, 40)}</span><span><b>${esc(s.nom)}</b> <span class="note">${esc(s.nom_pt)}</span></span><span class="tag" style="background:${R[rIdx(s.rarete)].c};font-size:12px">${s.rarete}</span></button>`).join('');

function pick(num) {
  pend.num = num; const s = S.find(x => x.num === num);
  document.querySelectorAll('.opt').forEach(o => o.setAttribute('aria-pressed', +o.dataset.c === num));
  $('#sizebox').innerHTML = s.protege ? '' : isWeight(s)
    ? `<label class="f" for="sz">Poids (g)<input id="sz" type="number" inputmode="numeric" min="1" max="20000"></label>`
    : `<label class="f" for="sz">Taille (cm)<input id="sz" type="number" inputmode="decimal" min="1" max="300" step="0.5"></label>`;
  chk();
}
function chk() {
  const s = S.find(x => x.num === pend.num); if (!s) return;
  const v = +($('#sz')?.value || 0), c = isWeight(s) ? { poids: v } : { taille: v };
  $('#save').disabled = s.protege;
  $('#chk').innerHTML = s.protege ? `<div class="warn"><b>Espèce protégée.</b> La capture de ${esc(s.nom.toLowerCase())} est interdite au Portugal : elle ne peut pas être enregistrée.</div>`
    : v && under(s, c) ? `<div class="warn">Sous la taille minimale légale (${esc(s.taille_min)}). La prise doit retourner à l'eau et ne rapporte aucun point.</div>`
    : s.taille_min !== 'aucune' ? `<p class="note">Taille minimale légale : ${esc(s.taille_min)}.</p>` : '';
}

// Identification par photo (fonction Edge « identifier », API Claude) : { candidats, raison }
// raison : pourquoi il n'y a pas de proposition (budget, limite du jour, erreur…), l'appli passe alors au choix manuel.
async function identify() {
  if (!store.identify || !pend.photos[0]) return { candidats: [], raison: 'local' };
  try { const j = await store.identify(pend.photos[0]); return { candidats: (j.candidats || []).filter(c => S.some(s => s.num === c.num)).slice(0, 3), raison: j.raison }; }
  catch { return { candidats: [], raison: 'erreur' }; }
}
const RAISONS = {
  local: 'L\'identification automatique demande la base partagée : choisis dans la liste.',
  non_configure: 'L\'identification automatique n\'est pas encore activée : choisis dans la liste.',
  budget_mois: 'Le budget d\'identification du mois est épuisé : choisis dans la liste.',
  limite_jour: 'Tu as atteint la limite de photos analysées aujourd\'hui : choisis dans la liste.',
  erreur: 'L\'identification n\'a pas marché pour cette photo : choisis dans la liste.',
  sans_reponse: 'L\'identification n\'a pas marché pour cette photo : choisis dans la liste.'
};

function shrink(file, max = 1200) {
  return new Promise((ok, ko) => {
    const img = new Image(); img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(img.src); ok(cv.toDataURL('image/jpeg', .8));
    }; img.onerror = ko; img.src = URL.createObjectURL(file);
  });
}
const inPoly = (lat, lon, poly) => { let i, j, c = false; for (i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [yi, xi] = poly[i], [yj, xj] = poly[j]; if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) c = !c; } return c; };
function zoneOf(lat, lon) {
  const z = ZONES.find(z => inPoly(lat, lon, z.poly)); if (z) return z.id;
  const near = ZONES.map(z => ({ z, d: Math.min(...z.poly.map(([a, b]) => (a - lat) ** 2 + (b - lon) ** 2)) })).sort((a, b) => a.d - b.d)[0];
  return near.d < 0.02 ? near.z.id : null;
}

function openSheet(num) {
  const s = S.find(x => x.num === num), g = caught(num), r = R[rIdx(s.rarete)], known = g.length || s.protege;
  const img = mainPhoto(g), cov = coverOf(g);
  $('#sh-t').textContent = known ? s.nom : 'Espèce non découverte';
  $('#sh-b').innerHTML = `<div class="hero">${img ? `<img src="${img}" alt="Ta photo de ${esc(s.nom)}">` : fish(s, 180, !known)}</div>
  <div style="margin-top:12px"><span class="tag" style="background:${r.c}">${r.n}</span> <span class="note">n° ${String(s.num).padStart(3, '0')}</span></div>
  <h3 style="font-size:28px;margin-top:6px">${known ? esc(s.nom) : '???'}</h3>
  <div class="note">${known ? `${esc(s.nom_pt)} · <i>${esc(s.latin)}</i>` : 'Attrape-le pour révéler sa fiche'}</div>
  ${s.protege ? `<div class="warn"><b>Espèce protégée : capture interdite.</b> Elle figure dans le pokédex pour qu'on la reconnaisse sous l'eau, mais elle ne peut pas être enregistrée.</div>` : `
  <div class="facts"><div><small>Points</small><strong>${r.p}</strong></div><div><small>Taille minimale</small><strong>${esc(s.taille_min)}</strong></div>
  <div><small>Prises</small><strong>${g.length}</strong></div><div><small>Record</small><strong>${g.some(c => c.taille) ? Math.max(...g.map(c => c.taille || 0)) + ' cm' : '–'}</strong></div></div>`}
  ${known ? `<div class="card"><h3>Le reconnaître</h3>${esc(s.signes)}.<br><span class="note">Confusion possible : ${esc(s.confusion)}</span></div>` : ''}
  ${g.length ? `<div class="card"><h3>Mes prises</h3><div class="gal">${g.map(c => `<figure><div class="ph">${c.photos[0] ? `<img src="${c.photos[0]}" alt="">` : fish(s, 70)}</div>${thumbs(c.photos, { ctx: `data-p="${c.id}"`, on: c === cov, onLabel: 'couverture de l\'espèce', add: `<label class="addph">+ Photo<input type="file" data-addp="${c.id}" accept="image/*" hidden aria-label="Ajouter une photo"></label>` })}${fmt(c.date)} · ${esc(zn(c.zone))}${c.taille ? ` · ${c.taille} cm` : ''}${c.poids ? ` · ${c.poids} g` : ''}${c.legende ? `<br><i>${esc(c.legende)}</i>` : ''}<br>${pts(c) ? `<b style="color:var(--acc)">+${pts(c)} pts</b>` : '<span class="note">0 pt</span>'}${tier(C, c) ? ` <span class="tag" style="background:var(--acc);font-size:12px;padding:0 8px">${tier(C, c).t}</span>` : ''}<br><button data-del="${c.id}">Supprimer</button></figure>`).join('')}</div></div>` : ''}`;
  $('#sheet').hidden = false; $('#close').focus();
}

function drawMap() {
  if (!window.L || !$('#map')) return;
  if (map) { map.remove(); map = null; }
  map = L.map('map', { zoomControl: true, attributionControl: true }).setView([38.72, -9.42], 9);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 15, attribution: '© OpenStreetMap' }).addTo(map);
  ZONES.forEach(z => {
    const p = L.polygon(z.poly, { color: z.id === zone ? '#ff5a36' : '#0a5675', weight: z.id === zone ? 3 : 2, fillOpacity: z.id === zone ? .35 : .15 }).addTo(map);
    p.bindTooltip(z.n); p.on('click', () => { zone = z.id; render(); });
  });
  L.polygon(FORBIDDEN.poly, { color: '#c0392b', weight: 1, dashArray: '4 4', fillOpacity: .15 }).addTo(map).bindTooltip(FORBIDDEN.n);
  (store.everyone ? store.everyone() : C).filter(c => c.lat).forEach(c => L.circleMarker([c.lat, c.lon], { radius: 5, color: '#ff5a36', fillOpacity: .8 }).addTo(map).bindTooltip(S.find(s => s.num === c.num)?.nom || ''));
}

async function board() {
  const el = $('#board'); if (!el) return;
  try {
    const rows = await store.leaderboard(S, ptsFor), med = ['🥇', '🥈', '🥉'];
    el.innerHTML = rows.map((f, k) => `<div class="rrow lead${f.toi ? ' me' : ''}" style="grid-template-columns:34px minmax(0,1fr) auto"><b class="rk">${med[k] || k + 1}</b><span><b>${esc(f.nom)}</b>${f.toi ? ' <span class="note">(toi)</span>' : ''}<br><span class="note">${f.especes} espèce${f.especes > 1 ? 's' : ''} · ${f.prises} prise${f.prises > 1 ? 's' : ''}</span></span><b>${f.points} pts</b></div>`).join('') || 'Personne encore.';
  }
  catch { el.textContent = 'Classement indisponible pour le moment.'; }
}

// Back-office (admin seulement) : liste des comptes avec réinitialisation du mot de passe et suppression
async function accts() {
  const el = $('#accts'); if (!el) return;
  try {
    const { comptes } = await store.admin('lister');
    el.innerHTML = comptes.map(a => `<div class="rrow" style="grid-template-columns:minmax(0,1fr) auto;align-items:start;padding:6px 0;border-bottom:1px solid var(--line)">
      <span><b>${esc(a.pseudo || '(sans pseudo)')}</b>${a.admin ? ' <span class="note">admin</span>' : ''}<br><span class="note">${esc(a.email)} · ${a.vu_le ? 'vu le ' + fmt(a.vu_le.slice(0, 10)) : 'jamais connecté'}</span></span>
      <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="mini" data-reset="${a.id}" data-nom="${esc(a.pseudo || a.email)}">Mot de passe</button>${a.admin ? '' : `<button class="mini" data-rm="${a.id}">Supprimer</button>`}</span></div>`).join('') || 'Aucun compte.';
  } catch (err) { el.textContent = 'Comptes indisponibles : ' + err.message; }
}

function render() {
  $('#view').innerHTML = views[view]();
  document.querySelector('.nav').hidden = view === 'login' || view === 'pseudo';
  document.querySelectorAll('.nav button').forEach(b => b.dataset.v === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (view === 'map') drawMap();
  if (view === 'pro') accts();
  if (view === 'rank') board();
  if (view === 'feed') loadCm();
}

document.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.v) { view = t.dataset.v; pend = null; render(); scrollTo(0, 0); if (view === 'feed') refreshFeed(); return; }
  if (t.id === 'more') { feedN += 15; render(); return; }
  if (t.dataset.elg) { const c = allC().find(x => x.id === t.dataset.elg); if (c) { $('#lg-' + c.id).innerHTML = legForm(c); $('#lgt-' + c.id).focus(); } return; }
  if (t.dataset.clg) { const c = allC().find(x => x.id === t.dataset.clg); if (c) $('#lg-' + c.id).innerHTML = legHtml(c, true); return; }
  if (t.dataset.dcm) {
    if (!t.dataset.sure) { t.dataset.sure = 1; t.textContent = 'Confirmer'; return; }
    const c = allC().find(x => x.id === t.dataset.p); t.disabled = true;
    try { await store.removeComment(t.dataset.dcm); CM[c.id] = CM[c.id].filter(k => k.id !== t.dataset.dcm); $('#cm-' + c.id).innerHTML = cmHtml(c); }
    catch { t.disabled = false; t.textContent = 'Échec, réessayer'; }
    return;
  }
  if (t.dataset.f != null) { filt = +t.dataset.f; render(); return; }
  if (t.dataset.s != null) { openSheet(+t.dataset.s); return; }
  if (t.id === 'close') { $('#sheet').hidden = true; return; }
  if (t.dataset.del) { const c = C.find(x => x.id === t.dataset.del); if (c && t.dataset.sure) { await store.remove(c.id); C = C.filter(x => x !== c); $('#sheet').hidden = true; render(); } else { t.dataset.sure = 1; t.textContent = 'Confirmer la suppression'; } return; }
  if (t.dataset.c != null) { pick(+t.dataset.c); return; }
  if (t.id === 'gps') {
    $('#gpsn').textContent = 'Localisation…';
    navigator.geolocation?.getCurrentPosition(p => {
      const z = zoneOf(p.coords.latitude, p.coords.longitude);
      if (pend) Object.assign(pend, { lat: p.coords.latitude, lon: p.coords.longitude });
      window._pos = p.coords;
      if (z) { zone = z; $('#zn').value = z; $('#gpsn').textContent = 'Zone détectée : ' + zn(z); }
      else $('#gpsn').textContent = 'Tu es hors des zones couvertes : choisis la zone à la main.';
    }, () => $('#gpsn').textContent = 'Localisation refusée : choisis la zone à la main.', { enableHighAccuracy: true, timeout: 10000 });
    return;
  }
  if (t.id === 'logout') { await store.logout(); return; }
  if (t.id === 'cropok' && cr) { cropEnd(true); return; }
  if ((t.id === 'cropx' || t.id === 'cropx2') && cr) { cropEnd(false); return; }
  if (t.dataset.view != null) {
    const k = +t.dataset.view;
    if (t.dataset.pend && pend) openViewer({ src: pend.photos[k], k, cover: k === 0, pend: true });
    else { const c = C.find(x => x.id === t.dataset.p); if (c) openViewer({ src: c.photos[k], k, cover: k === 0 && c === coverOf(caught(c.num)), c }); }
    return;
  }
  if (t.id === 'vwx' && vw) { closeViewer(); return; }
  if (t.id === 'vwcov' && vw) {
    const { k, c } = vw; t.disabled = true;
    if (vw.pend) { pend.photos.unshift(...pend.photos.splice(k, 1)); closeViewer(); $('#pphotos').innerHTML = pendPhotos(); return; }
    try { await store.setCover(c, k, caught(c.num)); closeViewer(); openSheet(c.num); if (view !== 'add') render(); }
    catch (err) { t.disabled = false; $('#vwn').textContent = 'Couverture non enregistrée : ' + err.message; }
    return;
  }
  if (t.id === 'vwdel' && vw) {
    if (!t.dataset.sure) { t.dataset.sure = 1; t.textContent = 'Confirmer la suppression'; t.classList.add('danger'); return; }
    const { k, c } = vw; t.disabled = true;
    if (vw.pend) { pend.photos.splice(k, 1); closeViewer(); $('#pphotos').innerHTML = pendPhotos(); return; }
    try { await store.removePhoto(c, k); closeViewer(); openSheet(c.num); if (view !== 'add') render(); }
    catch (err) { t.disabled = false; $('#vwn').textContent = 'Suppression impossible : ' + err.message; }
    return;
  }
  if (t.dataset.reset) {
    const p = genPw();
    if (!confirm(`Nouveau mot de passe pour ${t.dataset.nom} : ${p}\n\nNote-le avant de valider, il ne sera plus affiché.`)) return;
    t.disabled = true;
    try { await store.admin('mdp', { user_id: t.dataset.reset, password: p }); $('#acctn').textContent = `Mot de passe de ${t.dataset.nom} changé : ${p}`; }
    catch (err) { $('#acctn').textContent = 'Échec : ' + err.message; }
    t.disabled = false; return;
  }
  if (t.dataset.rm) {
    if (!t.dataset.sure) { t.dataset.sure = 1; t.textContent = 'Confirmer'; return; }
    t.disabled = true;
    try { await store.admin('supprimer', { user_id: t.dataset.rm }); $('#acctn').textContent = 'Compte supprimé, avec ses prises et ses photos.'; accts(); }
    catch (err) { $('#acctn').textContent = 'Échec : ' + err.message; t.disabled = false; }
    return;
  }
  if (t.id === 'save') {
    const s = S.find(x => x.num === pend.num), v = +($('#sz')?.value || 0) || null;
    const c = { id: crypto.randomUUID(), num: s.num, date: today(), zone: pend.zone, photos: [...pend.photos], lat: window._pos?.latitude ?? null, lon: window._pos?.longitude ?? null, legende: $('#lg')?.value.trim() || null, ...(isWeight(s) ? { poids: v } : { taille: v }) };
    t.disabled = true; t.textContent = 'Enregistrement…';
    try { await store.add(c); } catch { t.disabled = false; t.textContent = 'Réessayer'; return; }
    const isNew = !under(s, c) && !C.some(x => x.num === s.num && !under(s, x));
    const t0 = total(); C.push(c); const p = total() - t0, tt = tier(C, c);
    $('#addb').innerHTML = `${c.photos[0] ? `<div class="hero" style="aspect-ratio:4/3"><img src="${c.photos[0]}" alt=""></div>` : ''}
    <div class="ok"><h3 style="font-size:22px">${isNew ? 'Nouvelle espèce débloquée !' : 'Prise enregistrée'}</h3>${esc(s.nom)} · <span class="tag" style="background:${R[rIdx(s.rarete)].c}">${s.rarete}</span>
    <div style="font-family:Fredoka;font-size:30px;margin-top:6px">+${p} pts</div>${under(s, c) ? 'Sous la taille légale : aucun point.' : [isNew ? '' : 'Espèce déjà dans ta collection : ses points de base ne comptent qu\'à la première capture.', tt ? `Ta plus grosse : ${tt.t} du groupe.` : ''].filter(Boolean).join(' ')}</div>
    <button class="btn" data-v="feed">Voir le fil</button><button class="btn alt" data-v="col">Voir ma collection</button><button class="btn alt" data-v="add">Nouvelle prise</button>`;
    document.querySelector('.top .score').innerHTML = `${total()} <small>pts</small>`;
  }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const fc = e.target.classList;
  if (fc.contains('cmf')) {
    const f = e.target, i = f.querySelector('input'), b = f.querySelector('button'), txt = i.value.trim(), c = allC().find(x => x.id === f.dataset.id);
    if (!txt || !c) return;
    b.disabled = true;
    try { const k = await store.addComment(c.id, txt); (CM[c.id] ||= []).push(k); $('#cm-' + c.id).innerHTML = cmHtml(c); i.value = ''; }
    catch { i.setCustomValidity('Commentaire non envoyé, réessaie.'); i.reportValidity(); i.setCustomValidity(''); }
    b.disabled = false; return;
  }
  if (fc.contains('lgf')) {
    const f = e.target, c = allC().find(x => x.id === f.dataset.id), b = f.querySelector('button'); if (!c) return;
    b.disabled = true;
    try { await store.setLegende(c, f.querySelector('textarea').value.trim()); $('#lg-' + c.id).innerHTML = legHtml(c, true); }
    catch (err) { f.querySelector('[role=status]').textContent = 'Non enregistré : ' + err.message; b.disabled = false; }
    return;
  }
  if (e.target.id === 'loginf') {
    const b = e.target.querySelector('button'); b.disabled = true;
    $('#loginn').textContent = 'Connexion…';
    try { await store.login($('#email').value.trim(), $('#pw').value); }
    catch (err) { $('#loginn').textContent = err.message || 'Connexion impossible, réessaie.'; b.disabled = false; }
  }
  if (e.target.id === 'pwf') {
    const b = e.target.querySelector('button'); b.disabled = true;
    try { await store.setPassword($('#npw').value); $('#npw').value = ''; $('#pwn').textContent = 'Mot de passe changé.'; }
    catch (err) { $('#pwn').textContent = 'Échec : ' + err.message; }
    b.disabled = false;
  }
  if (e.target.id === 'acctf') {
    const b = e.target.querySelector('button'), email = $('#ae').value.trim(), pseudo = $('#ap').value.trim(), password = $('#aw').value;
    b.disabled = true;
    try {
      await store.admin('creer', { email, pseudo, password });
      $('#acctn').textContent = `Compte créé pour ${pseudo} : ${email} / ${password}. Envoie-lui ces identifiants.`;
      e.target.reset(); $('#aw').value = genPw(); accts();
    } catch (err) { $('#acctn').textContent = 'Échec : ' + err.message; }
    b.disabled = false;
  }
  if (e.target.id === 'pseudof') {
    try { await store.setPseudo($('#ps').value.trim()); view = 'feed'; await boot(); }
    catch { $('#psn').textContent = 'Ce pseudo n\'a pas pu être enregistré, réessaie.'; }
  }
});
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (cr) cropEnd(false); else if (vw) closeViewer(); else $('#sheet').hidden = true; });
document.addEventListener('input', e => {
  if (e.target.id === 'q') { q = e.target.value.toLowerCase(); const pos = e.target.selectionStart; render(); const i = $('#q'); i.focus(); i.setSelectionRange(pos, pos); }
  if (e.target.id === 'pq') $('#pick').innerHTML = pickList(e.target.value.toLowerCase());
  if (e.target.id === 'sz') chk();
  if (e.target.id === 'cz' && cr) cropZoom(+e.target.value);
});
document.addEventListener('change', async e => {
  if (e.target.id === 'zn') zone = e.target.value;
  const f = e.target.files?.[0]; if (!f) return;
  if (e.target.id === 'ph') {
    const z = $('#zn')?.value || zone, photo = await cropPhoto(f);
    e.target.value = ''; if (!photo) return;
    pend = { zone: z, photos: [photo] };
    $('#addb').innerHTML = `<div class="spin" role="status" aria-label="Analyse en cours"></div><p class="note" style="text-align:center">Analyse de la photo…</p>`;
    const { candidats: cands, raison } = await identify();
    $('#addb').innerHTML = step1(cands, raison);
    if (cands.length) pick(cands[0].num);
  }
  if (e.target.id === 'ph2' && pend) {
    const photo = await cropPhoto(f); if (!photo) return;
    pend.photos.push(photo); $('#pphotos').innerHTML = pendPhotos();
  }
  if (e.target.dataset.addp) {
    const c = C.find(x => x.id === e.target.dataset.addp), photo = await cropPhoto(f); if (!c || !photo) return;
    try { await store.addPhoto(c, photo); openSheet(c.num); if (view !== 'add') render(); } catch (err) { alert('Photo non enregistrée : ' + err.message); }
  }
});

// ---- photo en grand : couverture / suppression ----
let vw = null;
function openViewer(o) {
  const ov = document.createElement('div');
  ov.className = 'sheet crop-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'vw-t');
  const lab = o.pend ? ['★ Photo principale', '★ En faire la photo principale'] : ['★ Couverture de l\'espèce', '★ Mettre en couverture'];
  ov.innerHTML = `<div class="hd"><button id="vwx" aria-label="Fermer">✕</button><h2 id="vw-t">Photo ${o.k + 1}</h2></div>
  <div class="body" style="overflow-y:auto"><div class="hero" style="aspect-ratio:4/3"><img src="${o.src}" alt="Photo ${o.k + 1}"></div>
  <button class="btn" id="vwcov" type="button" ${o.cover ? 'disabled' : ''}>${o.cover ? lab[0] : lab[1]}</button>
  ${o.cover ? `<p class="note" style="margin:6px 0 0">${o.pend ? 'C\'est déjà la photo principale de cette prise.' : 'C\'est déjà la photo affichée dans ta collection pour cette espèce.'}</p>` : ''}
  <button class="btn alt" id="vwdel" type="button">Supprimer la photo</button><p class="note" id="vwn" role="status"></p></div>`;
  document.body.append(ov); vw = { ...o, ov }; $('#vwx').focus();
}
function closeViewer() { vw?.ov.remove(); vw = null; }

// ---- cadrage d'une photo (format 4:3, comme l'affichage) ----
// cropPhoto(fichier) ouvre une fenêtre et rend l'image cadrée (data:) ou null si annulé.
// Glisser pour déplacer, pincer / molette / curseur pour zoomer. ox, oy : coin haut-gauche de l'image dans le cadre.
const CROP_W = 1200, CROP_H = 900;
let cr = null;
async function cropPhoto(file) {
  let src;
  try { src = await shrink(file, 2400); } catch { alert('Cette photo n\'a pas pu être lue, essaie-en une autre.'); return null; }
  const img = new Image(); img.src = src; await img.decode();
  const ov = document.createElement('div');
  ov.className = 'sheet crop-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'crop-t');
  ov.innerHTML = `<div class="hd"><button id="cropx" aria-label="Annuler">✕</button><h2 id="crop-t">Cadre ta photo</h2></div>
  <div class="body" style="overflow-y:auto"><p class="note" style="margin:0 0 8px">Fais glisser la photo et zoome pour que le poisson remplisse le cadre.</p>
  <div class="crop" id="cropf"><img id="cropi" src="${src}" alt="Photo à cadrer" draggable="false"><div class="cgrid" aria-hidden="true"></div></div>
  <label class="f" for="cz">Zoom<input id="cz" type="range" min="1" max="4" step="0.01" value="1"></label>
  <button class="btn" id="cropok" type="button">Valider le cadrage</button><button class="btn alt" id="cropx2" type="button">Annuler</button></div>`;
  document.body.append(ov);
  const fr = $('#cropf'), W = fr.clientWidth, H = fr.clientHeight, base = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  cr = { img, ov, W, H, base, z: 1, ox: (W - img.naturalWidth * base) / 2, oy: (H - img.naturalHeight * base) / 2, pts: new Map() };
  cropDraw(); $('#cropok').focus();
  fr.addEventListener('pointerdown', e => { fr.setPointerCapture(e.pointerId); cr.pts.set(e.pointerId, [e.clientX, e.clientY]); });
  const up = e => cr?.pts.delete(e.pointerId);
  fr.addEventListener('pointerup', up); fr.addEventListener('pointercancel', up);
  fr.addEventListener('pointermove', e => {
    if (!cr?.pts.has(e.pointerId)) return;
    const prev = [...cr.pts.values()], before = cr.pts.get(e.pointerId);
    cr.pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (cr.pts.size === 1) { cr.ox += e.clientX - before[0]; cr.oy += e.clientY - before[1]; return cropDraw(); }
    const now = [...cr.pts.values()], d = p => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
    const r = fr.getBoundingClientRect(), mid = [(now[0][0] + now[1][0]) / 2 - r.left, (now[0][1] + now[1][1]) / 2 - r.top];
    cropZoom(cr.z * d(now) / d(prev), mid[0], mid[1]);
  });
  fr.addEventListener('wheel', e => { e.preventDefault(); const r = fr.getBoundingClientRect(); cropZoom(cr.z * Math.exp(-e.deltaY / 400), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  return new Promise(ok => cr.done = ok);
}
function cropZoom(z, px = cr.W / 2, py = cr.H / 2) {
  z = Math.min(4, Math.max(1, z));
  const s0 = cr.base * cr.z, s1 = cr.base * z;
  cr.ox = px - (px - cr.ox) * s1 / s0; cr.oy = py - (py - cr.oy) * s1 / s0; cr.z = z;
  cropDraw();
}
function cropDraw() {
  const s = cr.base * cr.z, w = cr.img.naturalWidth * s, h = cr.img.naturalHeight * s;
  cr.ox = Math.min(0, Math.max(cr.W - w, cr.ox)); cr.oy = Math.min(0, Math.max(cr.H - h, cr.oy));
  const i = $('#cropi');
  i.style.width = w + 'px'; i.style.height = h + 'px'; i.style.transform = `translate(${cr.ox}px,${cr.oy}px)`;
  const zr = $('#cz'); if (+zr.value !== cr.z) zr.value = cr.z;
}
function cropEnd(ok) {
  let out = null;
  if (ok) {
    const s = cr.base * cr.z, cv = document.createElement('canvas'); cv.width = CROP_W; cv.height = CROP_H;
    cv.getContext('2d').drawImage(cr.img, -cr.ox / s, -cr.oy / s, cr.W / s, cr.H / s, 0, 0, CROP_W, CROP_H);
    out = cv.toDataURL('image/jpeg', .85);
  }
  const { ov, done } = cr; cr = null; ov.remove(); done(out);
}

async function boot() {
  if (store.shared) {
    if (!store.user()) { view = 'login'; return render(); }
    if (!(await store.profile())) { view = 'pseudo'; return render(); }
    ADMIN = await store.isAdmin().catch(() => false);
    PS = await store.pseudos().catch(() => ({}));
  }
  C = await store.all();
  render();
}
(async () => {
  S = (await (await fetch('data/especes.json')).json()).especes;
  try { await store.ready(); await boot(); }
  catch { $('#view').innerHTML = '<div class="body"><p class="warn">Connexion à la base impossible. Vérifie ton réseau puis recharge la page.</p></div>'; }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
