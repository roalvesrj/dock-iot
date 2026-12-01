# Arquitetura

Este documento descreve como o DockIoT está montado, quais são os limites entre processos e por que algumas decisões foram tomadas.

## Visão geral

```text
┌──────────────────────────────────────────── Main process ────────────────────────────────────────────┐
│                                                                                                      │
│  index.ts                                                                                            │
│   ├─ single instance lock, tray, menu, permission handlers                                           │
│   └─ DockiotRuntime                                                                                  │
│        ├─ DevicesRepository / SettingsRepository / WindowLayoutsRepository   (node:sqlite)           │
│        ├─ DeviceMonitor          TCP a cada N segundos + telemetria simulada                          │
│        ├─ Go2rtcService          processo filho, API loopback, WHEP, snapshots                        │
│        ├─ OnvifDiscovery         WS-Discovery multicast + client SOAP                                │
│        ├─ CameraEventService     Dahua HTTP, ONVIF PullPoint, fallback por vídeo                     │
│        ├─ TuyaCloudService       QR auth, catálogo/schemas/local keys (sync sob demanda)             │
│        ├─ TuyaLocalService       TCP 6668 3.1–3.5, hub via cid, telemetria/comandos                 │
│        ├─ RokuService            ECP HTTP 8060, status, app ativo, keypress e launch                 │
│        ├─ SmartTvDiscovery       ECP + SSDP + mDNS, agrega Smart TVs por marca                       │
│        ├─ StarlinkService        gRPC-Web 9201, status/telemetria local do dish                      │
│        ├─ WindowManager          dock, janelas de dispositivo, configurações                         │
│        └─ IPC handlers           validação zod, broadcast de eventos                                  │
│                                                                                                      │
└──────────────▲──────────────────────────────────────────────▲───────────────────────────────────────┘
               │ contextBridge (preload)                      │
               │ invoke / eventos                             │
┌──────────────┴──────────────┐                ┌──────────────┴──────────────────────────────────────┐
│ Dock renderer               │                │ Device / Settings renderer                          │
│  Vue 3, Vuetify, Lucide     │                │  Vue 3, Vuetify, Lucide, WebRTC/WHEP                │
│  janela transparente        │                │  janelas transparentes / janela sólida               │
└─────────────────────────────┘                └─────────────────────────────────────────────────────┘
```

Cada janela carrega o mesmo bundle do renderer. O papel (`dock`, `device`, `settings`) é resolvido no main por `webContents.id`, não por parâmetros controlados pelo renderer. Isso evita que uma janela finja ser outra.

## Processos e janelas

### Dock

- `BrowserWindow` frameless, transparente, `alwaysOnTop`, `skipTaskbar`, não redimensionável pelo usuário.
- **58 px de altura e largura automática**: o renderer mede o rail com `offsetWidth/offsetHeight` em um `ResizeObserver` e envia `dock:resize`. O main ajusta os bounds em torno do centro, limitado à área útil do monitor. Posição persistida em `dock.bounds`.
- A janela tem exatamente o tamanho do rail; não há padding/sombra externa que apareça como um “fundo” atrás do dock.
- O conteúdo é arrastável por `-webkit-app-region: drag`; botões usam `no-drag`.
- Fechar a janela (`Alt+F4`, por exemplo) é interceptado e vira `hide()`. O app continua na bandeja.
- O atalho global e a bandeja alternam visibilidade.
- `alwaysOnTop` pode ser desligado nas preferências.
- Em macOS, `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`.

### Janelas de dispositivo

