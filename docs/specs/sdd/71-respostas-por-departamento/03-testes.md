# 03 — Testes e provas

Cada teste leva o ID do critério no nome. Teste primeiro, vermelho provado, depois o código.

## Matriz de rastreabilidade
| Requisito | Critério | Nível | Teste (arquivo::nome) | Parte | Evidência (comando) | Status |
|---|---|---|---|---|---|---|
| RF-21 | CA-41 | unitário | - | - | - | pendente |
| RF-22 | CA-42 | unitário | - | - | - | pendente |
| RF-22 | CA-43 | unitário | - | - | - | pendente |
| RF-23, RNF-22 | CA-44 | invariante | - | - | - | pendente |
| RF-24 | CA-45 | unitário | - | - | - | pendente |
| RF-25 | CA-46 | unitário | - | - | - | pendente |
| RF-26 | CA-47 | unitário | - | - | - | pendente |
| RNF-21 | CA-48 | invariante | - | - | - | pendente |
| RF-27 | CA-50 | invariante | - | - | - | pendente |
| RF-21, RF-22 | CA-49 | E2E | - | - | - | pendente |
| RF-23, RF-28 | CA-51 | invariante | - | - | - | pendente |
| RF-28 | CA-52 | unitário | - | - | - | pendente |
| RF-26 | CA-53 | unitário | - | - | - | pendente |

## Prova pela tela
CA-49 em ambiente fresco estilo VPS, com evidência em `.superpowers/evidence/`. A spec Playwright nova entra
em `.github/workflows/e2e.yml`.
