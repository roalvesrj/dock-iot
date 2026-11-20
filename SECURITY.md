# Segurança

## Versões suportadas

| Versão | Suporte |
| --- | --- |
| 0.2.x | correções de segurança |
| < 0.2 | não suportado |

## Como reportar

Não abra uma issue pública para vulnerabilidades. Envie um e-mail para `dev@dockiot.local` com:

- versão do DockIoT e sistema operacional;
- descrição do impacto e passos para reproduzir;
- evidências (logs, capturas) sem credenciais reais.

Confirmamos o recebimento em até 5 dias úteis e combinamos um prazo de correção conforme a severidade. Pedimos que a divulgação pública aguarde a correção.

## Modelo de segurança

- O renderer roda com `contextIsolation`, `sandbox` e sem `nodeIntegration`; a API exposta é uma allowlist tipada em `src/preload/index.ts`.
- Cada janela tem um papel (`dock`, `device`, `settings`) e os handlers IPC restringem os canais por papel; janelas de dispositivo só acessam o próprio `deviceId`.
- Navegação e `window.open` são bloqueados; links externos passam por `shell.openExternal` somente com `http(s)`.
- CSP restritiva: scripts apenas do próprio bundle, `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`.
- Credenciais de câmera e Tuya ficam no processo principal. O renderer recebe apenas `hasPassword`.
- Sessão e local keys do Tuya são criptografadas com `safeStorage`. Se o keyring do sistema não estiver disponível, o DockIoT **não grava** segredos em texto puro: a sessão vale apenas para a execução atual e a UI avisa.
- O go2rtc é baixado de versão fixa, com host validado, limite de tamanho e SHA-256 conferido contra `resources/go2rtc-assets.json`. Os logs são redigidos (`user:pass@` e cabeçalhos `Authorization`) e gravados com permissão `0600` quando o sistema suporta.
- SQLite usa prepared statements e o schema é versionado por migrações.

## Limitações conhecidas

- **MJPEG**: a URL com usuário/senha é entregue ao `<img>` do renderer para reprodução direta. É a única exceção à regra de não expor credenciais; prefira RTSP/ONVIF quando possível.
- **Instaladores não assinados**: builds deste repositório não têm certificado de assinatura. Verifique os hashes publicados antes de instalar.
- **Tuya**: a nuvem é usada somente para autorizar e sincronizar. Não há polling em segundo plano.
