---
impacto: nada_mudou
secao: adicionado
titulo: A API permite mover as conversas de um setor para outro, ou para "sem setor", antes de apagá-lo
---

O administrador pode reatribuir todas as conversas de um setor para outro setor da
organização, ou devolvê-las a "sem setor", por um pedido explícito à API
(`POST /api/v1/departments/{id}/reassign`). É o passo que antecede apagar um setor que
ainda tem conversas. A resposta diz quantas conversas foram movidas, e a ação fica na
auditoria.

Ainda não existe tela para isso. A atualização não pede nada de você.
