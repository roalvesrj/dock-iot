# Code Review — DockIoT 0.2.3

**Data:** 20/11/2026
**Escopo:** código completo (main, preload, renderer, banco, serviços, build/release, docs)
**Método:** revisão manual guiada pelas skills `requesting-code-review`, `security-best-practices` (referências Vue + frontend JS/TS), `electron-development`, `accessibility` (WCAG 2.2), `vue-best-practices` e `ui-ux-pro-max`; verificação empírica com `npm audit`, cálculo de contraste, busca por sinks perigosos, build, testes e smoke tests.
**Commit revisado:** `5c92a9f` (branch `dev`, árvore limpa)

> **Status em 0.4.0:** os itens P0–P3 desta revisão foram aplicados, exceto a divisão estrutural dos arquivos grandes (ARCH-01), que segue como refatoração de acompanhamento. A revisão corrente está em `docs/CODE_REVIEW_0.4.0.md` e as pendências não executáveis em `PENDENCIAS.md`.
>
> **Status em 0.7.1:** os P1/P2/P3 do review corrente foram tratados em `docs/CODE_REVIEW_0.7.1.md`; os itens externos/estruturais aceitos estão em `PENDENCIAS.md`.
>
> **Status em 0.8.0:** a feature de atualização pelo GitHub foi revisada em `docs/CODE_REVIEW_0.8.0.md`; P1 corrigidos, P2 de download real/CDN aceitos em `PENDENCIAS.md` (PEN-25/PEN-26) e assinatura segue em PEN-15.
>
> **Status em 0.8.1:** as correções de UI, ícones Linux e self-update do AppImage foram revisadas em `docs/CODE_REVIEW_0.8.1.md`; os dois P1 do review (corrida do relançamento e fallback inviável) foram corrigidos, com `fsync`, limpeza por idade e asserts no release.

---

## 1. Veredito executivo

O DockIoT está em bom estado para uso local: a base de segurança do Electron é sólida, não há `v-html`/`innerHTML`, o IPC é tipado e validado com zod, segredos do Tuya não chegam ao renderer e o fluxo de criptografia do Tuya foi validado contra o SDK oficial.

Ainda assim, há itens que eu corrigiria antes de uma distribuição mais ampla:

| Prioridade | Item | Impacto |
| --- | --- | --- |
| **P0** | `adm-zip@0.5.18` com advisory **high** e download do go2rtc sem checksum | DoS / cadeia de suprimentos |
| **P0** | Texto `--d-faint` com contraste **3,33:1** em muitos rótulos pequenos | WCAG AA (acessibilidade) |
| **P1** | Fallback de segredos em `plain:` (base64) quando não há cofre | Credenciais em claro no disco |
| **P1** | Log do go2rtc em `info` pode gravar URL de câmera com senha | Vazamento local de credenciais |
| **P1** | IPC sensível liberado para qualquer janela confiável (role gating só de origem) | Defesa em profundidade |
| **P1** | Sync do Tuya sobrescreve nome/categoria e não remove dispositivos excluídos | Perda de ajustes do usuário |
| **P2** | Sem CI, sem lint/format e lacunas de teste nos fluxos novos | Regressões |
| **P2** | Instaladores sem assinatura de código | SmartScreen / confiança |

**Ready to merge?** **With fixes** — os itens P0/P1 devem ser resolvidos antes de divulgar a release; o restante pode entrar no ciclo seguinte.

---

## 2. O que está bem feito

