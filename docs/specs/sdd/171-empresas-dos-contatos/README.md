# Cadastro de empresas vinculadas aos contatos

**Issue:** #171 — https://github.com/itConesul/CRMPI/issues/171
**Estado:** `implementando`  <!-- rascunho | em-revisao | aprovada | implementando | concluida | substituida -->
**Autor:** Sciuba (com Claude)
**Medido em:** `f1ac145d4` (develop, 2026-11-30)

## Resumo
Contato e negócio não têm vínculo com empresa; o CRM só guarda o CNPJ da própria organização. Esta spec
cria o cadastro de empresas (`crm_companies`) e liga cada contato a **uma** delas (`contacts.company_id`).
Empresa e contato ganham **endereço**, e a empresa ganha **inscrição estadual e municipal** (Q8). Os negócios aparecem na empresa **através dos contatos**. Tem **migration**, rotas novas e duas telas.

## Documentos
| Arquivo | Conteúdo |
|---|---|
| [`01-requisitos.md`](01-requisitos.md) | O quê, e as perguntas em aberto |
| [`02-design.md`](02-design.md) | Como: o que existe, decisão, riscos, Living System |
| [`03-testes.md`](03-testes.md) | Critério → prova |
| [`04-tarefas.md`](04-tarefas.md) | Ordem de implementação |
| [`05-revisao.md`](05-revisao.md) | Decisões e aprovação |

## Checklist de aprovação
- [ ] Cada requisito rastreia para um trecho da issue
- [ ] Toda afirmação sobre o código existente cita arquivo e foi verificada
- [ ] Todo critério de aceite tem dono de prova em `03-testes.md`
- [ ] Fora de escopo está explícito
- [ ] Impacto em schema, RLS, API e `.changes/` declarado
- [ ] Living System Checklist respondido em `02-design.md`
- [x] Perguntas Q1 a Q7 decididas
- [x] Revisor registrou a aprovação em `05-revisao.md`
