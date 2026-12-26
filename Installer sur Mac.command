#!/bin/bash
# Double-click: gets what the editor needs into this folder, then starts it. Nothing is installed elsewhere on the Mac,
# except the "Plan maison" launcher that tooling/maison.mjs leaves on the Desktop. Safe to run again.
version=24.24.0
sum_arm64=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14
sum_x64=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272

stop() { printf '\n%s\n' "$1"; [ -t 0 ] && read -r -p "Appuyez sur Entrée pour fermer." _; exit 1; }

cd "$(dirname "$0")" || stop "Le dossier de Plan maison est introuvable."
[ -f package.json ] || stop "Ce fichier doit rester dans le dossier de Plan maison. Décompressez de nouveau le ZIP, puis recommencez."
clear 2>/dev/null
echo "Plan maison"
echo "La première fois, l'installation prend quelques minutes. Laissez cette fenêtre ouverte."

folder="$PWD/.node/v$version"
if [ ! -x "$folder/bin/node" ]; then
  echo; echo "1/3  Téléchargement de Node.js, le programme qui fait tourner l'éditeur…"
  # A Mac with an Apple chip also answers x86_64 when the Terminal runs under Rosetta.
  if [ "$(uname -m)" = arm64 ] || [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ]; then chip=arm64 sum=$sum_arm64; else chip=x64 sum=$sum_x64; fi
  rm -rf .node; mkdir -p .node/new || stop "Impossible d'écrire dans ce dossier. Déplacez-le dans Documents, puis recommencez."
  curl -fL --retry 3 --progress-bar -o .node/node.tar.gz "https://nodejs.org/dist/v$version/node-v$version-darwin-$chip.tar.gz" || stop "Le téléchargement a échoué. Vérifiez la connexion à Internet, puis recommencez."
  [ "$(shasum -a 256 .node/node.tar.gz | cut -d ' ' -f 1)" = "$sum" ] || stop "Le fichier reçu est abîmé. Recommencez."
  tar -xzf .node/node.tar.gz -C .node/new --strip-components 1 && mv .node/new "$folder" && rm .node/node.tar.gz || stop "Node.js n'a pas pu être décompressé. Vérifiez qu'il reste de la place sur le disque, puis recommencez."
fi
export PATH="$folder/bin:$PATH"
node -v >/dev/null 2>&1 || stop "Node.js ne démarre pas : il faut macOS 13.5 ou plus récent."

if ! cmp -s package-lock.json node_modules/.plan-maison-lock; then
  echo; echo "2/3  Téléchargement des composants de l'éditeur…"
  npm ci --no-audit --no-fund --loglevel=error || stop "Le téléchargement des composants a échoué. Vérifiez la connexion à Internet, puis recommencez."
  cp package-lock.json node_modules/.plan-maison-lock
fi

echo; echo "3/3  Démarrage…"
node tooling/maison.mjs || stop "Plan maison s'est arrêté. Le message ci-dessus dit pourquoi."
