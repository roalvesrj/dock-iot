# Changelog

Todas as mudanças relevantes deste projeto são registradas aqui.

## [Unreleased]

### Licença

- Licença do projeto alterada de MIT para **Apache-2.0** (`LICENSE`, `package.json`, `package-lock.json`, READMEs e Sobre). As licenças de terceiros permanecem inalteradas em `docs/THIRD_PARTY.md`.

## [0.9.0] — 2026-12-01

### Documentação

- README reescrito e separado por idioma: `README.md` em inglês (base) e `README.pt-BR.md` em português, com instalação, execução, configuração, scripts e release.

### Internacionalização

- A dock e os textos de boot agora seguem o locale do sistema (`en`/`pt-BR`), com override `DOCKIOT_LOCALE`; o `<html lang>` acompanha. Configurações e janelas de dispositivo seguem em pt-BR (PEN-27).

## [0.8.1] — 2026-11-30

### Correções

- O status de atualização no Sobre agora fica ao lado da versão, na mesma linha do título, em vez de ocupar uma linha abaixo da plataforma.
- No Linux, o app instala o conjunto completo de ícones (16–1024 px) no `.deb`/AppImage; antes só 1024×1024 era instalado e a barra de tarefas podia exibir o ícone genérico.
- AppImage agora se atualiza no lugar: baixa, substitui o arquivo em uso com `rename` atômico e relança; antes a nova versão rodava a partir do temp e o arquivo instalado continuava antigo.
- Instaladores antigos no diretório temporário do app (`dockiot-updates`) e sobras `.new-*` do AppImage são limpos na inicialização.
- O workflow de release não publica mais o instalador universal sem token de arquitetura; ficam apenas `x64` e `arm64`.

### Qualidade

- `canSelfUpdateAppImage` coberto por teste.
- Checksums do go2rtc `v1.9.15` (win64, linux amd64, mac arm64) reconferidos contra o upstream.
- Licença do `bonjour-service` (MIT) registrada em `docs/THIRD_PARTY.md`.

## [0.8.0] — 2026-11-30

### Novidades

- **Atualizações pelo GitHub**: o app verifica a release mais recente conforme o SO/arquitetura, destaca uma nova versão no dock e mostra as novidades no Sobre.
- O modal de atualização exibe notas da release, versão atual/nova, tamanho do instalador e progresso do download; o botão baixa e abre o instalador automaticamente.
- Downloads usam HTTPS, allowlist de hosts do GitHub, limite de tamanho e validação SHA-256 obrigatória por `SHA256SUMS.txt`.
- CI agora roda em todos os branches (Linux + Windows), com auditoria, acessibilidade e regressão de janelas.
- Workflow de release publica Windows x64/arm64, AppImage e DEB ao fazer push na `main`, com notas do `CHANGELOG.md` e checksums.

### Qualidade

- Novos testes de comparação de versão, seleção de instalador por SO/arquitetura, parsing de release e checksums.
- `verify:update` valida dock, modal, notas, Sobre e acessibilidade do fluxo.
- Validação Linux/WSL: testes, `verify:events`, `verify:update`, AppImage/DEB e smoke test do pacote.

## [0.7.1] — 2026-11-30

### Correções

- Ao fechar a janela da câmera, o DockIoT remove o stream do go2rtc e encerra o produtor RTSP; antes o stream ficava configurado e podia deixar conexões penduradas.
- O unmount da janela também chama `streams:stop` como defesa extra, e o runtime remove um stream criado caso a janela feche durante a abertura.
- Corrige recusas de conexão em câmeras com limite de sessões após abrir/fechar várias vezes (relatado em Mibo 360 e VIP 1220).

## [0.7.0] — 2026-11-25

### Novidades

- **Editar card** relê a API com o token salvo e mostra todos os campos disponíveis para adicionar/remover.
- Ação **Criar outro card com esta API** duplica URL, autenticação, segredo, categoria e campos, abrindo o novo card em edição.
- Vários cards podem apontar para a mesma API, sem limite; cada um escolhe seu conjunto de campos/tipo até o limite do layout.

## [0.6.1] — 2026-11-25

### Correções

- O **tipo de card** agora é definido na etapa de campos retornados, junto da lista, e não antes da leitura.
- O DockIoT sugere automaticamente **Chuva** para campos de chuva, **Clima** para temperatura/umidade e **Personalizado** para os demais.
- “Genérico” foi renomeado para **Personalizado**; a escolha manual do tipo ou de um papel desliga a sugestão automática.

