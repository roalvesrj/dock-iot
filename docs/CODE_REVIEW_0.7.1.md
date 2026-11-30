# Code Review — DockIoT 0.7.1

**Data:** 30/11/2026
**Commit base:** `4182a28` (0.7.1)
**Escopo:** `src/main`, `src/preload`, `src/renderer`, `src/shared`, scripts, build, testes, docs e release.
**Método:** revisão manual guiada pelas skills do projeto, análise estática, `npm run check`, `npm run build`, `npm run verify:a11y`, `npm run verify:windows`, `npm audit`.

## Veredito

Base de segurança sólida, sem P0. Há 3 P1 que precisam ser corrigidos antes de ampliar a distribuição, além de P2 funcionais/de acessibilidade e P3 de dívida técnica.

## P1 — corrigir antes do merge

- [x] **P1-01 — Tokens em query string de `streamUrl`/`snapshotUrl` chegam ao renderer.**
  - Correção aplicada: `redactStreamUrl` remove parâmetros sensíveis, `toPublicDevice` não usa mais fallback bruto e `preserveRedactedUrl` mantém a URL real no main quando o formulário devolve a versão redigida.
- [x] **P1-02 — Eventos/status/telemetria/QR Tuya são transmitidos a todas as janelas.**
  - Correção aplicada: `WindowManager.broadcastToRoles`/`broadcastForDevice` + `eventReachesWindow`; status/telemetria/eventos vão para o dispositivo correto, Tuya/descoberta só para settings.
- [x] **P1-03 — Credenciais ONVIF podem ir para XAddr/redirect controlados pela câmera.**
  - Correção aplicada: `assertOnvifUrlAllowed` exige host privado, `redirect: 'manual'`, limite de 1 MB e validação do endereço de subscription.

## P2 — próximo ciclo

- [x] **P2-01** `eventSoundVolume: 0` vira 0,65 no clamp.
- [x] **P2-02** Câmera Tuya não edita (save exige stream) e não reproduz.
- [x] **P2-03** Snapshot MJPEG é buscado sem autenticação.
- [x] **P2-04** Editar câmera RTSP/ONVIF apaga `snapshotUrl`.
- [x] **P2-05** `WriteStream` do log do go2rtc sem handler de erro.
- [x] **P2-06** Buffers/respostas sem limite em Dahua/ONVIF/descoberta.
- [x] **P2-07** Janela de configurações 1140×800 sem clamp à área útil.
- [x] **P2-08** Tema Graphite não altera as cores do Vuetify.
- [x] **P2-09** Legibilidade, alvos < 24 px, scrollbars escondidas e reflow.
- [x] **P2-10** `vue`, `vuetify` e `axe-core` não são dependências diretas.
- [x] **P2-11** CI não roda `verify:*` e aceita warnings de lint.
- [x] **P2-12** `safeStorage` não verifica backend `basic_text` no Linux.
- [x] **P2-13** Endpoint devolvido pela Tuya não é validado.
- [x] **P2-14** I/O síncrono no main (logger e snapshot).
- [x] **P2-15** `toPublicDevice` pode devolver URL bruta se o parser falhar.
- [~] **P2-16** DNS rebinding na API HTTP — risco aceito/documentado em `PENDENCIAS.md` (PEN-22); mitigação completa exige cliente HTTP com DNS pinado.
- [x] **P2-17** Semântica interativa e nomes acessíveis incompletos.
- [~] **P2-18** Release sem assinatura — CI ganhou `verify:a11y`/`verify:windows`; assinatura/notarização depende de certificado externo (PEN-15).

## P3 — polimento e dívida

- [~] **P3-01** Papéis IPC reduzidos para settings em descoberta/API/links; `settings:update` mantido em dock+settings para compatibilidade com scripts de verificação.
- [x] **P3-02** Dead code removido (`windowBoundsSchema`, `fitContent`, `statusKind`, `findLanHost`, `installedForAutostart`, `streams.snapshot`).
- [x] **P3-03** Races e reatividade corrigidas em `PreferencesPanel`, `IntegrationFormDialog`, `DevicePanel` e `MediaPanel`.
- [x] **P3-04** UX: diagnóstico Tuya só Tuya; `restoreOpenWindows` continua após erro; `MediaPanel` preserva app selecionado.
- [~] **P3-05** Acessibilidade: headings, `aria-pressed`, labels, alvos e linha de dispositivo corrigidos; skip link e foco de aba ficam no backlog.
- [x] **P3-06** Abort de ONVIF no stop, limites de SSDP/descoberta, XML do Roku e migração transacional.
- [~] **P3-07** `SECURITY.md` atualizado; divisão dos arquivos grandes permanece em PEN-10.
- [x] **P3-08** `lint:fix` aplicado e `eslint --max-warnings=0`; regras de estilo conflitantes com Prettier desativadas.

## Pendências aceitas/estruturais

- **DNS rebinding em API HTTP** (PEN-22): a URL é validada por DNS antes do fetch, mas o fetch resolve novamente. Mitigação completa exige cliente HTTP próprio com IP pinado/SNI.
- **Assinatura/notarização** (PEN-15): exige certificado do mantenedor; não é executável neste repositório.
- **Divisão de arquivos grandes** (PEN-10): refatoração estrutural ampla, sem mudança de comportamento; mantida no backlog.
- **Câmeras Tuya**: reprodução local continua não suportada; o formulário agora salva nome/local/categoria e a janela mostra o motivo.
- **Skip link e foco de aba**: melhoria incremental de a11y no backlog (P3-05).
- **Validação Linux/WSL e pacote assinado**: exigem ambiente externo; seguem o gate de release do `AGENTS.md`.

## Evidências executadas

- `npm run check`: passou (96 testes), com 40 warnings de lint.
- `npm run build`: passou.
- `npm run verify:a11y`: passou sem violações sérias/críticas nas telas auditadas; janela de câmera e diálogos não são auditados.
- `npm run verify:windows`: passou.
- `npm audit --omit=dev`: 0 vulnerabilidades; auditoria completa: 6 moderadas de dev.
