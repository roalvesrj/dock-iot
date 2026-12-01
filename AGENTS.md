# AGENTS.md — Diretrizes do DockIoT

Estas instruções valem para todo o repositório. Leia antes de alterar código, commitar ou revisar.

## 1. Contexto do projeto

- **Produto:** dock flutuante para dispositivos IoT locais (câmeras, sensores, luzes, clima e rede).
- **Stack:** Electron 45, Vue 3 (`<script setup lang="ts">`), Vuetify 3, TypeScript 5.9, Vite/electron-vite, Vitest, SQLite (`node:sqlite`), Playwright para smoke tests.
- **Processos:** `src/main` (Node/Electron), `src/preload` (ponte tipada), `src/renderer` (UI), `src/shared` (tipos/contratos).
- **Idioma:** a UI é **localizada** (`en` é a base; `pt-BR` é a versão localizada) e segue o locale do SO, com override `DOCKIOT_LOCALE`. Documentação publicada: `README.md` em inglês (base) e `README.pt-BR.md` em português. Documentos internos (`docs/`, `AGENTS.md`, `PENDENCIAS.md`), mensagens de erro do main e comentários em **português**. Identificadores de código em inglês.
- **i18n:** textos visíveis da dock/boot devem passar por `src/renderer/src/i18n` (sem string hardcoded); `aria-label`/`title` também são localizados. Telas ainda não migradas estão em PEN-27.
- **Branch de trabalho:** `dev`. Não faça push sem pedido explícito.

## 2. Portão de qualidade antes de commit

Nunca commite sem passar por esta sequência:

```bash
npm run lint:fix        # ESLint --fix
npm run format          # Prettier --write
npm run check           # format:check + lint + typecheck + testes
```

Além disso:

- Mudou `src/main`, `src/preload` ou configuração de build? Rode `npm run build`.
- Mudou UI, janelas, foco, cores ou rótulos? Rode `npm run verify:a11y`.
- Mudou janelas, pin, tamanhos, dock ou fullscreen? Rode `npm run verify:windows`.
- Mudou eventos, som ou notificações? Rode `npm run verify:events`.
- Mudou empacotamento ou dependências nativas? Rode `npm run verify:packaged`.

Regras:

- **Não** use `git commit --no-verify`.
- **Não** commite com typecheck, lint ou testes falhando.
- Se um teste falhar por causa da sua mudança, corrija o código — não o teste, salvo se o teste estiver errado e isso for justificado no commit.
- Rode os comandos no Windows/PowerShell deste repositório; não troque a versão do Node sem necessidade (runtime atual: Node 24 / Electron 45).

## 3. Escrita e estilo de código

- TypeScript estrito. Evite `any`; quando inevitável (biblioteca externa), isole e comente.
- Vue sempre com Composition API e `<script setup lang="ts">`. Não use Options API.
- Prefira `computed` para derivação e `watch` apenas para efeitos.
- Props descem, eventos sobem. Não mute props.
- Nomes: `camelCase` para variáveis/funções, `PascalCase` para componentes/tipos, `SCREAMING_SNAKE_CASE` para constantes globais.
- **Sem strings mágicas:** valores de domínio (categorias, `sourceType`, papéis de janela, canais IPC/eventos, status, chaves de settings e tipos de autenticação) devem ser declarados como constantes exportadas em `src/shared` ou no módulo dono. Literais só podem aparecer na definição da constante; condições, comparações, payloads e templates usam a constante.
- Comentários explicam **por que**, não o óbvio. Comentários e mensagens em português.
- Funções puras e pequenas quando possível; efeitos colaterais explícitos.
- Não deixe `console.log` de depuração. Erros devem ser tratados ou propagados com contexto.
- Evite duplicação de schemas/tipos: derive do contrato em `src/shared/types.ts` e valide na borda.
- Arquivos muito grandes devem ser divididos por responsabilidade quando houver mudança relevante (`runtime.ts`, `windows.ts`, `DeviceView.vue`, `DevicePanel.vue`, `TuyaPanel.vue`).
- CSS: use os tokens de `src/renderer/src/styles/tokens.css`; não invente cores soltas.

### Formatação

- Prettier é a fonte da verdade: sem ponto e vírgula, aspas simples, largura 100.
- Não reformate arquivos não relacionados no mesmo commit funcional. Formatação em massa vai em commit separado (`chore: ...`).
- Se o Prettier quebrar uma expressão Vue problemática, prefira extrair um método a usar `prettier-ignore`.

