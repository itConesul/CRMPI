---
impacto: nada_mudou
secao: corrigido
titulo: O dreno em processo do worker volta a ligar
---

Em toda instalação, o worker subia com o aviso "event-log drain OFF" e deixava só o agendador cuidando dos eventos
(um por minuto). Agora o worker processa os eventos assim que eles chegam, e o agendador segue como reserva.

A atualização não pede nada de você.
