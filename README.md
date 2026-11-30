# DockIoT

Um dock flutuante para os dispositivos da sua rede. Câmeras IP primeiro; sensores, iluminação, clima e rede no mesmo lugar. **Local-first: a nuvem é usada apenas para autenticar/sincronizar o Tuya.**

![DockIoT com câmeras abertas](docs/screenshots/hero.png)

> **Nome de trabalho.** O produto no código se chama **DockIoT**. Há uma lista de nomes alternativos em [`docs/NAMES.md`](docs/NAMES.md).

## O que já funciona

- **Dock flutuante frameless, compacto e auto-dimensionado**: 58 px de altura, sem faixa vazia em volta, sem barras de rolagem e com tiles de categoria coloridos. Largura acompanha o conteúdo.
- **Janelas independentes por dispositivo** — cada câmera abre em uma `BrowserWindow` própria, redimensionável, com posição e tamanho persistidos, **maximizar/restaurar** e tela cheia confiáveis.
- **Câmeras de resoluções diferentes** se ajustam inteiras à janela (`contain`), com letterbox interno em vez de corte. No **modo pinado**, a janela assume a proporção da câmera para exibir o quadro inteiro, sem barras e sem corte.
- **Tamanho das janelas de câmera configurável**: **Grande** (540×416) ou **Pequeno** (360×280), aplicado ao abrir e ao clicar em **Câmeras**. O modo pequeno mantém o enquadramento completo.
- **Clique em Câmeras abre todas no tamanho configurado** (Grande 540×416 ou Pequeno 360×280), inclusive normalizando janelas que estavam grandes, maximizadas ou em tela cheia.
- **Barra simplificada**: status e latência ficam na sobreposição inferior da imagem; o topo mostra nome, local com ícone e controles.
- **Modo pinado** deixa o vídeo de ponta a ponta, sem barras: a janela se ajusta à proporção da câmera, o chrome e as ações aparecem no hover/foco, e nome + local + status ficam sobre a imagem em chips translúcidos permanentes.
- **Áudio detectado por faixa WebRTC**: se não houver faixa, o botão fica desabilitado; se a câmera usar um codec incompatível, **Transcodificar áudio** converte para Opus via FFmpeg.
- **Eventos de câmera** com borda fina animada percorrendo a imagem, pílula de evento na barra inferior, som opcional no dock e notificação do sistema.
- **Três fontes de eventos em cascata**: stream HTTP Dahua/Intelbras (`eventManager.cgi`), ONVIF PullPoint e detecção local de movimento por vídeo quando não há API ou credenciais — o evento fica ativo por ~6 s.
- **Alertas por categoria**: notificação do sistema e som (Desligado/Suave/Alerta) independentes para Câmeras, Sensores, Iluminação, Clima e Rede, com volume global.
- **Tuya local**: autorização por QR do app Smart Life/Tuya, sincronização sob demanda de catálogo, local keys, schemas e node IDs; depois o controle é local (3.1–3.5), inclusive subdispositivos Zigbee atrás do hub. Luzes e tomadas têm acionamento por canal; a nuvem só é usada ao autorizar/sincronizar e o status fica visível na aba Tuya.
- **Categoria Mídia**: agrupa Smart TVs hoje e Amazon Echo no futuro. A descoberta cobre Roku, Samsung, LG, Android TV e Apple TV; o Roku tem controle remoto completo via ECP e as demais marcas são identificadas, cadastradas e monitoradas, com controle remoto por marca entrando nas próximas etapas.
- **Aba Integrações** substitui a aba Tuya: reúne a **conta Tuya** (box com estado, contagem, sync e diagnóstico) e integrações **API HTTP/JSON**. Você escolhe em qual categoria do dock o card de cada API aparece; luzes, sensores e clima continuam nas categorias próprias.
- **Cartões compactos**: sensores de porta/janela usam uma janela pequena com estado (Aberto/Fechado) e bateria em porcentagem com barra fina colorida por nível.
- **Câmeras IP** com três modos de exibição:
  - `demo` — imagens de demonstração com HUD e timestamp;
  - `RTSP/ONVIF` — convertido localmente para WebRTC pelo go2rtc;
  - `MJPEG` — reprodução direta em `<img>`.