## [0.6.0] — 2026-11-25

### Novidades

- **Tipos de card** para APIs: Personalizado, Clima e Chuva, sugeridos pelos campos retornados e selecionáveis junto da lista de campos.
- Card de **Chuva** com total, taxa, ontem, 7 dias e 30 dias; units `mm`/`mm/h` automáticas.
- Card de **Clima** com temperatura/umidade em destaque e pressão/secundários em grade.
- Lista de campos com **busca por nome/caminho**, filtro “Só números e Sim/Não”, ordenação de métricas primeiro e layout compacto.
- Papéis por campo (`primary`, `temperature`, `rainTotal` etc.) no diálogo de configuração.

### Qualidade

- 95 testes, incluindo validação de tipo de card e papéis.

## [0.5.1] — 2026-11-25

### Correções

- Após **Testar e ler dados**, o diálogo rola até os campos encontrados, deixando claro que é preciso selecionar até 6.
- O erro de validação (“Escolha pelo menos um campo”) agora aparece no rodapé do diálogo, sempre visível, em vez de ficar abaixo da área rolável.

## [0.5.0] — 2026-11-25

### Novidades

- Aba **Integrações** substitui a aba Tuya e reúne a conta Tuya e APIs HTTP.
- **Box da Tuya** dentro de Integrações: login por QR, sincronização, contadores, diagnóstico e desconexão; luzes/sensores/clima continuam nas categorias funcionais.
- **API HTTP/JSON**: URL, autenticação none/Bearer/Basic/API key, preview dos campos no main, escolha de até 6 caminhos JSON Pointer, rótulo/unidade/formato e métrica principal.
- **Onde exibir**: cada card de integração vai para Sensores, Iluminação, Clima, Rede ou Mídia, escolhido no cadastro.
- Card de API com status, métricas, última atualização e erro; polling de 10–300 s com backoff.

### Segurança

- Tokens de API no `safeStorage`, sem exposição ao renderer.
- URL sem credenciais nem chaves sensíveis na query; hosts link-local/metadados bloqueados; redirecionamentos não seguidos; resposta limitada a 2 MB.
- HTTP com autenticação restrito a host privado; host público exige HTTPS.
- Troca de host exige reenviar o token.

### Qualidade

- 94 testes, incluindo JSON Pointer, inferência de campos, coerção, headers de autenticação, validação de URL e bloqueio de link-local.
- `verify:a11y` cobre também a aba Integrações e o painel de API.
- Linux validado no WSL (`test:linux`, `verify:linux`) antes do AppImage/DEB; `verify:packaged` e `verify:linux:packaged` OK.
- Design e limitações em `docs/INTEGRATIONS.md`.

## [0.4.0] — 2026-11-20

### Novidades

- Categoria **Mídia** no dock e no cadastro, agrupando Smart TVs agora e Amazon Echo no futuro.
- Integração nativa com **Roku via ECP** (TCP 8060): status, modelo, app ativo, controle remoto (Home, voltar, setas, OK, play/pause, info), lista de apps e abertura de apps.
- Descoberta de Smart TVs por **ECP, SSDP e mDNS**: Roku, Samsung Tizen, LG webOS, Android TV/Google Cast e Apple TV/AirPlay são identificados com marca/modelo/host e cadastrados com um clique.
- Samsung, LG, Android TV e Apple TV entram com **status monitorado** nesta versão; o controle remoto por marca fica para a próxima etapa.
- Aba **Descoberta** unificada: o mesmo **Escanear rede** procura Smart TVs, câmeras ONVIF e dispositivos Tuya, com botão **Adicionar** direto no resultado e atalho para a aba Tuya.
- Aviso claro quando o Roku está em **Limited mode**, com o caminho para liberar o controle em **Default**.
- Janela de Smart TV dedicada (380×460 para Roku com controle; 360×240 para status de outras marcas).
- Descoberta e card da **Starlink** na categoria Rede: gRPC-Web local em `192.168.100.1:9201`, com status, download/upload, latência (atual e 5 min), obstrução, potência, consumo de dados em 15 min, outages, uptime, hardware/software e alertas. Modelo inspirado na integração oficial do Home Assistant (`starlink_grpc`). Somente leitura.
- Log de diagnóstico em `userData/logs/dockiot.log` para descoberta/polling de Smart TV, Roku e Starlink, com redação de credenciais.

### Segurança