- Uma `BrowserWindow` independente por dispositivo, sem parent-child em relação ao dock.
- Frameless; transparente no Windows/macOS e sólida no Linux para evitar artefatos de compositor.
- Tamanho inicial: configurável para câmeras — **Grande** 540 × 416 ou **Pequeno** 360 × 280 — e 440 × 400 para painéis de sensores/clima/luz/rede. O tamanho é reaplicado ao abrir e ao clicar em Câmeras. O conteúdo ocupa a janela inteira: sem padding externo, borda ou sombra nativa; a transparência aparece apenas nos cantos arredondados.
- **Clique na categoria** usa o tamanho padrão e distribui as janelas em grade. Janelas abertas que estejam fora do tamanho padrão, maximizadas ou em tela cheia são normalizadas para o mesmo tamanho.
- Vídeo usa `object-fit: contain`; a proporção da câmera é preservada com letterbox interno.
- Mínimo 360 × 280, redimensionável.
- O status/latência sai do chrome e vai para a barra inferior sobre a imagem. O local usa ícone de mapa.
- Ao pinar uma câmera, a janela se ajusta à proporção do vídeo (sem barras e sem corte). Nome, local e status ficam em chips translúcidos permanentes, com fundo mais claro que o cluster de controles; as ações aparecem no hover ou foco de teclado. Ao despinar, a janela restaura os bounds anteriores.
- Posição/tamanho/pin salvos em `window_layouts` em `moved`/`resized` (debounce de 300 ms) e no evento `close`.
- **Maximizar/restaurar e tela cheia usam estado próprio no main**, porque janelas transparentes/frameless no Windows não reportam `isFullScreen()` de forma confiável. O botão de maximizar usa a `workArea` do monitor; tela cheia usa `display.bounds` + `setFullScreen`. O estado normal fica em `restoreBounds` e é restaurado ao sair, ao fechar e ao reabrir.
- Durante maximizado/tela cheia a janela fica `resizable:false` e `movable:false`; ao sair, volta a ser redimensionável/arrastável e restaura o `alwaysOnTop` do pin.
- A persistência usa os bounds normais, nunca os bounds de tela cheia/maximizado. Layouts antigos que ocupem o monitor inteiro são descartados e a janela volta ao tamanho compacto.
- Ao abrir, o layout salvo é validado contra os monitores atuais; janelas fora da tela são trazidas para a área útil.
- Se não houver layout, as janelas são distribuídas em grade logo abaixo do dock.
- Fechar a janela remove o stream/produtor do go2rtc, marca `is_open = 0` e atualiza o estado do dock. Isso libera conexões RTSP em câmeras com limite de sessões; a configuração também é removida ao excluir o dispositivo ou encerrar o app.
- O renderer recebe `window:fullscreen` e `window:maximized` para ajustar o chrome.

### Configurações

- Janela frameless de 1140 × 800 (mínimo 960 × 640), centralizada, com barra de título própria.
- Uma única instância; abrir novamente foca e envia a rota desejada.
- O alvo de navegação (aba, categoria, dispositivo) também é exposto no bootstrap para evitar perder o evento durante o carregamento.

## Contratos de IPC

O preload expõe `window.dockiot` com métodos específicos, sem `ipcRenderer` cru. Cada handler:

1. confirma que `event.sender.id` pertence a uma janela criada pelo app;
2. valida os argumentos com zod;
3. chama o runtime;
4. propaga erros como `Error` para o renderer.

Os canais são agrupados por domínio:

- `app:*` — bootstrap, quit, links externos, pastas, snapshots, atalho.
- `devices:*` — CRUD, abrir/fechar, categorias, status, comandos, teste, snapshot, demos.
- `streams:*` — iniciar, parar, oferta WebRTC, snapshot.
- `discovery:*` — iniciar/parar WS-Discovery, estado, perfis ONVIF.
- `events:*` — reportar movimento detectado no vídeo e disparar alerta de teste.
- `tuya:*` — status, login por QR, sincronização de catálogo e logout da nuvem.
- `settings:*` — ler/atualizar, abrir/fechar, navegar.
- `engine:*` — status, instalar, escolher binário, reiniciar, logs.
- `windows:*` — minimizar/fechar, maximizar/restaurar, tela cheia, pin.
- `dock:*` — mostrar/ocultar e redimensionar.

Eventos do main para o renderer:

- `devices:changed`
- `device:status`
- `device:telemetry`
- `device:event`
- `tuya:status`
- `windows:open`
- `window:fullscreen`
- `window:maximized`
- `settings:changed`
- `settings:navigate`
- `engine:status`
- `discovery:state`
- `app:shortcut`

O contrato completo está em `src/shared/api.ts`.

## Banco de dados

Arquivo: `app.getPath('userData')/dockiot.db` (ou `DOCKIOT_USER_DATA`, usado em testes/capturas).

`PRAGMA journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`. Migrações são versionadas em `PRAGMA user_version`.

```sql
devices (
  id TEXT PRIMARY KEY,
  name, category, source_type,
  stream_url, snapshot_url,
  host, port, username,
  password_enc,
  onvif_xaddr, profile_token,
  position, is_demo, metadata,
  created_at, updated_at
)

window_layouts (
  device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  x, y, width, height,
  pinned, is_open, updated_at
)

settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)
```

- `password_enc` guarda `safe:<base64>` ou `plain:<base64>` (fallback quando `safeStorage` não está disponível).
- O renderer nunca recebe `password_enc`; recebe apenas `hasPassword`.
- `metadata` é JSON flexível (local, fabricante/modelo, variante de demo, capabilities).
- A API pública `Device` combina a linha do banco com status e telemetria em memória.