- **Descoberta unificada** por WS-Discovery (ONVIF), ECP/SSDP/mDNS (Smart TVs), UDP Tuya e gRPC-Web Starlink, com leitura de perfis ONVIF e cadastro rápido de Smart TVs e Starlink.
- **Aba Descoberta** dispara as buscas em paralelo; Smart TVs aparecem com marca/modelo e os dispositivos Tuya com IP e ID, levando para a aba Integrações para sincronizar as local keys.
- **Motor de vídeo** `go2rtc` gerenciado pelo app: detecta binário, baixa sob demanda, inicia em portas privadas (`127.0.0.1`), reinicia e registra logs. Ao fechar a janela da câmera, o stream e o produtor RTSP são removidos para não deixar conexões penduradas no equipamento.
- **SQLite nativo** via `node:sqlite` (sem módulo nativo para recompilar) para dispositivos, layouts e preferências.
- **Credenciais** cifradas com `safeStorage` do sistema operacional quando disponível; nunca são expostas ao renderer.
- **Monitoramento de disponibilidade** por TCP, com status e latência em tempo real em todas as janelas.
- **Tema Midnight** (padrão) e **Graphite**, tipografia Instrument Sans + IBM Plex Mono.
- **Integração com o desktop**: bandeja, atalho global (`Alt+Shift+D`), iniciar com o sistema (Windows/macOS/Linux), ocultar o dock sem encerrar o app.
- **Configurações completas**: cadastro/edição/teste/exclusão, descoberta ONVIF, preferências do dock, dados e diagnóstico do motor.
- **Atualizações pelo GitHub**: verifica a release mais recente por SO/arquitetura, destaca a novidade no dock e mostra notas + download/instalação no Sobre. Downloads usam HTTPS, hosts do GitHub, limite de tamanho e SHA-256 obrigatório; no Linux o AppImage se substitui no lugar e relança.
- **Build para Windows, macOS e Linux** com electron-builder; release automática na `main` com instaladores, notas e checksums.
- **Testes unitários** para banco, parsing ONVIF/eventos, WS-Discovery, Digest HTTP e normalização de URLs.
- **Pipeline RTSP → go2rtc → WebRTC → `<video>` validado** com um stream RTSP sintético H.264 local (`npm run verify:stream`), incluindo a rota de transcodificação **Forçar H.264**. O caminho MJPEG também foi verificado com um servidor multipart local.
- **Alertas de evento validados** por `npm run verify:events` (borda, pílula, dock, hold e preferências) e assinatura Dahua real conferida em câmeras Intelbras de teste durante o desenvolvimento.

### Dados de demonstração

No primeiro uso o banco é semeado com **7 dispositivos simulados** (3 câmeras + sensor + luz + clima + rede), todos marcados com `demo`. Eles existem para que o dock já abra com conteúdo. Podem ser removidos em **Configurações → Dispositivos → Remover demonstração** ou em **Preferências → Dados**.

Câmeras de demonstração usam recortes do mockup em [`docs/Mockup.png`](docs/Mockup.png). Sensores, luzes, clima e rede têm telemetria simulada localmente; integrações reais dessas categorias estão no roadmap.

## Screenshots

| Dock | Câmera |
| --- | --- |
| ![Dock](docs/screenshots/dock.png) | ![Câmera](docs/screenshots/camera-jardim.png) |

| Dispositivos | Preferências |
| --- | --- |
| ![Configurações](docs/screenshots/settings-devices.png) | ![Preferências](docs/screenshots/settings-preferences.png) |

| Tuya | Descoberta ONVIF |
| --- | --- |
| ![Tuya](docs/screenshots/settings-tuya.png) | ![Descoberta](docs/screenshots/settings-discovery.png) |

| Menu contextual | Câmera fixada (overlay) | Câmera pequena (pinada) |
| --- | --- | --- |
| ![Menu contextual](docs/screenshots/settings-menu.png) | ![Câmera fixada](docs/screenshots/camera-pinned.png) | ![Câmera pequena](docs/screenshots/camera-pequena.png) |

| Evento de movimento | Preferências de eventos |
| --- | --- |
| ![Borda de movimento](docs/screenshots/camera-motion.png) | ![Eventos](docs/screenshots/settings-events.png) |

Mais imagens em [`docs/screenshots/`](docs/screenshots/).

## Requisitos

- **Node.js 22.13+** (o projeto foi validado com Node 24 e Electron 45).
- **npm 10+**.
- Windows 10+, macOS 12+ ou uma distribuição Linux com X11/Wayland e suporte a bandeja.
- **Linux no Windows:** WSL 2 com Ubuntu, Node 22.13+ dentro do WSL e WSLg (para os testes de GUI). O script instala/empacota em uma cópia nativa em `~/.cache/dockiot-linux`.
- Opcional: `ffmpeg` no PATH para transcodificação/áudio em casos específicos. H.264 em passthrough não exige FFmpeg.

## Rodando em desenvolvimento

```bash
npm install
npm run dev
```

Se o npm 12+ bloquear o script de instalação do Electron, rode o download manualmente:

```bash
node node_modules/electron/install.js
```

O app abre o dock e semeia os dispositivos de demonstração. As configurações abrem pela engrenagem do dock.

### Motor de vídeo (opcional para demos)

Câmeras RTSP precisam do [go2rtc](https://github.com/AlexxIT/go2rtc). Há dois caminhos:

1. **Pelo app:** Configurações → Preferências → Motor de vídeo → **Instalar motor**. O download vem do release oficial no GitHub e fica em `userData/bin`.
2. **Antes do build:** baixe o binário para `resources/bin` para incluí-lo no instalador:

```bash
npm run go2rtc:fetch
```

O app procura o executável nesta ordem:

1. `DOCKIOT_GO2RTC_PATH`
2. caminho escolhido manualmente nas Preferências
3. `userData/bin/go2rtc[.exe]`
4. `resources/bin/go2rtc[.exe]` (dev e pacote)
5. PATH do sistema (via spawn)

O go2rtc escuta apenas em `127.0.0.1`, com portas altas escolhidas dinamicamente. Nenhum frame passa por servidores externos.

## Adicionando uma câmera

### RTSP / MJPEG manualmente

1. Abra **Configurações → Dispositivos → Adicionar → Câmera IP**.
2. Escolha **RTSP/ONVIF** ou **MJPEG (HTTP)**.
3. Informe nome, local e o endereço. Credenciais embutidas na URL são movidas automaticamente para os campos seguros.
4. Use **Testar conexão** para verificar a porta TCP.
5. Salve. A janela da câmera abre automaticamente.

### ONVIF

1. **Configurações → Descoberta → Escanear rede**.
2. O app envia um `Probe` WS-Discovery e lista as câmeras que respondem.
3. **Configurar** → informe usuário/senha → **Buscar perfis**.
4. Escolha o perfil (o app prefere H.264 na maior resolução) e adicione.

Se a câmera não aparecer, confirme que ela está na mesma sub-rede, que o multicast não está bloqueado e que o firewall não está bloqueando UDP 3702.

### UniFi Protect (RTSPS com `enableSrtp`)

Links de compartilhamento do UniFi Protect vêm no formato:

```text
rtsps://192.168.0.1:7441/<token>?enableSrtp
```

O `?enableSrtp` ativa SRTP, que o go2rtc não consome para WebRTC e costuma resultar em imagem verde/criptografada. O DockIoT normaliza o link internamente:

- remove `enableSrtp`;
- troca `rtsps://` por `rtspx://` (ignora o certificado autoassinado do console).

O endereço original continua salvo; a transformação acontece só na conexão. A tela de edição mostra um aviso quando detecta esse tipo de link.

Se a imagem continuar verde, o perfil compartilhado provavelmente está em **H.265/HEVC** e o Chromium/GPU não está decodificando. Nesse caso, edite a câmera e ative **Forçar H.264** — o go2rtc passa a usar FFmpeg para transcodificar. Isso exige `ffmpeg` no PATH; o caminho foi validado por `npm run verify:stream`.

### Áudio

- O botão de áudio só habilita quando o WebRTC recebe uma **faixa de áudio** da câmera.
- Se ele ficar desabilitado, a câmera não está entregando áudio compatível (codec, configuração da câmera ou stream sem áudio).
- Para câmeras Intelbras/MIBO e outras que usam **AAC**, edite a câmera e ative **Transcodificar áudio**. O vídeo é copiado; só o áudio é convertido para Opus via FFmpeg.
- O áudio começa mutado para garantir autoplay; clique no alto-falante para ouvir.
- O caminho de detecção e o pacote `#video=h264#audio=opus` são cobertos por `npm run verify:stream`.

### Eventos de movimento

O DockIoT abre uma sessão de eventos por câmera real e tenta as fontes nesta ordem:

1. **Dahua/Intelbras HTTP** — `GET /cgi-bin/eventManager.cgi?action=attach&codes=[...]&heartbeat=5` com Digest auth. Reconhece `VideoMotion`, `CrossLineDetection`, `CrossRegionDetection`, `SmartMotionHuman`, `SmartMotionVehicle`, `AudioMutation`, `AudioAnomaly`, `VideoLoss`, `VideoBlind` e `AlarmLocal`.
2. **ONVIF PullPoint** — `GetCapabilities` → `CreatePullPointSubscription` → `PullMessages` a cada ~8 s. Reconhece tópicos de movimento, pessoa, veículo, áudio e sabotagem.
3. **Detecção local por vídeo** — se a câmera não expõe eventos ou não há credenciais (caso comum em links compartilhados do UniFi Protect), o renderer compara quadros reduzidos (64×36) a cada 1,2 s enquanto a janela estiver aberta.

Quando um evento chega:

- uma **borda de 1,6 px** com gradiente cônico percorre a imagem (turquesa para movimento, âmbar para som, vermelho para sabotagem);
- a barra inferior mostra, no fim das informações, uma pílula com ícone do tipo de evento e o rótulo `Movimento`, `Pessoa`, `Veículo`, `Som`, `Sabotagem` ou `Alarme`;
- a categoria **Câmeras** no dock pulsa;
- o evento permanece ativo por cerca de **6 s** após o último disparo.

As notificações e os sons são configurados **por categoria** em **Preferências → Eventos**:

- **Notificação**: toast do sistema operacional. Clique na notificação abre a janela do dispositivo.
- **Som**: **Desligado**, **Suave** ou **Alerta**, tocado no dock via Web Audio; o volume é global.
- **Testar alerta** dispara o evento nas câmeras abertas (ou na primeira câmera cadastrada).

Cada câmera também tem o interruptor **Alerta de movimento** no formulário de edição, que silencia som e notificação daquela câmera. A borda e a pílula continuam como alerta visual na janela. O estado da sessão (`Dahua`, `ONVIF`, detecção por vídeo ou erro) aparece no mesmo formulário.

> Credenciais ficam no main process e não são exibidas nas telas. A exceção é o modo **MJPEG**, que usa a URL com usuário/senha diretamente no `<img>` para reprodução; RTSP/ONVIF passam pelo go2rtc sem expor a senha ao renderer. O som é sintetizado localmente via Web Audio, sem arquivos ou serviços externos.

### Tuya local

A aba **Configurações → Tuya** faz a autorização pelo mesmo mecanismo de QR usado pelo Home Assistant/Tuya Local, sem pedir Access ID/Secret:

1. No app **Tuya Smart** ou **Smart Life**, abra **Me → engrenagem → Account and Security → User Code** e copie o código.
2. Cole em **User Code do app** e clique em **Conectar com QR**.
3. Escaneie o QR em **Tuya/Smart Life → + → Escanear** e confirme. A primeira sincronização acontece automaticamente.
4. Use **Sincronizar agora** sempre que adicionar/remover dispositivos no app para atualizar catálogo, schemas, local keys e `node_id` dos subdispositivos Zigbee.

O cartão **Comunicação Tuya** mostra:

- **Nuvem**: desligada, aguardando QR, autenticada, sincronizando ou erro;
- **local**: quantos dispositivos Tuya estão respondendo localmente;
- último horário de sincronização.

A nuvem é usada **somente** ao autenticar/sincronizar; não há polling da nuvem em segundo plano. Depois da sincronização, sessão e local keys ficam criptografadas no cofre local quando o sistema oferece um keyring; sem keyring, elas valem apenas para a execução atual e a aba **Integrações** (box Tuya) mostra um aviso. A DockIoT lê/controla os dispositivos por TCP 6668 com os protocolos 3.1 a 3.5. Dispositivos atrás de um hub usam a local key do hub + `node_id` do filho.

Durante a sincronização a DockIoT também faz uma descoberta UDP na rede local (`tuyapi`, portas 6666/6667) para trocar o IP público informado pela nuvem pelo IP de LAN de cada dispositivo e confirmar a **versão do protocolo** (3.3/3.4/3.5). Filhos Zigbee herdam o IP e a versão do hub. Dispositivos que não aparecem na rede local ficam como **somente nuvem** e não entram no polling local.

Luzes e tomadas expõem um botão de power por canal (`switch`, `switch_2`, `switch_3`…), com o nome do canal abaixo do símbolo. Sensores de contato mostram **Aberto/Fechado** em um chip; sensores de temperatura/umidade mostram dois cartões lado a lado com valor e gráfico na cor da métrica. A bateria fica como uma pílula no cabeçalho (porcentagem + barra fina: verde ≥ 50%, âmbar ≥ 20%, vermelho abaixo). As janelas são compactas (contato 280×168, clima 380×240, luz 360×200, hub 260×140), sem scroll, e podem ser pinadas como as câmeras — ao pinar, o cabeçalho interno some e o status vira uma **bolinha colorida antes do título**, com tooltip. **Cada card grava o próprio tamanho e posição**, separadamente para o modo normal e o pinado; abrir a categoria não reposiciona nem redimensiona janelas já existentes. A aba **Integrações → Tuya** traz um **Diagnóstico de comunicação** com todos os dispositivos que não estão online, incluindo câmeras, e o motivo de cada um.

Se a chave local estiver ausente ou o dispositivo não responder, ele continua listado na categoria correta, com o status local indicando a falha. Nenhum dado de nuvem é enviado de volta.

### Mídia: Smart TVs (Roku, Samsung, LG, Android TV e Apple TV)

A categoria **Mídia** agrupa Smart TVs nesta versão e está preparada para Amazon Echo no futuro. A descoberta usa apenas a rede local, sem nuvem e sem conta:

- **Roku** — ECP em TCP 8060; status, app ativo, controle remoto completo, lista de apps e abertura de apps.
- **Samsung (Tizen)** — descoberta por SSDP; identificação de nome/modelo e status via TCP 8001.
- **LG (webOS)** — descoberta por SSDP; identificação e status via TCP 3000.
- **Android TV / Google TV / Cast** — descoberta por SSDP (DIAL) e mDNS (Google Cast); identificação e status.
- **Apple TV / AirPlay** — descoberta por mDNS; identificação e status.

Nesta versão, o **controle remoto completo é do Roku**. Samsung, LG, Android TV e Apple TV são identificadas, cadastradas com os dados da respectiva (marca, modelo, host e protocolo) e monitoradas; o controle por marca exige pareamento/protocolo específico e entra nas próximas etapas. Nada é enviado para a internet.

Para o Roku:

1. No Roku, abra **Settings → System → Advanced system settings → Control by mobile apps → Network access** e selecione **Default**.
2. No DockIoT, abra **Dispositivos → Adicionar → Smart TV** e escolha **Roku**, ou use **Descoberta → Escanear rede**.
3. Informe o IP (por exemplo `192.168.0.31`) e a porta `8060`, ou clique em **Procurar Roku na rede**.
4. Salve. A janela mostra status, modelo, app ativo, controle remoto e lista de apps.

O modo **Limited** do Roku permite ler `device-info` e `active-app`, mas bloqueia lista de apps, `keypress` e `launch`. O DockIoT detecta isso, mostra um aviso na janela e explica como mudar para **Default**. O modo **Disabled** desliga o ECP e o Roku aparece offline.

A aba **Descoberta → Escanear rede** procura Smart TVs, câmeras ONVIF, dispositivos Tuya e Starlink ao mesmo tempo; o IP manual continua sendo o caminho mais confiável quando o roteador bloqueia multicast/mDNS.

### Starlink

A Starlink é detectada em `http://192.168.100.1/` e consultada localmente via **gRPC-Web** em `192.168.100.1:9201` (serviço `SpaceX.API.Device.Device/Handle`). Nada é enviado para a internet e não há login.

O card em **Rede** mostra:

- status (online, buscando satélites, inicializando, superaquecido, obstruído, em espera ou desativado com motivo);
- download/upload em Mbps, latência atual e média de 5 min;
- taxa de queda atual e média de 5 min, obstrução em % e uptime;
- potência (ou `n/d` quando o firmware não informa), consumo de dados dos últimos 15 min (download/upload) e contagem de quedas;
- hardware, software, velocidade de Ethernet e alertas do dish;
- botão **Diagnóstico** que abre a interface local da Starlink.

Os campos seguem o modelo usado pela integração oficial do Home Assistant (`starlink_grpc`): `get_status` para o estado atual e `get_history` (900 amostras de 1 s) para médias e consumo. A integração é **somente leitura** nesta versão: não faz reboot, stow/unstow nem altera configurações. Se a Starlink estiver em outra sub-rede, cadastre o IPv4 em **Dispositivos → Adicionar → Rede → Starlink**.

Logs de descoberta, polling, pareamento e comandos ficam em `userData/logs/dockiot.log` (credenciais redigidas); abra a pasta em **Configurações → Sobre → Logs**.

### Integrações: conta Tuya e API HTTP

A aba **Configurações → Integrações** substitui a antiga aba Tuya e reúne as fontes de dados do dock; **não é uma categoria do dock**:

- **Tuya**: um box com o painel de comunicação existente — login por QR, sincronização, contadores, diagnóstico e desconexão. As luzes, sensores e o clima importados continuam em **Iluminação**, **Sensores** e **Clima**.
- **API HTTP**: cadastre um endpoint JSON, escolha a autenticação (nenhuma, Bearer, Basic ou API key em header), teste a leitura e selecione os campos com busca e filtro de métricas.

Ao criar ou editar uma API, você escolhe **onde exibir** o card: **Sensores, Iluminação, Clima, Rede ou Mídia**. Depois de ler os dados, o DockIoT **sugere o tipo de card** pelos campos retornados e mostra o seletor junto da lista de campos. Você pode trocar:

- **Personalizado** — principal + secundários;
- **Clima** — temperatura/umidade em destaque, pressão e demais campos em grade;
- **Chuva** — total, taxa, ontem, 7 dias e 30 dias (até 5 campos, com `mm`/`mm/h` automáticos).

O dock continua com as seis categorias funcionais.

A leitura acontece no processo principal. Tokens ficam no cofre do sistema e nunca são enviados ao renderer. A URL não pode conter usuário/senha nem `token`, `key`, `password` e afins na query. Respostas são limitadas a 2 MB, redirecionamentos não são seguidos e hosts link-local/metadados são bloqueados. HTTP com credenciais é aceito apenas em rede local; hosts públicos exigem HTTPS.

Ao editar um card, o DockIoT relê a API com o token salvo e mostra todos os campos disponíveis para adicionar/remover. Cada card aceita até 6 campos (5 na chuva); para exibir mais, use **Criar outro card com esta API** e divida os campos — não há limite de cards por API.

O mapeamento usa JSON Pointer (`/data/temperature`, `/readings/0/value`) e formatos declarativos (`texto`, `número`, `porcentagem`, `data`, `sim/não`). A busca de campos aceita nome ou caminho; “Só números e Sim/Não” esconde textos e timestamps. Não há script/fórmula executável. Detalhes e limitações em `docs/INTEGRATIONS.md`.

## Atalhos e comportamento de janela

| Ação | Como |
| --- | --- |
| Mostrar/ocultar o dock | `Alt+Shift+D` (configurável) |
| Abrir configurações | Engrenagem no dock |
| Abrir todas as câmeras | Clique em **Câmeras** |
| Recolher janelas abertas | `×` com contador no dock |
| Maximizar / restaurar a janela | Botão quadrado no chrome da câmera |
| Fixar / despinar câmera | Alfinete; fixa acima das janelas, ajusta a proporção da câmera, remove as barras e sobrepõe os dados na imagem |
| Tela cheia da câmera | Duplo clique no vídeo, botão de expandir ou `F11` |
| Sair da tela cheia | `Esc` ou `F11` |
| Ocultar o dock sem sair do app | Botão `^` no dock, bandeja ou atalho |

Posições e tamanhos normais das janelas são salvos em SQLite — fechar uma câmera maximizada ou em tela cheia não contamina o tamanho compacto salvo. **Reabrir dispositivos ao iniciar** é opcional e fica desligado por padrão.

## Arquitetura em uma tela

```text
┌─────────────────────────── Electron main ───────────────────────────┐
│ DockiotRuntime                                                       │
│  ├─ SQLite (node:sqlite)  devices / layouts / settings              │
│  ├─ DeviceMonitor         TCP, status e telemetria demo             │
│  ├─ Go2rtcService         processo local, API 127.0.0.1, WHEP       │
│  ├─ OnvifDiscovery        WS-Discovery + perfis ONVIF               │
│  ├─ CameraEventService    Dahua HTTP, ONVIF PullPoint, vídeo        │
│  └─ WindowManager         dock, N janelas de dispositivo, settings  │
└───────────────▲───────────────────────────────────▲─────────────────┘
                │ IPC tipado + validação zod        │
┌───────────────┴──────────┐          ┌─────────────┴────────────────┐
│ preload (contextBridge)  │          │ preload (contextBridge)      │
└───────────────┬──────────┘          └─────────────┬────────────────┘
                │                                    │
        Dock renderer                        Device / Settings renderer
        Vue 3 + Vuetify 3                    Vue 3 + Vuetify 3 + Lucide
```

- **Sem `nodeIntegration`**, `contextIsolation: true`, `sandbox: true` e allowlist de IPC.
- Navegação e `window.open` bloqueados; links externos passam por `shell.openExternal` com validação HTTP(S).
- CSP restritiva para scripts; apenas imagens HTTP(S) são permitidas para MJPEG/snapshots.
- Segredos ficam no main process e só são descriptografados no momento de abrir o stream. Exceção: o modo MJPEG entrega a URL com credenciais ao `<img>` do renderer.

Detalhes em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Estrutura do projeto

```text
src/
├─ main/                 # processo principal
│  ├─ db/                # SQLite, migrações e repositórios
│  ├─ ipc/               # handlers + validação zod
│  ├─ services/          # go2rtc, ONVIF, eventos, monitor, segredos
│  ├─ windows.ts         # dock, janelas de dispositivo, configurações
│  ├─ runtime.ts         # orquestração e regras de negócio
│  └─ index.ts           # ciclo de vida, tray, atalhos
├─ preload/              # API tipada exposta ao renderer
├─ renderer/             # Vue 3 + Vuetify 3
│  ├─ views/             # DockView, DeviceView, SettingsView
│  ├─ components/        # dock, device, settings, UI base
│  ├─ composables/       # toast
│  ├─ styles/            # tokens, base e formulários
│  └─ assets/demo/       # recortes das câmeras de demonstração
└─ shared/               # tipos, contratos de IPC, constantes, URLs
scripts/                 # verificações E2E, capturas e pipeline Linux/WSL
```

## Scripts

| Script | O que faz |
| --- | --- |
| `npm run dev` | electron-vite em modo desenvolvimento |
| `npm run build` | typecheck completo + build de produção em `out/` |
| `npm start` | abre o build de produção |
| `npm test` | Vitest (96 testes) |
| `npm run typecheck` | `tsc` no main/preload e `vue-tsc` no renderer |
| `npm run lint` | ESLint (TypeScript + Vue) |
| `npm run format` | Prettier em `src`, `scripts` e configs |
| `npm run format:check` | confere a formatação sem alterar arquivos |
| `npm run icons` | gera PNG/ICO/tray a partir do SVG da marca |
| `npm run go2rtc:fetch` | baixa o go2rtc para `resources/bin` |
| `npm run verify:stream` | sobe RTSP sintético com vídeo/áudio e valida WebRTC, snapshot, H.264 forçado e áudio Opus |
| `npm run verify:windows` | valida dock, tamanhos grande/pequeno, maximizar/restaurar, tela cheia, pinado e reabertura |
| `npm run verify:events` | valida borda animada, pílula, dock, hold de 6 s, preferências de som e fallback por vídeo |
| `npm run verify:a11y` | axe-core nas janelas reais |
| `ROKU_HOST=192.168.0.31 npm run verify:roku` | valida um Roku real (ECP, apps, keypress e a11y) |
| `npm run test:linux` | sincroniza para o WSL, roda testes e build Linux |
| `npm run verify:linux` | testa/builda no WSL e roda `verify:events` com GUI via WSLg |
| `npm run verify:linux:packaged` | empacota no WSL e faz smoke test do app Linux (`linux-unpacked`) |
| `npm run verify:packaged` | smoke test do app empacotado (eventos, pinado e tamanhos) |
| `npm run dist:win` | instalador NSIS x64/arm64 |
| `npm run dist:mac` | DMG/ZIP x64/arm64 |
| `npm run dist:linux` | AppImage/DEB nativo no Linux |
| `npm run dist:linux:wsl` | AppImage/DEB via WSL, com go2rtc Linux, em `release/linux/` |
| `npm run dist:all` | testa, gera o instalador Windows e o pacote Linux via WSL |
| `node scripts/capture-screenshots.mjs` | captura screenshots reais dos três tipos de janela |

Para capturas, o script usa Playwright + Electron e um `userData` descartável em `.tmp/screenshot-profile`.

> Os scripts `verify:*` pressupõem um build de produção (`npm run build`), usam um `userData` temporário e não tocam no seu banco real. O `verify:stream` também exige `ffmpeg`/`ffprobe` no PATH e o go2rtc em `resources/bin`.

## Empacotamento

```bash
npm run go2rtc:fetch   # opcional: inclui o motor no instalador
npm run dist:win
```

- Ícones em `build/icon.png` e `build/icon.ico` (gerados por `npm run icons`).
- `resources/icon.png` é copiado para o pacote; `resources/bin` é copiado como `bin` quando existe.
- O CI em `.github/workflows/ci.yml` roda `typecheck`, `lint`, `format:check`, testes e build em cada push/PR.
- Windows: instaladores não são assinados neste repositório. Para distribuição pública, configure `CSC_LINK`/`CSC_KEY_PASSWORD` (ou um certificado no store) e valide com `signtool`; sem assinatura o SmartScreen exibe aviso.
- macOS: assinatura e notarização não estão configuradas neste repositório; defina `CSC_LINK`, `CSC_KEY_PASSWORD` e as credenciais de notarização antes de distribuir.
- Linux: AppImage e DEB em `release/linux/`; bandeja e transparência dependem do ambiente gráfico.
- Publique os hashes SHA-256 dos instaladores junto da release para permitir verificação manual.

### Linux no Windows via WSL

O script usa uma cópia nativa no filesystem do WSL para não misturar `node_modules` do Windows com binários Linux. O go2rtc Linux é baixado automaticamente para o pacote.

```bash
npm run test:linux             # testes + build no WSL
npm run verify:linux           # testes + build + verificação GUI via WSLg
npm run verify:linux:packaged  # empacota e testa o app Linux empacotado
npm run dist:linux:wsl         # AppImage + DEB em release/linux/
npm run dist:all               # testes + instalador Windows + pacotes Linux
```

Pré-requisitos no WSL:

```bash
sudo apt install rsync
# Node 22.13+ via nvm (recomendado) ou NodeSource
node -v
```

- O cache de build fica em `~/.cache/dockiot-linux`; remova essa pasta para forçar uma instalação limpa.
- A verificação GUI usa WSLg (`DISPLAY`/`WAYLAND_DISPLAY`). Se o WSLg não estiver disponível, use `test:linux` e `dist:linux:wsl`, que não abrem janelas.
- Para executar o AppImage diretamente, instale `libfuse2` ou use `--appimage-extract-and-run`.
- `author.email`, `homepage` e `linux.maintainer` usam placeholders (`dev@dockiot.local` / `https://dockiot.local`) para satisfazer os metadados do DEB. Troque antes de uma distribuição pública.

## Limitações conhecidas

- **Sem gravação, PTZ ou áudio bidirecional** nesta versão.
- **Smart TVs**: o Roku tem controle remoto e lista de apps completos (exige **Network access = Default**). Samsung, LG, Android TV e Apple TV são identificadas e cadastradas com status, mas o controle remoto por marca ainda não está disponível nesta versão. Echo entra no roadmap.
- **Starlink**: integração local somente leitura (status, throughput, latência, obstrução, uptime e alertas). Reboot/stow/configuração não são expostos. O IP de fábrica é `192.168.100.1`; redes roteadas exigem cadastro manual do IPv4 em **Rede → Starlink**.
- **Integrações de API**: MVP somente leitura (`GET` + JSON), sem OAuth2, paginação, múltiplas requisições ou ações de escrita. A URL é visível no renderer (sem segredos); DNS rebinding ainda não é mitigado.
- **Tuya em Integrações**: o box da aba Integrações é o mesmo painel de comunicação (login/sync/diagnóstico); as luzes/sensores/clima continuam nas categorias funcionais.
- **Eventos nativos** dependem de Dahua/Intelbras HTTP ou ONVIF PullPoint; câmeras que só oferecem API proprietária (por exemplo, UniFi Protect sem credenciais) usam detecção local por vídeo, que só roda enquanto a janela da câmera estiver aberta.
- **Links compartilhados do UniFi Protect** não expõem eventos por este app; a detecção local é o fallback. O stream continua funcionando normalmente.
- **Modo pinado** ajusta a janela à proporção da câmera para manter o quadro inteiro, sem barras e sem corte. O tamanho base continua sendo definido em Preferências → Tamanho das janelas de câmera.
- **Tuya local** usa o catálogo e as chaves trazidos da nuvem uma vez; a sincronização exige o User Code e o QR no app Tuya/Smart Life. Dispositivos Zigbee atrás do hub dependem do limite de conexões simultâneas do hub e do `node_id` correto. Câmeras Tuya ainda não são reproduzidas por esse canal local.
- **Sem barras de rolagem visíveis** por decisão de interface; a rolagem continua por wheel/trackpad e teclado.
- **Câmeras físicas** não foram testadas neste ambiente; o pipeline foi validado com um stream RTSP sintético local e a descoberta ONVIF depende do equipamento e da rede. As assinaturas Dahua e ONVIF foram verificadas em câmeras Intelbras reais, mas a chegada de um evento de movimento depende de o detector estar habilitado no equipamento.
- **Integrações específicas** de sensores, luzes e clima de outras marcas ainda não existem; fora os dispositivos Tuya locais, o app monitora disponibilidade via TCP e simula demos.
- **MJPEG com credenciais** é exibido diretamente pelo renderer, com as credenciais na URL local. Para RTSP, o renderer nunca recebe a senha.
- **ONVIF** implementa descoberta, capabilities, perfis, stream URI e snapshot URI via SOAP/WS-Security. Câmeras com extensões proprietárias podem exigir ajustes.
- **Wayland** pode bloquear atalhos globais e bandeja dependendo do compositor.
- **H.265/HEVC** depende do suporte do Chromium/GPU e do perfil escolhido. Em caso de imagem verde, use **Forçar H.264** (transcodificação FFmpeg) ou selecione H.264 na câmera.
- **Áudio** depende de a câmera entregar uma faixa compatível ou de a transcodificação para Opus estar habilitada; áudio desligado na câmera não pode ser recuperado pelo app.

## Nome

O nome de trabalho é **DockIoT**. Alternativas com racional, riscos de colisão e checklist de marca estão em [`docs/NAMES.md`](docs/NAMES.md). Nenhuma disponibilidade de domínio ou registro foi verificada.

## Licença

MIT. Consulte [`LICENSE`](LICENSE) e [`docs/THIRD_PARTY.md`](docs/THIRD_PARTY.md).
