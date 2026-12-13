# Campos obrigatórios do negócio (vêm do Pipedrive)

**Issue:** a abrir (migração do Pipedrive, Frente 9)
**Estado:** `em-revisao`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** Claude, a pedido do dono do produto
**Medido em:** `88eb464ca` (`origin/develop`)

## Resumo
Sete campos do negócio são exigência do dono para migrar do Pipedrive: Indicado Por, Origem do Lead, Comentário da Origem, Nome
da Campanha Ads, Área de Interesse, PF ou PJ e Empresa Constituída?. Têm de existir em TODOS os funis, aparecer na criação e no
detalhe do negócio e poder ser filtrados na lista. Esta spec decide onde moram, como se validam e como a captura os preenche.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê, e as decisões D1 a D8 com recomendação |
| [`02-design.md`](02-design.md) | Como, com o schema atual medido |
| [`03-testes.md`](03-testes.md) | Prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para a exigência do dono
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [ ] D3 reaberta (rodada 2): o dono escolhe entre (A) `source` + `source_url` e (B) `origin`; D1, D2, D4 a D8 seguem como aprovadas
