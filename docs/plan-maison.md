# Plan de maison : mode d'emploi

Basé sur [openPlan3D](https://github.com/laanlabs/openPlan3D) (licence MIT), avec un mode travaux, l'import de PDF et un connecteur MCP qui connaît les travaux.

## Démarrer

L'installation pas à pas est dans le [README](../README.md#installation). En bref, il faut [Node.js](https://nodejs.org) 24 ou plus récent et un terminal ouvert dans le dossier du projet :

```sh
npm ci
npm run maison
```

L'éditeur se prépare, puis s'ouvre dans le navigateur sur <http://localhost:47300/editor>. Un raccourci **Plan maison** est aussi créé sur le Bureau : les fois suivantes, un double-clic suffit. La fenêtre de terminal doit rester ouverte pendant l'utilisation ; la fermer arrête l'outil. Après une mise à jour des fichiers, le raccourci ferme lui-même l'ancienne version, prépare la nouvelle et l'ouvre.

L'éditeur rouvre toujours le dernier plan. Utiliser toujours le même navigateur, car c'est lui qui garde les plans ; une copie de chacun est écrite dans `mes-plans/`. Si le dossier est déplacé, relancer une fois le fichier d'installation. Une [version en ligne](en-ligne.md) existe aussi, sans Claude. Les statistiques d'usage d'openPlan3D sont coupées.

## Demander à Claude

Le bouton **Demander à Claude** ouvre une conversation à côté du plan. La première fois, il demande une clé API, à créer dans la [Console Claude](https://platform.claude.com/settings/keys). Elle est facturée à l'usage, à part d'un abonnement Claude, et le coût approximatif s'affiche sous la conversation. Les abonnements Max, Ultra et Team donnent des crédits API mensuels, à activer dans les réglages de facturation de claude.ai.

- Sélectionner un mur, puis demander « démolis ce mur ».
- Importer un plan, vérifier l'échelle, puis demander « retrace les murs du plan ». Toujours contrôler le résultat.
- Chaque modification s'annule avec Ctrl+Z (Cmd+Z sur Mac).

La clé est gardée dans `~/.config/plan-maison/claude-api-key`, lisible par ce seul compte. Les messages et le contenu du plan ouvert, y compris le document importé, sont envoyés à Anthropic à chaque demande. Claude ne peut ni ouvrir ni supprimer d'autres plans. Une conversation n'est pas conservée quand on ferme le panneau.

## Outils avancés

Certains outils sont masqués : étiquette de texte, poteaux, aimantation, liste des éléments, versions, surfaces, mini-carte, exports techniques et rendu par IA. **Afficher tous les outils**, en bas de la colonne de gauche, les fait revenir.

## Commencer un plan

Un plan vide propose trois départs : importer un plan, importer un scan ou dessiner. Un nouveau plan s'ouvre toujours en 2D et dans **Avant**.

**Avec un PDF d'architecte**, l'éditeur lit lui-même la feuille : l'échelle dans les cotes ou le cartouche, puis les murs, les portes, les fenêtres et le nom des pièces.

1. Choisir le fichier, puis la page s'il y en a plusieurs.
2. Un panneau dit ce qui a été trouvé. **Créer les murs** les dessine d'un coup, **Voir en 3D** montre la maison, **Annuler** revient en arrière.
3. Si l'échelle n'est pas lisible, cliquer les deux bouts d'une cote connue et saisir sa vraie longueur en mètres. **Plus tard** garde l'échelle 1/100 ; elle se règle ensuite avec **Ajuster au plan**, dans les propriétés de l'image de fond.
4. Comparer les murs à la feuille derrière, et corriger à la main ou avec Claude.

**Avec un scan, une photo ou une image**, il n'y a pas de traits à lire : Claude regarde la feuille et trace, voir [Transformer un plan en maison avec Claude](#transformer-un-plan-en-maison-avec-claude). On peut aussi suivre les murs à la main.

Limites de la lecture automatique : les murs dessinés d'un seul trait et les murs courbes ne sont pas reconnus, les hauteurs ne figurent pas sur un plan (2,80 m par défaut, modifiable ensuite), et les meubles et escaliers ne sont pas repris. Un PDF qui ne contient qu'un scan se traite comme une photo. Une photo prise de biais n'est pas redressée, seulement tournée : photographier bien à plat au-dessus de la feuille, ou scanner.

Les murs se placent au centimètre. Ils s'accrochent aux murs et aux angles déjà dessinés, et un mur droit s'aligne sur les autres angles. Taper un nombre pendant le tracé fixe la longueur.

Les longueurs et les surfaces sont mesurées entre les murs, comme avec un mètre. Pour mesurer d'axe en axe : **Paramètres → Cotes**.

Un scan LiDAR d'iPhone s'importe avec **Construire → Importer RoomPlan** (fichier .json ou .zip).

## Préparer les travaux

La barre en haut du plan, en 2D comme en 3D, change d'état :

- **Avant** : la maison actuelle.
- **Travaux** : tout à la fois. En jaune ce qui est à démolir, en rouge ce qui est à créer (convention des plans de permis).
- **Après** : le projet fini. Un mur dessiné ici est « à créer », un mur supprimé passe « à démolir ». Un mur, une porte, un escalier ou un meuble déplacé ici garde sa place d'origine dans **Avant**. Le remettre à sa place annule les travaux.

On peut aussi sélectionner un mur, une porte, une fenêtre, un escalier ou un poteau et choisir son statut dans les propriétés. Pour ne démolir qu'une partie d'un mur, le couper d'abord en deux.

Un niveau ajouté dans « Après » compte entièrement comme des travaux : il n'apparaît pas dans « Avant » et ses murs sont dans les quantités. Un niveau existant supprimé dans « Après » est à démolir : il reste dans la liste, vide, parce qu'il existe dans « Avant ».

**Quantités** donne les longueurs, surfaces et volumes. Les exports PNG, SVG, PDF, DXF et l'impression suivent l'état affiché.

Limites :

- Changer l'épaisseur ou la hauteur d'un mur dans « Après » compte comme le démolir et le refaire.
- Couleurs, sols et noms de pièces sont communs à « Avant » et « Après ».
- Corriger « Avant » après avoir déplacé un mur dans « Après » ne corrige pas le nouveau mur.
- Les meubles déplacés ou retirés ne sont pas comptés dans les quantités.
- Le plan ne sait pas quels murs sont porteurs.

## Dessiner une dalle

**Construire → Dessiner une dalle**, puis choisir le type : terre-plein, plancher, mezzanine, terrasse ou trémie.

- Cliquer chaque angle, comme pour un mur : le tracé accroche les murs, et on peut taper une longueur. La zone se remplit au fur et à mesure.
- Pour finir, cliquer sur le premier point, double-cliquer ou appuyer sur Entrée. Retour arrière enlève le dernier angle, Échap abandonne.
- Les propriétés règlent l'épaisseur, la hauteur du dessus, la structure (béton ou bois), le revêtement et le statut de travaux.
- Glisser un angle change la forme, glisser le milieu déplace la dalle avec ses trémies.
- Une **trémie** est un trou. Elle perce les dalles posées à la même hauteur qu'elle et, à hauteur 0, le plancher du niveau.
- Une **mezzanine** est en pointillés sur le plan. Ses propriétés donnent la hauteur libre dessous.
- **Quantités** donne les surfaces à créer, à démolir et en place, et le volume quand la dalle est en béton. Les dalles apparaissent en 3D, dans les coupes et dans les exports.

Une dalle ne suit pas un mur qu'on déplace : il faut glisser ses angles. L'épaisseur, la portée et l'ouverture d'une trémie dans un plancher existant sont à faire valider par un professionnel.

## Tracer la plomberie

**Construire → Dessiner un tuyau**, puis choisir eau froide (bleu), eau chaude (rouge) ou évacuation (brun) et le diamètre.

- Cliquer au départ, à chaque coude, puis double-cliquer pour terminer. Entrée ou Échap terminent aussi, Retour arrière enlève le dernier coude.
- Le tracé longe les murs et accroche les éviers, la douche, les symboles de plomberie et les tuyaux du même type.
- **Vertical** place en un clic une colonne du sol jusqu'au niveau du dessus, à travers le plancher, ou jusqu'au plafond s'il n'y a rien au-dessus. Elle apparaît comme un rond sur le plan, et en pointillés au niveau du dessus pour continuer le tracé. Si le niveau du dessus est ajouté après, sélectionner la colonne et cliquer **Prolonger jusqu'à l'étage du dessus**.
- Une évacuation tracée à plat reçoit une pente de 2 cm par mètre. La pente se change dans ses propriétés.
- Déplacer un mur, un évier ou une douche emmène les tuyaux qui le longent ou s'y raccordent. Dans « Après », l'ancien tracé est à déposer et le nouveau à poser.
- Un triangle orange signale un tuyau devant une porte ou une fenêtre, et une évacuation qui descend de moins de 1 cm par mètre ou qui remonte. La liste est dans **Quantités**.
- Sélectionner un tuyau pour déplacer ses coudes, changer son diamètre, ses hauteurs ou son statut de travaux.
- Le bouton **Plomberie**, en haut du plan, masque ou affiche les tuyaux, en 2D, en 3D et dans les exports.
- **Quantités** donne les mètres à poser, à déposer et en place, par diamètre, parties verticales comprises.

En 3D, les tuyaux fins sont grossis pour rester visibles, et se devinent à travers les murs. C'est un tracé : ni pression, ni débit, ni conformité aux normes. Un plombier confirme les diamètres et les pentes.

## Ajouter un toit

Trois clics : **Construire → Ajouter un toit**, choisir la forme, **Terminé**. Le contour des murs extérieurs, la hauteur et les bords sont remplis tout seuls, et la 3D s'ouvre aussitôt. Les maisons en L ou en T sont prises en compte.

- **Formes** : 2 pans, 4 pans, 1 pan, plat, demi-croupe, mansardé.
- **Mezzanine ou étage partiel** : un seul toit part des murs de l'étage et redescend jusqu'aux murs du dessous. La pente monte toute seule s'il le faut pour passer au-dessus de l'étage. Si la forme choisie ne le permet pas, chaque partie reçoit son toit, le plus bas étant posé contre le mur.
- **Hauteurs** : gouttières, faîtage, pente et débord se tapent dans la barre, mesurés depuis le sol du rez-de-chaussée. La pente suit le faîtage, et l'inverse. Dans un **plan de coupe**, glisser le point bleu d'une gouttière ou celui du faîtage. La coupe donne aussi la hauteur libre et colore les zones sous 1,80 m.
- **Étage ajouté ou mur déplacé après coup** : si une partie de la maison n'a plus de toit, la barre le signale. **Couvrir toute la maison** refait le toit en un clic.
- **+ Un autre toit** couvre une partie qui n'en a pas. Quand tout est couvert, il permet de tracer un contour à la main, angle par angle.
- Un mur trop haut est coupé au ras du toit à l'affichage, un mur trop bas monte jusqu'à lui. Le plan n'est pas modifié. Les murs de moins de 1,50 m (terrasse, muret) ne portent pas de toit.
- **Régler les bords**, pour les cas particuliers : sur le plan, un clic sur un bord le change (gouttière, pignon, contre un mur), un glissé le déplace.
- Déplacer un mur extérieur déplace le bord du toit posé dessus.
- **Toits**, en bas à droite de la 3D, les masque pour voir l'intérieur.
- Dans « Après », un toit changé ou supprimé est à déposer et le nouveau à créer. Un niveau ajouté au-dessus emporte le toit.
- **Quantités** donne la surface de couverture, mesurée le long de la pente, débords compris.
- Pour le modifier plus tard, cliquer sur le toit dans la vue 3D, ou sur **Modifier le toit** (en bas à droite de la 3D, ou dans **Construire**). Un toit posé avec une version plus ancienne reste tel quel tant qu'on ne le modifie pas.

Limites : un contour avec à la fois des côtés en biais et un angle rentrant ne peut pas être fermé, l'outil le dit et dessine un toit plat. Il n'y a ni charpente, ni lucarne, ni fenêtre de toit. C'est un dessin : la charpente et les charges sont à voir avec un professionnel.

## Voir la maison en coupe

**Construire → Plan de coupe** ouvre aussitôt une coupe au milieu de la maison. Le plan reste à gauche, la coupe est à droite.

- **Déplacer la coupe** : glisser la poignée bleue sur le plan. La partie grisée du plan est derrière vous, elle n'est pas dessinée.
- **En longueur, En largeur** : les deux coupes toutes prêtes. **Façades** montre la maison de l'extérieur ; l'avant est le bas du plan.
- **Tracer ma ligne** : cliquer d'un côté de la maison, puis de l'autre. Glisser une lettre fait pivoter la ligne.
- **Regarder dans l'autre sens**, ou un clic sur une lettre, retourne la vue.
- Passer la souris sur un élément le montre des deux côtés. Un clic l'ouvre dans les propriétés.
- **Meubles** est décoché au départ. Les appareils sanitaires restent toujours visibles.
- **Avant, Travaux, Après** changent aussi la coupe, avec les mêmes couleurs.
- **PDF** donne une page à l'échelle, **Image** un PNG.

### Les tuyaux dans la coupe

Chaque tuyau porte un numéro, le même sur le plan, sur la coupe et dans le tableau. Le tableau donne l'eau, le diamètre, la longueur, la hauteur au-dessus du sol de l'étage, la pente et ce que le tuyau relie. Il est aussi dans le PDF et l'image.

- Un tuyau en pointillé est caché derrière un mur ou un appareil. Un tuyau situé derrière vous n'est pas dessiné : son numéro est signalé en haut de la coupe.
- La pente est celle de la plus longue partie du tuyau. Un tiret dans la colonne « Relie » veut dire que ce bout ne touche ni appareil ni autre tuyau.
- Agrandir avec **+** écarte les numéros quand ils sont serrés.

Les coupes sont enregistrées avec le plan, les façades sont recalculées à chaque fois.

La coupe suit les hauteurs du plan : hauteur des murs dans leurs propriétés, hauteur des étages et épaisseur des planchers dans les réglages d'étage. Sans épaisseur renseignée, l'espace entre deux étages est rempli. Fondations et charpente ne sont pas dessinées.

## Transformer un plan en maison avec Claude

Claude passe par votre abonnement, sans clé API. Plan maison doit être ouvert dans le navigateur.

**Claude Desktop, une seule fois** : double-cliquer sur `tooling/claude-desktop/Plan maison.mcpb`, puis **Installer**. Si le double-clic n'ouvre rien, glisser le fichier dans **Réglages → Extensions** de Claude Desktop.

Ensuite, mettre le plan dans Téléchargements, sur le Bureau ou dans Documents, et demander par exemple :

> Transforme le plan « Plan RDC.pdf » en maison dans Plan maison.

Claude pose la feuille, lit les cotes, trace les murs, les portes, les fenêtres et nomme les pièces. L'éditeur recale chaque mur sur les traits de la feuille, refuse ceux qu'il n'y voit pas et signale les points douteux. Si le plan est déjà importé dans l'éditeur, il suffit de dire « retrace le plan ouvert ». Chaque étape s'annule avec Ctrl+Z. Toujours comparer le résultat à la feuille.

Sur un Mac, le système peut demander une fois si le Terminal a le droit de lire le dossier Téléchargements : accepter.

## Utiliser un autre agent (MCP)

`npm run maison` doit tourner. Avec l'éditeur ouvert, les changements apparaissent en direct et s'annulent avec Ctrl+Z. Le bouton **Demander à Claude** n'en a pas besoin.

- **Claude Desktop** : l'extension ci-dessus.
- **Claude Code** lancé dans ce dossier trouve le connecteur tout seul (`.mcp.json`). Ailleurs : `claude mcp add --transport http plan-maison http://localhost:47300/agent-bridge/mcp`
- **Autre client MCP** : adresse `http://localhost:47300/agent-bridge/mcp`, transport HTTP.

Le connecteur n'accepte que les programmes de cet ordinateur, et ne lit que des PDF et des images. Exemples de demandes : « Démolis la cloison entre la cuisine et le salon et donne-moi les quantités », « Ajoute une porte de 83 cm au milieu du mur de la chambre ».

Outils ajoutés à ceux d'openPlan3D : `get_works` (éléments marqués et quantités), `set_work` (existant, à démolir, à créer), `view_plan` (une image du plan), `import_plan` (poser un PDF ou une image), `set_plan_scale` (échelle et redressement) et `trace_plan` (murs, ouvertures et pièces, contrôlés sur la feuille). Le reste est décrit dans [agent-bridge.md](agent-bridge.md).

## Suivre les mises à jour d'openPlan3D

Nos ajouts sont dans `src/lib/works/`, avec de petits raccords dans le reste du code. Base : commit `41ae263` du 25 décembre 2026.
