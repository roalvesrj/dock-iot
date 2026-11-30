# Segurança

## Versões suportadas

| Versão | Suporte |
| --- | --- |
| 0.4.x | correções de segurança |
| 0.3.x | correções de segurança |
| < 0.2 | não suportado |

## Como reportar

Não abra uma issue pública para vulnerabilidades. Envie um e-mail para `dev@dockiot.local` com:

- versão do DockIoT e sistema operacional;
- descrição do impacto e passos para reproduzir;
- evidências (logs, capturas) sem credenciais reais.

Confirmamos o recebimento em até 5 dias úteis e combinamos um prazo de correção conforme a severidade. Pedimos que a divulgação pública aguarde a correção.

## Modelo de segurança

- O renderer roda com `contextIsolation`, `sandbox` e sem `nodeIntegration`; a API exposta é uma allowlist tipada em `src/preload/index.ts`.
- Cada janela tem um papel (`dock`, `device`, `settings`) e os handlers IPC restringem os canais por papel; janelas de dispositivo só acessam o próprio `deviceId` e recebem apenas o próprio dispositivo no bootstrap, no status, na telemetria e nos eventos. QR/sessão Tuya e resultados de descoberta vão apenas para `settings`.
- Streams, snapshots e comandos são exclusivos de janelas de dispositivo; configurações não recebem URLs MJPEG com credenciais.
- Navegação e `window.open` são bloqueados; links externos passam por `shell.openExternal` somente com `http(s)`.
- CSP restritiva: scripts apenas do próprio bundle, `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`.
- Credenciais de câmera e Tuya ficam no processo principal. O renderer recebe apenas `hasPassword`; `streamUrl`/`snapshotUrl` são exibidos sem userinfo e sem parâmetros sensíveis (`token`, `key`, `auth`, `password`, `signature` etc.). Ao salvar sem alterar o endereço, o main preserva a URL real que está no banco.
- Smart TVs e Starlink só podem ser cadastradas com **IPv4 de rede privada**; hosts com userinfo (`@`), porta embutida ou prefixo textual são rejeitados.
- Sessão e local keys do Tuya são criptografadas com `safeStorage`. Se o keyring do sistema não estiver disponível — incluindo o backend Linux `basic_text`/`unknown` — o DockIoT **não grava** segredos em texto puro: a sessão vale apenas para a execução atual e a UI avisa.
- A sincronização Tuya só remove dispositivos quando todas as casas foram lidas com sucesso e a lista não veio vazia; resposta parcial preserva o catálogo e as local keys.
- ONVIF só envia credenciais para XAddr de host privado; redirecionamentos não são seguidos, a resposta é limitada a 1 MB e o endereço de subscription é validado antes de receber requisições.
- Integrações de API rodam no main: tokens ficam no cofre, a URL é validada e não aceita credenciais nem chaves sensíveis na query. Hosts link-local/metadados são bloqueados, redirecionamentos não são seguidos, a resposta é limitada a 2 MB e HTTP com autenticação só é aceito em host privado (host público exige HTTPS).
- O box da Tuya na aba Integrações usa os mesmos canais `tuya:*` da antiga aba; QR code e sessão são enviados apenas para a janela `settings`. O endpoint devolvido pela nuvem precisa ser `https://` de um domínio Tuya permitido.
- O go2rtc é baixado de versão fixa, com host validado, limite de tamanho e SHA-256 conferido contra `resources/go2rtc-assets.json`.
- Atualizações consultam apenas a API pública do GitHub do repositório oficial. O download exige HTTPS, hosts `github.com`/assets do GitHub, limite de 300 MB, exige `SHA256SUMS.txt` e confere o SHA-256 do instalador antes de abrir; o instalador é baixado em pasta temporária do app. Os logs são redigidos (URLs com credenciais, `Authorization`/`Proxy-Authorization` de qualquer esquema e chaves sensíveis na query) e gravados com permissão `0600` quando o sistema suporta.
- Starlink é somente leitura e a resposta gRPC-Web tem limite de tamanho, frames e campos protobuf.
- SQLite usa prepared statements e o schema é versionado por migrações.

## Limitações conhecidas

- **MJPEG**: a URL com usuário/senha — e parâmetros de token necessários para o stream — é entregue ao `<img>` do renderer para reprodução direta. É a única exceção à regra de não expor credenciais; prefira RTSP/ONVIF quando possível.
- **Smart TVs não-Roku**: a descoberta e o status existem, mas o controle remoto por marca ainda não foi implementado nem validado em hardware real.
- **Starlink**: somente leitura, sem reboot, stow ou configuração; o decoder protobuf foi validado contra o firmware `2026.11.12.cr91205` e pode precisar de ajuste em versões futuras.
- **Logs de diagnóstico**: `userData/logs/dockiot.log` pode conter nomes e IPs da rede local; revise antes de compartilhar.
- **Integrações de API**: a URL é validada por DNS antes do `fetch`, mas o `fetch` resolve novamente; DNS rebinding não está mitigado nesta versão. A URL cadastrada é visível no renderer (sem segredos) e o preview pode exibir amostras de dados da API.
- **Instaladores não assinados**: builds deste repositório não têm certificado de assinatura. Verifique os hashes publicados antes de instalar.
- **Tuya**: a nuvem é usada somente para autorizar e sincronizar. Não há polling em segundo plano.
