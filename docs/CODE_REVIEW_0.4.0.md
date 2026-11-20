# Code Review — DockIoT 0.4.0

**Data:** 20/11/2026  
**Escopo:** código completo — main, preload, renderer, banco, descoberta, Smart TVs, Starlink, logs, testes, build, release e documentação.  
**Commit revisado:** `4c3071c` (`dev`, árvore limpa).  
**Skills usadas:** `requesting-code-review`, `security-best-practices` (Vue + frontend JS/TS), `electron-development`, `accessibility` (WCAG 2.2), `vue-best-practices`, `vue-testing-best-practices`, `nodejs-best-practices` e `ui-ux-pro-max` (UX, ícones e targets).  
**Evidências executadas:** `npm run check` (70 testes), `verify:a11y`, `verify:windows`, `verify:packaged`, `verify:linux:packaged`, `npm audit`, busca por sinks, teste real de Starlink e Roku (quando ligado). Segunda passada independente com o template de code review.

---

## 1. Veredito executivo

A base de segurança do Electron continua sólida e a Starlink foi integrada de forma local, somente leitura, com dados equivalentes aos do `starlink_grpc` do Home Assistant. Há, porém, **dois P0** que precisam ser corrigidos antes de qualquer release: a reconciliação Tuya pode apagar dispositivos/keys em uma resposta vazia ou parcial, e o `snapshotUrl` pode entregar credenciais de câmera ao renderer.

**Ready to merge?** **Não** — P0/P1 abertos.

| Prioridade | Quantidade | Itens principais                                                                                                                                                                                                                                                        |
| ---------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0**     | 2          | Tuya pruning destrutivo; `snapshotUrl` com credenciais no renderer                                                                                                                                                                                                      |
| **P1**     | 10         | Mapa de alertas Starlink errado; edição de Starlink vira `virtual`; Diagnóstico morto; offline obsoleto; bypass de `isPrivateHost`; crash de timers SSDP; BOM do go2rtc; controle de TVs não-Roku ausente; `streams:*` aberto para settings; redação de logs incompleta |
| **P2**     | 12         | Limite de resposta Starlink; estados de outage; cancelamento de scan; descrições SSDP sequenciais; logger pode impedir boot; Roku Limited; a11y/target size; testes de protocolo; `SECURITY.md`/docs; `probeDevice` ignora porta; histórico 0; DIAL genérico            |
| **P3**     | 15         | Arquivos grandes, timers, portas hardcoded, outages não exibidos, dead code, demos, poll duplicado, User-Agent, textos/tokens, semântica de listas                                                                                                                      |

---

## 2. O que está bem feito

