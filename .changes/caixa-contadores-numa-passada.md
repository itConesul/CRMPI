---
impacto: nada_mudou
secao: corrigido
titulo: Os contadores da caixa de entrada carregam bem mais rápido com muitas conversas
---

As contagens de Fila, Automático e Em atendimento liam o contato de cada conversa, uma a uma, e com milhares de
conversas passavam de 8 segundos, quando o banco desiste da consulta. Agora as três saem de uma única passada. Nas
medições com a matriz do piloto, 5 000 conversas caíram de cerca de 10 a 15 segundos para cerca de 6. Os números
mostrados são os mesmos e quem pode ver o quê não mudou. A atualização aplica sozinha, sem nada a fazer.