- **Electron seguro por padrão:** `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` em todas as janelas (`src/main/windows.ts:181-186`, `:416-419`, `:984-987`); permissões negadas globalmente (`src/main/index.ts:98-102`); `will-navigate` bloqueia navegação externa (`:114-118`); `setWindowOpenHandler` só abre `http(s)` no navegador do sistema (`:110-113`).
- **CSP presente e restritiva para scripts:** `script-src 'self'` e sem `unsafe-eval` (`src/renderer/index.html:4-9`).
- **Sem sinks de XSS no renderer:** nenhuma ocorrência de `v-html`, `innerHTML`, `outerHTML`, `document.write`, `eval` ou `new Function`.
- **IPC tipado + zod:** superfície explícita em `src/shared/api.ts`, validação em `src/main/ipc/validation.ts`, verificação de origem confiável em `src/main/ipc/index.ts:38-43`.
- **Segredos não vazam para o renderer:** `toPublicDevice` expõe apenas `hasPassword` (`src/main/runtime.ts:254-274`); sessão e local keys do Tuya ficam no main.
- **SQL seguro:** todas as consultas usam prepared statements; migração usa apenas inteiro controlado em `PRAGMA user_version` (`src/main/db/migrations.ts:50-57`); WAL, FK e busy timeout habilitados (`src/main/db/database.ts:12-18`).
- **Tuya validado:** HMAC/AES-GCM conferidos contra a implementação de referência (`src/main/services/tuya.test.ts`), sync com hub/filho, mapeamento de DPs, timeouts e locks de comando.
- **go2rtc em loopback:** API/RTSP/WebRTC em `127.0.0.1` e filtro `loopback: true` (`src/main/services/go2rtc.ts:287-293`).
- **Acessibilidade de base:** `lang="pt-BR"`, `VDialog` (foco/Esc), `prefers-reduced-motion` em `base.css:307-316`, toasts com `aria-live`, status com texto + cor, botões com `aria-pressed`/`aria-label` na maioria dos casos.
- **Qualidade de entrega:** 49 testes, scripts `verify:*`, smoke test Windows/Linux empacotado, screenshots e documentação de arquitetura.

---

## 3. Segurança

### SEC-01 — `adm-zip` vulnerável + download sem integridade (P0)

**Evidência:**
- `npm audit`: `adm-zip@0.5.18` — **high** (`GHSA-xcpc-8h2w-3j85`, `GHSA-7q85-xj36-vmfc`) e moderado (`GHSA-vwc7-r8mq-g2x9`); correção em `>=0.6.1`.
- Uso em `src/main/services/go2rtc.ts:499-514` sobre o ZIP baixado em `src/main/services/go2rtc.ts:471-514`.
- Não há verificação de checksum/assinatura do binário baixado; `redirect: 'follow'` sem validar o host final.

**Por que importa:** um ZIP craftado pode causar alocação descontrolada de memória (DoS) e, em cenários de extração, sobrescrita de arquivos. Mesmo com HTTPS, um comprometimento do release upstream entrega código executável ao app.

**Correção:**
1. Atualizar `adm-zip` para `^0.6.1` (ou superior).
2. Fixar a versão do go2rtc e validar **SHA-256** do asset antes de gravar/executar.
3. Limitar o tamanho do download e validar o host final do redirect.
4. Idealmente, baixar de um release pinado e comparar com hash publicado no repositório.

### SEC-02 — Fallback de segredos em base64 (P1)

**Evidência:** `src/main/services/secrets.ts:9-14` grava `plain:<base64>` quando `safeStorage.isEncryptionAvailable()` é falso (comum em Linux sem keyring). O README afirma que sessão/local keys ficam **criptografadas** (`README.md:199`).

**Por que importa:** local keys do Tuya e sessão ficam reversíveis por qualquer processo que leia o banco. A documentação promete algo que o código não garante em todos os ambientes.

**Correção:**
- Falhar fechado (não persistir segredos) ou avisar claramente na UI quando o cofre não estiver disponível.
- Alternativa: chave derivada de senha do usuário (PBKDF2/Argon2) + AES-GCM.
- Ajustar o README para refletir o fallback.

### SEC-03 — Log do go2rtc pode conter credenciais de câmera (P1)

**Evidência:** `log.level: info` (`src/main/services/go2rtc.ts:284-285`), log capturado em `userData/logs/go2rtc.log` (`:111`, `:213`, `:225`) e a URL da câmera (com usuário/senha) é passada ao go2rtc em `:363`. O botão “abrir logs” expõe o arquivo.

**Por que importa:** o go2rtc pode registrar a URL `rtsp://user:pass@host` em erros/info, deixando a senha em texto claro no disco e em logs compartilháveis.

**Correção:**
- `log.level: warning` e, se necessário, redigir `user:pass@` antes de gravar.
- Permissões restritas no arquivo de log (0600 no Linux).
- Documentar que o log pode conter dados sensíveis.

### SEC-04 — Role gating incompleto no IPC (P1)

**Evidência:** `src/main/ipc/index.ts:38-43` verifica apenas se a janela é confiável (`getRole(event.sender.id)`), mas não **qual** role pode chamar cada canal. Uma janela de dispositivo tem o mesmo preload e pode chamar `devices:remove`, `tuya:*`, `settings:update`, `app:quit`, `engine:install` e `app:open-external` (`:48-198`).

