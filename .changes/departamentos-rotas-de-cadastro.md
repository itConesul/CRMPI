---
impacto: nada_mudou
secao: adicionado
titulo: A API ganha as rotas para cadastrar, renomear e apagar setores (departamentos)
---

O administrador já pode criar, listar, renomear e apagar setores pela API
(`/api/v1/departments`). Um setor que ainda tem conversas não é apagado: a resposta
diz quantas são, e é preciso reatribuí-las antes. O nome do setor é único na
organização, sem diferenciar maiúsculas de minúsculas.

A tela fica em Configurações › Atendimento › Departamentos, e a regra de quem vê qual conversa só muda com o isolamento ligado.
A atualização não pede nada de você.