## Segredos

- No main, `safeStorage.isEncryptionAvailable()` decide entre cifrar pelo cofre do SO ou usar fallback com marcação explícita.
- Credenciais embutidas em URLs RTSP são extraídas no cadastro e removidas da URL persistida.
- O go2rtc recebe a URL com credenciais via API local em memória; o `go2rtc.yaml` gravado contém apenas configuração de rede/log.
- O renderer recebe URLs RTSP sem credenciais. A exceção documentada é MJPEG direto, onde a URL autenticada é usada pelo elemento `<img>`.

## Streaming

### Máquina de estados

```text
idle ──start──▶ connecting ──ready──▶ live
                     │                 │
                     ├── unsupported   ├── error
                     └── error         └── retry
```

O `DeviceView` controla a tentativa e a sessão. O main devolve um `StreamSession` com um dos modos:

- `demo` — o renderer desenha a imagem e o HUD localmente; nenhum processo extra.
- `webrtc` — o main registra o stream no go2rtc; o renderer negocia WHEP via IPC.
- `mjpeg` — o renderer usa `<img src>` direto.
- `unsupported` — inclui motivo, código e se o motor pode ser instalado.

### go2rtc

Fluxo RTSP:

```text
Câmera ──RTSP──▶ go2rtc (loopback) ──WebRTC/WHEP──▶ Chromium ──▶ <video>
```

1. `Go2rtcService.start()` localiza o binário, escolhe **três portas livres distintas** (API, WebRTC e RTSP), grava `go2rtc.yaml` com tudo em `127.0.0.1`, inicia o processo e espera `GET /api`. O servidor RTSP é necessário para o FFmpeg consumir streams internamente na transcodificação.
2. `ensureStream(device, password)` monta a URL com credenciais e faz `PUT /api/streams?src=<url>&name=<nome>`. O conjunto de streams configurados fica em memória.
3. O renderer cria um `RTCPeerConnection` recvonly, gera oferta, espera ICE gathering e envia o SDP ao main.
4. O main faz `POST /api/webrtc?src=<nome>` com JSON `{ type: "offer", sdp }` e devolve o SDP de resposta.
5. `ontrack` liga o `MediaStream` ao `<video>`; estatísticas de bitrate/fps/resolução são lidas via `getStats()` a cada 2 s.
6. Ao excluir o dispositivo **ou fechar a janela**, `DELETE /api/streams` remove o stream e encerra o produtor RTSP. O processo do go2rtc continua disponível para outras câmeras, mas não mantém conexão pendurada no equipamento.
7. Se a janela fechar durante `ensureStream`, o runtime detecta que ela não está mais aberta e remove o stream recém-criado.

O motor é iniciado sob demanda. Se o binário estiver presente, o estado inicial é `idle` ("parado"); se não, `missing`.

### Áudio

- O renderer combina as faixas recebidas em um único `MediaStream` e detecta `audio` via `ontrack`.
- Se nenhuma faixa de áudio chegar até 3,2 s após conectar, o botão de áudio fica desabilitado com explicação.
- `transcodeAudio` no metadata faz o source virar `ffmpeg:<url>#audio=opus` (vídeo em copy). Com `forceH264`, o source é `ffmpeg:<url>#video=h264#audio=opus`.
- Requer FFmpeg e o servidor RTSP interno do go2rtc; ambos são cobertos por `npm run verify:stream`.
- O áudio começa mutado por política de autoplay; o gesto de clique no botão libera o som.

### Compatibilidade UniFi e HEVC

- Links UniFi Protect com `?enableSrtp` passam por `normalizeCameraSource`: o parâmetro SRTP é removido e `rtsps://` vira `rtspx://` (TLS sem validação de certificado), conforme a recomendação do go2rtc. A URL original permanece no banco.
- O metadata `forceH264` faz o source virar `ffmpeg:<url>#video=h264`, forçando transcodificação para H.264. É útil quando o stream é HEVC/H.265 e a GPU/Chromium entrega uma imagem verde.
- A transcodificação exige `ffmpeg` no PATH. O caminho é coberto por `npm run verify:stream` (cria uma segunda câmera com `forceH264: true`).

### Download do motor

- Assets oficiais: `go2rtc_win64.zip`, `go2rtc_mac_arm64.zip`, `go2rtc_linux_amd64`, etc.
- O download vai para `userData/bin`, com progresso emitido por `engine:status`.
- O executável escolhido manualmente é salvo em `settings.engine.binaryPath`.
- Logs ficam em `userData/logs/go2rtc.log`.

