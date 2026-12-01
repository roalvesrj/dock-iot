# Componentes de terceiros

O projeto Dock IoT é licenciado sob **Apache-2.0** (veja `LICENSE`). Esta lista cobre as licenças das dependências de terceiros; consulte `package-lock.json` para a árvore completa.

| Componente | Uso | Licença |
| --- | --- | --- |
| Electron | runtime desktop | MIT |
| electron-vite / Vite | build e dev server | MIT |
| Vue 3 | interface | MIT |
| Vuetify 3 | formulários, diálogos, listas | MIT |
| TypeScript | linguagem | Apache-2.0 |
| Lucide (`@lucide/vue`) | ícones | ISC |
| Instrument Sans / IBM Plex Mono via Fontsource | tipografia | OFL-1.1 |
| zod | validação de IPC | MIT |
| fast-xml-parser | parsing ONVIF | MIT |
| adm-zip | extração do go2rtc no Windows/macOS | MIT |
| bonjour-service | descoberta mDNS (ONVIF) | MIT |
| `node:sqlite` | banco local | parte do Node.js (MIT) |
| go2rtc | conversão RTSP/ONVIF → WebRTC | MIT |
| electron-builder | empacotamento | MIT |
| Playwright | capturas e automação (dev) | Apache-2.0 |
| sharp / png-to-ico | geração de ícones (dev) | Apache-2.0 / MIT |

## go2rtc

O go2rtc é baixado do repositório oficial `AlexxIT/go2rtc` ou copiado de `resources/bin`. A licença do projeto é MIT. O binário não é commitado neste repositório; o script `npm run go2rtc:fetch` ou o botão de instalação nas Preferências fazem o download. O download usa HTTPS, host permitido, limite de tamanho e confere o SHA-256 contra `resources/go2rtc-assets.json` antes de extrair.

## Fontes

Instrument Sans e IBM Plex Mono são distribuídas via `@fontsource` sob SIL Open Font License 1.1. Os arquivos são empacotados localmente; o app não faz requisições a CDNs de fontes.

## Imagens de demonstração

Os recortes em `src/renderer/src/assets/demo/` foram extraídos do mockup do projeto (`docs/Mockup.png`). São usados apenas como conteúdo de demonstração e são marcados como `DEMO` na interface.
