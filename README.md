# Plan maison

Un éditeur gratuit pour dessiner sa maison, la voir en 3D et préparer des travaux. Vos plans restent sur votre ordinateur, sans compte à créer.

<p align="center">
  <img src="docs/images/plan.jpg" alt="Un plan importé, avec les murs créés par-dessus" width="49%">
  <img src="docs/images/travaux.jpg" alt="La maison en 3D, les murs à démolir en jaune et à créer en rouge" width="49%">
</p>

## Ce qu'on peut faire

- **Partir d'un plan** : un PDF d'architecte est lu directement, avec ses murs, ses portes et ses fenêtres. Un scan ou une photo est tracé par Claude.
- **Partir d'un scan LiDAR** d'iPhone (fichier RoomPlan), ou dessiner soi-même.
- **Préparer des travaux** : passer d'Avant à Après, voir ce qui est à démolir en jaune et à créer en rouge, avec les quantités.
- **Compléter la maison** : étages, escaliers, dalles, toits, plomberie, meubles et plans de coupe.
- **Demander à Claude** de modifier le plan avec une phrase.

## Essayer en ligne, sans rien installer

**[Ouvrir Plan maison](https://shams2a.github.io/plan-maison/)**

Vos plans restent dans votre navigateur : rien n'est envoyé sur un serveur. Vous pouvez importer un PDF, voir la maison en 3D et préparer des travaux. Seul Claude demande la version installée.

## Installation

Pour utiliser Claude, ou garder l'éditeur sur votre ordinateur. Comptez une dizaine de minutes, une seule fois. Il n'y a rien à taper.

1. [Téléchargez le fichier ZIP](https://github.com/Shams2a/plan-maison/archive/refs/heads/main.zip).
2. Décompressez-le. Sur Mac, double-cliquez dessus. Sur Windows, faites un clic droit, puis **Extraire tout**.
3. Placez le dossier `plan-maison-main` là où il restera, par exemple dans Documents.
4. Dans ce dossier, double-cliquez sur **Installer sur Mac** ou **Installer sur Windows**.

Votre ordinateur affiche un avertissement la première fois, car ce fichier n'est pas signé auprès d'Apple ou de Microsoft. Voici comment continuer.

**Sur Mac** (macOS 13.5 ou plus récent) :

1. Un message dit que le fichier ne peut pas être ouvert. Fermez-le sans le placer dans la corbeille.
2. Ouvrez **Réglages Système → Confidentialité et sécurité** et descendez jusqu'à **Sécurité**.
3. À côté du nom du fichier, cliquez sur **Ouvrir quand même**, puis confirmez avec votre mot de passe.

**Sur Windows** (10 ou 11) :

1. Si Windows dit qu'il a protégé votre ordinateur, cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.
2. S'il demande seulement s'il faut ouvrir le fichier, cliquez sur **Exécuter**.
3. Si le **Contrôle intelligent des applications** de Windows 11 bloque le fichier, il ne permet pas d'exception : utilisez la version en ligne.

Une fenêtre de texte montre l'avancement, puis l'éditeur s'ouvre dans votre navigateur. Laissez cette fenêtre ouverte pendant que vous travaillez : la fermer arrête l'éditeur.

**Les fois suivantes**, double-cliquez sur **Plan maison**, créé sur le Bureau.

## Premiers pas

1. Cliquez sur **Importer un plan** et choisissez votre PDF.
2. Vérifiez ce qui a été trouvé, puis cliquez sur **Créer les murs**.
3. Passez en **3D**, en haut de l'écran.
4. Choisissez **Après** et modifiez la maison : supprimez une cloison, ajoutez une porte.
5. Choisissez **Travaux** pour voir ce qui change, et **Quantités** pour les longueurs et les surfaces.

Comparez toujours les murs créés au plan d'origine. L'outil ne sait pas quels murs sont porteurs : faites-les vérifier avant de démolir.

Le [mode d'emploi](docs/plan-maison.md) détaille chaque fonction et ses limites.

## Utiliser Claude (facultatif, version installée)

- **Avec Claude Desktop et votre compte Claude** : double-cliquez sur `Plan maison.mcpb`, dans le dossier `tooling/claude-desktop`, puis sur **Installer**. Gardez Plan maison ouvert, mettez votre plan dans Téléchargements et demandez : « Transforme le plan "maison.pdf" en maison dans Plan maison ».
- **Dans l'éditeur** : le bouton **Demander à Claude** fonctionne avec une [clé API](https://platform.claude.com/settings/keys), facturée à l'usage.

Quand vous utilisez Claude, le contenu du plan est envoyé à Anthropic.

## Vos plans

Vos plans sont enregistrés dans votre navigateur : utilisez toujours le même, et n'effacez pas ses données pour `localhost`. Une copie de chaque plan est aussi écrite dans le sous-dossier `mes-plans`.

**Pour mettre à jour**, fermez la fenêtre de texte, téléchargez le nouveau ZIP et refaites l'installation. Vos plans restent dans le navigateur. Gardez l'ancien dossier `mes-plans` si vous tenez à ses copies.

La version en ligne et la version installée ne partagent pas leurs plans. Pour passer de l'une à l'autre : **Fichier → Télécharger le JSON**, puis **Fichier → Importer un JSON**.

## En cas de problème

| Message ou symptôme | Solution |
|---|---|
| « Le téléchargement a échoué » | Vérifiez la connexion à Internet, puis double-cliquez de nouveau sur le fichier d'installation. |
| « Le ZIP n'est pas décompressé » | Faites un clic droit sur le ZIP, puis **Extraire tout**, et ouvrez le nouveau dossier. |
| « Un autre programme occupe le port 47300 » | Redémarrez l'ordinateur, puis relancez Plan maison. |
| La page ne s'affiche plus | La fenêtre de texte a été fermée : double-cliquez sur **Plan maison**, sur le Bureau. |
| « Le dossier de Plan maison a été déplacé » | Ouvrez le dossier et double-cliquez de nouveau sur le fichier d'installation. |

Si vous préférez le terminal, avec [Node.js](https://nodejs.org/fr/download) 24 ou plus récent : `npm ci`, puis `npm run maison`.

## Licence

Plan maison est basé sur [openPlan3D](https://github.com/laanlabs/openPlan3D) et distribué sous [licence MIT](LICENSE).