## ONVIF

### Descoberta

- Socket UDP4 com `reuseAddr`; `Probe` SOAP enviado para `239.255.255.250:3702`.
- Um segundo probe é enviado após 1,4 s; a janela dura 4,2 s.
- Respostas `ProbeMatches` são parseadas com `fast-xml-parser` (`removeNSPrefix`), extraindo `XAddrs`, `Scopes`, nome, fabricante e hardware.
- O estado é transmitido ao renderer a cada novo resultado.

### Perfis e stream

1. `GetCapabilities` no device service (com WS-Security quando há credenciais).
2. `Media.XAddr` + fallbacks derivados do device service.
3. `GetProfiles` na Media service.
4. Perfil preferido: maior resolução entre os H.264; se não houver, maior resolução.
5. `GetStreamUri` com `RTP-Unicast/RTSP`.
6. `GetSnapshotUri` (best effort).
7. `GetDeviceInformation` (best effort).

WS-Security usa `UsernameToken` com `PasswordDigest = Base64(SHA1(nonce + created + password))`. Se a câmera responder 401, há uma tentativa com HTTP Basic.

## Eventos de câmera

O `CameraEventService` mantém uma sessão por câmera real, criada no boot e ressincronizada em qualquer CRUD de dispositivo. A sessão guarda um fingerprint (host, credenciais cifradas, ONVIF XAddr, stream, categoria) para não reconectar quando nada relevante mudou.

### Cascata de fontes

```text
Dahua HTTP (eventManager.cgi)
        │ falhou
        ▼
ONVIF PullPoint (CreatePullPointSubscription + PullMessages)
        │ falhou
        ▼
detecção local por vídeo (renderer, janela aberta)
```

1. **Dahua/Intelbras HTTP** — `DahuaEventSource` faz um `GET` com Digest auth (com fallback Basic) em `/cgi-bin/eventManager.cgi?action=attach&codes=[...]&heartbeat=5`. O corpo é `multipart/x-mixed-replace`; cada parte traz `Code=VideoMotion;action=Start;index=0;data={...}` ou `Heartbeat`. Um watchdog derruba a sessão se ficar 30 s sem dados.
2. **ONVIF PullPoint** — `OnvifEventSource` resolve `Events.XAddr` via `GetCapabilities`, cria uma assinatura `PT10M` e faz `PullMessages` com `Timeout=PT8S`. A assinatura é renovada aos 8 min. Tópicos como `RuleEngine/CellMotionDetector/Motion`, `VideoSource/MotionAlarm` e `AudioAnalytics` são mapeados para `motion`, `person`, `vehicle`, `sound`, `tamper` e `alarm`. `SimpleItem` aceita `Name`/`Value` como atributo ou texto.
3. **Fallback por vídeo** — o renderer amostra o `<video>` a cada 1,2 s em um canvas 64×36 e compara a luminância média; mais de 2% dos pixels com diferença > 16 disparam `events:video-motion`. O main ignora esse sinal se a sessão já estiver em Dahua/ONVIF, evitando eventos duplicados. A detecção só existe enquanto a janela da câmera está aberta.

### Estado e hold

`DeviceStatus` ganhou `eventsState`, `eventsSource` e `eventsError`. Os estados são `idle`, `connecting`, `subscribed`, `unsupported`, `error` e `video`, exibidos no formulário de edição da câmera. Falhas reagendam a tentativa em 60 s (120 s quando nenhuma fonte nativa está disponível).

O main mantém o evento ativo por **6 s** desde o último disparo; `Start`/`Stop` do Dahua são convertidos em ativo/inativo com esse hold, e novos disparos renovam o prazo. O renderer recebe `device:event` com `{ deviceId, type, active, source, at }`.

### Renderer

- `DeviceView` desenha uma borda de **1,6 px** com `conic-gradient` animado por `@property --motion-angle` (2,2 s lineares), acima da barra inferior, e uma pílula com ícone do tipo (`Footprints`, pessoa, veículo, som, sabotagem, alarme) no fim da barra de status.
- `DockView` pulsa a categoria e toca um chime sintetizado em Web Audio (sem assets) conforme `settings.categoryAlerts[device.category].sound` (`off`, `soft`, `alert`) e `settings.eventSoundVolume`. O metadata `motionAlerts: false` silencia som e notificação daquela câmera.
- `DockiotRuntime.notifyDeviceEvent` usa `Notification` do Electron para o toast do sistema quando `categoryAlerts[categoria].notify` está ligado. A notificação é silenciosa (`silent: true`), tem throttle de 2,5 s por dispositivo e abre a janela ao ser clicada.
- `WebRtcFeed` só ativa a amostragem quando o status da câmera indica ausência de fonte nativa (`unsupported`, `error` ou `video`).
- **Preferências → Eventos** permite configurar notificação e som por categoria, ajustar o volume e usar **Testar alerta** (`events:test`), que dispara `device:event` nas câmeras abertas para validar o caminho completo.

