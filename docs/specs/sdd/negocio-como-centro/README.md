# Negócio como centro: pessoa, empresa e participantes

**Issue:** a abrir (migração do Pipedrive, Frente 8)
**Estado:** `rascunho`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** Claude, a pedido do dono do produto
**Medido em:** `88eb464ca` (`origin/develop`)

## Resumo
Hoje o negócio (`crm_leads`) só conhece a pessoa (`contact_id`, opcional); a empresa só existe presa ao CONTATO, e não há como ter
outras pessoas no negócio. A regra do dono: **o negócio é o centro**. Todo lead que entra é um negócio novo, mesmo que a pessoa e a
empresa já existam; pessoa e empresa são vínculos dele. Esta spec dá ao negócio a sua empresa e os seus participantes, e faz o
cadastro (tela, API e captura) reaproveitar pessoa e empresa sem nunca deduplicar o negócio.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê, e as decisões D1 a D7 com recomendação |
| [`02-design.md`](02-design.md) | Como, com o schema atual medido |
| [`03-testes.md`](03-testes.md) | Prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Review e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para uma regra do dono
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [ ] D1 a D7 decididas pelo dono em `05-revisao.md`
