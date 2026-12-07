---
impacto: capacidade_nova
secao: adicionado
titulo: Automações que disparam quando um negócio é ganho, perdido ou muda de responsável
---

Em Automações, "Quando um negócio for ganho", "Quando um negócio for perdido" e "Quando um negócio mudar de responsável"
passam a ser gatilhos que funcionam: a regra roda assim que a mudança acontece, com o negócio, o contato, o funil e a
etapa disponíveis para as condições e para as ações, inclusive "Avisar outro sistema (webhook)". Na perda, o motivo vem
junto.

O motor não escutava esses três eventos até aqui. Se você tem uma regra criada direto no banco com um desses gatilhos,
ela nunca rodou e **passa a rodar** com esta atualização; a lista de regras marca essas regras. Por segurança, um mesmo
negócio que gere mais de cinco eventos iguais em um minuto (duas regras se contradizendo, por exemplo) tem os eventos
seguintes ignorados e registrados no log.

A atualização não pede nada de você.
