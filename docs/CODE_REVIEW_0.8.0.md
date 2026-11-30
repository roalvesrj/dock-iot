# Code Review — DockIoT 0.8.0

**Data:** 30/11/2026
**Base:** árvore de trabalho sobre `07734cc` (0.7.1), versão 0.8.0 ainda não commitada
**Escopo:** `src/main` (update service/assets), `src/preload`, `src/renderer` (dock, Sobre, modal), `src/shared`, scripts, `.github/workflows` (CI/release), testes e documentação.
**Método:** revisão manual guiada pelas skills `cabiros-especialista-qa-reviewer` e `requesting-code-review`, análise estática, `npm run check`, `npm run build`, `npm run verify:*`, `npm audit --omit=dev`, empacotamento Windows/Linux e smoke do pacote.

## Veredito

Feature de atualização entregue com **fail-closed** e sem P0. Os três P1 encontrados na revisão (checksum opcional, arquivos temporários órfãos, estado de plataforma incompatível) foram corrigidos e testados. O caminho de download real ainda não tem E2E automatizado (P2, registrado em `PENDENCIAS.md`), e assinatura de código segue externa.

**Ready to merge?** **Sim**, após o gate de qualidade/empacotamento registrado abaixo. A publicação de uma release real deve ser validada com a release de teste (PEN-25).

## O que está bem feito

- **Segredos e execução no main:** a verificação, o download, a validação de checksum e a abertura do instalador rodam no main; o renderer recebe apenas `UpdateStatus` (sem token, sem caminho de arquivo).
- **Fail-closed de integridade:** `SHA256SUMS.txt` é obrigatório; ausência, checksum inexistente ou divergência bloqueiam a instalação e o arquivo é descartado.
- **Rede restrita:** API e assets exigem HTTPS, host final na allowlist do GitHub, `redirect` validado no destino, timeout de verificação/download e limite de 300 MB.
- **Sem sink de XSS:** notas da release são renderizadas como texto (`white-space: pre-wrap`), sem `v-html`.
- **Acessibilidade:** pill do dock com `aria-label`/`title`, modal com `aria-label`, progresso com `role="progressbar"` + `aria-valuemin/max/now`, `role="status"`/`alert` nos estados e `prefers-reduced-motion` na animação.
- **Ciclo de vida:** timers `setInterval`/`setTimeout` com `unref`, `stop()` no shutdown, subscriptions do renderer limpas em `onBeforeUnmount`.
- **Sem strings mágicas de domínio:** fases em `UPDATE_PHASE`, repositório/URLs/intervalo em `src/shared/constants.ts`; canais IPC novos tipados em `src/shared/api.ts` + preload.
- **CI/release:** CI em todos os branches (Ubuntu + Windows) com auditoria e verificação GUI; release na `main` com artefatos, `SHA256SUMS.txt` e notas derivadas do `CHANGELOG.md`; tag existente não é republicada.

## P1 — corrigidos nesta revisão

- [x] **P1-01 — Checksum opcional permitia instalar sem integridade.**
  - Antes: release sem `SHA256SUMS.txt` apenas logava aviso e instalava.
  - Agora: `verifyChecksum` lança erro e a instalação é bloqueada; o workflow de release sempre gera `SHA256SUMS.txt`.
- [x] **P1-02 — Downloads interrompidos/inválidos e falha ao abrir o instalador deixavam arquivo no temp.**
  - Agora: `downloadAsset` remove o arquivo parcial em qualquer erro de rede/limite/checksum; `install()` remove o instalador quando `shell.openPath`/`spawn` falha.
- [x] **P1-03 — Plataforma sem instalador compatível caía em erro genérico e o estado `UNSUPPORTED` era inalcançável.**
  - Agora: `UnsupportedPlatformError` é lançado por `parseReleasePayload` e mapeado para `UPDATE_PHASE.UNSUPPORTED`, com texto próprio no Sobre/modal.

## P2 — próximos ciclos

