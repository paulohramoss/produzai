# Garmin

O vínculo usa a [Garmin Connect Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api):
cada pessoa cria uma chave `GCDC_...` na própria conta e cola no Perfil.

## Quem pode usar

A Garmin libera essa API só para uso pessoal e **proíbe uso comercial**. Como o
app cobra assinatura, a opção só aparece para as contas em
`GARMIN_PERSONAL_EMAILS` ou `GARMIN_PERSONAL_UIDS`. Não coloque assinantes nelas.

Para oferecer a todos, é preciso ser aprovado no
[Garmin Connect Developer Program](https://developer.garmin.com/gc-developer-program/overview/),
que usa OAuth. Muda `api/garmin/_client.js` e o formulário; o painel, a
importação e o formato guardado continuam servindo.

## Configurar

1. Na Vercel, em Settings → Environment Variables:

   | Variável | Valor |
   |---|---|
   | `GARMIN_PERSONAL_EMAILS` | e-mails liberados, separados por vírgula |
   | `INTEGRATIONS_ENC_KEY` | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |

   `FIREBASE_API_KEY` e `FIREBASE_SERVICE_ACCOUNT_B64` já precisam existir.
2. `firebase deploy --only firestore:rules`
3. Novo deploy. Depois, no app: Perfil → Relógio Garmin.

## Onde fica cada coisa

| Dado | Lugar | Quem acessa |
|---|---|---|
| Chave (AES-256-GCM) | `garminLinks/{uid}` | só o servidor |
| Métricas, 60 dias | `users/{uid}/data/garmin` | o dono |
| Atividades apagadas no app | `users/{uid}/data/garminIgnored` | o dono |
| Treinos importados | `users/{uid}/data/workouts` | o dono |

## Comportamento

- Sincroniza ao abrir o app, se a última vez passou de uma hora, ou pelo botão.
- A primeira busca traz 14 dias. A Garmin recusou (400) um pedido de 59 dias de
  estresse e de Body Battery; o limite exato não é documentado.
- Treino do mesmo dia e tipo, com duração parecida, é completado, não duplicado.
- A chave vence no prazo escolhido na criação (30 dias a 1 ano). O Perfil avisa
  e pede outra.
- Desvincular apaga a chave e as métricas. Os treinos ficam.

## Ainda não conferido com dados reais

A conta usada na validação não tinha nenhum dado. Autenticação, caminhos e os
nomes de campo de sono, FC de repouso e Body Battery foram conferidos na API
real. Os nomes de HRV, estresse, passos, VO₂ máx, nota de sono e atividades
seguem o Garmin Connect web. Se um deles estiver errado, a métrica aparece como
"—"; ajuste o `parse*` correspondente em `api/garmin/_lib.js`.
