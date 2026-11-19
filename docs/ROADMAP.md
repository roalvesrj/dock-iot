# Roadmap

## 0.1 — base atual

- [x] Dock frameless, transparente e sempre visível
- [x] Categorias: câmeras, sensores, iluminação, clima e rede
- [x] Janelas independentes com posição/tamanho persistidos
- [x] Câmeras demo, RTSP via go2rtc/WebRTC e MJPEG
- [x] Imagem contida na janela com letterbox (sem corte de resolução)
- [x] Clique em Câmeras normaliza todas para o mesmo tamanho
- [x] Status/latência na sobreposição da imagem e chrome pinado em overlay
- [x] Detecção de áudio WebRTC + transcodificação AAC → Opus
- [x] Eventos de movimento Dahua/Intelbras, ONVIF PullPoint e fallback por vídeo
- [x] Borda animada na imagem, pílula de evento e alerta sonoro configurável
- [x] Notificação do sistema e som configuráveis por categoria
- [x] Tamanho das janelas de câmera configurável (grande/pequeno)
- [x] Modo pinado ajusta a proporção da câmera sem cortar
- [x] Descoberta ONVIF + perfis + URI RTSP
- [x] SQLite local, credenciais no cofre do SO
- [x] Monitoramento TCP, status e latência
- [x] Bandeja, atalho global, autostart, ocultar dock
- [x] Configurações completas e dois temas
- [x] Build Windows/macOS/Linux
- [x] Testes unitários de banco, ONVIF, eventos e URLs

## 0.2 — câmeras de verdade

- [ ] PTZ (ONVIF ContinuousMove, AbsoluteMove, presets)
- [ ] Eventos nativos do UniFi Protect por API/credenciais
- [ ] Detecção local por vídeo em segundo plano, sem janela aberta
- [ ] Gravação manual e buffer de pré-evento
- [ ] Timeline local e retenção configurável
- [ ] Áudio bidirecional quando a câmera suportar
- [ ] Proxy local autenticado para MJPEG e snapshots
- [ ] Reconexão exponencial com backoff visível na UI
- [ ] Detecção de queda de frames e troca automática de perfil
- [ ] Suporte a HLS como fallback quando WebRTC não estiver disponível
- [ ] Importação/exportação de configuração sem segredos

## 0.3 — além das câmeras

- [ ] Adaptador MQTT (sensores, luzes, clima)
- [ ] Descoberta Home Assistant e importação de entidades
- [ ] Adaptador HTTP polling para dispositivos simples
- [ ] Controles reais de luz (on/off, brilho, temperatura de cor)
- [ ] Histórico de telemetria em SQLite com gráficos
- [ ] Regras locais (“se porta abrir, mostrar câmera da entrada”)
- [ ] Cenas e layouts salvos de janelas

## 0.4 — desktop de verdade

- [ ] Dock em múltiplos monitores com posição independente
- [ ] Auto-hide nas bordas e snap
- [ ] Modo compacto só com ícones
- [ ] Widgets de status por categoria
- [ ] Atalhos por dispositivo/categoria
- [ ] “Sempre visível” por janela com presets
- [ ] i18n (pt-BR, en, es)

## 1.0 — distribuição

- [ ] Assinatura de código Windows
- [ ] Notarização macOS
- [ ] Auto-update assinado
- [ ] Instaladores testados em máquinas limpas
- [ ] Acessibilidade auditada (teclado, contraste, leitor de tela)
- [ ] Política de privacidade e documentação de segurança
- [ ] Plugin/adaptador SDK

## Não objetivos

- Nuvem obrigatória, conta online ou assinatura para funções básicas.
- Reproduzir RTSP nativamente sem um motor local.
- Armazenar vídeo por padrão sem o usuário configurar.
- Transformar o app em um NVR completo antes de acertar o dock e a experiência de câmera.
