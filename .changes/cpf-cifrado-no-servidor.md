---
impacto: capacidade_nova
secao: corrigido
titulo: O CPF do contato passa a ser gravado, editado e mostrado com segurança
---

Informar o CPF de um contato falhava: o cadastro não conseguia gravá-lo cifrado. Agora o CPF é cifrado no
servidor com a `CPF_ENCRYPTION_KEY` que o instalador já gera, aparece mascarado na ficha
(`•••.•••.•••-25`), pode ser corrigido ali e nunca é gravado em duplicidade: um CPF que já é de outro
contato oferece juntar os dois cadastros. Revelar o CPF completo é só para gerente ou administrador, exige
um motivo e fica na auditoria, inclusive a tentativa negada.

Guarde a `CPF_ENCRYPTION_KEY` fora da VPS: sem ela os CPFs cifrados não abrem
(`docs/runbooks/backup-da-vps.md`). O app sobe mesmo com uma chave curta (menos de 32
caracteres) e avisa no log de início; nesse caso, informar um CPF responde com um erro claro para o administrador (`cpf_key_invalid`, nada é gravado) e a ficha mostra o CPF como "não abre" até a chave ser trocada. A que o
instalador gera tem 44.
