# Integrações — conta Tuya e API HTTP

**Status:** MVP implementado em 25/11/2026.  
**Onde fica:** aba interna **Configurações → Integrações**. O card de cada fonte é exibido na categoria escolhida do dock.

## 1. Decisão de produto

**Integrações não é uma categoria do dock.** É uma aba interna que substitui a antiga aba Tuya:

- **Tuya**: um box com o painel de comunicação já existente (login por QR, sincronização, contadores, diagnóstico e desconexão). As luzes, sensores e climas importados continuam nas categorias funcionais.
- **APIs HTTP**: cada endpoint configurado vira um card com os campos escolhidos.

Ao criar/editar uma API, o usuário escolhe **onde exibir** o card: **Sensores, Iluminação, Clima, Rede ou Mídia**.

## 2. API HTTP (MVP)

### Configuração

- `GET` apenas; resposta JSON.
- Autenticação: nenhuma, Bearer, Basic ou API key em header.
- O segredo vai para `passwordEnc` via `safeStorage`; o renderer recebe apenas `hasPassword`.
- URL fica em `metadata.api.url`, sem usuário/senha e sem chaves sensíveis na query.
- Intervalo de polling: 10–300 s (padrão 30 s), com backoff em falhas.
- Tipos de card: **Personalizado**, **Clima** e **Chuva**. O tipo é sugerido pelos campos retornados e o seletor aparece junto da lista de campos.

### Fluxo na interface

1. **Conexão**: URL, autenticação e “Testar e ler dados”.
2. **Dados**: o main busca a resposta, limita o tamanho e devolve até 40 folhas JSON com caminho, tipo e amostra.
3. **Campos**: busca por nome/caminho, filtro “só números e Sim/Não” e lista compacta. O usuário escolhe até 6 caminhos (5 no card de chuva), define rótulo, unidade, formato e o papel de cada um.
4. **Tipo de card**: aparece junto dos campos retornados; o DockIoT sugere Personalizado, Clima ou Chuva. Em Clima, temperatura/umidade ficam em destaque; em Chuva, total/taxa/ontem/7 dias/30 dias.
5. **Onde exibir**: escolhe Sensores, Iluminação, Clima, Rede ou Mídia.
6. **Card**: o painel renderiza conforme o tipo e os papéis; status, última atualização e erro são comuns.

O mapeamento usa **JSON Pointer** (`/data/temperature`, `/readings/0/value`) e conversão declarativa (`text`, `number`, `percent`, `date`, `boolean`). Não há `eval`, fórmula ou script.

### Contrato

```ts
type ApiAuthType = 'none' | 'bearer' | 'basic' | 'header'
type ApiCardType = 'generic' | 'climate' | 'rain'
type ApiCardRole =
  | 'primary' | 'secondary'
  | 'temperature' | 'humidity' | 'pressure'
  | 'rainTotal' | 'rainRate' | 'rainYesterday' | 'rain7d' | 'rain30d'

interface ApiFieldMapping {
  path: string
  label: string
  unit?: string
  format?: 'text' | 'number' | 'percent' | 'date' | 'boolean'
  role?: ApiCardRole
}

interface ApiIntegrationMetadata {
  url: string
  authType: ApiAuthType
  authHeader?: string
  pollSeconds?: number
  cardType?: ApiCardType
  fields: ApiFieldMapping[]
}
```

Telemetria: cada campo vira `api0`…`api5` em `DeviceTelemetry.values`; o painel associa cada índice ao papel em `metadata.api.fields`.

### Tipos de card

- **Personalizado**: um campo com papel `primary` em destaque; `secondary` em grade.
- **Clima**: `temperature` e `humidity` em destaque; `pressure` e demais campos em grade.
- **Chuva** (até 5 campos):
  - `rainTotal`: total acumulado (padrão `mm`);
  - `rainRate`: taxa atual (padrão `mm/h`);
  - `rainYesterday`, `rain7d`, `rain30d`: acumulados nos três períodos (padrão `mm`).
- Campos de chuva usam duas casas decimais; se a unidade não for informada, o painel aplica `mm`/`mm/h` pelo papel.
- O gráfico de 14 dias da imagem de referência ainda não está implementado; o card mostra os acumulados. Histórico/gráfico está em `PENDENCIAS.md`.

### Edição e múltiplos cards

- Ao abrir **Editar API**, o DockIoT relê a API usando o token salvo e mostra **todos os campos disponíveis**; os já usados aparecem marcados e você pode adicionar/remover até o limite do tipo.
- A ação **Criar outro card com esta API** (ícone de cópia na lista) duplica URL, autenticação, segredo, categoria e campos. O novo card abre em edição para você escolher outro conjunto de campos ou outro tipo.
- Cada card aceita até 6 campos (5 no card de chuva). Para exibir mais campos da mesma API, crie outro card e divida os campos entre eles; não há limite de cards por API.

## 3. Segurança

- Toda requisição acontece no processo principal; o renderer nunca vê token nem headers.
- URL valida `http(s)`, rejeita credenciais embutidas e chaves sensíveis na query.
- Hosts são resolvidos e checados: link-local (`169.254.0.0/16`, `fe80::/10`), broadcast/multicast e `0.0.0.0` são bloqueados.
- HTTP com autenticação só é aceito em host privado; host público exige HTTPS.
- Redirecionamentos não são seguidos.
- Corpo limitado a 2 MB, timeout de 10 s, até 40 campos no preview.
- Trocar o host de uma integração exige reenviar o token; o segredo antigo não é enviado ao novo destino.
- Logs usam apenas o nome do dispositivo e a mensagem de erro, sem URL/headers/token.

Limitação conhecida: a URL é validada por resolução DNS antes do `fetch`, mas o `fetch` resolve novamente. DNS rebinding não está mitigado nesta versão; ver `PENDENCIAS.md`.

## 4. Tuya

- A aba **Integrações** embute o `TuyaPanel` existente em um box, com login por QR, sincronização, contadores, diagnóstico e desconexão.
- A sincronização continua sendo a mesma: nuvem apenas para autenticar/importar; controle local via `TuyaLocalService`.
- As luzes/sensores/clima importados continuam com `sourceType: 'tuya'` nas categorias funcionais.
- Não existe mais um card separado de “conta Tuya” nem a aba Tuya no menu.

## 5. Arquivos principais

| Camada | Arquivo |
| --- | --- |
| Contrato | `src/shared/types.ts`, `src/shared/api.ts`, `src/shared/constants.ts` |
| Serviço | `src/main/services/apiIntegration.ts` |
| Runtime | `src/main/runtime.ts` (`normalizeInput`, `previewApi`, `getTuyaAccountStatus`) |
| IPC | `src/main/ipc/index.ts`, `src/main/ipc/validation.ts`, `src/preload/index.ts` |
| UI | `IntegrationFormDialog.vue`, `ApiPanel.vue`, `IntegrationsPanel.vue` |
| Configurações | `SettingsView.vue` (aba `integrations`) e `TuyaPanel.vue` embutido |
| Janelas | `src/main/windows.ts` (360×260 / mínimo 300×180) |
| Testes | `src/main/services/apiIntegration.test.ts` |

## 6. Próximas fases

- POST com corpo JSON e ações (write) com confirmação.
- Múltiplas requisições por integração e campos derivados.
- OAuth2/refresh token, paginação e rate limit explícito.
- Histórico/gráficos e templates para APIs conhecidas.
- Mitigação de DNS rebinding e allowlist opcional de hosts.
- Testes de componente com Vue Test Utils.
