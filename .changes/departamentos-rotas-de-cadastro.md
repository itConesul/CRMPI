---
impacto: nada_mudou
secao: adicionado
titulo: A API ganha as rotas para cadastrar, renomear e apagar setores (departamentos), ainda sem tela
---

O administrador já pode criar, listar, renomear e apagar setores pela API
(`/api/v1/departments`). Um setor que ainda tem conversas não é apagado: a resposta
diz quantas são, e é preciso reatribuí-las antes. O nome do setor é único na
organização, sem diferenciar maiúsculas de minúsculas.

Ainda não existe tela para isso, e a regra de quem vê qual conversa não muda.
A atualização não pede nada de você.
