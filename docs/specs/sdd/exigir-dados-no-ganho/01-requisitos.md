# 01 — Requisitos

## Requisitos funcionais
| # | Requisito | Origem (brief) |
|---|---|---|
| RF-1 | `CustomFieldDef` ganha `required_on_won` (boolean), `placeholder` e `help` (texto). Retrocompatível; `required` segue como está | 1 |
| RF-2 | Chave `organizations.settings.faturamento.exigir_dados_no_ganho`, padrão `false`; só `admin` liga/desliga, em Configurações › Organização; **audita** cada mudança | 4, resp. 5 |
| RF-3 | Chave ligada: todo funil **com etapa de ganho** (inclusive criado depois) exige no ganho os campos de faturamento e os dados do pagador. Funil sem etapa de ganho não é afetado | 4 |
| RF-4 | Pagador = **empresa** do negócio, se houver (CNPJ, e-mail de cobrança, endereço completo com CEP); senão o **contato** (CPF, e-mail, endereço completo com CEP) | resp. 4 |
| RF-5 | CPF/CNPJ pelo fluxo do P2 (cifrado, mascarado, revelação auditada); **nunca em claro** em log, payload, webhook ou na lista de faltas | resp. 2 |
| RF-6 | Campos de faturamento do funil: Empresa emissora (select), Serviço (select; guarda o **id** do serviço, RF-17, filtrado pela empresa escolhida, RF-18), Parcelas (textarea), Descrição do fechamento (textarea), todos `required_on_won`, com os textos de exemplo do brief. O **Valor total é `crm_leads.value_cents`** (sem campo duplicado): a chave ligada o exige preenchido e maior que zero, e o texto de exemplo do brief vira a ajuda do campo de valor do negócio (Q3) | 5 |
| RF-7 | Ao ligar a chave, cada funil com etapa de ganho recebe os campos que não tem, **sem apagar nem alterar** os existentes; colisão de chave: não sobrescreve, registra e **avisa na tela**. Funil novo com etapa de ganho nasce com eles se a chave estiver ligada | 5 |
| RF-8 | Opções de Empresa e Serviço vêm de configuração editável da organização, **nunca fixas no código**. O catálogo é **por empresa** (RF-18) | 5; rev. 2 |
| RF-9 | Parcelas: uma por linha `DD/MM/AAAA - valor - PIX\|BOLETO`; soma = valor total; nenhum vencimento no passado; forma aceita pela **empresa escolhida** (configuração, ex.: só BOLETO), nunca fixa no código | 3 |
| RF-10 | **Uma função pura** (`lib/crm/validar-ganho.ts`) recebe lead, campos do funil, pagador e a chave, e devolve a lista de faltas. Todo caminho que leva o negócio a ganho a chama: API v1, UI (arrastar e mudar etapa), MCP, automações, agente, webhook de entrada | 2, resp. 3 |
| RF-11 | Recusa: `422 won_requirements_missing`, `details` com cada falta (campo e onde corrigir) | resp. 3 |
| RF-12 | Quem tentou foi automação, agente ou webhook (sem pessoa na tela): o negócio **não** é ganho, a recusa é **auditada** e abre um item na **Central** para o responsável, com o que falta | resp. 3 |
| RF-13 | Na tela, ao tentar ganhar com faltas: diálogo que lista as faltas e **permite preencher ali mesmo** (CPF pelo componente do P2, endereço, e-mail e campos do negócio), salvando e concluindo o ganho **num passo só**. Quem não pode editar o pagador vê a lista e a quem pedir | resp. 4 |
| RF-14 | Negócios **já ganhos** não são revalidados; a regra vale na **transição** para ganho | 5 |
| RF-15 | O webhook de ganho para o `agents_law` leva campos de faturamento, ids (lead, contato, empresa, responsável), o tipo de pagador, o **`event_id`** (para descartar repetição), a **empresa emissora pelo id do catálogo** e o **serviço pelo id** (`faturamento.servico_id`), não pelos nomes, e as **parcelas já estruturadas** (`faturamento.parcelas`: `vencimento` `AAAA-MM-DD`, `valor_cents` inteiro, `forma` `PIX`\|`BOLETO`), parseadas pelo servidor; o texto digitado das parcelas continua só na tela. **CPF/CNPJ não vão** (o documento só sai pela busca autenticada do RF-16). Contrato documentado em `docs/` | 6; rev. 2 |
| RF-16 | **Documento do pagador por busca autenticada** (rev. 2, bloqueante). `GET /api/v1/leads/{id}/faturamento`, só com `Authorization: Bearer tok_...` de **escopo próprio** (`faturamento:read`), devolve os dados do pagador com o **documento revelado pelo fluxo do P2**; a revelação é **auditada** (`lead.faturamento_revealed`, ator = o token, **sem o valor** no audit). Responde **só para negócio já ganho com selo válido**; para o ganho sem selo (legado, chave desligada ou selo expurgado) o caminho é **humano**: um `manager`+ revela o documento pelo P2, com motivo escrito (Q10). Token só em `Authorization` (nunca em query), comparado por hash SHA-256, com escopo do enum fechado; **cada consulta é auditada**. Rate limit (`X-RateLimit-*`, `Retry-After`) e `X-Request-Id` como as demais rotas. O webhook segue sem CPF/CNPJ (RF-15) | rev. 2 |
| RF-17 | **Serviço por id.** O `id` do serviço no catálogo é a **chave de integração** (na Cone Sul, o código do Omie, ex.: `SRV00022`; para as demais organizações, texto livre do admin, **único**). O campo `faturamento_servico` guarda o **id**; o webhook leva `faturamento.servico_id`, **nunca o nome**; renomear o serviço não muda o id enviado | rev. 2 |
| RF-18 | **Serviços por empresa.** O catálogo é `settings.faturamento.catalogo = { empresas: [{ id, nome, formas, servicos: [{ id, nome }] }] }`. A tela filtra os serviços pela empresa escolhida; `validar-ganho` recusa serviço que não pertence à empresa (falta `servico_fora_da_empresa`) | rev. 2 |

