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

- [ ] **P2-01** `eventSoundVolume: 0` vira 0,65 no clamp.
- [ ] **P2-02** Câmera Tuya não edita (save exige stream) e não reproduz.
- [ ] **P2-03** Snapshot MJPEG é buscado sem autenticação.
- [ ] **P2-04** Editar câmera RTSP/ONVIF apaga `snapshotUrl`.
- [ ] **P2-05** `WriteStream` do log do go2rtc sem handler de erro.
- [ ] **P2-06** Buffers/respostas sem limite em Dahua/ONVIF/descoberta.
- [ ] **P2-07** Janela de configurações 1140×800 sem clamp à área útil.
- [ ] **P2-08** Tema Graphite não altera as cores do Vuetify.
- [ ] **P2-09** Legibilidade, alvos < 24 px, scrollbars escondidas e reflow.
- [ ] **P2-10** `vue`, `vuetify` e `axe-core` não são dependências diretas.
- [ ] **P2-11** CI não roda `verify:*` e aceita warnings de lint.
- [ ] **P2-12** `safeStorage` não verifica backend `basic_text` no Linux.
- [ ] **P2-13** Endpoint devolvido pela Tuya não é validado.
- [ ] **P2-14** I/O síncrono no main (logger e snapshot).
- [ ] **P2-15** `toPublicDevice` pode devolver URL bruta se o parser falhar.
- [ ] **P2-16** DNS rebinding na API HTTP (risco conhecido/documentado).
- [ ] **P2-17** Semântica interativa e nomes acessíveis incompletos.
- [ ] **P2-18** Release sem assinatura e sem `verify:packaged` no CI.

## P3 — polimento e dívida

- [ ] **P3-01** Papéis IPC mais amplos que o necessário.
- [ ] **P3-02** Contratos duplicados/dead code (`windowBoundsSchema`, `fitContent`, `statusKind`, `findLanHost`, `installedForAutostart`).
- [ ] **P3-03** Races e reatividade em `PreferencesPanel`, `IntegrationFormDialog` e `DevicePanel`.
- [ ] **P3-04** UX: diagnóstico Tuya lista todos os dispositivos; `restoreOpenWindows` para no primeiro erro; `MediaPanel` reseta app selecionado.
- [ ] **P3-05** Acessibilidade: foco/aba, headings, `aria-pressed`, labels e erros por campo.
- [ ] **P3-06** Robustez: abort de ONVIF no stop, limites de SSDP/descoberta, XML do Roku, migração sem transação.
- [ ] **P3-07** Documentação desatualizada (`SECURITY.md`, README) e arquivos grandes.
- [ ] **P3-08** `lint:fix` e `--max-warnings=0`.

## Evidências executadas

- `npm run check`: passou (96 testes), com 40 warnings de lint.
- `npm run build`: passou.
- `npm run verify:a11y`: passou sem violações sérias/críticas nas telas auditadas; janela de câmera e diálogos não são auditados.
- `npm run verify:windows`: passou.
- `npm audit --omit=dev`: 0 vulnerabilidades; auditoria completa: 6 moderadas de dev.