**Por que importa:** se qualquer renderer for comprometido (ex.: regressão de XSS, dependência, conteúdo remoto), ele ganha a superfície inteira do app. É defesa em profundidade: o CSP forte e a ausência de `v-html` reduzem o risco, mas não eliminam.

**Correção:**
- Restringir canais por role: `dock`/`settings` para administração; `device` apenas para o próprio dispositivo (`devices:command`, `windows:*`, `streams:*`).
- Ou separar preloads/portas por tipo de janela.
- `app:quit` e `settings:update` somente para `dock`/`settings`.

### SEC-05 — Credenciais MJPEG retornam ao renderer (P1/P2)

**Evidência:** `src/main/runtime.ts:615-621` monta a URL MJPEG com `username/password` e a devolve em `source.url`. O README diz que credenciais “nunca vão para o renderer” (`README.md:182`) e que segredos só são descriptografados no main (`README.md:247`).

**Por que importa:** a senha da câmera fica no DOM/renderer para o `<img>`. É um trade-off do MJPEG, mas contradiz a documentação e amplia o impacto de um renderer comprometido.

**Correção:**
- Servir o MJPEG por um proxy local autenticado (main/go2rtc) sem expor a senha ao renderer; ou
- Aceitar o trade-off e corrigir a documentação, deixando claro que MJPEG é a exceção.

### SEC-06 — `externalUrlSchema` mais amplo que a checagem real (P3)

**Evidência:** `src/main/ipc/validation.ts:118` usa `z.string().url()`, que aceita outros esquemas; `src/main/runtime.ts:834-839` restringe a `http(s)` antes de `shell.openExternal`.

**Por que importa:** a proteção existe, mas está em duas camadas divergentes. Uma refatoração futura pode remover a checagem do runtime.

**Correção:** trocar por `z.string().url().refine(v => /^https?:$/.test(new URL(v).protocol))`.

### SEC-07 — Endurecimento de CSP (P3)

**Evidência:** `src/renderer/index.html:4-9` não define `object-src`, `base-uri` e `form-action`; `img-src` permite qualquer `http(s)`.

**Por que importa:** `img-src` amplo é um canal de exfiltração via imagem se houver XSS; `object-src`/`base-uri` são defesa em profundidade barata.

**Correção:** adicionar `object-src 'none'; base-uri 'self'; form-action 'none'`. Avaliar restringir `img-src` aos hosts das câmeras ou usar proxy local.

### SEC-08 — Instaladores sem assinatura (P2)

**Evidência:** saída do `electron-builder`: “no code signing certificate configured”. `electron-builder.yml` não configura assinatura/notarização.

**Por que importa:** SmartScreen/Gatekeeper reduzem a confiança; não há garantia de integridade do instalador.

**Correção:** certificado EV/OV para Windows; notarização para macOS; publicar hashes das releases.

### SEC-09 — SSRF/scan local a partir de renderer comprometido (P3)

**Evidência:** `devices:test-input` (`src/main/ipc/index.ts:88`) e `discovery:profiles` (`:114-117`) aceitam host/URL arbitrários. `onvif` envia credenciais para o `xaddr` informado (`src/main/services/onvif/client.ts:78-94`).

**Por que importa:** um renderer comprometido pode usar o main para sondar a LAN ou enviar credenciais digitadas a um host controlado.

**Correção:** exigir role `settings` para esses canais e/ou limitar hosts a descobertas/faixas privadas.

---

## 4. Acessibilidade (WCAG 2.2)

### A11Y-01 — Contraste de `--d-faint` (P0/P1)

**Evidência:** `src/renderer/src/styles/tokens.css:15` (`#5c6a7c`) e `:52` (`#666f7e`). Cálculo: **3,33:1** sobre `--d-panel` e **3,58:1** sobre `--d-bg` (tema midnight); abaixo de 4,5:1 para texto normal. O token é usado em dezenas de rótulos de 8,5–9,5 px (unidades, endereço, “Atualizado agora”, dicas de canal, labels de seção).

**Correção:** clarear para ~`#7f8c9d`/`#8493a5` (≥4,5:1) e reservar um token separado para elementos puramente decorativos. Revalidar o tema graphite.

