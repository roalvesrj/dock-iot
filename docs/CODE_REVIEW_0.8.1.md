# Code Review — DockIoT 0.8.1

**Data:** 30/11/2026
**Base:** `3dc5192` (0.8.0) → árvore de trabalho (0.8.1)
**Escopo:** `src/main/services/updateService.ts`, `updateAssets.ts`, `appImageUpdate.ts` (+ testes), `AboutPanel.vue`, `UpdateDialog.vue`, `.github/workflows/release.yml`, `scripts/generate-icons.mjs`, `electron-builder.yml`, `package.json`, `CHANGELOG.md`, `PENDENCIAS.md`, `docs/THIRD_PARTY.md`, `docs/ARCHITECTURE.md`, `README.md`, `docs/RELEASE.md`.
**Método:** revisão por subagent com a skill `requesting-code-review` + checklist da skill `cabiros-especialista-qa-reviewer`; análise do diff completo, inspeção do `.deb`/AppImage, `npm run check`, `npm run build`, `verify:update`, `verify:a11y`, `verify:windows`, `verify:events`, `verify:stream`, `test:linux`, `verify:linux`, empacotamento Windows/Linux e smoke dos pacotes.

## Veredito

Os dois problemas importantes encontrados na revisão (corrida do relançamento e fallback inviável) foram corrigidos, além do `fsync` e da limpeza por idade. Base de segurança e integridade da 0.8.0 permanece intacta. **Pronto para publicar após o gate final**; o único gap aceito é o E2E do self-update em AppImage real com FUSE (PEN-25).

## O que está bem feito

- **Substituição verificada antes de aplicar:** o SHA-256 é conferido em `downloadAsset` **antes** de `applyUpdate`; nada não verificado é renomeado sobre o AppImage.
- **Troca atômica e à prova de falha:** `replaceFileAtomically` copia ao lado, `chmod 755`, `fsync` e `rename` no mesmo diretório; em erro remove o temporário e preserva o AppImage atual. Coberto por testes de conteúdo, modo e sobra.
- **Relançamento determinístico:** o shell destacado espera o PID atual encerrar (`kill -0`) antes de `exec` do novo AppImage, eliminando a corrida com o lock de instância única. O app só encerra no evento `spawn`; se falhar, continua aberto e informa “Nova versão instalada; reabra…”.
- **Fallback corrigido:** não existe mais “abrir cópia do temp” (que não funcionaria com o lock ativo). Falha de troca vira erro acionável com link da release, sem apagar o AppImage atual.
- **Limpeza segura:** instaladores com mais de 1 h e sobras `.new-*` são removidos apenas em app empacotado, com erros isolados por arquivo e log da quantidade.
- **Ícones Linux:** `.deb` e AppImage instalam `hicolor/{16..1024}/apps/dockiot.png`; `Icon=dockiot` e `StartupWMClass=DockIoT` conferem.
- **Release fail-closed:** workflow publica só `x64`/`arm64` e valida que cada padrão esperado existe e está no `SHA256SUMS.txt` antes de publicar.

## Achados da revisão e tratativa

### Important — corrigidos

- [x] **P1-01 — Relançamento corria com o lock e encerrava mesmo se o filho falhasse.**
  - Correção: helper `while kill -0 "$1"; do sleep 0.2; done; exec "$2"`, `app.quit()` só no `spawn`, erro mantém o app aberto com mensagem de reabrir.
- [x] **P1-02 — Fallback “abrir cópia do temp” nunca aplicava a atualização; branch READY ignorava o self-update.**
  - Correção: removido o fallback inviável; falha de troca gera erro acionável; `install()` em READY passa por `retryReady()` → `applyUpdate`/relançamento.
- [x] **P1-03 — `rename` sem `fsync` podia expor arquivo parcial após queda de energia.**
  - Correção: `fsyncSync` no arquivo temporário antes do `rename`.

### Minor — corrigidos

- [x] **P2-01 — Limpeza de temp sem escopo/log e rodando em dev.** Agora só em app empacotado, arquivos com mais de 1 h, log de quantos foram removidos.
- [x] **P2-02 — Sobras `.new-*` órfãs.** `cleanupStagedAppImages` remove sobras antigas ao lado do AppImage no start, com teste.
- [x] **P2-03 — Teste não checava bit executável e limpeza.** Adicionadas asserções de modo (fora do Windows) e de limpeza de temporários.
- [x] **P2-04 — Cast de `process.env.APPIMAGE` e strings mágicas.** `selfUpdateAppImage` retorna `string | null`; launcher/script/nome em constantes.
- [x] **P2-05 — Texto “Instalador aberto” no AppImage.** Passou a “Atualização pronta” / “Abrir atualização” e nota neutra no modal.
- [x] **P2-06 — Docs desatualizados.** `ARCHITECTURE`, `README`, `CHANGELOG` e `RELEASE` descrevem substituição in-place, relançamento, limpeza e regeneração de ícones.
- [x] **P2-07 — Workflow sem assert de artefatos.** Adicionado passo que exige `x64`, `arm64`, AppImage e DEB, todos no `SHA256SUMS.txt`.

### Minor — aceitos

- [~] **P3-01 — Branch `applyUpdate` (self-update vs `openInstaller`) sem teste unitário.** Exigiria mock de `electron`/`spawn`; a parte de filesystem está testada e o fluxo Linux é validado no smoke. Mantido.
- [~] **P3-02 — E2E real do AppImage (FUSE/relançamento).** Depende de sessão Linux real; segue em **PEN-25**.

## Declined to judge

- Checksums do go2rtc (foram reconferidos à parte: win64, linux amd64 e mac arm64 batem com o upstream `v1.9.15`).
- Comportamento real de FUSE/symlink do AppImage e do `$APPIMAGE` (externo ao repositório; PEN-25).
- Hosts de CDN do GitHub e payload de `releases/latest` (PEN-26).
- SmartScreen/UAC dos instaladores (PEN-15).
- Fidelidade pixel a pixel ao print aprovado (sem referência de design; avaliados estrutura, axe e `verify:update`).
- Instaladores antigos locais em `release/` (estado de ambiente).

## Evidências executadas

- `npm run check`: **123 testes em 19 arquivos**, lint `--max-warnings=0`, Prettier ok.
- `npm run build`: ok.
- `npm run verify:update`: ok (dock, modal, notas, Sobre, axe sem violações sérias/críticas).
- `npm run verify:a11y`: ok em dock, 5 abas de Configurações e 4 janelas de dispositivo.
- `npm run verify:windows`, `verify:events`, `verify:stream`: ok.
- `npm run test:linux` e `npm run verify:linux` (WSLg): ok.
- `npm run dist:linux:wsl`: AppImage/DEB **0.8.1**; `.deb` com todos os tamanhos de ícone; smoke do pacote ok.
- `npm run dist:win` + `npm run verify:packaged`: instaladores **0.8.1**; smoke do pacote ok.
- go2rtc `v1.9.15`: `go2rtc_win64.zip`, `go2rtc_linux_amd64`, `go2rtc_mac_arm64.zip` com SHA-256 conferido.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilidades.

## Regras derivadas (para `AGENTS.md`)

- Relançar após atualização deve esperar o processo atual encerrar (lock de instância única); nunca usar atraso fixo.
- Atualização in-place precisa de `fsync` antes do `rename` e nunca apagar o binário atual em caso de falha.
- Limpeza de temporários deve ser por idade e restrita a app empacotado, para não apagar download em andamento de outra instância.
- Fallback de instalação não pode depender de abrir outra instância enquanto a atual está viva.
