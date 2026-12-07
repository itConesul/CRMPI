---
impacto: capacidade_nova
secao: adicionado
titulo: Respostas rápidas pelo teclado, com o seu nome e o do cliente
---

Na caixa de entrada, depois de digitar `/`, dá para escolher a resposta rápida com as setas e Enter, e fechar a lista
com Esc. As respostas passam a aceitar também `{{nome_cliente}}` e `{{nome_atendente}}`, além de `{{nome}}` e
`{{primeiro_nome}}`.

Se uma dessas variáveis ficar sem valor (um cliente sem nome cadastrado, por exemplo), a mensagem **não é enviada** e a
tela mostra qual falta preencher. Nota interna continua sendo salva normalmente.

A atualização não pede nada de você.