- **Electron seguro:** `sandbox`, `contextIsolation`, sem `nodeIntegration`; navegação e `window.open` bloqueados; CSP com `object-src 'none'`, `base-uri 'self'` e `form-action 'none'` (`src/main/windows.ts:181-186`, `src/main/index.ts:98-118`, `src/renderer/index.html:4-9`).
- **Sem sinks de XSS:** busca por `v-html`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function` e `document.write` não encontrou ocorrências no renderer.
- **IPC novo com role gating:** `smarttv:discover` e `starlink:discover` são `MANAGE_ROLES`; `roku:info`/`roku:apps` usam escopo de `deviceId` (`src/main/ipc/index.ts:151-176`).
- **Segredos:** sessão/local keys Tuya e senhas de câmera ficam no main; `safeStorage` falha fechado; o renderer recebe apenas `hasPassword` (`src/main/services/secrets.ts:13-30`, `src/main/runtime.ts:298-320`).
- **Starlink local:** gRPC-Web em `192.168.100.1:9201`, sem nuvem/login, somente leitura; `get_status` + `get_history`, framing de 5 bytes, bps→Mbps e bps→bytes corretos (`src/main/services/starlink.ts:64-153`, `:270-284`, `:439-474`).
- **Dados ricos:** throughput, latência atual/5 min, queda atual/5 min, obstrução, potência, consumo de 15 min, outages, uptime, hardware/software e alertas (`src/main/services/starlink.ts:398-420`, `StarlinkPanel.vue:104-142`).
- **Descoberta multi-protocolo:** ONVIF, Roku/ECP, Samsung/LG/DIAL via SSDP e Google Cast/AirPlay via mDNS, com deduplicação por host (`smartTvDiscovery.ts:245-375`, `:379-443`).
- **Offline de mídia:** o painel esconde controle/apps e mostra “desligado” sem erros de timeout (`MediaPanel.vue:77-90`, `:238-266`).
- **Qualidade:** 70 testes, CI, ESLint/Prettier, smoke tests Windows/Linux, a11y no dock/settings e logs redigidos.

---

## 3. P0 — corrigir antes de qualquer release

### REV-01 — Reconciliação Tuya pode apagar todos os dispositivos e local keys

**Evidência:** `runSync` monta `devicesByHome` a partir de `homes ?? []` e `devices ?? []` (`src/main/services/tuyaCloud.ts:395-404`) e `request()` pode devolver `undefined` como sucesso (`:681-684`). A remoção percorre todos os Tuya existentes e remove qualquer um que não esteja em `matchedIds` (`:551-555`), sem confirmar que a conta foi lida por completo. A remoção chama `devicesRepo.remove()` diretamente, sem passar por `runtime.removeDevice()` (fechar janela, remover stream, layout).

**Impacto:** uma resposta vazia/parcial (mudança de API, falha de uma home, retorno transitório) apaga o catálogo Tuya inteiro, incluindo local keys criptografadas, sem confirmação. É perda de dados.

**Correção:** só reconciliar após leitura completa e autoritativa de todas as homes; exigir `devicesByHome.length > 0` ou confirmação explícita; rastrear sucesso por home; e remover via callback do runtime para limpar stream/janela/layout. Adicionar teste de resposta vazia/parcial.

### REV-02 — `snapshotUrl` entrega credenciais ao renderer

**Evidência:** `normalizeInput` sanitiza `streamUrl` (`src/main/runtime.ts:476-488`), mas não `snapshotUrl`. `toPublicDevice` devolve `snapshotUrl` cru (`:305`), `bootstrapFor` envia todos os dispositivos para qualquer janela (`:404-415`) e `broadcastDevices` envia a lista completa (`:433-435`). `runtime.snapshot` usa a URL crua (`:840-842`). Uma URL `http://user:pass@cam/snap.jpg` fica visível no renderer, contradizendo `SECURITY.md:26` (“renderer recebe apenas `hasPassword`”).

**Impacto:** credenciais de câmera ficam no DOM/renderer e são transmitidas a janelas de outros dispositivos. Um renderer comprometido (ou uma extensão de depuração) pode lê-las.

**Correção:** parsear/sanitizar `snapshotUrl` como `streamUrl`, remover userinfo do objeto público e montar a URL com credenciais apenas no main na hora do snapshot. Idealmente, enviar no `bootstrapFor` de janela de dispositivo apenas o dispositivo atual, não a lista inteira.

---

## 4. P1 — corrigir antes de ampliar a distribuição

### REV-03 — Mapa de alertas Starlink está errado

**Evidência:** `ALERT_NAMES` (`src/main/services/starlink.ts:10-20`) usa: 1 Aquecendo, 2 Throttle térmico, 3 Desligamento térmico, 4 Fonte térmica, 5 Motores presos, 6 Mastro inclinado, 7 Ethernet lenta, 8 Atualização, 10 Obstruído. O proto `SpaceX.API.Device.DishAlerts` real é: 1 `motors_stuck`, 2 `thermal_shutdown`, 3 `thermal_throttle`, 4 `unexpected_location`, 5 `mast_not_near_vertical`, 6 `slow_ethernet_speeds`, 7 `roaming`, 8 `install_pending`, 9 `is_heating`, 10 `power_supply_thermal_throttle`; `obstructed` pertence a `obstruction_stats`, não a `alerts`.