### A11Y-02 — Nomes/roles de controles pequenos (P3)

- Botão de pin em `DeviceChrome.vue:66-77` tem `title` + `aria-pressed`, mas **sem `aria-label`** explícito; adicionar.
- A bolinha de status pinada (`DeviceChrome.vue:53-57`) tem `aria-label`, mas é um `<span>` sem `role="img"`; alguns leitores ignoram. Adicionar `role="img"`.
- `StatusDot` no dock usa o fallback `state` em inglês (“online”/“pending”); usar rótulo localizado.
- `.ctl` tem 27×27 px (ok para 24×24), mas verificar foco visível no chrome; adicionar `:focus-visible`.

### A11Y-03 — Erros de formulário (P3)

`DeviceFormDialog`/`OnvifSetupDialog` exibem erro em `.inline-note` sem `role="alert"`/`aria-live`; o TuyaPanel já faz certo. Adicionar `role="alert"` + `aria-describedby` nos campos.

### A11Y-04 — Experiência de teclado e foco (P3)

Os cards e o dock são botões nativos; `VDialog` prende o foco. Falta um teste automatizado de teclado/axe. Recomendo `@axe-core/playwright` nos scripts `verify:*`.

**Pontos positivos:** `prefers-reduced-motion` já implementado; status não depende só de cor; `role="switch"`/`aria-checked` no ToggleSwitch; labels associados nos formulários; toasts com `aria-live`.

---

## 5. UX e produto

### UX-01 — Sync do Tuya sobrescreve ajustes e não remove excluídos (P1/P2)

**Evidência:** `src/main/services/tuyaCloud.ts:450-451` grava sempre `name: device.name` e `category` recalculada; não há remoção de dispositivos Tuya que sumiram da nuvem após o loop (`:368-477`).

**Por que importa:** o usuário renomeia/organiza um dispositivo e o próximo “Sincronizar agora” desfaz. Dispositivos excluídos no app Tuya continuam para sempre.

**Correção:** no update, preservar o nome se houver um `metadata.customName`; permitir sobrescrever categoria manualmente; reconciliar e marcar/remover dispositivos ausentes (com confirmação).

### UX-02 — “Verificando” eterno para dispositivos somente nuvem (P2)

**Evidência:** `src/renderer/src/views/DockView.vue:27-42` conta `online === null` como pendente; dispositivos Tuya `supportLocal === false` ficam com `online: null` e motivo “Somente nuvem” no diagnóstico.

**Por que importa:** o dock continua exibindo “verificando” para dispositivos que nunca vão responder localmente. O diagnóstico explica, mas o dock não.

**Correção:** adicionar um estado/tom “nuvem” (ou excluir do contador de pendentes) e mostrar “N na nuvem” no tooltip do brand.

### UX-03 — Polling sequencial de filhos Zigbee (P2)

**Evidência:** `src/main/services/tuyaLocal.ts:473-535` consulta cada filho em série com timeout de 4 s. Com 14 filhos dormindo, um ciclo pode chegar a ~56 s.

**Correção:** timeout por filho de 1,5–2 s, concorrência limitada (2–3) ou pular filhos sem resposta recente; manter o lock para comandos.

### UX-04 — Erros crus em inglês (P3)

Os erros do `tuyapi` (“connection timed out”, “Local key...”) aparecem no diagnóstico. Mapear os mais comuns para pt-BR e manter o original em detalhe.

### UX-05 — Sync sem progresso (P3)

O sync pode levar 10–20 s (descoberta + specs + sondas). O botão muda para “Sincronizando…”, mas não há progresso/etapa. Exibir “descobrindo”, “lendo schemas”, “sondando dispositivos”.

---

## 6. Arquitetura, padrões e manutenção

### ARCH-01 — Arquivos muito grandes (P2)

| Arquivo | Linhas |
| --- | --- |
| `src/main/windows.ts` | 1026 |
| `src/main/runtime.ts` | 874 |
| `src/renderer/src/views/DeviceView.vue` | 1222 |
| `src/renderer/src/components/device/DevicePanel.vue` | 812 |
| `src/renderer/src/components/settings/TuyaPanel.vue` | 788 |

`runtime.ts` concentra orquestração, CRUD, comandos, streams, settings e notificações; `windows.ts` mistura dock/settings/device/pin/layout; `DeviceView` mistura câmera + painel + chrome. A extração melhora testabilidade sem mudar comportamento.

