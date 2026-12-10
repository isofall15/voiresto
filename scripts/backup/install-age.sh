#!/usr/bin/env bash
# Installe l'outil de chiffrement « age » sur un exécuteur GitHub (Linux), puis l'ajoute au PATH des étapes suivantes.
# Version et empreinte SHA-256 de l'archive officielle FIGÉES : le binaire est vérifié avant d'être extrait ou exécuté.
#
# Pour changer de version : relever l'empreinte de l'archive « age-vX.Y.Z-linux-amd64.tar.gz » sur la page de la
# version (dépôt FiloSottile/age, onglet Releases), puis modifier AGE_VERSION et AGE_SHA256 ENSEMBLE. Version et
# empreinte relevées le 10 décembre 2026 (v1.4.0, publiée le 1er décembre 2026).
set -euo pipefail

AGE_VERSION="1.4.0"
AGE_SHA256="63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd"

work="${RUNNER_TEMP:-$(mktemp -d)}"
archive="${work}/age.tar.gz"
destination="${work}/age-bin"

curl --fail --silent --show-error --location \
  "https://github.com/FiloSottile/age/releases/download/v${AGE_VERSION}/age-v${AGE_VERSION}-linux-amd64.tar.gz" \
  --output "${archive}"
echo "${AGE_SHA256}  ${archive}" | sha256sum --check

mkdir -p "${destination}"
tar -xzf "${archive}" -C "${destination}" --strip-components=1
"${destination}/age" --version

if [ -n "${GITHUB_PATH:-}" ]; then
  echo "${destination}" >> "${GITHUB_PATH}"
fi
