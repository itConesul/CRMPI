---
impacto: capacidade_nova
secao: adicionado
titulo: Passar o negócio ganho para outro funil
---

Em Webhooks › Automações há uma ação nova, "Passar o negócio ganho para outro funil", para o gatilho "Quando um negócio for
ganho": ao ganhar um negócio no funil de origem, nasce um card novo no funil de destino, na etapa escolhida, com o
mesmo cliente e o mesmo título. O responsável do card novo pode ser ninguém, o mesmo do card ganho ou uma pessoa fixa. O
card ganho continua ganho, e os dois guardam o registro da passagem. A passagem acontece uma vez por ganho, mesmo que o
evento chegue duas vezes. Uma regra que faria o negócio voltar a um funil por onde já passou é recusada ao salvar.

Com o acesso por unidade ligado, se o responsável escolhido não tiver acesso ao funil de destino, o card nasce sem
responsável e a gestão recebe um aviso.
