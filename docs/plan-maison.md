# Plan de maison : mode d'emploi

Version personnelle d'[openPlan3D](https://github.com/laanlabs/openPlan3D) (licence MIT), avec un mode travaux, l'import de PDF et un connecteur MCP qui connaît les travaux.

## Démarrer

Il faut [Node.js](https://nodejs.org) 24. Dans le dossier du projet :

```sh
npm ci            # la première fois seulement
npm run maison
```

Puis ouvrir <http://localhost:5173>. Tout reste sur l'ordinateur : le plan est gardé par le navigateur, et chaque enregistrement est aussi écrit dans le dossier `mes-plans/`. Les statistiques d'usage d'openPlan3D sont coupées.

## Partir d'un plan PDF

1. **Construire → Importer un plan**, choisir le PDF (ou une image), puis la page.
2. Le plan est placé comme s'il était au 1/100. Dans les propriétés de l'image de fond, **Ajuster au plan** : cliquer les deux bouts d'une cote connue et saisir sa vraie longueur.
3. Verrouiller l'image et tracer les murs par-dessus.

## Préparer les travaux

La barre en haut du plan, en 2D comme en 3D, change d'état :

- **Avant** : la maison actuelle.
- **Travaux** : tout à la fois. En jaune ce qui est à démolir, en rouge ce qui est à créer (convention des plans de permis).
- **Après** : le projet fini. Un mur dessiné ici est « à créer ». Un mur existant supprimé ici passe « à démolir », sans être perdu.

On peut aussi sélectionner un mur, une porte ou une fenêtre et choisir son statut dans les propriétés. Pour ne démolir qu'une partie d'un mur, le couper d'abord en deux.

**Quantités** donne les longueurs, surfaces et volumes. Les exports PNG, SVG, PDF, DXF et l'impression suivent l'état affiché.

Limites :

- Déplacer un mur existant le déplace aussi dans « Avant ». Pour déplacer une cloison dans le projet, la supprimer dans « Après » et en dessiner une nouvelle.
- Meubles, escaliers et poteaux n'ont pas de statut de travaux.
- Le plan ne sait pas quels murs sont porteurs.

## Modifier le plan avec un agent (MCP)

`npm run maison` doit tourner. Avec l'éditeur ouvert, les changements apparaissent en direct et s'annulent avec Ctrl+Z.

- **Claude Code** lancé dans ce dossier trouve le connecteur tout seul (`.mcp.json`). Ailleurs : `claude mcp add --transport http plan-maison http://localhost:5173/agent-bridge/mcp`
- **Autre client MCP** : adresse `http://localhost:5173/agent-bridge/mcp`, transport HTTP.

Le connecteur n'accepte que les programmes de cet ordinateur. Exemples de demandes : « Démolis la cloison entre la cuisine et le salon et donne-moi les quantités », « Ajoute une porte de 83 cm au milieu du mur de la chambre ».

Outils ajoutés à ceux d'openPlan3D : `get_works` (éléments marqués et quantités) et `set_work` (existant, à démolir, à créer). Le reste est décrit dans [agent-bridge.md](agent-bridge.md).

## Suivre les mises à jour d'openPlan3D

Nos ajouts sont dans `src/lib/works/`, avec de petits raccords dans le reste du code. Base : commit `41ae263` du 25 décembre 2026.
