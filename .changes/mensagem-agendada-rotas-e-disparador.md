---
impacto: capacidade_nova
secao: adicionado
titulo: Mensagens agendadas — a API para agendar, listar e cancelar, e o disparador que as envia sozinho
---

Já dá para agendar uma resposta numa conversa e deixar que o sistema a envie na hora marcada, sem ninguém com o
navegador aberto. Nesta versão chega a parte de servidor: a API para criar, listar e cancelar as agendadas de uma
conversa, e o disparador que roda uma vez por minuto no agendador e envia as que venceram. O botão de agendar na tela
vem na próxima entrega.

Na hora de enviar, o sistema confere de novo o que pode ter mudado desde o agendamento: contato bloqueado ou anonimizado,
número arquivado, janela de envio do número, janela de 24 horas do canal e se quem agendou ainda pode atender aquela
conversa. Se o cliente respondeu depois do agendamento, a mensagem é cancelada, porque a conversa mudou de assunto.

O que não pode sair não é reenviado: vira falha e abre um aviso na Central, com a conversa. Envio em dobro é pior que
envio nenhum.

A atualização não pede nada de você.
