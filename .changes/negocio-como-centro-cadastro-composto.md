---
impacto: capacidade_nova
secao: adicionado
titulo: A API cria o negócio com pessoa, empresa e outras pessoas de uma vez
---

`POST /api/v1/leads` passa a aceitar a pessoa e a empresa do negócio (existentes ou novas) e outras pessoas participantes,
tudo numa só operação: se algo falha no meio, nada fica para trás. Cada cadastro cria um negócio novo, e a mesma
`Idempotency-Key` não cria dois (até agora o cadastro de negócio ignorava esse header; ele passa a valer também no cadastro simples). Também é possível trocar a empresa do negócio (`PATCH /api/v1/leads/{id}`) e vincular ou
tirar participantes (`/api/v1/leads/{id}/participants`). Nada aparece nas telas ainda. A atualização não pede nada de você.
