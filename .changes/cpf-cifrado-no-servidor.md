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
(`docs/runbooks/backup-da-vps.md`). O app recusa subir em produção se a chave for curta demais (menos de 32
caracteres); a que o instalador gera tem 44.