**Impacto:** o card mostra condições erradas — por exemplo, roaming vira “Ethernet lenta”, thermal shutdown vira “Throttle térmico”. O teste atual só valida `statusText`, então o erro passou.

**Correção:** remapear por nome do proto e adicionar fixture com cada campo 1–10.

### REV-04 — Editar uma Starlink a converte para `virtual`

**Evidência:** o save preserva `sourceType` apenas para câmera, mídia e Tuya; qualquer outra categoria vira `'virtual'` (`DeviceFormDialog.vue:377-383`). Starlink é `sourceType='starlink'` na categoria Rede; ao editar nome/local/porta, ela deixa de ser pollada pelo `StarlinkService` (`sync` filtra `starlink`) e o painel troca para `DevicePanel`. Também não há opção manual de Starlink no formulário; só a descoberta a cria (`DiscoveryPanel.vue:196-227`), então o “ajuste o IP no cadastro” do README não é possível.

**Impacto:** editar a Starlink quebra a integração silenciosamente.

**Correção:** preservar `starlink` (e qualquer source não-câmera) no save; adicionar opção “Starlink” no formulário com host; teste de edição.

### REV-05 — Botão “Diagnóstico” da Starlink é morto

**Evidência:** `StarlinkPanel.vue:79-82` chama `window.dockiot.app.openExternal`; esse canal é `MANAGE_ROLES` (`src/main/ipc/index.ts:255-257`), mas o painel roda em janela `device`. A promessa rejeita silenciosamente (o `void` não trata). O README documenta o botão (`README.md:243`).

**Impacto:** o usuário clica e nada acontece.

**Correção:** criar `starlink:open-diagnostics` com escopo de dispositivo e host validado, ou permitir `device` para uma URL de diagnóstico validada; tratar erro e mostrar toast.

### REV-06 — Card Starlink offline mantém “Online” e métricas obsoletas

**Evidência:** `statusLabel` prefere `telemetry.starlinkStatus` (`StarlinkPanel.vue:11-14`); em falha, `StarlinkService` marca `online=false` (`starlink.ts:424-430`), mas não limpa telemetria. O card mostra bolinha vermelha + “Online” + Mbps antigos. Não há “atualizado há”.

**Correção:** checar `device.status.online === false` primeiro; mostrar “Sem resposta”/esmaecer métricas; exibir `telemetry.updatedAt`/`lastSeenAt`.

### REV-07 — `isPrivateHost` é prefix-based e permite bypass

**Evidência:** `isPrivateHost('10.evil.com')` e `isPrivateHost('192.168.1.1@evil.com')` retornam `true` (`src/main/services/tuyaNet.ts:29-40`). Starlink interpola o host cru em `http://${host}:9201/...` (`starlink.ts:286-290`, `:450-452`); `smartTvDiscovery.fetchLocal` usa o mesmo check (`smartTvDiscovery.ts:127-135`). Em `192.168.1.1@evil.com`, o `URL` real é `evil.com`.

**Impacto:** uma janela admin comprometida ou uma resposta SSDP maliciosa pode direcionar o main para host público. Combinado com resposta sem limite, vira DoS/SSRF.

**Correção:** validar IPv4 literal com `net.isIPv4` e faixas privadas; rejeitar `@`, `:` e userinfo; para hostname, resolver e exigir todos os IPs privados; ou remover hostname.

### REV-08 — Timers SSDP podem lançar após socket fechado

**Evidência:** `ssdpSearch` agenda `send` em 1200/2600 ms (`smartTvDiscovery.ts:237-238`); `finish()` fecha o socket (`:190-203`). `socket.send` após `close()` lança `ERR_SOCKET_DGRAM_NOT_RUNNING`; o handler de `uncaughtException` mostra diálogo e encerra o app (`src/main/index.ts:184-194`).

**Impacto:** um erro de rede durante a descoberta pode derrubar o app.

**Correção:** guardar/limpar timers em `finish`, usar flag `closed`, try/catch no `send` e `unref()`.

