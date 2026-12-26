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
- **Compléter la maison** : étages, escaliers, toit, plomberie, meubles et plans de coupe.
- **Demander à Claude** de modifier le plan avec une phrase.

## Essayer en ligne, sans rien installer

**[Ouvrir Plan maison](https://shams2a.github.io/plan-maison/)**

Vos plans restent dans votre navigateur : rien n'est envoyé sur un serveur. Vous pouvez importer un PDF, voir la maison en 3D et préparer des travaux. Seul Claude demande la version installée.

## Installation

Comptez une dizaine de minutes, une seule fois, sur Mac ou Windows.

### 1. Installer Node.js

Téléchargez la version **LTS** sur [nodejs.org](https://nodejs.org/fr/download) et installez-la comme n'importe quel programme. Il faut la version 24 ou une plus récente.

### 2. Télécharger Plan maison

[Téléchargez le fichier ZIP](https://github.com/Shams2a/plan-maison/archive/refs/heads/main.zip) et décompressez-le. Placez le dossier `plan-maison-main` là où il restera, par exemple dans Documents.

### 3. Ouvrir un terminal dans ce dossier

- **Mac** : ouvrez l'application **Terminal**, tapez `cd` suivi d'un espace, glissez le dossier dans la fenêtre, puis appuyez sur Entrée.
- **Windows** : ouvrez le dossier, cliquez dans la barre d'adresse en haut de la fenêtre, tapez `cmd`, puis appuyez sur Entrée.

### 4. Lancer

Tapez ces deux lignes, l'une après l'autre :

```sh
npm ci
npm run maison
```

Au bout de quelques minutes, l'éditeur s'ouvre dans votre navigateur sur <http://localhost:47300/editor>.

### Les fois suivantes

- **Mac** : double-cliquez sur **Plan maison.command**, créé sur le Bureau.
- **Windows** : refaites l'étape 3, puis tapez `npm run maison`.

Laissez la fenêtre du terminal ouverte pendant que vous travaillez. La fermer arrête l'éditeur.

## Premiers pas

1. Cliquez sur **Importer un plan** et choisissez votre PDF.
2. Vérifiez ce qui a été trouvé, puis cliquez sur **Créer les murs**.
3. Passez en **3D**, en haut de l'écran.
4. Choisissez **Après** et modifiez la maison : supprimez une cloison, ajoutez une porte.
5. Choisissez **Travaux** pour voir ce qui change, et **Quantités** pour les longueurs et les surfaces.

Comparez toujours les murs créés au plan d'origine. L'outil ne sait pas quels murs sont porteurs : faites-les vérifier avant de démolir.

Le [mode d'emploi](docs/plan-maison.md) détaille chaque fonction et ses limites.

## Utiliser Claude (facultatif)

- **Avec Claude Desktop et votre compte Claude** : double-cliquez sur `Plan maison.mcpb`, dans le dossier `tooling/claude-desktop`, puis sur **Installer**. Gardez Plan maison ouvert, mettez votre plan dans Téléchargements et demandez : « Transforme le plan "maison.pdf" en maison dans Plan maison ».
- **Dans l'éditeur** : le bouton **Demander à Claude** fonctionne avec une [clé API](https://platform.claude.com/settings/keys), facturée à l'usage.

Quand vous utilisez Claude, le contenu du plan est envoyé à Anthropic.

## Vos plans

Vos plans sont enregistrés dans votre navigateur : utilisez toujours le même, et n'effacez pas ses données pour `localhost`. Une copie de chaque plan est aussi écrite dans le sous-dossier `mes-plans`.

**Pour mettre à jour**, fermez la fenêtre du terminal, téléchargez le nouveau ZIP et refaites les étapes 2 à 4. Vos plans restent dans le navigateur. Gardez l'ancien dossier `mes-plans` si vous tenez à ses copies.

## En cas de problème

| Message ou symptôme | Solution |
|---|---|
| `npm` est introuvable | Installez Node.js (étape 1), puis rouvrez le terminal. |
| `Could not read package.json` | Le terminal n'est pas dans le bon dossier : refaites l'étape 3. |
| « La préparation a échoué » | Vérifiez que Node.js est en version 24 ou plus avec `node -v`, puis relancez `npm ci` et `npm run maison`. |
| « Un autre programme occupe le port 47300 » | Fermez l'autre programme, ou redémarrez l'ordinateur. |
| La page ne s'affiche plus | La fenêtre du terminal a été fermée : relancez Plan maison. |

## Licence

Plan maison est basé sur [openPlan3D](https://github.com/laanlabs/openPlan3D) et distribué sous [licence MIT](LICENSE).
