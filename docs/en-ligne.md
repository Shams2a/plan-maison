# La version en ligne

Une copie de l'éditeur est servie par GitHub Pages sur <https://shams2a.github.io/plan-maison/>, à partir de la branche `gh-pages`. Ce sont de simples fichiers : il n'y a pas de serveur.

## Les données restent dans le navigateur

- Les plans, les PDF et les photos sont lus et enregistrés dans le navigateur du visiteur.
- La mesure d'audience d'openPlan3D, le partage, l'envoi vers d'autres logiciels, les images par IA et l'import par code sont coupés (`src/lib/works/online.ts`).
- La page porte une règle de sécurité (`vite.config.ts`) qui interdit au navigateur de contacter un autre site : même un oubli dans le code ne peut pas envoyer un plan.
- GitHub voit seulement qu'une page a été ouverte, comme tout hébergeur.

## Ce qui demande la version installée

Le bouton **Demander à Claude**, la connexion à Claude Desktop, donc le tracé d'un scan ou d'une photo par Claude, et la copie automatique des plans dans `mes-plans`.

## Publier une nouvelle version

Chaque changement poussé sur `main` est publié par `.github/workflows/en-ligne.yml`. Pour construire les fichiers soi-même : `node tooling/en-ligne.mjs /plan-maison`.
