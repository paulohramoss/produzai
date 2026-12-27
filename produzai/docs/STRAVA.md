# Strava

OAuth do Strava, só leitura (`activity:read`: não traz atividades "Somente eu").
As atividades aparecem em Treino, numa lista própria.

## O que não pode mudar sem reler os termos

As atividades são buscadas ao vivo e **não são gravadas**. É consequência da
[API Policy](https://www.strava.com/legal/api_policy) em vigor desde 01/06/2026:

| Regra | Seção | Efeito aqui |
|---|---|---|
| Nada de dados do Strava em IA, nem no contexto do modelo | 5.3, 5.10 | fora do Coach e dos insights por IA |
| Só o próprio atleta vê | 2.3 | fora do link do treinador, clubes e rankings |
| Cache de até 7 dias | 6.2 | não entram no histórico de treinos |
| Sem agregação para análise | 5.4 | não entram em carga, recordes nem XP |
| Não cobrar pelo acesso ao Strava | 5.8 | não anunciar como recurso da assinatura |
| Crédito ao Garmin quando ele é a origem | 4.4 | o nome do aparelho aparece na lista |

## Configurar

1. Em <https://www.strava.com/settings/api>, "Domínio de retorno de chamada de
   autorização" = domínio publicado, sem `https://` (hoje, `productester.vercel.app`). `localhost` já é aceito.
2. Na Vercel: `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`
   e `INTEGRATIONS_ENC_KEY` (a mesma do Garmin). Ver `.env.example`.
3. `firebase deploy --only firestore:rules` e novo deploy.

## Limites

- O Strava exige **assinatura paga** do dono do app para usar a API.
- O painel do app mostra 10 atletas no máximo (visto em 26/12/2026); acima
  disso, só com análise do Strava. Quando
  aumentarem, ajuste `STRAVA_MAX_ATHLETES`. Cada atleta conecta sozinho, no
  Perfil; a configuração da Vercel é uma vez só, para o app inteiro.
- 200 leituras a cada 15 min e 2.000 por dia, somando todos os usuários.
- A partir de 04/01/2027 há uma URL nova, `https://api-v3.strava.com`. Troque em
  `api/strava/_client.js` quando ela estiver no ar.
- A Vercel (plano Hobby) aceita 12 funções por publicação e conta todo arquivo de
  `api/` sem `_` no nome, inclusive `.mjs`. Por isso os testes ficam em `tests/api`.