### REV-09 — `npm run go2rtc:fetch` falha por BOM no JSON

**Evidência:** `resources/go2rtc-assets.json` começa com `EF BB BF` (BOM); `scripts/fetch-go2rtc.mjs:19-21` faz `JSON.parse(readFileSync(..., 'utf8'))`, que lança `Unexpected token '﻿'`. O Vite remove o BOM no import do app, então o bundle funciona, mas o script de release/preparação falha.

**Impacto:** quebra `go2rtc:fetch`, `verify:stream` e preparação de release em checkout limpo.

**Correção:** `content.replace(/^\uFEFF/, '')` antes do parse ou salvar sem BOM; adicionar smoke test do script.

### REV-10 — Controle de Smart TVs não-Roku não existe

**Evidência:** descoberta/cadastro para Samsung/LG/Android/Apple, mas o comando é recusado (`runtime.ts:646-648`) e o painel é status-only (`MediaPanel.vue:254-263`). O README diz “controle … próxima versão” (`README.md:392`).

**Impacto:** funcionalidade incompleta em relação à expectativa de “suporte”. Não é bug de segurança, mas é critério de aceite não atendido.

**Correção:** implementar adaptadores (Samsung/LG WebSocket + pareamento; Android Cast/ADB; Apple Companion/AirPlay) com logs e testes, ou comunicar claramente que é somente status.

### REV-11 — Host não validado na criação/test-input

**Evidência:** `normalizeInput` aceita host arbitrário para Smart TV/Starlink (`runtime.ts:448-511`); `devices:test-input` aceita host/porta de `dock`/`settings` (`ipc/index.ts:125-126`). TVs não-Roku são sondadas por TCP (`deviceMonitor.ts:211-225`).

**Impacto:** superfície de SSRF/scan interno a partir de janelas admin; limitado pelo role gating, mas defesa em profundidade.

**Correção:** validar private/.local na criação e no test-input; reutilizar o helper do Roku/Starlink.

### REV-12 — `streams:*` e `snapshot` abertos para settings podem expor MJPEG

**Evidência:** `streams:start/stop/offer` e `devices:snapshot` são `DEVICE_OR_SETTINGS`; `assertDeviceScope` só restringe `device` (`ipc/index.ts:128-130`, `:178-192`). Settings pode chamar `streams:start` para qualquer câmera e receber a URL MJPEG com usuário/senha (`runtime.ts:776-786`).

**Impacto:** amplia a exceção MJPEG além da janela do dispositivo.

**Correção:** restringir streams/snapshot a `DEVICE_ROLES` com escopo; settings não precisa.

### REV-13 — Redação de logs incompleta

**Evidência:** `redactLogText` cobre `user:pass@` e `Basic|Digest` (`logger.ts:15-19`), mas não `Bearer`, `Proxy-Authorization`, `token=`, `password=`, `key=`, `client-key`. O go2rtc redige por chunk (`go2rtc.ts:29-32`), então uma credencial dividida entre chunks pode escapar.

**Impacto:** futuros logs de pareamento Samsung/LG podem gravar tokens; logs do go2rtc podem vazar credenciais.

**Correção:** redigir todos os auth schemes e query keys sensíveis; bufferizar linhas antes de redigir; testes.

### REV-14 — Resposta Starlink sem limite de tamanho

**Evidência:** `fetchFrames` lê `response.arrayBuffer()` inteiro (`starlink.ts:473`); `readGrpcData`/`readFields`/`readVarint` não têm limite de corpo, frames, campos ou comprimento de varint (`:64-153`, `:270-284`).

**Impacto:** host comprometido/malicioso pode esgotar memória/CPU do main.

**Correção:** limite de ~1–5 MB, abortar acima, varint máximo 10 bytes, limite de frames/campos.

---

## 5. P2 — próximo ciclo

### REV-15 — Status Starlink ignora `outage`, `ready_states` e motivo do disablement