### ARCH-02 — Duplicação de schemas/tipos (P3)

`settingsTargetSchema`/`settingsNavigateSchema` em `src/main/ipc/index.ts:22-32` repetem `SettingsTarget` de `src/shared/types.ts`. `devices:stream-state` recria um schema inline (`:74-77`). Derivar do tipo compartilhado reduz drift.

### ARCH-03 — Pequenos vazamentos/estado órfão (P3)

- `scheduleRetry` em `src/main/services/tuyaLocal.ts:553-559` sobrescreve `group.retryTimer` sem limpar o anterior; limpar evita timer órfão.
- `pinnedIds`/`layout.pinnedSizes` não são limpos ao remover um dispositivo (`src/main/windows.ts:57`, `:674-686`; `removeDevice` em `runtime.ts:480-489`).
- `process.on('uncaughtException')` (`src/main/index.ts:181-183`) apenas loga e segue; em Electron, continuar após exceção não tratada pode deixar estado inconsistente. Avaliar mostrar erro e encerrar.

### ARCH-04 — Padrões Vue

O código segue Composition API/`<script setup>`, props/eventos explícitos, `computed` para derivação e `VDialog`. Pontos de atenção:
- `metricHistory` em `DevicePanel` cresce por chave de DP; bounded por dispositivo, mas vale um limite explícito de chaves.
- `TuyaPanel` tem polling + status + UI + diagnóstico no mesmo SFC; extrair `useTuyaStatus`/`TuyaDiagnostics` reduziria o arquivo.
- Evitar `console` no renderer; não há logs de segredos, mas centralizar erros ajudaria.

---

## 7. Testes, CI e release

### TEST-01 — Cobertura e automação (P1/P2)

- **Não há CI** (nenhum workflow em `.github`); o build/test/smoke é manual.
- **Não há lint/format** (`package.json:17-24` só tem `typecheck`, `test`, `build`, `dist`, `screenshots`, `verify:*`). Adicionar ESLint + Prettier + `eslint-plugin-vue` e um script `lint`.
- **Lacunas de teste:**
  - persistência de `layout.pinnedSizes` (o teste `.tmp/layout-persist-test.mjs` não está no repositório);
  - role gating do IPC e validação dos schemas;
  - fallback de `safeStorage` (plain);
  - instalação do go2rtc/checksum;
  - acessibilidade (axe) e teclado;
  - componentes Vue (DevicePanel/TuyaPanel) com Vitest + Vue Test Utils.
- **Pontos positivos:** 49 testes, `tuya.test.ts` cobre cripto/mapeamento/sync, `verify:windows/events/packaged` cobrem fluxos reais e o pacote.

### REL-01 — Assinatura e atualização (P2)

Instaladores sem assinatura (`electron-builder` reporta “no code signing certificate configured”); não há canal de atualização. Publicar hashes e assinar reduz risco de supply chain.

---

## 8. Documentação

- **DOC-01 (P2):** README afirma “credenciais... nunca vão para o renderer” (`README.md:182`, `:247`) e “sessão e local keys ficam criptografadas” (`:199`). O MJPEG envia a senha no `source.url` e o fallback `plain:` não é criptografia. Corrigir as afirmações ou implementar as mitigações.
- **DOC-02 (P3):** tagline “Local-first, sem nuvem” (`README.md:3`) conflita com o fluxo Tuya (nuvem para auth/sync); esclarecer.
- **DOC-03 (P3):** adicionar `SECURITY.md` (como reportar vulnerabilidades) e `CHANGELOG.md` por release.
- **Ponto positivo:** `docs/ARCHITECTURE.md` está detalhado e atualizado com o fluxo Tuya, descoberta, layouts e diagnóstico.

---

## 9. Plano de ação sugerido

### P0 — antes da próxima release pública
1. `adm-zip` → `^0.6.1`; checksum SHA-256 + limite de tamanho no download do go2rtc.
2. Clarear `--d-faint` para ≥4,5:1 (ou usar `--d-muted` em texto essencial) e revalidar graphite.
3. Corrigir README (MJPEG/plain fallback) ou implementar proxy/cofre.

