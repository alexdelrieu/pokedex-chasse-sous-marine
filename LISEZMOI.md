# Pokédex sous-marin

Site mobile installable (PWA) pour collectionner ses prises de chasse sous-marine sur la côte de Lisbonne.

## Lancer en local
Depuis ce dossier : `python3 -m http.server 8000`, puis ouvrir http://localhost:8000.

## Fichiers
- `index.html`, `style.css`, `app.js` : l'application.
- `store.js` : stockage des prises (Supabase si configuré, sinon sur le téléphone).
- `config.js` : adresse Supabase et fonction d'identification, clé anon publique.
- `data/especes.json` : les 31 espèces (raretés, points, tailles légales).
- `sw.js`, `manifest.webmanifest`, icônes : installation sur l'écran d'accueil et fonctionnement hors réseau.

## Mise en ligne
GitHub Pages, publié par `.github/workflows/pages.yml` à chaque `git push` :
- branche `main` : le site des amis ;
- branche `test` : la version d'essai, dans le sous-dossier `/test/`.

Les deux versions partagent la même base Supabase.

## Comptes
Pas d'inscription libre : l'administrateur crée les comptes dans Profil > « Comptes du groupe » (fonction Edge `supabase/functions/comptes`).

## Identification par photo
Fonction Edge `supabase/functions/identifier` (API Claude). Elle a besoin du secret `ANTHROPIC_API_KEY` (Supabase > Edge Functions > Secrets).
Plafonds : 4,90 $ par mois pour tout le groupe, 25 photos par jour et par membre (constantes en tête de `index.ts`). Au-delà, l'appli propose le choix manuel.
Si `data/especes.json` change, régénérer `supabase/functions/identifier/especes.ts` puis redéployer la fonction.