`DishGetStatusResponse.outage` (1014) e `ready_states` (1019) são ignorados (`starlink.ts:155-196`). Um dish sem satélites pode aparecer “Online” com latência `-1`; `disablementCode > 1` colapsa `NO_ACTIVE_ACCOUNT`, `IN_OCEAN`, `BLOCKED_COUNTRY`, etc. em “Desativado”. Derivar “Buscando satélites”, “Inicializando”, “Restrito (motivo)” e exibir o motivo.

### REV-16 — “Parar” não cancela o scan

`DiscoveryPanel.stop` só invalida a UI (`DiscoveryPanel.vue:138-147`); Roku `/24`, SSDP, mDNS, Tuya UDP e Starlink continuam no main. Um novo scan pode iniciar outro sweep concorrente. Adicionar `AbortController`/geração nos serviços e canal de cancelamento.

### REV-17 — Descrições SSDP sequenciais e dedup tardio

Após 4,6 s de SSDP, cada Samsung/LG/DIAL é descrito em série com timeout de 2,5 s (`smartTvDiscovery.ts:272-290`); respostas duplicadas são descritas antes do dedup. Em rede com muitos DIAL, o scan passa de dezenas de segundos. Deduplicar `(provider, host)` antes e limitar concorrência (2–4).

### REV-18 — `createDiagnosticsLogger` pode impedir o boot

`mkdirSync` está fora do try/catch (`logger.ts:25`); um userData somente leitura/cheio lança no construtor do runtime, contrariando “diagnóstico nunca derruba o app”. Envolver e cair para no-op.

### REV-19 — Roku Limited mantém botões habilitados

O aviso de Limited aparece (`MediaPanel.vue:206-213`), mas os botões usam apenas `:disabled="Boolean(busy)"` (`:216-330`) e `sendKey` só bloqueia offline (`:152-163`). O clique retorna 403. Desabilitar/ocultar o controle quando `limited`.

### REV-20 — Target size e live region

`.text-action` tem ~11–16 px de altura e sem padding (`MediaPanel.vue:747-756`, `StarlinkPanel.vue:306-315`), abaixo de 24×24 (WCAG 2.2 SC 2.5.8). O banner/results de scan não têm `role="status"`/`aria-live` (`DiscoveryPanel.vue:260-448`), então leitores de tela não anunciam “escaneando/concluído/N encontrados”.

### REV-21 — `verify:a11y` não audita MediaPanel/StarlinkPanel

`scripts/verify-a11y.mjs:70-96` audita dock e abas de settings, mas não abre janelas de dispositivo. Adicionar fixture de mídia/Starlink e auditar `.media-panel`/`.starlink-panel`.

### REV-22 — Testes de protocolo ausentes

Não há testes de gRPC-Web/`readGrpcData`, decode de status/history, mapa de alertas, bps→bytes, sync Tuya vazio/parcial, host validation, timers SSDP, redação/rotação do logger. O mapa de alertas errado passou no CI. Adicionar fixtures binárias e testes de componente.

### REV-23 — `SECURITY.md` desatualizado

Ainda lista `0.2.x` (`SECURITY.md:7`) e não menciona Starlink, Smart TVs, logs ou escopo read-only. Atualizar para 0.4.x.

### REV-24 — Docs/CHANGELOG/ARCH com claims que não batem

- `README.md:241-243` diz que o card mostra outages e que o Diagnóstico funciona; outages não aparecem e o botão está morto.
- `CHANGELOG.md:16,43` fala de exibição de outages e testes de cofre que não existem.
- `docs/CODE_REVIEW.md:8,327` ainda diz 0.2.4/58 testes (atual 70).
- `docs/ARCHITECTURE.md:331` cita `routerId` que pode não existir no proto (o teste real viu um campo 1040, mas o nome/semântica não foi confirmado).

### REV-25 — `probeDevice` Starlink ignora a porta configurada

`probeDevice` pega só `host` e chama `probeHost(host)` (`starlink.ts:356-358`), sempre usando 9201; “Testar conexão” falha se o dispositivo foi configurado em outra porta. Passar `port`.