### Prova e cobertura

- `parse.test.ts` cobre os formatos Dahua e ONVIF; `digestHttp.test.ts` reproduz o vetor RFC 2617; `deviceMonitor.test.ts` garante que mudanças de `eventsState` são transmitidas ao renderer.
- `tuya.test.ts` cobre a classificação de categorias, o mapeamento de DPs (com escala), o empacotamento AES-GCM/assinatura HMAC compatível com o SDK Tuya e o fluxo de sincronização com hub + subdispositivo Zigbee.
- `npm run verify:events` valida borda ativa, pílula, pulso do dock, hold de 6 s, persistência de som/volume por categoria e o fallback `events:video-motion`.
- Durante o desenvolvimento, duas câmeras Intelbras reais assinaram o stream Dahua com Digest. O stream entrega heartbeats; nenhum movimento real ocorreu nas janelas curtas de observação, então a chegada de um evento de movimento depende do detector estar habilitado no equipamento.

## Tuya local

A integração Tuya é **híbrida com sincronização explícita**. A nuvem não é usada em segundo plano: ela só responde a `tuya:start-login`, `tuya:poll-login` e `tuya:sync`.

### Autorização

1. `TuyaCloudService.startLogin(userCode)` chama `POST https://apigw.iotbing.com/v1.0/m/life/home-assistant/qrcode/tokens` com o `client_id` público usado pelo Home Assistant (`HA_3y9q4ak7g4ephrvke`) e schema `haauthorize`. Nenhum Access ID/Secret do usuário é necessário.
2. O QR `tuyaSmart--qrLogin?token=...` é renderizado localmente com `qrcode` e exibido na aba **Tuya**.
3. `pollLogin` consulta o token até o usuário confirmar no app. Em caso de sucesso, guarda `endpoint`, `terminal_id`, `access_token` e `refresh_token` criptografados com `safeStorage` em `settings` (`tuya.session`).
4. Tokens expirados são renovados por `/v1.0/m/token/{refresh_token}` quando necessário.

### Sincronização e cache

`sync()` busca as casas, os dispositivos de cada casa, as especificações (`/v1.1/m/life/{id}/specifications`) e a estratégia de DPs (`/v1.0/m/life/devices/{id}/status`). Para cada dispositivo:

- grava um `Device` com `sourceType = 'tuya'`, host/porta e metadados (`deviceId`, `gatewayId`, `nodeId`, product, protocolo, specs e `powerDp`);
- roda uma **descoberta UDP** (`tuyapi`, portas 6666/6667) e substitui o IP público informado pela nuvem pelo **IP de LAN** do dispositivo; a mesma consulta confirma a **versão de protocolo** (3.3/3.4/3.5), usada na primeira tentativa de conexão local; filhos Zigbee usam o IP e a versão do hub;
- marca como **somente nuvem** os dispositivos que não foram encontrados na rede local (IP público sem rota local), sem tentar conexões fadadas ao erro;
- grava a **local key criptografada** no campo de senha do dispositivo;
- classifica em câmera, sensor, iluminação, clima ou rede por categoria/product name/DPs;
- resolve subdispositivos Zigbee usando o hub (IP/key) + `node_id`;
- mantém o catálogo e as chaves localmente para a próxima inicialização.

O status `tuya:status` mostra `state` (`disabled`, `awaiting-scan`, `authenticated`, `syncing`, `error`), se há sessão, último sync, quantidade de dispositivos, dispositivos locais online, erro e QR atual. A aba Tuya exibe **Nuvem** e **Local** separadamente.

### Comunicação local

