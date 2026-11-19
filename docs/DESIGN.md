# Design

## Direção

**Um instrumento de mesa, não um painel de marketing.** O DockIoT vive sobre outras janelas, então precisa ser discreto, legível de relance e fisicamente plausível: vidro escuro, bordas finas, luz de sinal, tipografia técnica. O único momento expressivo é o dock; as janelas de dispositivo são molduras silenciosas para o conteúdo.

O mockup original em `docs/Mockup.png` usa o nome “Nexora” como placeholder. A implementação adotou **DockIoT**.

## Princípios

1. **O conteúdo manda.** Câmera ocupa o quadro; o chrome é uma linha fina. Configurações usam divisórias e espaço, não uma pilha de cards.
2. **Status é informação, não decoração.** Verde = online/ao vivo, âmbar = iniciando/atenção, vermelho = falha. Nada pisca sem motivo.
3. **Uma ousadia.** O dock é uma faixa fina de vidro escuro com azulejos de categoria em cores contidas; o tile ativo é preenchido. O resto é contido.
4. **Local e honesto.** Dispositivos simulados são marcados como `demo`; o app não finge integrações que ainda não existem.
5. **Movimento responde a ações.** Abertura do dock, janelas e toasts têm transições curtas; `prefers-reduced-motion` desliga tudo.

## Tokens

### Midnight (padrão)

| Token | Valor | Uso |
| --- | --- | --- |
| `--d-bg` | `#070b10` | fundo de configurações |
| `--d-panel` | `#0e151e` | diálogos e superfícies |
| `--d-dock-top` | `rgba(26,35,46,.84)` | topo do dock |
| `--d-dock-bottom` | `rgba(9,14,20,.92)` | base do dock |
| `--d-text` | `#e9eff6` | texto principal |
| `--d-muted` | `#8493a5` | texto secundário |
| `--d-accent` | `#35d6c2` | sinal, ações primárias |
| `--d-ok` | `#47dba0` | online/ao vivo |
| `--d-warn` | `#f4b94f` | iniciando/demo |
| `--d-danger` | `#ff7a7a` | falha |

### Graphite

Base neutra quente (`#0b0c0e` a `#20242b`) com sinal azul-aço (`#8fbaff`). A estrutura é idêntica; muda a temperatura da marca. Isso permite dois “humores” sem duplicar componentes.

## Tipografia

- **Instrument Sans Variable** para interface. Geométrica, com personalidade suficiente para títulos e neutra em formulários. Pesos 400–680.
- **IBM Plex Mono** para endereços, latência, timestamps, contadores e unidades. Reforça a ideia de instrumento.
- Escala: 8.5–10 px para metadados, 12–13.5 px para corpo, 15–22 px para títulos, 25 px no hero do Sobre, 44 px para leituras de sensores. Os rótulos do dock usam 9.5 px por serem complementares aos ícones e ao `title`.
- Evita-se ALL CAPS em labels. A única exceção é o chip `DEMO`, que é um carimbo técnico.

## Layout

- Dock centralizado no topo, **58 px de altura**, largura automática ditada pelo conteúdo (sem faixa vazia em volta), `border-radius: 18px`, padding horizontal de 8 px. A janela nativa acompanha o tamanho do conteúdo via IPC.
- Marca à esquerda, cinco categorias com tile de 32 px + rótulo de 9.5 px, ações à direita. Contagem de dispositivos como selo discreto no tile.
- Sem barras de rolagem visíveis em nenhuma janela. Rodapés e menus continuam rolando por wheel/trackpad e teclado.
- Configurações: sidebar de 214 px + conteúdo com largura máxima de 900 px. Cabeçalho de página fixo, corpo rolável.
- Linhas de configuração usam `border-top` de 1 px e controle à direita; o conteúdo respira sem cards empilhados.
- Menus contextuais são compactos: 34 px por item, raio de 11 px, ícones de 14 px e tipografia de 11 px.

## Movimento

| Elemento | Duração | Curva |
| --- | --- | --- |
| Entrada do dock | 420 ms | `cubic-bezier(.22,1,.36,1)` |
| Entrada da janela de câmera | 320 ms | idem |
| Toasts | 180–220 ms | idem |
| Hover do tile / botões | 170–180 ms | ease |
| Ken Burns do demo | 32–38 s | ease-in-out alternado |

Não há animação em loop no dock: o estado ativo é comunicado pelo preenchimento do tile e pelo rótulo colorido. Em `prefers-reduced-motion`, animações viram 0.001 ms.

## Componentes

### Dock