### REV-26 — Histórico indisponível vira `0,0 MB`; latência pode ser `-1`

Se `get_history` falha, `downloadBytes15m/uploadBytes15m` ficam 0 e o card mostra `0,0 MB` (`starlink.ts:416-417`, `StarlinkPanel.vue:135`), parecendo consumo real. `pop_ping_latency_ms` pode ser `-1` e o card mostra “-1 ms”. Usar “n/d” e clampar negativos.

### REV-27 — DIAL genérico é rotulado como Android TV

Todo DIAL é `androidtv` (`smartTvDiscovery.ts:17,65,175-187`); DIAL também cobre soundbars/consoles/impressoras. Usar `manufacturer` da descrição para corrigir Samsung/LG ou rotular “Google Cast/DIAL”.

### REV-28 — CI usa Node 22 e não roda audit/verify

`.github/workflows/ci.yml:18-21` usa Node 22; o runtime é Node 24/Electron 45. Não roda `npm audit` nem `verify:*`. Alinhar Node e adicionar ao menos `verify:a11y`/smoke test empacotado em job Windows.

---

## 6. P3 — polimento e dívida

| ID     | Achado                                | Evidência                                                                                                                               | Correção                                     |
| ------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| REV-29 | Arquivos grandes                      | `runtime.ts` 1050, `windows.ts` 1066, `DeviceView.vue` 1236, `DeviceFormDialog.vue` 936, `DiscoveryPanel.vue` 837, `MediaPanel.vue` 761 | Extrair serviços/componentes                 |
| REV-30 | Timers de mídia sem cleanup           | `MediaPanel.vue:158,175`                                                                                                                | Guardar IDs e limpar em `onBeforeUnmount`    |
| REV-31 | Porta Starlink hardcoded              | `DiscoveryPanel.vue:206`                                                                                                                | Usar `STARLINK_GRPC_PORT`                    |
| REV-32 | `existingStarlink` booleano global    | `DiscoveryPanel.vue:40,242`                                                                                                             | Conjunto por host                            |
| REV-33 | `outages15m` coletado e não exibido   | `starlink.ts:420`; `StarlinkPanel.vue`                                                                                                  | Mostrar no rodapé/tooltip                    |
| REV-34 | `PREFERRED.media` morto               | `DevicePanel.vue:53`                                                                                                                    | Remover/reutilizar                           |
| REV-35 | Sem demos de mídia/Starlink           | `src/main/demo.ts`                                                                                                                      | Adicionar fixtures                           |
| REV-36 | `routerId`/`refresh()`/campos sem uso | `starlink.ts:171,332-335`, `roku.ts:265-268`                                                                                            | Remover ou documentar                        |
| REV-37 | User-Agent Roku 0.2.4                 | `roku.ts:434`                                                                                                                           | Usar versão do app                           |
| REV-38 | “Desligado” para qualquer offline     | `MediaPanel.vue:78-82`                                                                                                                  | “Sem resposta” quando não for power-off      |
| REV-39 | Cores hardcoded/textos 7,5–9 px       | `StarlinkPanel.vue:254-257`, `MediaPanel.vue:482-506`                                                                                   | Tokens e ≥10–11 px                           |
| REV-40 | Resultados de scan são divs           | `DiscoveryPanel.vue:320-435`                                                                                                            | `<ul>/<li>` ou `role=list`                   |
| REV-41 | Polling fixo offline                  | `roku.ts:17`, `starlink.ts:7`                                                                                                           | Backoff 10–30 s                              |
| REV-42 | Logs “blind TV” só resumem hosts      | `smartTvDiscovery.ts:433-441`                                                                                                           | Logar provider/descrição/dedup por candidato |
| REV-43 | `fetchLocal` sem limite de corpo      | `smartTvDiscovery.ts:127-141`                                                                                                           | Cap de descrição (ex.: 256 KB)               |

---

## 7. Segurança