- [~] **P2-01 — Download/checksum/abertura sem E2E automatizado.** `verify:update` cobre API, dock, modal, notas e axe; o download real exigiria release de teste e execução de instalador (UAC/SmartScreen). Registrado em **PEN-25**.
- [~] **P2-02 — Allowlist de CDN do GitHub pode envelhecer.** Cobre `github.com`, `objects.githubusercontent.com` e `release-assets.githubusercontent.com`; se o GitHub mudar o host, o download falha fechado. Registrado em **PEN-26**.
- [x] **P2-03 — Nome de arquivo `..`/`.` poderia apontar para o diretório pai.** `sanitizeFileName` agora cai no fallback `dockiot-update`.
- [~] **P2-04 — Redirecionamentos intermediários não são validados individualmente** (`redirect: 'follow'` + validação do host final). A cadeia é controlada pelo GitHub; aceito como defesa em profundidade a evoluir junto com PEN-26.
- [~] **P2-05 — Job GUI em runner Windows hospedado.** `verify:a11y`/`verify:windows`/`verify:update` rodam em `windows-latest`; acompanhar os primeiros builds para flakiness de display.
- [x] **P2-06 — `release:clean:linux` não limpava a saída nativa (`release/`) nem `SHA256SUMS.txt`.** Como o workflow usa `dist:linux` nativo, artefatos antigos podiam acumular. O script agora limpa `release/` e `release/linux`, incluindo blockmaps, `latest*.yml` e `SHA256SUMS*.txt`.
- [~] **P2-07 — Instalador universal `DockIoT-<v>-setup.exe` sem token de arquitetura.** A seleção prefere corretamente o setup x64/arm64 (bônus de arquitetura), mas o release publica um artefato extra. Pode ser filtrado no workflow no próximo ciclo.

## P3 — polimento e dívida

- [x] **P3-01 — Canal de evento quase idêntico ao de invoke** (`update:status` vs `updates:status`) → renomeado para `updates:status-changed`.
- [x] **P3-02 — `RELEASE_BODY.md` gerado no root** → adicionado ao `.gitignore`.
- [x] **P3-03 — Documentação** (`README`, `CHANGELOG`, `SECURITY`, `ARCHITECTURE`, `RELEASE`, `PENDENCIAS`) reflete checksum obrigatório, canais, CI e release.
- [~] **P3-04 — Notas da release em texto puro.** Seguro por não usar HTML; renderizar Markdown exigiria sanitizador dedicado.
- [~] **P3-05 — Limpeza de instaladores antigos no temp entre versões.** Arquivos ficam em `%TEMP%/dockiot-updates`; o SO limpa eventualmente.
- [~] **P3-06 — Assinatura/notarização** segue em **PEN-15** (depende de certificado externo).

## Cobertura de automação

- **Unitário (`updateAssets.test.ts`):** comparação de versão/prerelease, validação semântica de tag, seleção por SO/arquitetura (x64/arm64/ia32/arm, Windows/Linux/AppImage/macOS), rejeição de draft/prerelease/URL fora do GitHub, `UnsupportedPlatformError`, parsing de `SHA256SUMS`.
- **E2E (`verify:update`):** API local simulada → dock destaca versão → clique abre Configurações → Sobre → modal com notas → axe sem violações sérias/críticas.
- **Gaps aceitos:** download real + checksum + abertura do instalador (PEN-25); race entre auto-check e clique em instalar é tratada por guarda de estado (`checking`/`downloading`), mas não testada.

## Evidências executadas

- `npm run check`: **118 testes em 18 arquivos**, lint `--max-warnings=0`, Prettier ok.
- `npm run build`: ok.
- `npm run verify:update`: ok (dock, modal, notas, Sobre e axe do modal).
- `npm run verify:a11y`: ok em dock, 5 abas de Configurações e 4 janelas de dispositivo.
- `npm run verify:windows`: ok (dock, labels, maximizar/restaurar, fullscreen/Esc, pin, tamanhos).
- `npm run verify:events`: ok (borda, pílula, categoria, hold, som e notificação).
- `npm run verify:stream`: ok (WebRTC H.264 + snapshot).
- `npm run test:linux` e `npm run verify:linux` (WSLg): ok, incluindo `verify:events` e `verify:update`.
- `npm run dist:linux:wsl`: AppImage + DEB **0.8.0**; smoke do pacote Linux ok.
- `npm run dist:win` + `npm run verify:packaged`: instaladores x64/arm64 **0.8.0**; smoke do pacote Windows ok.
- `node scripts/release-body.mjs`: extrai a seção 0.8.0 do `CHANGELOG.md`.
- `npm audit --omit=dev --audit-level=high`: **0 vulnerabilidades**.

## Regras derivadas (para `AGENTS.md`)

- Atualização de software é **fail-closed**: sem integridade verificável, não instala.
- Download em background precisa remover artefato parcial em qualquer erro e nunca deixar executável órfão no temp.
- Canal de evento não pode ter nome quase idêntico ao de invoke; event = `*-changed`/`onX`, invoke = ação.
- Estado de domínio declarado na UI precisa ser realmente emitido pelo serviço (sem estado morto).