## 4. Segurança (inegociável)

- **Segredos nunca vão para o renderer.** Senhas de câmera, sessão Tuya e local keys ficam no main. O renderer recebe apenas `hasPassword`.
- Exceção conhecida: **MJPEG** entrega a URL com credenciais ao `<img>`. Não amplie essa exceção.
- `safeStorage` indisponível = **falhar fechado**. Nunca grave segredo em base64/texto puro.
- Todo novo canal IPC precisa de:
  1. entrada no contrato `src/shared/api.ts` + `src/preload/index.ts`;
  2. validação zod em `src/main/ipc/validation.ts` ou schema local;
  3. papel permitido (`dock`, `device`, `settings`) em `src/main/ipc/index.ts`;
  4. escopo por `deviceId` quando a janela for de dispositivo.
- Nunca habilite `nodeIntegration`, desligue `contextIsolation`/`sandbox` ou afrouxe a CSP sem revisão explícita.
- Links externos: somente `http(s)` via `shell.openExternal`; nunca `file:` ou `javascript:`.
- Logs não podem conter `user:pass@`, `Authorization` ou tokens. Use `redactSecrets`.
- go2rtc: versão fixa, SHA-256 em `resources/go2rtc-assets.json`, host de download permitido e limite de tamanho. Não volte para `releases/latest`.
- Atualizações: download só em HTTPS de hosts do GitHub, limite de tamanho, `SHA256SUMS.txt` obrigatório e verificação SHA-256 **antes** de abrir o instalador. Sem integridade verificável, falhe fechado. Remova download parcial/órfão ao falhar e valide o host final após redirecionamentos.
- Atualização in-place (AppImage): `fsync` + `rename` atômico no mesmo diretório, nunca apague o binário atual em falha e relance só depois que o processo atual encerrar (lock de instância única). Limpeza de temporários deve ser por idade e só em app empacotado, para não apagar download em andamento de outra instância.
- Dependências: rode `npm audit` antes de release; não introduza pacote sem necessidade. `adm-zip` deve permanecer `>= 0.6.1`.
- Não commite `.env`, bancos, logs, chaves ou dumps.

## 5. Acessibilidade e UX

- Contraste mínimo **4,5:1** para texto normal; use `--d-muted`/`--d-faint` já validados.
- Status nunca depende só de cor: inclua texto, `title` ou `aria-label`.
- Todo botão só com ícone precisa de `aria-label`; estados usam `aria-pressed`/`aria-checked`.
- Elementos visuais informativos recebem `role="img"` + nome acessível.
- Foco sempre visível (`:focus-visible`). Não remova outlines sem substituto.
- Erros de formulário usam `role="alert"` e `aria-describedby`.
- Respeite `prefers-reduced-motion`; animações devem ser discretas e reversíveis.
- Cards compactos, sem scroll, com tamanho/posição persistidos separadamente (normal e pinado).
- Textos de UI em pt-BR, objetivos, sem jargão desnecessário.

## 6. Testes

- Testes Vitest ficam ao lado do código (`*.test.ts`).
- Cubra o que pode quebrar de verdade:
  - parsers e criptografia (Tuya, ONVIF, XML);
  - validação de entrada e contratos IPC;
  - sincronização Tuya (preservação de nome/categoria, remoção de ausentes);
  - redação de logs e fallback de segredos;
  - estados de UI e acessibilidade quando aplicável.
- Para Electron, mocke `electron` com `vi.mock` (veja `tuya.test.ts`).
- Não use testes frágeis de snapshot visual sem necessidade.
- Fluxos de GUI são validados pelos scripts `verify:*`, não por testes unitários.

## 7. Code review

Antes de considerar uma tarefa concluída:

1. Revise o **diff completo**, não só os arquivos que você lembra de ter tocado.
2. Rode o checklist abaixo.
3. Registre achados com severidade:
   - **P0:** exploração/segredo exposto/perda de dados — corrigir antes de qualquer release.
   - **P1:** falha funcional relevante ou defesa em profundidade — corrigir antes do merge.
   - **P2:** regressão provável, dívida relevante — próximo ciclo.
   - **P3:** polimento, documentação, nomes.
4. Não faça merge com P0/P1 abertos.
5. Use `docs/CODE_REVIEW.md` como histórico e mantenha o status atualizado.
6. **Aprendizado recorrente vira regra:** sempre que um review expuser um padrão que pode se repetir (vazamento de segredo, string mágica, escopo de evento, erro de acessibilidade etc.), registre o caso concreto no `docs/CODE_REVIEW_<versão>.md`, marque o status e transforme a lição em regra objetiva neste `AGENTS.md` para não cometê-la novamente.

