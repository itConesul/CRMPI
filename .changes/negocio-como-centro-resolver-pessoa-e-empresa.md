---
impacto: nada_mudou
secao: adicionado
titulo: Nova consulta da API que diz se a pessoa e a empresa de um cadastro já existem
---

A API ganhou `POST /api/v1/contacts/resolve`: dado CPF, telefone ou e-mail da pessoa, e CNPJ ou nome da empresa, diz se
já existem no CRM, respeitando o que o usuário pode ver. É a base do cadastro de negócio por pessoa e empresa. Nada
aparece nas telas ainda e a atualização não pede nada de você.