`TuyaLocalService` agrupa dispositivos por host + gateway e abre **uma conexão por hub**. Cada grupo usa `tuyapi` (3.1–3.5, handshake 3.4/3.5 e `cid` para subdispositivos) para ler DPs a cada 5 s. DPs conhecidos viram telemetria (`power`, `brightness`, `temperature`, `humidity`, `battery`, `contact`, `motion`, `co2`, `watts`, `volts`, `amps`); os demais são preservados pelo código DP. Comandos `set-power` usam `metadata.tuya.powerDp` e `cid`; comandos `set-dp` acionam canais extras (`switch_2`, `switch_3`). O polling consulta cada filho separadamente e só reconecta o grupo quando nenhum alvo responde.

O renderer usa layouts compactos por categoria: luzes/tomadas mostram um botão de power por canal (símbolo + texto, com auto-flow); sensores de contato mostram um chip Aberto/Fechado; sensores de temperatura/umidade mostram dois cartões lado a lado, cada um com valor e gráfico na cor da métrica; hubs sem telemetria usam um cartão de status de 260×140. A bateria aparece como uma pílula no cabeçalho (porcentagem + barra fina colorida). Nenhum cartão tem scroll. Ao pinar qualquer dispositivo, o cabeçalho interno é ocultado e a bolinha de status vai para antes do título, com tooltip. O `WindowManager` grava **tamanho e posição** de cada card em `layouts` e mantém bounds separados para normal e pinado em `layout.pinnedSizes`; abrir uma categoria não redimensiona janelas existentes (apenas câmeras mantêm a normalização de tamanho uniforme). Todas as janelas podem ser pinadas como as câmeras.

Se a conexão local falhar, o dispositivo permanece no catálogo com status local de erro e a nuvem **não** é usada como fallback automático. Câmeras Tuya ainda não têm pipeline de vídeo local.

## Smart TVs

A categoria `media` agrupa Roku, Samsung Tizen, LG webOS, Android TV/Google Cast e Apple TV/AirPlay. A descoberta é feita em paralelo por três caminhos:

- **Roku**: ECP em TCP 8060; `RokuService` varre a sub-rede e confirma com `device-info`.
- **Samsung/LG/DIAL**: SSDP (`urn:samsung.com:device:RemoteControlReceiver:1`, `urn:lge-com:service:webos-second-screen:1`, `urn:dial-multiscreen-org:service:dial:1`), seguido de leitura da descrição HTTP para nome/modelo.
- **Android TV/Apple TV**: mDNS via `bonjour-service` (`_googlecast._tcp`, `_airplay._tcp`, `_appletv-v2._tcp`).

O `SmartTvDiscoveryService` agrega e deduplica os resultados, dando prioridade a Samsung/LG sobre um DIAL genérico no mesmo host. Cada resultado traz `provider`, `brand`, `model`, `host`, `port`, `protocol`, `controllable` e `needsPairing`.

O `RokuService` mantém um poll por dispositivo Roku a cada 6 s:

- `GET /query/device-info` → modelo, nome, versão, resolução, `power-mode` e `ecp-setting-mode`;
- `GET /query/active-app` → app ativo;
- telemetria `rokuApp`, `rokuAppId`, `rokuPower`, `rokuModel`, `rokuSoftware`, `rokuMode`;
- status online/latência vindo do próprio ECP, não da sonda TCP genérica (o `DeviceMonitor` ignora `sourceType = 'roku'`).

Comandos usam `POST /keypress/<tecla>` e `POST /launch/<appId>`. A lista de apps vem de `GET /query/apps`. O modo **Limited** do Roku retorna 403 para apps/keypress/launch; o serviço traduz para uma mensagem que explica como mudar para **Default**. O modo **Disabled** derruba o ECP e o dispositivo fica offline.

O host é validado como IPv4 de rede privada antes de qualquer requisição. A janela usa `MediaPanel` (380×460 para Roku com controle; 360×240 para status de outras marcas). Quando o Roku fica offline, o painel esconde o controle e os apps e mostra “sem resposta”; no modo Limited o controle fica desabilitado com o caminho para liberar em Default. Samsung, LG, Android TV e Apple TV são cadastradas com os dados da descoberta e monitoradas por TCP; o controle remoto por marca exige pareamento/protocolo específico e entra nas próximas etapas. A aba **Descoberta** executa Smart TVs, ONVIF, Tuya e Starlink em paralelo e o botão **Parar** aborta as buscas em andamento.

## Starlink

A Starlink é consultada localmente em `http://192.168.100.1:9201` usando gRPC-Web no serviço `SpaceX.API.Device.Device/Handle`. O `StarlinkService` monta `get_status` (campo 1004 do `Request`) e `get_history` (campo 1007), lê os frames gRPC-Web e decodifica `DishGetStatusResponse` (campo 2004) e `DishGetHistoryResponse` (campo 2006) sem dependências externas de protobuf. O modelo segue a integração oficial do Home Assistant (`starlink_grpc`). Corpo, frames, campos e varints têm limite de tamanho para resistir a um host local malicioso.