## Critérios de aceite
| CA | Critério |
|---|---|
| CA-1 | Chave desligada: nenhum comportamento muda (nenhuma instalação existente é afetada) |
| CA-2 | Chave ligada, negócio incompleto: **nenhum** caminho de RF-10 o leva a ganho; cada um recusa com as mesmas faltas |
| CA-3 | Chave ligada, negócio completo: o ganho acontece e a atividade, o audit e o evento `lead.won` saem como hoje |
| CA-4 | Funil sem etapa de ganho, e funil criado depois de a chave ligar, se comportam como RF-3/RF-7 |
| CA-5 | Ligar a chave não apaga nem altera campo existente; colisão aparece na tela |
| CA-6 | Parcelas: soma diferente, vencimento passado, forma não aceita pela empresa e linha malformada geram faltas distintas e legíveis |
| CA-7 | Nenhum CPF/CNPJ em claro em log, audit, payload, webhook, resposta de erro ou item da Central. **Única exceção: o corpo de sucesso da busca do RF-16**, que o devolve de propósito ao token autorizado, com `Cache-Control: no-store`, e que mesmo assim **não** vai a log nem ao audit |
| CA-8 | Recusa de automação/agente/webhook: negócio fica aberto, `api_audit_log` ganha a recusa e a Central ganha o item |
| CA-9 | Diálogo da tela: preencher faltas e ganhar acontece num passo; falha no meio não deixa o negócio ganho nem dado pela metade |
| CA-10 | Negócio já ganho antes de ligar a chave não é revalidado nem reaberto |
| CA-11 | Só `admin` liga a chave; a mudança gera audit |
| CA-12 | Webhook `lead.won`: o `event_id` é estável entre dois reenvios do mesmo evento e `faturamento.empresa_emissora_id` é o `id` do catálogo (renomear a empresa não o muda). *(Já existia em `03-testes.md`; faltava aqui.)* |
| CA-13 | Busca do documento (RF-16): só com bearer de escopo `faturamento:read` (sem token, token sem o escopo, token revogado ou de outra organização → 401/403/404 sem revelar); só para negócio **ganho com selo** (aberto, perdido ou ganho sem selo → recusa); cada revelação grava `lead.faturamento_revealed` com o token como ator e **sem o número**; a organização B não alcança negócio da A; passa pelo rate limit |
| CA-14 | Serviço por id: o payload leva `servico_id` e **nunca** o nome; renomear o serviço no catálogo **não muda** o id enviado; dois serviços com o mesmo id são recusados ao salvar o catálogo |
| CA-15 | Serviço × empresa: serviço que não pertence à empresa escolhida gera a falta `servico_fora_da_empresa` e o negócio não ganha; a tela só oferece os serviços da empresa escolhida |
| CA-16 | Parcelas no webhook: `faturamento.parcelas` traz `vencimento` ISO, `valor_cents` inteiro e `forma` válida; a soma é igual ao valor total; o texto digitado não é reenviado como fonte |

## Para depois (fora desta spec)
- **Importar o catálogo de serviços de uma fonte externa** (ex.: a ferramenta `listar_servicos` do `agents_law`). Hoje o catálogo é digitado pelo admin; a importação é uma segunda fase e **não** muda o contrato do webhook.

## Fora de escopo
- Emissão de OS, integração com Omie ou qualquer lógica do `agents_law` (só o contrato do webhook de saída).
- Revalidar negócios já ganhos; corrigir em massa dados de faturamento do legado.
- Valor monetário com moeda diferente de BRL.
- Multi-empresa por contato (N:N, P4 da spec 264): esta spec usa o vínculo 1:1 que existe hoje (ver `02-design.md` §1.6).