### Checklist de review

- [ ] Segredos continuam fora do renderer e dos logs.
- [ ] Todo canal IPC novo tem schema, papel e escopo de dispositivo.
- [ ] `will-navigate`, `setWindowOpenHandler` e CSP continuam restritivos.
- [ ] Nenhum `v-html`, `innerHTML`, `eval` ou `new Function` novo.
- [ ] Erros aparecem em pt-BR e não vazam stack para a UI.
- [ ] Timers, listeners, sockets e observers são limpos ao fechar/remover.
- [ ] Não há regressão de layout, foco, contraste ou leitor de tela.
- [ ] Consultas SQL usam prepared statements.
- [ ] Dependências novas são justificadas e auditadas.
- [ ] README/ARCHITECTURE/CHANGELOG refletem o comportamento real.

## 8. Commits

- Use **Conventional Commits** em português, no imperativo:
  - `feat(ui): ...`, `fix(security): ...`, `chore(deps): ...`, `docs: ...`, `test: ...`, `refactor: ...`.
- Um commit por assunto. Não misture formatação global com correção funcional.
- Corpo explica **o que** e **por que**, especialmente em segurança e migrações.
- Não commite artefatos de `out/`, `release/`, `.tmp/` ou `resources/bin/*`.
- Não reescreva história já publicada sem pedido.
- Não faça push sem autorização.

## 9. Documentação e release

- Mudou comportamento? Atualize `README.md`, `docs/ARCHITECTURE.md` e `CHANGELOG.md`.
- Nova decisão relevante? Registre em `docs/` com data e motivação.
- Antes de release:
  1. `npm run check`;
  2. `npm run build`;
  3. **remover a versão anterior**: `npm run release:clean` (ou `release:clean:win`/`release:clean:linux`) e desinstalar o app antigo do sistema;
  4. **validar Linux no WSL antes de empacotar**: `npm run test:linux` e `npm run verify:linux`;
  5. `npm run dist:win`;
  6. `npm run dist:linux:wsl`;
  7. `npm run verify:packaged` e `npm run verify:linux:packaged`;
  8. atualizar versão e `CHANGELOG.md`;
  9. publicar hashes SHA-256 dos instaladores.
- **Nunca** gere AppImage/DEB antes da validação no WSL. Se o WSL não tiver Node/rsync ou display, instale/ajuste o ambiente e registre a evidência; não pule a etapa.
- `release/` não deve acumular versões: remova instaladores e blockmaps antigos antes de gerar. O app antigo instalado também deve ser desinstalado antes de instalar a nova versão.
- Assinatura de código exige certificado do mantenedor; não afirme que o build é assinado se não for.

## 10. Comandos úteis

| Comando | Uso |
| --- | --- |
| `npm run dev` | desenvolvimento |
| `npm run build` | typecheck + build de produção |
| `npm run check` | format:check + lint + typecheck + testes |
| `npm run format` | Prettier --write |
| `npm run lint:fix` | ESLint --fix |
| `npm test` | Vitest |
| `npm run verify:a11y` | axe-core nas janelas reais |
| `npm run verify:windows` | dock, janelas, pin, tamanhos |
| `npm run verify:events` | eventos, som e notificação |
| `npm run verify:packaged` | smoke test do pacote Windows |
| `npm run dist:win` | limpa a versão anterior e gera instaladores Windows x64/arm64 |
| `npm run test:linux` | testes no WSL/Linux (obrigatório antes do pacote Linux) |
| `npm run verify:linux` | testes + verificação GUI no WSL/Linux |
| `npm run dist:linux:wsl` | limpa a versão anterior, valida e gera AppImage/DEB via WSL (somente após validar no WSL) |
| `npm run release:clean` | remove instaladores/blockmaps/hashes antigos de `release/` |

## 11. Princípios

1. **Local-first:** a nuvem só autentica/sincroniza o Tuya; controle e status são locais.
2. **Segurança por padrão:** se der para falhar fechado, falhe fechado.
3. **Sem surpresa:** não sobrescreva ajustes do usuário (nome, categoria, layout).
4. **Acessível por padrão:** teclado, contraste e leitor de tela não são opcionais.
5. **Mudanças pequenas e verificáveis:** prefira commits e refatorações que possam ser revisados.
