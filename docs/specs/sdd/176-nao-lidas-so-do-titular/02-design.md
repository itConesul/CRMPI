# 02 — Design

**Verificado em:** `83b822acb`

## 1. O que existe hoje (por leitura)
| Caminho que zera | Onde | Muda? |
|---|---|---|
| Envio pelo CRM (pessoa, token, IA, automação) | `app/api/v1/messages/_handler.ts` | Sim |
| Resposta de IA aprovada | `fn_reply_record_receipt` (`supabase/baseline.sql`) | Sim |
| Saída vinda do canal | `fn_mark_conversation_message`, chamada por `lib/waha/ingest.ts` | Só no eco de envio em andamento |
| Recálculo a cada `update.sh` | dois blocos `update public.conversations c` do baseline | Sim |
| Troca de titular (assumir, transferir, rotear) | `fn_conversation_assign` e correlatas | Não: o novo titular começa zerado |

**NÃO VERIFICADO:** se o canal Zernio devolve o eco de um envio ainda sem `external_id`. Se devolver, o
caminho `outbound` de `lib/channels/zernio/ingest.ts` ainda zera.

## 2. Decisão
- **Envio pelo CRM:** o handler grava o zero numa escrita à parte, filtrada no banco: sem titular, ou
  titular igual à pessoa que envia. O titular vale no momento da escrita, então uma transferência durante
  o envio não deixa o antigo zerar o contador do novo.
- **IA aprovada:** a migration `0246` redefine o recibo: zera sem titular ou quando `approved_by` é o titular.
- **Eco:** quando `ehEcoDeEnvioNosso` reconhece o próprio envio, a ingestão não carimba a conversa; o envio
  já faz isso. A consulta é uma só, usada também pela pausa da IA.
- **Baseline:** os dois recálculos passam a ignorar conversa com titular. Eles refaziam o contador como
  "recebidas desde a última saída", o que apagaria o valor preservado.
- **`fn_mark_conversation_message` não muda:** o que chega por ela é, por decisão, resposta do celular.

### Limitações
- No eco de **mídia**, o reconhecimento compara só o tipo e a janela de 60 s. Uma foto enviada pelo celular
  durante um envio de foto do CRM não zera o contador.
- O baseline deixa de corrigir contador antigo de conversa com titular.
- Conversas já zeradas antes desta mudança não são recuperadas.

### Alternativas recusadas
| Alternativa | Por que não |
|---|---|
| Decidir tudo dentro de `fn_mark_conversation_message` | A função não sabe o autor |
| Coluna nova "última saída do titular" | Mais schema para sustentar um recálculo que só corrigia dado antigo |

## 3. Living System Checklist
- **Entrada e saída:** entra pela resposta; sai no badge da caixa de entrada.
- **Log:** `message.sent` já registra o autor.
- **Tela e navegação:** nenhuma nova.
- **Anti-morte:** o contador mantido continua visível ao titular.
- **Laço de retorno:** o titular zera ao abrir a conversa (#70) ou ao responder.
- **Mapa vivo:** `docs/architecture/supervisao-sem-zerar.architecture.json` perde a não-ligação da Q5
  (depois do #175).
