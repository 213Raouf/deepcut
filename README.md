# Deepcut

Blind test multijoueur construit à partir des playlists des joueurs, ou de leur profil musical. Cette version couvre la phase 1 (MVP) du cahier des charges.

## Démarrer

```bash
npm install
npm run dev:mock     # catalogue simulé : aucun compte, aucune clé, aucun accès réseau (demande ffmpeg)
npm run dev          # vrais catalogues Spotify, YouTube, Deezer
```

Ouvrir http://127.0.0.1:3000. Pour jouer à deux sur la même machine, ouvrir une fenêtre privée.

En production : copier `.env.example` vers `.env`, définir `APP_SECRET` et `PUBLIC_URL`, puis `npm run build && npm start`, ou `docker compose up --build`.

### En ligne gratuitement, pour tester

[Déployer sur Render](https://render.com/deploy?repo=https://github.com/213Raouf/deepcut) : `render.yaml` crée le serveur et un Redis, sans rien à configurer. Chaque envoi sur `main` met le site à jour. L'offre gratuite s'endort après 15 minutes sans joueur ; le réveil prend environ une minute.

### Démo sans serveur

`node demo/build.mjs` réunit l'interface et le serveur de jeu dans une seule page, `demo/dist/index.html` : adversaires robots, airs du domaine public synthétisés, aucun accès réseau.

## Carte des artistes et propositions

`shared/artists.json` contient la carte : environ 3 200 artistes, chacun situé d'après les gens qui l'écoutent (artistes proches et playlists publiques de Deezer). Le swipe, l'arbre, la mise en relation et les pièges du QCM s'en servent tous.

| Commande | Rôle |
| --- | --- |
| `npx tsx scripts/crawl.ts` | Collecte sur l'API publique de Deezer, une vingtaine de minutes, reprend là où elle s'est arrêtée |
| `npx tsx scripts/countries.ts` | Récupère les nationalités publiques des artistes sur Wikidata |
| `npx tsx scripts/build-model.ts --complet` | Reconstruit la carte utilisée par le jeu |
| `npx tsx scripts/build-model.ts && npx tsx scripts/evaluate.ts` | Mesure les propositions sur des playlists jamais vues |
| `npx tsx scripts/evaluate-quiz.ts` | Vérifie qu'on ne peut pas deviner une réponse sans connaître le son |

Derrière un proxy, ajouter `NODE_USE_ENV_PROXY=1` à la collecte.

## Ce qui est en place

- Salons par code ou lien, sans compte, de 1 à 8 joueurs, 3 playlists chacun. Reconnexion automatique.
- Import par lien : Spotify, YouTube, Deezer. Import par compte : Spotify.
- Import d'un compte entier, découpé en sections que le joueur active ou coupe : profil Deezer par lien (sans connexion), compte Spotify connecté, profil Last.fm (`LASTFM_API_KEY`). Un compte est échantillonné : 20 artistes, 10 albums et 8 playlists au plus, tirés au hasard.
- Profil musical sans compte : pays et scènes d'origine, puis artistes à swiper avec l'extrait de leur titre le plus connu. Les propositions s'adaptent à chaque réponse (`server/engine/taste.ts`).
- Partie rapide : « Mon style » réunit des joueurs aux goûts proches, « Mondial » tout le monde. 8 sons, QCM, score surtout à la vitesse (`server/engine/matchmaking.ts`).
- Fusion et dédoublonnage (ISRC, puis titre + artiste + durée).
- Mélange équilibré, goûts communs ou deep cut. Modes Classique et « Qui écoute ça ? ».
- Saisie tolérante avec suggestions, ou QCM. Bonus de rapidité et de série.
- Départ audio synchronisé, visualiseur, teinte tirée de la pochette, résumé de partie.

## Limites des services musicaux

| Service | Contrainte | Conséquence dans l'app |
|---|---|---|
| Spotify, OAuth | Mode développement : 5 utilisateurs déclarés, propriétaire de l'app abonné Premium | La connexion de compte sert aux tests entre amis ; le lien public est la voie principale |
| Spotify, API | `popularity` retiré, contenu limité aux playlists de l'utilisateur (février 2026) | La popularité vient du `rank` Deezer |
| Spotify, lien | Lecture de la page d'intégration, non documentée, environ 100 titres au plus | Peut casser sans préavis ; à faire valider au regard des conditions de Spotify |
| Deezer | 50 requêtes / 5 s par IP, extraits signés de courte durée | File d'attente, cache de 30 jours, extrait redemandé à chaque manche |
| Spotify, profil | Plus de lecture par lien ; titres phares d'un artiste retirés | Compte connecté obligatoire ; les titres des artistes suivis viennent de Deezer |
| Deezer, profil | Doit être public | Message explicite si le profil est privé |
| YouTube, liste | Sans clé, 15 vidéos par playlist | Définir `YOUTUBE_API_KEY` |
| YouTube, lecture | L'identifiant de la vidéo est visible par un joueur qui inspecte la page, et masquer le lecteur est contraire aux conditions de YouTube | Option « Sons rares via YouTube », à trancher avant une ouverture au public |

## Organisation

```
shared/            types et comparaison de textes, communs au client et au serveur
server/engine/     règles pures : fusion, tirage, score, déroulé d'un salon (room.ts)
server/providers/  Spotify, YouTube, Deezer
server/manager.ts  événements Socket.IO, droits, sauvegarde des salons
server/api.ts      sessions, OAuth, extraits et pochettes
app/, components/  interface Next.js
```

L'état d'un salon vit dans un seul processus Node. Avec `REDIS_URL`, il est sauvegardé et une partie reprend après un redémarrage. Pour plusieurs instances, il faudra router chaque salon vers la même (par code).

Avec `DATABASE_URL`, les parties terminées et les jetons OAuth chiffrés (AES-256-GCM) vont dans PostgreSQL. Le schéma se crée au démarrage.

Le profil musical suit la session du navigateur (cookie de 180 jours) : sans `DATABASE_URL` ni `REDIS_URL`, il disparaît au redémarrage. Les pays choisis peuvent révéler une origine : ils ne sont jamais envoyés aux autres joueurs, et « Effacer mon profil » supprime tout. À couvrir dans la politique de confidentialité avant une ouverture au public.

La file d'attente des parties rapides vit elle aussi dans un seul processus.

### Ajouter des artistes

Modifier `scripts/scenes.txt`, puis `npx tsx scripts/build-scenes.ts`. Le script associe chaque nom à l'artiste Deezer homonyme le plus suivi : vérifier les noms courants, une erreur d'homonyme est possible.

## Tests

```bash
npm test             # règles, textes, sources, chiffrement
npm run build && npm run test:e2e   # partie complète ; demande Playwright et ffmpeg
```

`TEST_REDIS_URL` et `TEST_DATABASE_URL` ajoutent le stockage réel et la reprise après arrêt brutal.
