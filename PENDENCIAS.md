# Pendências — DockIoT

Itens identificados nas revisões que **não** foram executados nesta rodada. Cada um traz o motivo e o critério para ser retomado.

Atualizado em 01/12/2026 após README bilíngue e i18n da dock.

## Produto e protocolos

| ID | Pendência | Por que ficou | Como retomar |
| --- | --- | --- | --- |
| PEN-01 | Controle remoto real de Samsung (Tizen), LG (webOS), Android TV e Apple TV | Exige pareamento/protocolo por marca e validação em hardware real; o ambiente não tem esses aparelhos. Nesta versão a descoberta, o cadastro e o status funcionam e a UI informa “somente status”. | Implementar primeiro Samsung e LG via WebSocket + pareamento, guardar token/pairing no cofre e validar em aparelho físico. Depois Android TV (Cast/ADB) e Apple TV (Companion/AirPlay). |
| PEN-02 | Validar descoberta e controle em hardware real das marcas não-Roku | Não há Samsung/LG/Android TV/Apple TV disponíveis; só a Starlink e o Roku foram testados de verdade (Roku estava offline em parte dos testes). | Montar bancada com pelo menos um aparelho de cada marca e registrar firmware/modelo no `CHANGELOG`. |
| PEN-03 | Regenerar `verify:roku`/documentar o requisito `Network access = Default` | Depende do Roku estar ligado e acessível na mesma rede. | Rodar com o Roku online e anexar a saída ao release. |
| PEN-04 | Ajustar o decoder Starlink a firmwares futuros | O decoder foi validado contra `2026.11.12.cr91205`; os números de campo podem mudar. | Comparar com o proto publicado e capturar um frame real a cada atualização relevante de firmware. |
| PEN-05 | Suporte a IPv6 / nomes `.local` em cadastros manuais | A validação agora aceita somente IPv4 privado literal para Smart TV/Starlink, o que fecha o bypass de host. IPv6 e mDNS arbitrário precisam de resolução com checagem de todos os endereços. | Adicionar resolução assíncrona que rejeite qualquer IP público e testes de SSRF. |
| PEN-06 | Fluxo de confirmação para remover todos os dispositivos Tuya quando a conta fica realmente vazia | A poda automática foi desativada em listas vazias/parciais para evitar perda de dados e local keys. | Criar ação explícita (“Remover dispositivos que não estão mais na conta”) com confirmação e backup do catálogo. |
| PEN-07 | Tratar DIAL que não é TV (soundbars, consoles, impressoras) | O DIAL é usado como pista de Android TV/Google Cast; agora o fabricante corrige Samsung/LG, mas dispositivos genéricos ainda podem aparecer como “Google Cast/DIAL”. | Filtrar por `deviceType`/modelo e esconder o que não for TV, ou rotular claramente como “dispositivo de mídia”. |
| PEN-08 | Teste de conexão para câmeras com host público/DDNS | `devices:test-input` agora recusa host fora da rede local (defesa contra SSRF). Câmeras em DDNS ainda podem ser cadastradas, mas o botão “Testar conexão” não funciona. | Decidir a política: liberar apenas hosts já cadastrados ou um modo explícito “testar endereço externo”. |
| PEN-09 | Ampliar leitura da Starlink (histórico maior, SNR, estado de software) | Fora do escopo read-only desta versão; campos já decodificados não são exibidos. | Avaliar junto com a integração do Home Assistant e expor só o que tiver semântica confirmada. |
| PEN-20 | API HTTP com `POST`, corpo JSON e ações de escrita | O MVP é somente leitura; ações exigem confirmação, validação de resposta e UI de comando. | Definir contrato de ação, confirmação explícita e testes de efeito colateral. |
| PEN-21 | OAuth2/refresh token, paginação e múltiplas requisições por integração | Aumenta muito a superfície de configuração e armazenamento de segredos. | Começar por OAuth2 client credentials e uma segunda chamada opcional. |
| PEN-22 | Mitigar DNS rebinding na API HTTP | Hoje a URL é resolvida antes do `fetch`, mas o `fetch` resolve de novo. | Resolver uma vez e conectar por IP com validação/SNI, ou usar um agente HTTP próprio. |
| PEN-23 | Templates de API conhecidas (clima, energia, Proxmox, Home Assistant) | O MVP é genérico; templates reduzem o atrito de mapeamento. | Criar catálogo declarativo de URL + campos, sem credenciais embutidas. |
| PEN-24 | Histórico/gráficos para campos de API | O card atual mostra o último valor; `DeviceTelemetry` não guarda série histórica. | Definir retenção local e componente de gráfico, reutilizando o padrão do clima. |

## Arquitetura e manutenção

