# 01 — Requisitos

## Problema
Quando o lead tem uma empresa ou trabalha para uma, não há onde cadastrá-la. Várias pessoas da mesma
empresa ficam sem ligação entre si, e não dá para ver os negócios de uma empresa. Issue #171.

## Requisitos
| ID | Requisito | Origem na issue |
|---|---|---|
| RF-1 | A organização cadastra, edita, busca e apaga empresas: nome (obrigatório), razão social, CNPJ, telefone, e-mail, site, observações | "O que fazer" 1 |
| RF-2 | Um contato aponta para no máximo uma empresa; uma empresa reúne vários contatos | "O que fazer" 2 |
| RF-3 | A página da empresa lista os contatos e os negócios deles; o lead **não** ganha coluna de empresa | "O que fazer" 3 |
| RF-4 | Lista de empresas, página da empresa e campo "Empresa" no contato, com cadastro na hora | "O que fazer" 4 |
| RF-5 | CNPJ opcional; quando preenchido, é validado (numérico e alfanumérico) e único na organização | "O que fazer" 5 |
| RF-6 | `agent`+ cadastra, edita e vincula; apagar é de `manager`+; `viewer` só lê | "O que fazer" 6 |
| RNF-1 | Nenhuma organização lê nem referencia empresa de outra, no banco e na API | "Aceite" 3; `CLAUDE.md`, multi-tenancy |
| RNF-2 | Apagar empresa não apaga contato nem negócio | "Aceite" 4; `CLAUDE.md`, anti-pattern 7 |

## Critérios de aceite
| ID | Critério (verbatim da issue) | Cobre |
|---|---|---|
| CA-1 | Duas pessoas ligadas à mesma empresa aparecem na página dela, com os negócios das duas. | RF-2, RF-3, RF-4 |
| CA-2 | CNPJ inválido ou repetido na organização é recusado com mensagem clara; sem CNPJ, o cadastro é aceito. | RF-1, RF-5 |
| CA-3 | Uma organização não vê nem referencia empresa de outra. | RNF-1 |
| CA-4 | Apagar a empresa não apaga contatos nem negócios. | RNF-2 |
| CA-5 | `viewer` vê e não altera; `agent` não apaga. | RF-6 |

**Quem olha, no CA-1:** os negócios seguem a visibilidade do funil. O critério se verifica com um
`manager`; um `agent` vê na página da empresa só os negócios que já veria no funil.

## Fora de escopo
- Um contato em várias empresas.
- Negócio ligado à empresa sem um contato.
- Buscar dados pelo CNPJ em serviço externo.
- (acréscimo da spec) Coluna de empresa na importação CSV, ferramentas MCP de empresa e campos
  personalizados de empresa. Ver Q4 e Q5.

## Perguntas decididas
Q1 a Q6 foram aceitas em 2026-11-30 e Q7 em 2026-12-01 (`05-revisao.md`).

| # | Pergunta | Decisão |
|---|---|---|
| Q1 | Ao **anonimizar** um contato (LGPD), o vínculo com a empresa sai? | Sim: `company_id` vira nulo. A empresa fica |
| Q2 | Ao **juntar contatos duplicados**, qual empresa vale? | A do principal; se ele não tiver, herda a do absorvido |
| Q3 | A "zona de perigo" (apagar dados operacionais) apaga as empresas? | Sim, junto com os contatos |
| Q4 | A importação CSV ganha a coluna "empresa" já nesta versão? | Não; issue própria |
| Q5 | Ferramentas MCP de empresa já nesta versão? | Não; issue própria |
| Q6 | A interface já chama a **organização** de "empresa" ("Configurações da empresa", "Expediente da empresa"). Que nome o menu usa? | "Empresas", com a descrição "As empresas dos seus contatos" |
| Q7 | Em empresário individual, o cadastro da empresa pode guardar dado da pessoa anonimizada. O que fazer? | Manter a Q1 e abrir aviso na Central para um gestor revisar a empresa; nada é apagado sozinho |
