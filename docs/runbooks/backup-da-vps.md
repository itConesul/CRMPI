# Backup da VPS — o que o `backup.sh` guarda e o que ele NÃO guarda

`setup-kit/backup.sh` (cron diário) guarda **duas coisas**: o dump do banco e o snapshot das sessões do
WhatsApp. Ele **não** guarda o `.env`. Isso é deliberado em uma peça e é um buraco em outra — leia as duas.

## A chave que cifra o CPF: `CPF_ENCRYPTION_KEY`

O CPF dos contatos é cifrado **no servidor da aplicação** (AES-256-GCM), com subchaves derivadas da
`CPF_ENCRYPTION_KEY` do `.env`. O banco guarda só o texto cifrado e um hash com chave.

> **Se a chave se perder, os CPFs cifrados ficam ilegíveis. Para sempre.** Não existe cópia no banco, no
> Supabase nem no repositório. O restante do cadastro (nome, telefone, e-mail) continua intacto.

Consequências práticas:

1. **Guarde a chave fora da VPS e fora do backup do banco.** O lugar certo é o gerenciador de senhas de quem
   administra a instalação. **Não** a coloque junto do dump: chave ao lado do texto cifrado desfaz a proteção
   — é por isso que o `backup.sh` não copia o `.env`.
2. **Restaurar em outra VPS** (`restore.sh`, migração, banco novo no Supabase): copie a mesma
   `CPF_ENCRYPTION_KEY` para o `.env` novo **antes** de subir o app. O `install.sh` gera uma chave NOVA
   quando o `.env` não tem uma; com a chave nova, o banco restaurado sobe, mas todo CPF aparece como
   "não pôde ser aberto" na ficha.
3. **Não troque a chave** de uma instalação que já tem CPF cadastrado. A troca é uma rotação (o primeiro byte
   do valor cifrado guarda a versão para permitir isso no futuro), e ainda não há ferramenta que a execute.
4. **Conferir que a chave está guardada:** `grep -c '^CPF_ENCRYPTION_KEY=' .env` deve dar `1`, e o valor deve
   ter pelo menos 32 caracteres. O app **recusa subir em produção** com a chave ausente; com uma chave curta
   ele sobe e escreve um aviso no log do contêiner, e informar ou mostrar CPF falha até a chave ser trocada.

## O que fazer se a chave se perdeu

Os contatos que tinham CPF continuam existindo; só o CPF não abre. Na ficha aparece "CPF guardado não
pôde ser aberto. Informe de novo." — um `manager` ou `admin` informa o CPF outra vez (isso grava com a chave
atual). Não há como recuperar o valor antigo.

## Contar quantos contatos têm CPF (só contagem, nunca os valores)

```sql
select count(*) filter (where cpf_hash is not null)      as com_hash,
       count(*) filter (where cpf_encrypted is not null) as com_cifrado,
       count(*) filter (where (cpf_hash is null) <> (cpf_encrypted is null)) as inconsistentes
  from public.contacts;
```
