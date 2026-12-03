---
impacto: nada_mudou
secao: adicionado
titulo: A API ganha o interruptor do isolamento por setor, desligado de fábrica
---

O administrador pode ligar e desligar o isolamento por setor pela API
(`/api/v1/settings/department-isolation`). Ele vem desligado, e enquanto estiver
desligado o produto ignora setor em tudo. Cada mudança fica na auditoria, com o valor
de antes e o de depois. Ainda não existe tela para isso.

**Não ligue ainda.** O isolamento está incompleto: ligar a chave passa a valer para a
transferência feita por um atendente e para quem recebe as notificações push, mas **não**
impede que a equipe de outro setor leia as conversas.

A atualização não pede nada de você.