| ID | Pendência | Por que ficou | Como retomar |
| --- | --- | --- | --- |
| PEN-10 | Dividir arquivos grandes (`runtime.ts`, `windows.ts`, `DeviceView.vue`, `DeviceFormDialog.vue`, `DiscoveryPanel.vue`, `MediaPanel.vue`) | Refatoração estrutural grande, sem mudança de comportamento; misturar com correções de segurança aumentaria o risco do diff. | Extrair `DeviceFactory`, `PollingService`, `DiscoveryController` e subcomponentes de formulário em commits separados, com testes antes/depois. |
| PEN-11 | Unificar o ciclo `start/stop/sync/schedule/poll` de Roku e Starlink | Duplicação conhecida; o comportamento já foi alinhado (backoff, sync, cleanup). | Criar um `PollingDeviceService` genérico e migrar um serviço por commit. |
| PEN-12 | Fixtures/demos de mídia e Starlink para screenshots | O `verify:a11y` agora cria fixtures temporárias, mas o app não tem demos permanentes dessas categorias. | Adicionar variantes de demonstração sem poluir o primeiro uso (flag de ambiente ou tela de demonstração). |
| PEN-13 | Cobertura de componentes Vue (`MediaPanel`, `StarlinkPanel`, `DiscoveryPanel`) | O projeto não usa `@vue/test-utils`; a cobertura atual é de parsers/serviços e axe nas janelas reais. | Introduzir `@vue/test-utils` + Vitest e testar estados offline/limited/sem histórico. |
| PEN-14 | Teste automatizado dos timers do SSDP e do cancelamento de scan | Exigiria rede/multicast controlados no CI. | Criar teste com socket mockado ou um `verify:discovery` local. |
| PEN-27 | Localizar Configurações e janelas de dispositivo (en/pt-BR) | A dock e o boot já seguem o locale do SO; as telas internas ainda estão em pt-BR. | Migrar tela por tela para `src/renderer/src/i18n`, com testes e `verify:a11y` no idioma ativo. |

## Release e infraestrutura

| ID | Pendência | Por que ficou | Como retomar |
| --- | --- | --- | --- |
| PEN-15 | Assinatura/notarização dos instaladores | Depende de certificado e infraestrutura do mantenedor; o repositório não tem chave. | Configurar certificado no `electron-builder` e documentar o processo. |
| PEN-16 | Rodar `verify:packaged` no CI | `verify:a11y`, `verify:windows` e `verify:update` já rodam no job Windows do CI; o smoke do pacote ainda exige baixar o artefato e depende de instalador empacotado. | Adicionar job que baixa o artefato do release job e roda `verify:packaged`. |
| PEN-19 | Resolver advisories moderados da cadeia dev do `electron-builder` | Sem correção não-major; não afetam o runtime empacotado. `npm audit --omit=dev` está limpo. | Reavaliar a cada bump do `electron-builder`; não forçar major sem validação de empacotamento. |
| PEN-25 | Teste E2E real do download/checksum/instalação | `verify:update` cobre API, dock, modal e acessibilidade, mas o download real de instalador em CI exigiria release de teste e abertura de executável (UAC/SmartScreen). | Publicar uma release de teste e validar download + SHA-256 + abertura em Windows e Linux/WSL, sem automatizar a execução do instalador. |
| PEN-26 | Acompanhar hosts de CDN do GitHub no update | A allowlist cobre `github.com`, `objects.githubusercontent.com` e `release-assets.githubusercontent.com`; se o GitHub mudar o host de redirecionamento, o download falha fechado. | Monitorar falhas de update nas primeiras releases e ajustar a allowlist com validação de host final. |

## Observações

- Os itens P0/P1 do review 0.4.0 foram corrigidos e cobertos por testes; consulte `docs/CODE_REVIEW_0.4.0.md` para o histórico.
- Nenhum item acima bloqueia o uso local atual; PEN-01/PEN-02 são os únicos que impedem comunicar “suporte completo” a Smart TVs de outras marcas.

## Review 0.8.1 — resolvidos

- **PEN-17 (checksums do go2rtc):** `go2rtc_win64.zip`, `go2rtc_linux_amd64` e `go2rtc_mac_arm64.zip` do `v1.9.15` reconferidos contra o upstream; todos batem.
- **PEN-18 (licença do `bonjour-service`):** MIT (1.4.4), registrada em `docs/THIRD_PARTY.md`.
- **AppImage self-update:** agora substitui o arquivo em uso via `rename` atômico e relança; antes rodava a cópia do temp.
- **Limpeza de temp:** instaladores antigos de `%TEMP%/dockiot-updates` são removidos na inicialização.
- **Release sem instalador universal:** o workflow publica apenas `x64`/`arm64`.

## Review 0.8.1 — mantidos

- **PEN-16:** `verify:packaged` continua manual.
- **PEN-25/PEN-26:** E2E real de download e monitoramento do CDN do GitHub seguem como itens externos/monitoramento.

## Review 0.7.1 — aceitos/deferidos

- **PEN-22 (DNS rebinding em API HTTP):** aceito e documentado. Mitigação completa exige cliente HTTP com IP pinado/SNI; o fetch atual resolve o DNS novamente.
- **PEN-15 (assinatura/notarização):** depende de certificado e infraestrutura do mantenedor; CI agora executa `verify:a11y` e `verify:windows`, mas não assina o instalador.
- **PEN-10 (arquivos grandes):** a revisão 0.7.1 extraiu `clampSettings`, `readBodyLimited` e `windowScope`, mas `runtime.ts`, `windows.ts`, `DeviceView.vue` e os diálogos grandes continuam no backlog.
- **Câmeras Tuya:** reprodução local não suportada; agora a edição de nome/local/categoria é salva e a janela explica a limitação.
- **Skip link/foco de aba:** melhoria incremental de acessibilidade no backlog (P3-05 do review 0.7.1).
