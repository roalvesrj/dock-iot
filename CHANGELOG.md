# Changelog

Todas as mudanças relevantes deste projeto são registradas aqui.

## [Não lançado] — 0.3.0

### Novidades

- Nova categoria **Mídia** no dock e no cadastro, preparada para Roku, Echo e smart TVs.
- Integração nativa com **Roku via ECP** (TCP 8060): status, modelo, app ativo, controle remoto (Home, voltar, setas, OK, play/pause, info), lista de apps e abertura de apps.
- Descoberta de Roku na sub-rede privada e cadastro manual por IP.
- Aba **Descoberta** unificada: o mesmo **Escanear rede** procura câmeras ONVIF, Rokus e dispositivos Tuya, com botão **Adicionar** direto no resultado (Roku) e atalho para a aba Tuya.
- Aviso claro quando o Roku está em **Limited mode**, com o caminho para liberar o controle em **Default**.
- Janela de mídia dedicada (380×460), com controle remoto compacto e acessível.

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

## [0.2.3] — 2026-11-20

- Cada card grava tamanho e posição, separadamente para os modos normal e pinado.
- Correções de comunicação local do Tuya e diagnóstico de dispositivos offline.

## [0.2.2] — 2026-11-19

- Pin compacto com status no título e comandos locais estáveis.

## [0.2.1] — 2026-11-18

- Cards compactos e correções de comunicação Tuya.

## [0.2.0] — 2026-11-17

- Integração Tuya por QR, sincronização sob demanda e controle local.
