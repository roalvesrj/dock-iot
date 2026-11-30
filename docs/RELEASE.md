# Release do DockIoT

Processo obrigatório para gerar instaladores. Não pule a etapa do WSL.

## 1. Qualidade

```bash
npm run check
npm run build
```

Mudou o SVG ou o ícone? Rode `npm run icons` e commite `build/icon.png`, `build/icon.ico`, `build/tray.png`, `build/icons/` e `resources/icon.png`. O CI não regenera ícones.

## 2. Remover a versão anterior

Antes de gerar novos artefatos, limpe a versão anterior:

```bash
npm run release:clean        # Windows + Linux
# ou:
npm run release:clean:win
npm run release:clean:linux
```

Isso remove instaladores, blockmaps e arquivos de hash antigos de `release/` e `release/linux/`. Os scripts `dist:win` e `dist:linux:wsl` já executam a limpeza da plataforma correspondente. O app antigo **instalado** também deve ser desinstalado pelo usuário (Configurações do Windows → Aplicativos) antes de instalar a nova versão.

## 3. Validar Linux no WSL (antes de empacotar)

```bash
npm run test:linux
npm run verify:linux
```

- `test:linux` sincroniza o projeto para `~/.cache/dockiot-linux`, instala dependências com Node 24 do nvm e roda testes + build no Linux.
- `verify:linux` roda também `verify:events` e `verify:update` com GUI/headless no WSLg.
- **Não gere AppImage/DEB antes desta etapa.** Se o WSL não tiver Node/rsync/display, ajuste o ambiente e registre a evidência; não pule.

## 4. Empacotar

```bash
npm run dist:win
npm run dist:linux:wsl
```

Saídas:

- Windows: `release/DockIoT-<versão>-setup.exe`, `-x64-setup.exe`, `-arm64-setup.exe`
- Linux: `release/linux/DockIoT-<versão>-x86_64.AppImage`, `DockIoT-<versão>-amd64.deb`

## 5. Smoke tests dos pacotes

```bash
npm run verify:packaged
npm run verify:linux:packaged
```

O segundo comando rebuilda e testa o pacote Linux dentro do WSL.

## 6. Versão, changelog e hashes

1. `npm version <versão> --no-git-tag-version`
2. Atualize `CHANGELOG.md`
3. Gere SHA-256 dos instaladores e publique junto do release:

```powershell
Get-FileHash release\*.exe -Algorithm SHA256
Get-FileHash release\linux\*.AppImage,release\linux\*.deb -Algorithm SHA256
```

## 6.1 GitHub Actions

- `.github/workflows/ci.yml` roda em **todos os branches** e PRs: `npm run check` + `npm run build` em Ubuntu e Windows, auditoria de produção e, no Windows, `verify:a11y`, `verify:windows` e `verify:update`.
- `.github/workflows/release.yml` roda ao fazer **push na `main`**: empacota Windows x64/arm64 e Linux AppImage/DEB, baixa os artefatos, gera `SHA256SUMS.txt` e publica a release `v<versão>` com as notas do `CHANGELOG.md`.
- Se a tag da versão já existir, a publicação é ignorada; bump de versão é obrigatório para uma nova release.

## 7. Gate de publicação

- Artefatos gerados localmente são **release candidate (RC)**, não release pública.
- **Não publique release estável** enquanto houver pendência aberta que afete o escopo anunciado.
- Antes de publicar, revise `PENDENCIAS.md` e classifique cada item como:
  - **bloqueador** — corrigir antes de publicar;
  - **limitação conhecida** — pode ir no release notes, com texto explícito;
  - **roadmap** — não faz parte desta versão.
- Publicar só depois de: fluxo completo deste documento, `PENDENCIAS.md` revisado, hashes gerados e decisão explícita do mantenedor.
- Se for publicar antes do fim do roadmap, use **pré-release** (`0.5.0-rc.1` ou GitHub “pre-release”) e deixe as limitações no release notes.

## 8. Assinatura

Não há certificado configurado neste repositório. Não afirme que o build é assinado. Verifique os hashes publicados antes de instalar.

## Evidência 0.7.1 — 30/11/2026

- Stream go2rtc removido ao fechar a janela; teste unitário de `removeStream`.
- `npm run check`: 96 testes.
- `test:linux`/`verify:linux`: OK no WSL.
- `dist:win`/`dist:linux:wsl` + `verify:packaged`/`verify:linux:packaged`: OK.

## Evidência 0.7.0 — 25/11/2026

- Edição recarrega todos os campos; duplicação de card da mesma API.
- `npm run check`: 95 testes.
- `test:linux`/`verify:linux`: OK no WSL.
- `dist:win`/`dist:linux:wsl` + `verify:packaged`/`verify:linux:packaged`: OK.

## Evidência 0.6.1 — 25/11/2026

- Tipo de card movido para a etapa de campos e sugestão automática por caminhos.
- `npm run check`: 95 testes.
- `test:linux`/`verify:linux`: OK no WSL.
- `dist:win`/`dist:linux:wsl` + `verify:packaged`/`verify:linux:packaged`: OK.

## Evidência 0.6.0 — 25/11/2026

- Novos tipos de card Genérico/Clima/Chuva e busca/filtro de campos.
- `npm run check`: 95 testes.
- `npm run test:linux` e `npm run verify:linux`: OK no WSL.
- `npm run dist:win` e `npm run dist:linux:wsl`: instaladores 0.6.0.
- `npm run verify:packaged` e `npm run verify:linux:packaged`: OK.

## Evidência 0.5.1 — 25/11/2026

- Correção de UX: campos aparecem e erro de validação fica visível.
- `npm run check`: 94 testes.
- `npm run test:linux` e `npm run verify:linux`: OK no WSL (Node 24.22.0 / WSLg).
- `npm run dist:win` e `npm run dist:linux:wsl`: instaladores 0.5.1 gerados.
- `npm run verify:packaged` e `npm run verify:linux:packaged`: OK.

## Evidência 0.5.0 — 25/11/2026

- `npm run check`: 94 testes.
- `npm run test:linux`: OK (Node 24.22.0 no WSL).
- `npm run verify:linux`: OK (GUI/eventos no WSLg).
- `npm run dist:linux:wsl`: AppImage + DEB 0.5.0 gerados.
- `npm run verify:packaged`: OK.
- `npm run verify:linux:packaged`: OK.
