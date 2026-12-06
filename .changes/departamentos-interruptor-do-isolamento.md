---
impacto: nada_mudou
secao: adicionado
titulo: A API ganha o interruptor do isolamento por setor, desligado de fábrica
---

O administrador pode ligar e desligar o isolamento por setor pela API
(`/api/v1/settings/department-isolation`). Ele vem desligado, e enquanto estiver
desligado o produto ignora setor em tudo. Cada mudança fica na auditoria, com o valor
de antes e o de depois. A tela do interruptor está em Configurações › Atendimento › Departamentos.

Ligar a chave vale para a leitura e a escrita de conversas e do que depende delas, para a
transferência feita por um atendente, para as notificações push e para os tokens de API. Em
instalação com muitas conversas, confira o tempo da lista do atendimento antes de ligar.

A atualização não pede nada de você.
