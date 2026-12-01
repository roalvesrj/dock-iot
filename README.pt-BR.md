# Dock IoT

**Um dock local para os dispositivos da sua rede.** Câmeras primeiro; sensores, luzes, clima e rede em uma barra flutuante compacta. A nuvem é usada apenas para autenticar e sincronizar o Tuya — o resto roda localmente.

[English](README.md) · [Arquitetura](docs/ARCHITECTURE.md) · [Integrações](docs/INTEGRATIONS.md) · [Processo de release](docs/RELEASE.md) · [Opções de nome](NAME_OPTIONS.md)

![Dock IoT com câmeras abertas](docs/screenshots/hero.png)

## Por que usar

- **Sempre à mão.** Dock flutuante frameless de 58 px, com largura automática, tiles coloridos por categoria e sem barras de rolagem.
- **Uma janela por dispositivo.** Cada câmera ou sensor abre em uma janela própria, redimensionável, com posição e tamanho persistidos, maximizar/restaurar, tela cheia e modo pinado que mantém o quadro inteiro visível.
- **Câmeras IP no local.** Demo, MJPEG e RTSP/ONVIF; o RTSP é convertido para WebRTC por um `go2rtc` local preso a `127.0.0.1`.
- **Eventos sem nuvem.** Eventos Dahua/Intelbras via HTTP, ONVIF PullPoint e detecção local de movimento, com borda animada, pulso no dock, som e notificação do sistema.
- **Tuya local.** Autorização por QR, sincronização sob demanda de catálogo/chaves e controle local por TCP (protocolos 3.1–3.5), incluindo filhos Zigbee atrás do hub.
- **Mídia e rede.** Descoberta e controle remoto completo do Roku; status para Samsung, LG, Android TV e Apple TV. Telemetria read-only da Starlink via gRPC-Web local.
- **Integrações HTTP/JSON.** Cards somente leitura em qualquer categoria do dock, com mapeamento por JSON Pointer e sem script executável.
- **Seguro por padrão.** Segredos ficam no main, IPC tipado e validado com zod, e o renderer nunca recebe senhas (MJPEG é a exceção documentada).
- **Multiplataforma e atualizável.** Builds para Windows, Linux e macOS; atualizações pelo GitHub com SHA-256 verificado antes de aplicar.

## Instalação

