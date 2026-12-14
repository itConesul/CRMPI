---
impacto: capacidade_nova
secao: adicionado
titulo: O negócio passa a ter a própria empresa e participantes (base de dados)
---

O banco ganha onde guardar a empresa do negócio, separada da empresa da pessoa, e os participantes do negócio com um papel
opcional. Nesta etapa só a base chega: as telas e a API vêm nas próximas.

**Ao atualizar, uma cópia roda uma única vez (backfill):** cada negócio que ainda não tem empresa recebe a empresa que a
pessoa dele tem hoje no cadastro, dentro da mesma organização. Negócio sem pessoa, ou com pessoa sem empresa, fica como está,
e um negócio que já tenha empresa nunca é sobrescrito. Depois disso as duas empresas são independentes: trocar a empresa da
pessoa não muda a do negócio, e vice-versa. Rodar a atualização de novo não copia nada outra vez. A atualização não pede
nada de você.
