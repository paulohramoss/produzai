# API do Muse

API interna para o **Muse** ler e gravar os dados dos atletas do The Rise Plan.
Server-to-server, JSON e autenticada por chave. Alcança **todos** os usuários,
passando por cima das regras do Firestore (usa `firebase-admin`).

> ⚠️ Isto expõe dado de saúde (peso, sono, dor, humor, ciclo, diário): é dado
> **sensível** pela LGPD (art. 11). A chave dá acesso a tudo; trate-a como a
> senha do banco. A política de privacidade precisa citar o processamento
> feito pelo Muse.

Código: `api/muse/index.js` (handler) · `api/muse/_lib.js` (rotas, chave,
validação) · `api/muse/muse.test.mjs` (testes, `npm test`).

---

## Configuração

| Variável (Vercel) | Para quê |
|---|---|
| `MUSE_API_KEY` | Chave(s) aceitas. Mínimo de 32 caracteres. Várias separadas por vírgula, para rotacionar. |
| `FIREBASE_SERVICE_ACCOUNT_B64` | Já existe (cron de push, billing). Sem ela a API responde 503. |

Gerar uma chave:

```bash
openssl rand -hex 32
```

**Rotação sem downtime:** `MUSE_API_KEY=nova,velha` → troca no Muse → `MUSE_API_KEY=nova`.

Sem `MUSE_API_KEY` (ou com chave curta demais) a API **nega tudo** com 503.
Ela nunca abre por falta de configuração.

**TTL (obrigatório):** os registros de `museAudit` carregam `expiresAt` (180
dias), e a Política de Privacidade promete que eles são apagados nesse prazo.
A política de TTL é criada uma vez, com o `gcloud` logado no projeto:

```bash
npm run firestore:ttl
```

O comando cria também o TTL de `rateLimits`. Para conferir: `npm run firestore:ttl:show`.

---

## Autenticação

```
Authorization: Bearer <MUSE_API_KEY>
```

- `401` chave ausente ou errada
- `429` acima de **600 req/min** por chave (cabeçalho `Retry-After`)
- `503` API não configurada / firebase-admin fora

Toda chamada autenticada vira um registro em `museAudit/`:
`{ at, key (impressão digital), method, route, path, uid, status }`.

---

## Rotas

Base: `https://<domínio>/api/muse`

| Método | Rota | O que faz |
|---|---|---|
| GET | `/users?limit=50&pageToken=` | Lista contas (máx. 100 por página) com perfil e assinatura |
| GET | `/users/{uid}` | Conta + perfil + assinatura + quais documentos existem |
| GET | `/users/{uid}/data` | Todos os documentos de dados de uma vez |
| GET | `/users/{uid}/data/{doc}` | Um documento |
| PUT | `/users/{uid}/data/{doc}` | Substitui o documento inteiro |
| PATCH | `/users/{uid}/data/{doc}` | Merge (só os campos enviados) |
| GET | `/users/{uid}/{serie}?from=&to=` | Série diária num intervalo (padrão: 30 dias, máx. 400) |
| GET | `/users/{uid}/{serie}/{YYYY-MM-DD}` | Um dia |
| PUT | `/users/{uid}/{serie}/{YYYY-MM-DD}` | Grava um dia |

### Documentos (`{doc}`)

| Documento | Conteúdo | Ler | Gravar |
|---|---|:-:|:-:|
| `profile` | peso, altura, nascimento, sexo, nível de atividade, metas | ✅ | PATCH apenas¹ |
| `workouts` | treinos registrados | ✅ | ✅ lista |
| `diet` | plano alimentar, macros, refeições | ✅ | ✅ |
| `weightLog` | pesagens diárias | ✅ | ✅ lista |
| `weekPlan` | sessões planejadas da semana | ✅ | ✅ lista |
| `habitDefs` | definição dos hábitos | ✅ | ✅ lista |
| `projects` | projetos pessoais | ✅ | ✅ lista |
| `books` | biblioteca de leitura | ✅ | ✅ lista |
| `hydration` | config. de hidratação | ✅ | ✅ |
| `cycle` | ciclo menstrual | ✅ | ✅ |
| `weeklyReviews` | revisões semanais | ✅ | ✅ lista |
| `journalInsights` | insights do diário | ✅ | ✅ lista |
| `coachConversations` | conversas com o Coach IA | ✅ | ✅ lista |
| `reminderPrefs` | preferências de lembrete | ✅ | ✅ |
| `progress` | fotos de progresso (URLs do Storage) | ✅ | ❌ |
| `friends` | uids de amigos | ✅ | ❌ |
| `club` | id do clube | ✅ | ❌ |
| `pushSubscription` | — | ❌ | ❌ |

¹ O perfil só aceita **PATCH** e recusa `coachShareToken`, `attribution`,
`consentAt` e `createdAt`: são segredo de link público e registros de fato
(origem do cadastro, aceite da LGPD).

**Listas** são guardadas como `{ "items": [...] }`. `PUT` exige `items`. Atenção:
`PATCH` com `items` **substitui o array inteiro** (é como o Firestore faz merge).
Para acrescentar um treino, leia, acrescente e grave de volta.

### Séries diárias (`{serie}`)

| Série | Conteúdo | Gravação |
|---|---|---|
| `daily` | hábitos, foco, água, prontidão (sono, dor, disposição, FC) | **merge** (gravar `waterMl` não apaga os hábitos do dia) |
| `mental` | humor, energia, gratidão, nota, reflexão | substitui o dia |
| `journal` | diário de treino (`text`, `updatedAt`) | substitui o dia |

O app grava cada dia em dois lugares (`{serie}/{data}` e `{serie}Monthly/{mês}`).
A API lê e grava os dois do mesmo jeito que o app, então o que o Muse grava
aparece no app na hora.

Timestamps do Firestore saem como Unix ms.

---

## Exemplos

```bash
curl -H "Authorization: Bearer $MUSE_API_KEY" \
  "https://<domínio>/api/muse/users?limit=100"
```

```bash
curl -H "Authorization: Bearer $MUSE_API_KEY" \
  "https://<domínio>/api/muse/users/UID/mental?from=2026-11-01&to=2026-11-30"
```

```bash
curl -X PATCH -H "Authorization: Bearer $MUSE_API_KEY" -H "Content-Type: application/json" \
  -d '{"weightKg": 78.4}' \
  "https://<domínio>/api/muse/users/UID/data/profile"
```

```bash
curl -X PUT -H "Authorization: Bearer $MUSE_API_KEY" -H "Content-Type: application/json" \
  -d '{"waterMl": 2000}' \
  "https://<domínio>/api/muse/users/UID/daily/2026-12-09"
```

Resposta de lista de usuários:

```json
{
  "users": [
    {
      "uid": "abc123",
      "email": "atleta@exemplo.com",
      "displayName": "Atleta",
      "emailVerified": true,
      "disabled": false,
      "createdAt": 1764000000000,
      "lastSignInAt": 1765200000000,
      "profile": { "weightKg": 80, "goals": ["força"] },
      "billing": { "status": "active", "activeUntil": 1767000000000, "freeAccess": false }
    }
  ],
  "nextPageToken": "…"
}
```

Erros vêm sempre como `{ "error": "mensagem" }` com o status HTTP certo
(`400` validação, `404` usuário/documento/rota, `405` método).