- Rail único de vidro escuro, 58 px de altura, que abraça o conteúdo. A janela transparente tem exatamente o tamanho do rail — não há margem escura, sombra cortada ou fundo sobrando.
- Cada categoria é um tile de 32 px com ícone e um tom próprio: câmeras em teal, sensores em lilás, iluminação em âmbar, clima em azul e rede em verde. O tile ativo é preenchido com a cor e o ícone inverte para escuro; os demais ficam em baixa saturação.
- Rótulo de 9.5 px abaixo do tile; o `title` nativo complementa com contagem, janelas abertas e offline. O rótulo pode ser ocultado em Preferências, deixando o dock ainda mais estreito.
- Offline: ponto vermelho no canto do tile. Contagem: selo de 13 px no canto superior direito.
- Marca: logo + wordmark compactos; o ponto de presença ao lado do logo resume online/offline. O dock não exibe mais o texto “x de y online” para economizar largura.
- Recolher janelas: pílula `×` com contador, que aparece apenas quando há janelas abertas.
- Ocultar: `^` com opacidade reduzida, para não competir com a engrenagem.
- A largura é medida com `offsetWidth` e enviada ao main; abrir/fechar janelas, alternar rótulos ou carregar fontes redimensiona a janela em torno do centro.

### Janela de câmera

- Sem moldura externa: o conteúdo ocupa 100% da janela, sem padding, borda ou sombra nativa. Só os cantos arredondados são transparentes.
- Chrome de 43 px: nome, local com ícone de mapa, chip demo e controles. **Status e latência saem da barra** e vão para a sobreposição inferior da imagem, junto de resolução/bitrate/fps. Em telas cheias o botão de maximizar some.
- Maximizar usa uma área de trabalho controlada pelo app; restaurar volta exatamente aos bounds normais. Tela cheia usa `setFullScreen` com estado próprio, porque janelas transparentes no Windows não reportam `isFullScreen` de forma confiável. `Esc` e `F11` funcionam.
- Imagem em `object-fit: contain`: a câmera aparece inteira, com letterbox escuro interno quando a proporção não bate com a janela. No modo pinado, a janela assume a proporção da câmera para eliminar as barras sem cortar.
- Clique na categoria **Câmeras** abre todas no tamanho configurado — **Grande** 540×416 ou **Pequeno** 360×280 — e normaliza qualquer janela grande/maximizada/tela cheia.
- **Pinado:** a janela se ajusta à proporção da câmera e o vídeo ocupa a área inteira, sem barras nem corte. Nome, local e status permanecem sobre a imagem em chips translúcidos, com fundo mais claro que os controles; as ações aparecem no hover ou foco de teclado. Ao despinar, o chrome volta ao fluxo normal e a janela restaura o tamanho anterior.
- Áudio: o botão só fica ativo quando existe faixa de áudio WebRTC. Sem faixa, aparece desabilitado com explicação. Câmeras com AAC podem usar **Transcodificar áudio** (Opus).
- Evento: borda de 1,6 px com gradiente cônico percorrendo a imagem, acima da barra inferior. No fim da barra, uma pílula com ícone e rótulo do tipo (`Movimento`, `Pessoa`, `Veículo`, `Som`, `Sabotagem`, `Alarme`). Notificação do sistema e som são configuráveis por categoria; o volume é global.
- Overlays: conectando, erro e motor ausente. Todos explicam o próximo passo.
- Em tela cheia o chrome vira overlay e aparece no hover/`focus-within`.

### Painel de dispositivo

- Leitura principal grande em mono, gráfico de 54 px, métricas secundárias em linha separada por divisórias.
- Para luzes demo, um toggle aciona o comando real via IPC.
- Rodapé com endereço, última atualização e aviso de simulação.

### Configurações

- Tabela de dispositivos com colunas, tags `demo`, status e ações no hover; linhas de 52 px.
- Diálogos com cabeçalho, corpo rolável e rodapé fixo.
- Menus contextuais compactos e arredondados, com ícones de 14 px e linhas de 34 px.
- Formulários explicam o que é local e o que é simulado.
- Estados vazios são convites à ação, sem tom de erro.
- O conteúdo rola sem barra visível; o cabeçalho da página permanece fixo.

## Acessibilidade

- Foco visível com outline de 2 px no accent.
- Botões têm `aria-label` quando o ícone é a única informação.
- Status tem `title`/texto; cor nunca é o único indicador.
- Contraste de texto principal sobre painéis acima de 7:1; metadados ficam em torno de 4.5:1.
- `role="switch"` e `aria-checked` no toggle customizado.
- `Escape` sai da tela cheia; `F11` alterna.
- O botão de maximizar/restaurar é explícito, além do estado do tile ativo.
- Diálogos Vuetify cuidam de foco e retorno.
- Nenhum texto depende de hover para ser lido; os rótulos do dock estão sempre visíveis por padrão.
- `scrollbar-width: none` mantém a rolagem por wheel/trackpad e teclado sem barras visíveis.

## Limites conhecidos

- A interface está em pt-BR.
- O dock tem modo compacto por rótulos, mas não tem auto-hide nas bordas nem snap.
- Não há ainda um sistema de ícones próprio; Lucide cobre os símbolos funcionais.
