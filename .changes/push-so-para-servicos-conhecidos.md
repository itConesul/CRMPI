---
impacto: nada_mudou
secao: corrigido
titulo: Notificações do celular e do navegador só saem para serviços de push conhecidos
---

O servidor passa a enviar notificações apenas aos serviços de push do Chrome, do
Firefox, do Edge e do Safari. Não é preciso fazer nada na atualização.

Se alguém da equipe usa um navegador com outro serviço de push e parar de receber
avisos, o log do servidor registra `web_push_endpoint_recusado` com o endereço do
serviço. Acrescente-o em `PUSH_ENDPOINT_HOSTS_EXTRA`, no arquivo `.env`.