- **Pontos fortes:** IPC role allowlist, CSP, sem sinks, segredos no main, `safeStorage` fail-closed, go2rtc pinado/checksum, Starlink read-only.
- **Críticos:** REV-01 (data loss), REV-02 (credentials).
- **Altos:** REV-07 (host bypass), REV-12 (stream scope), REV-14 (response DoS), REV-13 (redaction).
- **Médios:** SSDP spoofing/SSRF local, no body cap on Smart TV descriptions, logs containing LAN hostnames/IPs.
- **Auditoria:** `adm-zip` corrigido; restam 6 moderados da cadeia dev do electron-builder, sem correção não-major.

---

## 8. Acessibilidade

- `verify:a11y` passou em dock/settings; contraste `--d-faint` 5,01:1, `#9fc7ff` 10,56:1, `#ffb08c` 10,34:1, `#c3a6ff` 8,93:1.
- **Gaps:** target size de `.text-action` (REV-20), live region do scan (REV-20), cobertura dos painéis (REV-21), Roku Limited com botões ativos (REV-19), semântica de lista nos resultados (REV-40).

---

## 9. UX e produto

- A categoria **Mídia** está correta para Echo futuro; o Roku tem controle completo; as outras marcas são status-only e isso está explícito.
- **Problemas:** Diagnóstico morto (REV-05), offline obsoleto (REV-06), Starlink edit quebrando (REV-04), Limited com controles ativos (REV-19), scan não cancelável (REV-16), outages não exibidos (REV-33).
- **Melhoria:** mostrar no resultado da descoberta “controle completo” vs “somente status” de forma visual, não só no detalhe.

---

## 10. Arquitetura e manutenção

- `RokuService` e `StarlinkService` duplicam `start/stop/sync/schedule/poll` (`roku.ts:225-437`, `starlink.ts:292-437`); extrair um poll scheduler reduziria drift (ex.: `probeDevice` sem porta).
- `runtime.normalizeInput` conhece portas/padrões de Smart TV/Starlink; `DiscoveryPanel` conhece protocolos e cria dispositivos. Extrair `deviceFactory`/catálogo.
- Arquivos muito grandes (REV-29) continuam sendo o principal sinal de dívida.
- `DevicePanel` tem código morto para mídia (REV-34).
- `SmartTvDiscovery`/`Starlink` repetem validação de host/fetch; unificar.

---

## 11. Testes, CI e release

- 70 testes passam; typecheck/lint/format/build OK; smoke tests Windows/Linux 0.4.0 OK.
- **Lacunas:** P0/P1 sem regressão (Tuya vazio/parcial, snapshot com credenciais, alert map, Starlink edit, Diagnóstico, offline, host bypass, SSDP timer, BOM, redaction); protocolos Starlink/SSDP; componentes.
- CI usa Node 22 e não roda audit/verify (REV-28).
- `npm audit --omit=dev`: 0 produção; dev-chain moderada documentada.

---

## 12. Documentação

- README/ARCHITECTURE foram atualizados para Starlink e mídia, mas há claims de outages/Diagnóstico que não funcionam (REV-24).
- `SECURITY.md` desatualizado (REV-23).
- `CHANGELOG` menciona testes/coisas que não existem.
- `docs/CODE_REVIEW.md` antigo; este documento cobre 0.4.0.

---

## 13. Plano de ação

### Antes de release

1. **REV-01:** impedir prune Tuya em resposta vazia/parcial; rotear remoção pelo runtime; teste.
2. **REV-02:** sanitizar `snapshotUrl` e limitar o bootstrap de janela de dispositivo ao próprio device.
3. **REV-03:** corrigir mapa de alertas Starlink + fixtures.
4. **REV-04/05/06:** preservar `sourceType` Starlink, corrigir Diagnóstico e estado offline.
5. **REV-07/08/09:** host validation robusta, timers SSDP, BOM do go2rtc.
6. **REV-10:** decidir e comunicar controle de TVs não-Roku; se for implementar, começar por Samsung/LG.
7. **REV-12/13/14:** restringir streams a device, ampliar redaction, limitar resposta Starlink.
8. **REV-20/21/22:** target size/live region + a11y dos painéis + testes de protocolo.