Os pacotes prontos ficam na página de [Releases](https://github.com/roalvesrj/dock-iot/releases):

| Plataforma | Artefato |
| --- | --- |
| Windows x64 / arm64 | `DockIoT-<versão>-x64-setup.exe` / `DockIoT-<versão>-arm64-setup.exe` |
| Linux x64 | `DockIoT-<versão>-amd64.deb` / `DockIoT-<versão>-x86_64.AppImage` |
| macOS | compile do código (assinatura e notarização não configuradas) |

Toda release inclui `SHA256SUMS.txt`. Os instaladores ainda **não são assinados**; o SmartScreen do Windows pode avisar.

### Atualizações

O Dock IoT consulta a release mais recente no boot e a cada 6 horas, e mostra uma pílula de atualização no dock. Nada é baixado ou instalado até você abrir o modal e confirmar.

- **Windows / `.deb`**: o instalador verificado é aberto para você concluir.
- **AppImage**: o arquivo em uso é substituído no lugar (`rename` atômico + `fsync`) e o app relança após o processo atual encerrar.

> Quem usa AppImage vindo da **0.8.0** deve substituir o AppImage manualmente uma vez pelo arquivo 0.8.1+; o self-update in-place vale a partir da 0.8.1.

## Rodando do código

### Requisitos

- **Node.js 22.13+** (validado com Node 24 e Electron 45)
- **npm 10+**
- Windows 10+, macOS 12+ ou um desktop Linux com X11/Wayland e bandeja
- Opcional: `ffmpeg` no `PATH` para transcodificar áudio/H.264 (H.264 em passthrough não precisa)
- Linux a partir do Windows: WSL 2 com Node e WSLg para as verificações de GUI

### Desenvolvimento

```bash
npm install
npm run dev
```

Se o npm bloquear o script de instalação do Electron, rode `node node_modules/electron/install.js`.

O app abre o dock e semeia **7 dispositivos de demonstração** (3 câmeras + sensor + luz + clima + rede). Remova em **Configurações → Dispositivos → Remover demonstração** ou **Preferências → Dados**.

### Motor de vídeo (go2rtc)

Câmeras RTSP precisam do [go2rtc](https://github.com/AlexxIT/go2rtc). Instale em **Configurações → Preferências → Motor de vídeo → Instalar motor** ou inclua no build:

```bash
npm run go2rtc:fetch
```

O app procura o binário nesta ordem: `DOCKIOT_GO2RTC_PATH` → caminho manual nas Preferências → `userData/bin` → `resources/bin` → `PATH` do sistema. O motor escuta apenas em `127.0.0.1`.

## Configuração

Guias detalhados em [`docs/`](docs/).

- **Câmeras** — adicione RTSP/ONVIF ou MJPEG manualmente, ou descubra câmeras ONVIF com WS-Discovery. Links compartilhados do UniFi Protect (`enableSrtp`) são normalizados localmente; H.265 pode ser forçado para H.264 com transcodificação.
- **Tuya** — autorize com o User Code + QR do Tuya/Smart Life e sincronize. As local keys ficam cifradas no keyring do SO quando disponível.
- **APIs HTTP/JSON** — configure endpoint, autenticação, mapeamento por JSON Pointer e a categoria do dock onde o card aparece.
- **Mídia** — Roku (controle remoto ECP completo + apps) e descoberta/status das demais marcas.
- **Starlink** — status, throughput, latência, obstrução e alertas em modo somente leitura.
- **Descoberta** — WS-Discovery, SSDP/mDNS e sondagens UDP em paralelo.

## Atualizações e releases

A branch `main` é o estado publicado. Um push na `main` roda o workflow de release, que gera Windows x64/arm64, AppImage e DEB, escreve `SHA256SUMS.txt` e publica `v<versão>` com as notas do [`CHANGELOG.md`](CHANGELOG.md). O gate completo está em [`docs/RELEASE.md`](docs/RELEASE.md).

## Arquitetura

```text
main process
  SQLite (node:sqlite) · monitor de dispositivos · go2rtc · descoberta ONVIF
  eventos de câmera · Tuya local/nuvem · Starlink · integrações HTTP
  window manager (dock + N janelas de dispositivo + configurações)
        │ IPC tipado (validado com zod)
   preload (contextBridge)
        │
  renderer do dock · renderer de dispositivo · renderer de configurações
  Vue 3 + Vuetify 3 + Lucide
```

`nodeIntegration` desligado, `contextIsolation` e `sandbox` ligados, navegação e `window.open` bloqueados, e links externos passam por `shell.openExternal` com validação `http(s)`. Detalhes em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Estrutura do projeto

```text
src/
  main/        processo principal (db, ipc, serviços, janelas, runtime)
  preload/     API tipada via contextBridge
  renderer/    UI Vue 3 (dock, dispositivo, configurações) + i18n
  shared/      tipos, contratos de IPC, constantes
scripts/       verificações E2E, screenshots, pipeline Linux/WSL
docs/          arquitetura, integrações, release, reviews
```

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | electron-vite em desenvolvimento |
| `npm run build` | typecheck + build de produção em `out/` |
| `npm start` | abre o build de produção |
| `npm test` | testes unitários (Vitest) |
| `npm run check` | format + lint + typecheck + testes |
| `npm run verify:a11y` | axe-core nas janelas reais |
| `npm run verify:windows` | dock, tamanhos, maximizar/tela cheia, pin |
| `npm run verify:events` | eventos, pulso no dock, som e notificações |
| `npm run verify:stream` | RTSP sintético → go2rtc → WebRTC |
| `npm run verify:update` | pílula de atualização, modal, notas e acessibilidade |
| `npm run verify:packaged` | smoke test do app empacotado |
| `npm run dist:win` | instaladores NSIS x64/arm64 |
| `npm run dist:linux:wsl` | AppImage + DEB via WSL |
| `npm run dist:mac` | DMG/ZIP (assinatura não configurada) |
| `npm run test:linux` / `verify:linux` | testes e verificações GUI no WSL |

Os scripts `verify:*` pressupõem um build de produção (`npm run build`), usam um `userData` temporário e não tocam no seu banco real.

## Qualidade

- `npm run check` é o gate de commit: Prettier, ESLint (`--max-warnings=0`), `tsc`/`vue-tsc` e Vitest.
- O CI roda em **todos os branches** (Ubuntu + Windows), com auditoria, acessibilidade e regressão de janelas.
- O caminho de atualização é fail-closed: HTTPS + hosts do GitHub, limite de tamanho, `SHA256SUMS.txt` obrigatório e SHA-256 conferido antes de aplicar.

## Segurança

Segredos nunca chegam ao renderer, exceto a URL MJPEG documentada. Falhas de `safeStorage` fecham o fluxo. Handlers de IPC declaram o papel de janela permitido e validam a entrada na borda. Veja [`SECURITY.md`](SECURITY.md).

## Limitações conhecidas

- Sem gravação, PTZ ou áudio bidirecional ainda.
- Roku tem controle remoto completo; as demais TVs são identificação/status.
- Câmeras Tuya não são reproduzidas pelo canal local.
- Integrações de API são somente leitura (GET + JSON), sem OAuth2 ou paginação.
- Assinatura/notarização não está configurada neste repositório.
- Wayland pode restringir atalhos globais e bandeja conforme o compositor.

## Nome

O produto é **Dock IoT** (repositório e identificador de código: `dockiot`). Nomes alternativos, racional e checklist de marca ficam no arquivo aberto [`NAME_OPTIONS.md`](NAME_OPTIONS.md) para qualquer pessoa contribuir.

## Licença

MIT. Veja [`LICENSE`](LICENSE) e [`docs/THIRD_PARTY.md`](docs/THIRD_PARTY.md).