### P1 — próximo ciclo
4. Fallback de segredos: falhar fechado ou avisar; nunca gravar local keys em base64 silenciosamente.
5. go2rtc: `log.level: warning`, redigir `user:pass@`, permissões 0600 no log.
6. Role gating no IPC (dock/settings/device) e `aria-label` no pin.
7. Preservar nome/categoria manual no sync; reconciliar dispositivos removidos.
8. CI (Windows + WSL) com `typecheck`, `test`, `lint`, `verify:packaged`; adicionar ESLint/Prettier.
9. Testes de persistência de layout, IPC roles, fallback de secrets e axe.

### P2 — qualidade contínua
10. Split de `runtime.ts`, `windows.ts`, `DeviceView.vue`, `DevicePanel.vue`, `TuyaPanel.vue`.
11. Polling Tuya com concorrência limitada/timeout menor; progresso no sync.
12. Estado “somente nuvem” no dock; traduzir erros do tuyapi.
13. Endurecer CSP (`object-src`, `base-uri`, `form-action`), `externalUrlSchema`.
14. Assinatura de código e hashes publicados.
15. `SECURITY.md`, `CHANGELOG.md`.

---

## 10. Evidências complementares

- `npm audit`: `adm-zip@0.5.18` **high** (GHSA-xcpc-8h2w-3j85 / GHSA-7q85-xj36-vmfc) e moderado (GHSA-vwc7-r8mq-g2x9); `electron-builder`/`@electron/universal` moderados (dev).
- Contraste: `#5c6a7c` sobre `#0e151e` = **3,33:1**; sobre `#070b10` = **3,58:1**.
- Busca de sinks: nenhuma ocorrência de `v-html`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function` ou `document.write` no renderer.
- `npm test`: 49 testes passando; `verify:windows`, `verify:events`, `verify:packaged` OK na 0.2.3.

---

## 11. Status de aplicação (0.2.4)

| Item | Status |
| --- | --- |
| SEC-01 `adm-zip` + checksum/host/limite do go2rtc | aplicado (`adm-zip@0.6.1`, `resources/go2rtc-assets.json`, `v1.9.15`) |
| SEC-02 fallback de segredos | aplicado: falha fechado e aviso `secureStorage=false` |
| SEC-03 logs do go2rtc | aplicado: `warning`, redação, modo `0600` |
| SEC-04 role gating no IPC | aplicado por `WindowRole` + escopo de `deviceId` |
| SEC-05 MJPEG | documentado como exceção no README/SECURITY |
| SEC-06 `externalUrlSchema` | aplicado: somente `http(s)` |
| SEC-07 CSP | aplicado: `object-src`, `base-uri`, `form-action` |
| SEC-08 assinatura | documentado; requer certificado do mantenedor |
| SEC-09 SSRF/scan | mitigado pelo role gating (settings) |
| A11Y-01 contraste | aplicado: `--d-faint` `#7a8797` (≥ 4,5:1) |
| A11Y-02/03/04 | aplicado: `aria-label`, `role`, foco visível, `role="alert"`, `verify:a11y` |
| UX-01 sync preserva ajustes/remove ausentes | aplicado (com `syncedName`/`syncedCategory`) |
| UX-02 somente nuvem no dock | aplicado (estado `cloud`) |
| UX-03 polling Tuya | timeout de 4 s → 2 s por filho |
| UX-04 erros crus | tradução dos erros comuns |
| UX-05 progresso do sync | etapas `homes`/`schemas`/`probe`/`saving` |
| ARCH-01 arquivos grandes | **pendente** (refatoração sem mudança de comportamento) |
| ARCH-02 schemas duplicados | aplicado (schemas compartilhados no IPC) |
| ARCH-03 timers/estado órfão | aplicado (`retryTimer`, `forgetDevice`, exceção fatal fora do shutdown) |
| TEST-01 cobertura/CI/lint | aplicado: ESLint, Prettier, CI, novos testes e `verify:a11y` |
| REL-01 assinatura/hashes | documentado; hashes a publicar por release |
| DOC-01/02/03 | aplicado: README corrigido, `SECURITY.md`, `CHANGELOG.md` |

Verificação final na época: `typecheck`, `lint`, `format:check`, 58 testes (hoje 94), build, `verify:windows`, `verify:events` e `verify:a11y` (sem violações sérias/críticas).

`npm audit` remanescente: cadeia de desenvolvimento do `electron-builder` (`@electron/universal`/`minimatch`, moderada), sem correção não-major disponível.