### Qualidade contínua

9. REV-15/16/17/18/19/25/26/27/28.
10. REV-29..43.

---

## 14. Declined to judge

- **Assinatura/notarização:** depende de certificado do mantenedor.
- **Pareamento real Samsung/LG/Android/Apple:** sem hardware; não validado.
- **Firmware futuro Starlink:** decoder validado só contra `2026.11.12.cr91205`.
- **Valores SHA-256 do go2rtc:** não foram rebaixados/verificados contra upstream nesta revisão.
- **Auditoria da cadeia dev do electron-builder:** advisories moderados sem correção não-major.
- **Licenciamento de `bonjour-service`:** verificar política antes de distribuição pública.

---

## 15. Evidências complementares

- `npm run check`: 13 arquivos de teste, **70 testes**.
- `npm run verify:a11y`: dock/settings sem violações sérias/críticas.
- `npm run verify:windows`, `verify:packaged` (0.4.0 Windows) e `verify:linux:packaged`: OK.
- Starlink real: descoberta em `192.168.100.1`, `mini1_panda_prod1`, firmware `2026.11.12.cr91205`, status online, obstrução `0,22%`, histórico de 15 min e médias de 5 min.
- Starlink real (nova amostra): resposta de 597 bytes, `disablement_code=1`, sem outage e sem alertas; `ready_states` com campos 2–6 ativos e `cady` ausente, o que motivou usar 2–6 como prontidão.
- `npm audit`: `electron-builder`/`@electron/universal`/`minimatch` moderados (dev); `adm-zip` corrigido.
- Sinks: nenhuma ocorrência de `v-html`/`innerHTML`/`eval`/`new Function` no renderer.
- `resources/go2rtc-assets.json` começa com BOM `EF BB BF` (REV-09 confirmado).
- Contraste: `--d-faint` 5,01:1; `#9fc7ff` 10,56:1; `#ffb08c` 10,34:1; `#c3a6ff` 8,93:1.

---

## 16. Status das correções (pós-review)

Aplicado nesta rodada:

- **P0:** poda Tuya condicionada a leitura completa e não vazia, com remoção via runtime; `snapshotUrl` sanitizado, bootstrap/broadcast de janela de dispositivo limitados ao próprio device.
- **P1:** mapa de alertas Starlink corrigido por campo do proto; status com `outage`/`ready_states`; edição de Starlink preserva `sourceType`; cadastro manual de Starlink; Diagnóstico em canal com escopo; host IPv4 privado validado; timers do SSDP protegidos; BOM do go2rtc; `streams:*`/snapshot restritos a janelas de dispositivo; redação de logs ampliada; limites de resposta Starlink.
- **P2:** cancelamento de scan, descrições SSDP deduplicadas/paralelas, logger sem derrubar boot, Roku Limited com controles desabilitados, target size/live region, `verify:a11y` nos painéis, fixtures do decoder/alertas/sync Tuya, `SECURITY.md`/README/ARCH/CHANGELOG, `probeDevice` respeitando a porta, histórico indisponível como `n/d`, DIAL por fabricante, CI Node 24 + audit.
- **P3 executável:** cleanup de timers de mídia, porta da Starlink por constante, `existingStarlink` por host, outages exibidos, dead code de mídia removido, User-Agent versionado, “sem resposta”, tokens/tamanhos, semântica de lista, backoff offline e limite de descrição local.

Não executável nesta rodada (registrado em `PENDENCIAS.md`): controle real de Smart TVs não-Roku, validação em hardware, divisão dos arquivos grandes, demos permanentes, assinatura de código, jobs gráficos no CI, verificação manual dos SHA-256 do go2rtc e licença do `bonjour-service`.

Verificação após as correções: **85 testes**, `typecheck`, `build`, `verify:a11y` (incluindo mídia e Starlink) e `verify:windows`.