- `adm-zip` atualizado para `^0.6.1`.
- go2rtc fixado em `v1.9.15` com SHA-256 por plataforma, host de download validado e limite de 25 MB.
- Segredos deixam de ser gravados em base64 quando o cofre do sistema não está disponível; a sessão Tuya passa a valer só para a execução atual, com aviso na UI.
- Logs do go2rtc em nível `warning`, com redação de credenciais e permissão `0600`.
- IPC restrito por papel de janela (`dock`, `device`, `settings`); janelas de dispositivo só acessam o próprio dispositivo.
- CSP com `object-src 'none'`, `base-uri 'self'` e `form-action 'none'`.
- `externalUrlSchema` aceita apenas `http(s)`.

### Correções e UX

- Sincronização Tuya preserva nome/categoria ajustados pelo usuário e remove dispositivos que não existem mais na conta.
- Dock distingue dispositivos **somente nuvem** de “verificando”.
- Polling local com timeout menor e erros comuns do Tuya traduzidos para pt-BR.
- Progresso por etapa na sincronização Tuya.
- Contraste de `--d-faint` elevado para ≥ 4,5:1 nos dois temas.
- Foco visível nos controles da janela; rótulos de acessibilidade no pin e na bolinha de status; erros de formulário com `role="alert"`.
- Limpeza de timers de retry e de tamanhos/pin ao remover dispositivos.

### Qualidade

- ESLint (TypeScript + Vue) e Prettier com scripts `lint`, `format` e `format:check`.
- CI no GitHub Actions com typecheck, lint, formatação, testes e build.
- Novos testes de redação de logs, preservação/reconciliação do sync Tuya e configuração de cofre.
- `SECURITY.md` e este changelog.

## [0.5.0] — correções do review 0.4.0

### Segurança

- A sincronização Tuya só remove dispositivos após leitura completa e não vazia de todas as casas; respostas parciais preservam o catálogo e as local keys, e a remoção passa pelo runtime para fechar janelas e limpar streams/layouts.
- `snapshotUrl` é sanitizado como `streamUrl`; credenciais não chegam mais ao renderer e janelas de dispositivo recebem apenas o próprio dispositivo.
- Streams, snapshots, comandos e estado de stream passam a ser exclusivos de janelas de dispositivo.
- `isPrivateHost` valida IPv4 literal em faixas privadas e rejeita prefixos, userinfo e porta embutida; cadastro e teste de Smart TV/Starlink exigem IPv4 local.
- Starlink ganhou limite de corpo (4 MB), frames, campos e varints.
- Redação de logs cobre `Bearer`, `Proxy-Authorization` e chaves sensíveis na query; o go2rtc redige por linha, sem vazar credencial cortada entre chunks.
- O diretório de logs não impede mais a inicialização; o script `go2rtc:fetch` aceita o BOM do JSON.

### Correções

- Mapa de alertas da Starlink corrigido conforme o proto (`roaming`, `thermal_shutdown`, etc.) e status agora considera `outage.cause`, `disablement_code` e `ready_states`.
- Editar uma Starlink não a converte mais para `virtual`; o formulário permite cadastrar Starlink manualmente em **Rede**.
- Botão **Diagnóstico** da Starlink usa canal com escopo de dispositivo e trata erros.
- Card Starlink mostra “Sem resposta”, horário da última leitura, `n/d` para histórico/potência indisponíveis e contagem de quedas.
- Roku em Limited desabilita o controle e os apps; offline usa “sem resposta”.
- Timers de mídia têm cleanup; descrições SSDP são deduplicadas e paralelas; timers do SSDP não derrubam mais o app; scans podem ser abortados por **Parar**.
- Smart TVs sem controle exibem “somente status”; DIAL usa o fabricante para corrigir Samsung/LG.

### Qualidade

- 85 testes: fixtures do decoder/gRPC-Web da Starlink, mapa de alertas, sync Tuya vazio/parcial, guarda de poda, redação de logs e validação de host.
- `verify:a11y` audita também as janelas de mídia e Starlink.
- CI usa Node 24 e roda `npm audit --omit=dev`.

## [0.2.3] — 2026-11-20

- Cada card grava tamanho e posição, separadamente para os modos normal e pinado.
- Correções de comunicação local do Tuya e diagnóstico de dispositivos offline.

## [0.2.2] — 2026-11-19

- Pin compacto com status no título e comandos locais estáveis.

## [0.2.1] — 2026-11-18

- Cards compactos e correções de comunicação Tuya.

## [0.2.0] — 2026-11-17

- Integração Tuya por QR, sincronização sob demanda e controle local.