Campos usados: device info/estado, throughput down/up, latência, drop rate, obstrução, stow, Ethernet, alertas, software e o campo `routerId` (reservado; pode vir nulo em firmware atual). O histórico traz 900 amostras de 1 s (15 min): médias de 5 min para latência/queda, potência instantânea e bytes de download/upload no período. O status é derivado de stow, `disablement_code`, `outage.cause`, obstrução e `ready_states`, com motivo legível para cada estado. A telemetria alimenta `StarlinkPanel` (360×260) na categoria Rede. A integração é **somente leitura**: reboot, stow/unstow e configuração não são expostos.

Como não há hardware de todas as marcas de TV para testar, o `DiagnosticsLogger` grava `userData/logs/dockiot.log` com eventos de descoberta, polling e comandos (credenciais redigidas). O usuário pode abrir a pasta em **Configurações → Sobre → Logs**.

## Integrações

A **aba Integrações** (Configurações) substitui a aba Tuya e modela fontes, não dispositivos finais. O usuário escolhe em qual categoria do dock o card de cada API aparece (Sensores, Iluminação, Clima, Rede ou Mídia); `category` guarda essa escolha e `sourceType` identifica o painel.

- **Tuya**: a aba embute o `TuyaPanel` em um box, com login por QR, sincronização, contadores, diagnóstico e desconexão. As luzes/sensores/clima continuam com `sourceType: 'tuya'` nas categorias funcionais. Não existe card separado de conta Tuya.
- `api`: `ApiIntegrationService` faz polling GET de um JSON, resolve campos por JSON Pointer e publica `api0`…`api5` em `DeviceTelemetry`. O `IntegrationFormDialog` testa a URL e mostra até 40 folhas para o usuário escolher até 6; `ApiPanel` renderiza a principal e as secundárias.

O runtime valida `metadata.api` (`url`, `authType`, `fields`), exige uma categoria de exibição válida e deriva `host`/`port` da URL. Segredos usam `passwordEnc`/`safeStorage`; o renderer recebe apenas `hasPassword`. O serviço aplica timeout de 10 s, limite de 2 MB, `redirect: 'manual'`, bloqueio de link-local/metadados e exige HTTPS para credenciais em host público. O monitor TCP é ignorado para `api`; o status vem do `ApiIntegrationService`.

Detalhes de contrato e segurança em `docs/INTEGRATIONS.md`.

## Monitoramento

- Demos: online sempre, latência simulada, telemetria gerada a cada ciclo.
- Dispositivos reais: conexão TCP no host/porta derivados de `host`/`port` ou da URL do stream (554 para RTSP, 80 para HTTP).
- Dispositivos Tuya são excluídos da sonda TCP: o status vem do `TuyaLocalService`, porque filhos Zigbee compartilham o IP do hub e a sonda não valida a local key.
- Dispositivos Roku também são excluídos: o `RokuService` usa ECP HTTP e fornece status, latência e telemetria.
- `api` é excluído: o `ApiIntegrationService` controla o card.
- Samsung, LG, Android TV e Apple TV usam a sonda TCP normal na porta descoberta (8001/3000/8008/7000).
- Resultado: `online`, `latencyMs`, `lastSeenAt`, `error`, `streamState` controlado pelo renderer e `eventsState`/`eventsSource`/`eventsError` vindos do `CameraEventService`.
- O intervalo vem das preferências (10–60 s). Alterações reagendam o monitor.

## Janelas e multi-monitor

- Posições salvas em DIPs.
- Ao abrir, a janela é comparada com `workArea` de todos os displays; a que tiver maior interseção é escolhida e os limites são corrigidos.
- O dock também é corrigido ao iniciar se o monitor salvo não existir mais.
- A distribuição inicial usa até 3 colunas, com margem de 16 px e posição logo abaixo do dock.

## Segurança

