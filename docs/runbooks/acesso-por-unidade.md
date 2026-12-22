# Acesso por unidade — como ligar, conferir e desligar

Spec 263. **Desligado de fábrica**: nenhuma instalação muda de comportamento por receber a versão.

## Ligar
1. Cadastre as unidades (Configurações › Atendimento › Unidades) e ligue cada departamento à sua unidade.
2. Ligue cada funil a um departamento (Configurações › Etapas do funil) e marque quem acessa cada funil; ou, em Equipe, os funis
   liberados de cada atendente e as unidades de cada gerente.
3. Ligue o **isolamento por departamento** (Configurações › Atendimento). O acesso por unidade não liga sem ele.
4. Em Configurações › Atendimento › **Acesso por unidade**, leia a pré-visualização. O botão "Liberar todos os funis atuais aos
   atendentes atuais" dá a todos o acesso a tudo (útil para ligar sem esconder nada no primeiro dia) e nunca remove acesso.
5. Se a seção mostrar "Antes de ligar, complete a estrutura", ajuste o que ela lista: número sem departamento ou funil de
   entrada (Conexões) e departamento sem unidade (Unidades).
6. "Ligar acesso por unidade" e confirme. Desligar é um clique e devolve o comportamento anterior.

## Conferir no banco (sem confiar nesta página)
```bash
psql "$SUPABASE_DB_URL" -c "select settings #> '{unit_access,enabled}' from organizations;"
psql "$SUPABASE_DB_URL" -c "select public.fn_unit_access_preview('<org_id>');"
```

## O que NÃO está coberto ainda
- Ter acesso ao funil de entrada do número não dá a conversa sozinho: o atendente também precisa ser membro do departamento
  (decisão 7.0 item 4 de `docs/piloto/hierarquia-e-acesso.md`, ainda não implementada). Mais restrito que o decidido; não vaza.
- Token de API/MCP: só o administrador cria, e o token lê a organização inteira (decisão do P1c), sem a regra de funil.
- A medição de desempenho com 200 mil contatos (4.7 da spec 263).

As pendências de segurança que travavam ligar estão fechadas desde a v3.4.0; para conferir na versão instalada:
`grep -n "id:" lib/visibilidade/pendencias-ativacao.ts` (nenhum resultado = nenhuma pendência). Ligar exige ainda a estrutura
completa (todo número com departamento e funil de entrada, todo departamento com unidade). O passo a passo do piloto Cone Sul,
com o que conferir pela tela, está em [`ativacao-do-piloto.md`](ativacao-do-piloto.md).
