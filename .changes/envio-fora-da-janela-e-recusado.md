---
impacto: capacidade_nova
secao: alterado
titulo: Fora das 24 horas, o sistema só envia modelo aprovado, e avisa quando o barrado foi um envio automático
---

Nos canais com janela de 24 horas, se o cliente não escreve há mais que isso, o sistema agora recusa texto, mídia e
contato antes de tentar enviar, venham da tela, de uma integração por token de API, de uma automação ou do
assistente. A plataforma já recusava esses envios; a diferença é que o motivo aparece na hora.

Quando o envio barrado é de uma automação, de um follow-up ou do assistente, a Central de avisos mostra que a mensagem
não chegou, com a conversa. Integrações que usam token de API passam a receber o erro `outside_messaging_window`.
O número conectado por QR code não tem essa janela e continua como antes.

A atualização não pede nada de você.