- `contextIsolation`, `sandbox`, sem `nodeIntegration`.
- Preload mínimo; nenhum acesso direto a `ipcRenderer`, `fs` ou `child_process`.
- Permissões de mídia/geolocalização/etc. negadas por padrão.
- `window.open` e navegação bloqueados em todas as janelas.
- DevTools bloqueado em produção por `before-input-event` (F12/Ctrl+Shift+I).
- CSP: `default-src 'self'`, scripts apenas do app; `img-src` inclui HTTP(S) para MJPEG; `connect-src` apenas o dev server/loopback.
- API do go2rtc escuta em loopback e sem autenticação; o acesso é restrito à máquina. Isso é confiável apenas em um host controlado.
- O binário do go2rtc é baixado de uma versão fixa do release oficial no GitHub, com host validado, limite de tamanho e SHA-256 conferido contra `resources/go2rtc-assets.json`.
- O banco não persiste senhas em claro quando o cofre do SO está disponível. O log do go2rtc é redigido e restrito ao diretório do usuário.

## Decisões e trade-offs

| Decisão | Motivo | Custo |
| --- | --- | --- |
| `node:sqlite` em vez de better-sqlite3 | zero rebuild nativo, cross-platform | API ainda relativamente nova; exige Electron/Node recente |
| go2rtc em vez de FFmpeg puro | WebRTC, codecs e reconexão prontos | binário extra; processo local |
| Janelas independentes sem `parent` | câmeras continuam visíveis/focáveis separadamente | gerenciamento manual de ciclo de vida |
| Renderer único para três papéis | bundle e contratos compartilhados | papel precisa ser resolvido no main |
| Credenciais no main | nunca expor senha ao renderer | URL RTSP precisa ser montada no main |
| MJPEG direto no `<img>` | simples e de baixa latência | exceção às credenciais fora do main |
| Eventos em cascata Dahua → ONVIF → vídeo | funciona com câmeras que expõem API, ONVIF ou nenhum dos dois | fallback por vídeo depende da janela aberta |
| SQLite local | operação offline e consultas simples | sem sincronização multi-dispositivo |

## Atualizações

`UpdateService` consulta `GET /repos/roalvesrj/dock-iot/releases/latest` (ou `DOCKIOT_UPDATE_API_URL` em testes), compara a tag com `app.getVersion()` e escolhe o instalador por `process.platform`/`process.arch`:

- Windows: setup `.exe` x64/arm64;
- Linux: `.deb` ou `.AppImage` (preferindo AppImage quando `APPIMAGE` está definido);
- macOS: `.dmg` (fallback `.zip`).

O status é enviado para `dock`/`settings` por `updates:status-changed`. O dock mostra um pill quando há versão nova; `updates.open` abre Configurações → Sobre com o modal de novidades. O download roda no main, exige HTTPS em hosts do GitHub, limita o tamanho, exige `SHA256SUMS.txt` e confere o SHA-256 antes de aplicar.

No Linux rodando de AppImage (`APPIMAGE` definido), a atualização **substitui o próprio arquivo** com cópia + `fsync` + `rename` atômico no mesmo diretório e relança depois que o processo atual encerra (liberando o lock de instância única). Se a troca falhar, o AppImage atual fica intacto e o app orienta a baixar manualmente pela release. Nos demais casos (`.deb`, Windows, macOS) o instalador é aberto com `shell.openPath`/`spawn`. Na inicialização, instaladores com mais de 1 h em `%TEMP%/dockiot-updates` e sobras `.new-*` ao lado do AppImage são removidos. Em desenvolvimento o polling automático fica desligado; o botão “Verificar” continua funcional.

## Localização

A UI segue o locale do sistema (`app.getSystemLocale()`, com override `DOCKIOT_LOCALE`). A dock e os textos de boot são localizados em **inglês** (base) e **português** por `src/renderer/src/i18n`, e o `<html lang>` acompanha. As janelas de Configurações e de dispositivo ainda estão em pt-BR (PEN-27). A documentação é publicada em `README.md` (inglês, base) e `README.pt-BR.md`.

## O que ainda não está aqui

- Gravação em disco, timeline e retenção.
- PTZ, presets e áudio bidirecional.
- Eventos proprietários do UniFi Protect (a integração atual usa detecção por vídeo quando não há credenciais/API).
- Detecção local por vídeo em segundo plano, sem a janela da câmera aberta.
- Adaptadores reais para MQTT, Zigbee, Home Assistant, HTTP de sensores etc.
- Assinatura/notarização de código.
- i18n. A interface está em pt-BR.
- Testes E2E de vídeo com uma câmera física. O pipeline completo (RTSP sintético H.264 → go2rtc → WHEP → `<video>`) foi validado com `npm run verify:stream`; o script usa ffmpeg para publicar um `testsrc2` em um go2rtc externo e confere `readyState`/`currentTime` no renderer. As assinaturas de eventos Dahua foram validadas em câmeras Intelbras reais, mas sem capturar um movimento real nas janelas de teste.
