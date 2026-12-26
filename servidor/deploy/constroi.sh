#!/bin/bash
# Testa e gera o servidor como um binário só, sem depender de nada do Linux onde vai rodar.
# Roda no GitHub Actions, da raiz do repositório. Uso: bash servidor/deploy/constroi.sh [versão]
set -euo pipefail
export MARE_VERSAO="${1:-teste}"
ALVO=x86_64-unknown-linux-musl
sudo apt-get update -qq && sudo apt-get install -y -qq musl-tools
rustup toolchain install stable --profile minimal --component rustfmt,clippy --target $ALVO --no-self-update
rustup default stable
cd servidor
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked --release --target $ALVO
BIN="target/$ALVO/release/mare-cega"
file "$BIN" | grep -qE 'static(ally|-pie) linked' || { file "$BIN"; echo "o binário não é estático"; exit 1; }
[ "$("$BIN" versao)" = "$MARE_VERSAO" ]
install -m 755 "$BIN" "${RUNNER_TEMP:-/tmp}/mare-cega"
ls -lh "$BIN"
