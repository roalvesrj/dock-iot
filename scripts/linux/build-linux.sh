#!/usr/bin/env bash
#
# Empacotamento/testes Linux do DockIoT.
# Pode rodar nativamente no Linux ou ser chamado pelo wrapper scripts/linux.mjs
# a partir do Windows usando WSL.
#
# Variáveis:
#   DOCKIOT_SOURCE_DIR       projeto de origem (default: diretório atual)
#   DOCKIOT_LINUX_BUILD_DIR  cópia de build no Linux (default: ~/.cache/dockiot-linux)
#   DOCKIOT_OUTPUT_DIR       destino dos artefatos (default: $DOCKIOT_SOURCE_DIR/release/linux)
#
# Uso: bash scripts/linux/build-linux.sh [test|dist|verify|packaged|all]
set -euo pipefail

TASK="${1:-all}"
SOURCE_DIR="${DOCKIOT_SOURCE_DIR:-$(pwd)}"
BUILD_DIR="${DOCKIOT_LINUX_BUILD_DIR:-$HOME/.cache/dockiot-linux}"
OUTPUT_DIR="${DOCKIOT_OUTPUT_DIR:-$SOURCE_DIR/release/linux}"

log() {
  printf '\n[DockIoT/Linux] %s\n' "$*"
}

fail() {
  printf '\n[DockIoT/Linux] ERRO: %s\n' "$*" >&2
  exit 1
}

# nvm, quando disponível, evita depender do Node do Windows no PATH do WSL.
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  export NVM_DIR="$HOME/.nvm"
  # shellcheck disable=SC1090
  . "$NVM_DIR/nvm.sh"
  nvm use 24 >/dev/null 2>&1 || nvm use --lts >/dev/null 2>&1 || true
fi

# Remove caminhos do Windows (/mnt/c, /mnt/d...) do PATH para não executar
# binários .exe/npm shim do host por engano.
CLEAN_PATH=""
IFS=':' read -ra PATH_PARTS <<< "$PATH"
for part in "${PATH_PARTS[@]}"; do
  case "$part" in
    /mnt/*) ;;
    *) CLEAN_PATH="${CLEAN_PATH:+$CLEAN_PATH:}$part" ;;
  esac
done
export PATH="$CLEAN_PATH"

# WSLg expõe o display em /tmp/.X11-unix/X0, mas o DISPLAY não chega no shell
# não interativo. Sem isso, verify:events/verify:update falham no WSL.
if [ -z "${DISPLAY:-}" ] && [ -S /tmp/.X11-unix/X0 ]; then
  export DISPLAY=:0
fi

command -v node >/dev/null 2>&1 || fail "Node.js não encontrado no Linux. Instale Node 22.13+ (nvm recomendado)."
command -v npm >/dev/null 2>&1 || fail "npm não encontrado no Linux."
command -v rsync >/dev/null 2>&1 || fail "rsync não encontrado. Instale com: sudo apt install rsync"

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  fail "Node 22.13+ é necessário; encontrado $(node -v)."
fi

log "Node $(node -v) / npm $(npm -v)"
log "Origem: $SOURCE_DIR"
log "Build:  $BUILD_DIR"

[ -d "$SOURCE_DIR" ] || fail "Diretório de origem inexistente: $SOURCE_DIR"

mkdir -p "$BUILD_DIR"
log "Sincronizando fontes para o filesystem Linux..."
rsync -a --delete \
  --exclude node_modules \
  --exclude release \
  --exclude out \
  --exclude .tmp \
  --exclude .git \
  --exclude .agents \
  --exclude .claude \
  --exclude .opencode \
  --exclude 'docs/screenshots' \
  --exclude 'resources/bin' \
  "$SOURCE_DIR/" "$BUILD_DIR/"

cd "$BUILD_DIR"

if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  log "Instalando dependências Linux (npm ci)..."
  npm ci --no-audit --no-fund
else
  log "Dependências já instaladas; reutilizando node_modules."
fi

# npm 11+ pode bloquear install scripts por padrão. O electron-builder baixa
# uma cópia própria para empacotar, mas os testes via Playwright usam esta.
if [ ! -x node_modules/electron/dist/electron ]; then
  log "Baixando o binário do Electron para os testes..."
  node node_modules/electron/install.js
fi

if [ ! -x resources/bin/go2rtc ]; then
  log "Baixando go2rtc Linux para o pacote..."
  npm run go2rtc:fetch
fi

run_tests() {
  log "Testes unitários..."
  npm test
  log "Build de produção + typecheck..."
  npm run build
}

run_package() {
  log "Empacotando AppImage + DEB (x64)..."
  rm -f release/*.AppImage release/*.deb
  npx electron-builder --linux AppImage deb --x64

  mkdir -p "$OUTPUT_DIR"
  rm -f "$OUTPUT_DIR"/*.AppImage "$OUTPUT_DIR"/*.deb
  shopt -s nullglob
  local artifacts=(release/*.AppImage release/*.deb)
  [ "${#artifacts[@]}" -gt 0 ] || fail "Nenhum artefato Linux encontrado em $BUILD_DIR/release"
  cp -f "${artifacts[@]}" "$OUTPUT_DIR/"
  log "Artefatos copiados para $OUTPUT_DIR:"
  for artifact in "${artifacts[@]}"; do
    printf '  - %s\n' "$(basename "$artifact")"
  done
}

run_verify() {
  log "Verificação GUI/headless (verify:events)..."
  npm run verify:events

  log "Verificação GUI/headless (verify:update)..."
  npm run verify:update
}

run_packaged_verify() {
  log "Smoke test do app Linux empacotado..."
  DOCKIOT_EXECUTABLE=release/linux-unpacked/dockiot node scripts/verify-packaged.mjs
}

case "$TASK" in
  test)
    run_tests
    ;;
  dist)
    run_tests
    run_package
    ;;
  verify)
    run_tests
    run_verify
    ;;
  packaged)
    run_tests
    run_package
    run_packaged_verify
    ;;
  all)
    run_tests
    run_verify
    run_package
    run_packaged_verify
    ;;
  *)
    fail "Tarefa desconhecida: $TASK (use test, dist, verify, packaged ou all)"
    ;;
esac

log "Concluído: $TASK"
