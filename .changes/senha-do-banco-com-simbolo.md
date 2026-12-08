---
impacto: nada_mudou
secao: corrigido
titulo: Senha do banco com # ou ? não derruba mais o worker em silêncio
---

Com `#`, `?` ou `/` na senha do banco, o instalador agora para na pergunta da connection string e mostra como
escrever o caractere. Antes, a instalação terminava, o CRM parecia no ar e o worker ficava reiniciando.

Quem já instalou assim passa a ver um aviso no `update.sh`, com a mesma orientação. A atualização não para e o
`.env` não é alterado.
