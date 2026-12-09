# Acesso por unidade — como ligar, conferir e desligar

Spec 263. **Desligado de fábrica**: nenhuma instalação muda de comportamento por receber a versão.

## Ligar
1. Cadastre as unidades (Configurações › Atendimento › Unidades) e ligue cada departamento à sua unidade.
2. Ligue cada funil a um departamento (Configurações › Etapas do funil) e marque quem acessa cada funil; ou, em Equipe, os funis
   liberados de cada atendente e as unidades de cada gerente.
3. Ligue o **isolamento por departamento** (Configurações › Atendimento). O acesso por unidade não liga sem ele.
4. Em Configurações › Atendimento › **Acesso por unidade**, leia a pré-visualização. O botão "Liberar todos os funis atuais aos
   atendentes atuais" dá a todos o acesso a tudo (útil para ligar sem esconder nada no primeiro dia) e nunca remove acesso.
5. "Ligar acesso por unidade" e confirme. Desligar é um clique e devolve o comportamento anterior.

## Conferir no banco (sem confiar nesta página)
```bash
psql "$SUPABASE_DB_URL" -c "select settings #> '{unit_access,enabled}' from organizations;"
psql "$SUPABASE_DB_URL" -c "select public.fn_unit_access_preview('<org_id>');"
```

## O que NÃO está coberto ainda
Ver `docs/specs/sdd/263-unidades-departamentos-funis/06-inventario-4a.md`: o token de API/MCP não conhece funil (Q-9), relatórios
com client administrativo, avisos na Central quando alguém perde o acesso a um funil com cards (CA-11), e a medição de desempenho
com 200 mil contatos (4.7). **Ligue com isso em mente**: as telas e a API de sessão respeitam a regra; integrações por token, não.
