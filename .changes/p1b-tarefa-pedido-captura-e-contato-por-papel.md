---
impacto: nada_mudou
secao: alterado
titulo: Tarefas, pedidos e capturas de webhook passam a seguir o acesso de cada pessoa; o leitor deixa de criar e editar contatos
---

Com o acesso por unidade ligado, a tarefa segue o negócio ou o contato a que está ligada; a tarefa sem nenhum dos dois é de
quem a criou, de quem a recebeu e do gerente da unidade dessas pessoas. O pedido segue o contato, e as capturas de webhook
ficam só com o administrador. Com o acesso por unidade desligado (o padrão) tudo continua como era.

Independente do acesso por unidade, o usuário com papel de leitor deixa de poder criar e editar contatos: a tela e a API já
recusavam, e agora o banco também. Nada muda para quem tem papel de atendente ou acima. A atualização não pede nada de você.
