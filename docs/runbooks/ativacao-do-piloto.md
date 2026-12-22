# Ativação do piloto Cone Sul — passo a passo

Para quem administra a VPS do piloto. Leva a instalação até o **acesso por unidade ligado** nas duas unidades de negócio, e diz o
que conferir depois. O passo a passo genérico (qualquer instalação) é [`acesso-por-unidade.md`](acesso-por-unidade.md); a regra
completa de quem vê o quê é [`docs/piloto/hierarquia-e-acesso.md`](../piloto/hierarquia-e-acesso.md).

## Duas palavras que parecem a mesma coisa

| Na tela | No banco | No piloto |
|---|---|---|
| **Unidade de negócio** (menu Gestão, seletor no topo) | `organizations` | Cone Sul e Montañés Albuquerque Adv. Dois CNPJs, dois controladores LGPD, dados separados. |
| **Unidade** (Configurações › Distribuição de atendimento › Unidades) | `organization_units` | Uma divisão DENTRO de uma unidade de negócio. Agrupa departamentos e diz de quem o gerente cuida. |

O acesso por unidade é ligado **em cada unidade de negócio, separadamente**. A Cone Sul ligada não liga a Montañés.

## 0. Antes de começar

- A instalação precisa estar na **v3.4.0 ou mais nova**. Abaixo dela o assistente recusa ligar por pendência de segurança.
  ```bash
  docker compose -f docker-compose.prod.yml -f docker-compose.traefik.yml --env-file .env ps app   # a imagem mostra a tag
  ```
  Para atualizar, rode o `update.sh` do kit. Depois de qualquer deploy, confirme que o domínio responde **307** e não 404
  ([`deploy.md`](deploy.md)).
- Tenha à mão a lista de quem trabalha em cada unidade de negócio, o papel de cada um (gerente, atendente, leitor) e em que
  departamento.

## 1. Estrutura de cada unidade de negócio

Entre na unidade de negócio (Gestão › Unidades de negócio › **Entrar**, ou pelo seletor no topo) e faça, nesta ordem:

1. **Unidades** (Configurações › Distribuição de atendimento › Unidades): crie pelo menos uma. Para o piloto basta uma por
   unidade de negócio (por exemplo, "Cone Sul" dentro da Cone Sul).
2. **Departamentos** na mesma tela: Cone Sul com Paralegal, Financeiro e Comercial; Montañés com Jurídico e Financeiro. Em
   "Departamentos na unidade", ligue **todo** departamento a uma unidade. Departamento sem unidade impede de ligar.
3. **Funis** (Configurações › Etapas do funil): cada funil ligado ao seu departamento.
4. **Números de WhatsApp** (Conexões): em cada número, o **departamento** e o **funil de entrada**. Número sem um dos dois
   impede de ligar: com o acesso ligado, a conversa sem departamento com unidade fica só com o administrador.

## 2. Pessoas

1. **Convide** cada pessoa na unidade de negócio em que ela trabalha (Equipe › Convidar membros), com o papel certo. Quem
   trabalha nas duas recebe convite nas duas; é isso que faz aparecer o seletor no topo. Quem está numa só entra direto nela.
2. **Departamentos de cada pessoa** (Equipe): atendente e leitor só veem as conversas dos departamentos de que são membros.
3. **Funis liberados** (Equipe, ou o atalho do passo 3): atendente e leitor só veem os negócios dos funis liberados a eles.
4. **Unidades do gerente** (Equipe): o gerente vê só as unidades marcadas para ele.

## 3. Ligar

Em Configurações › Distribuição de atendimento:

1. Ligue o **Isolamento por departamento**. O acesso por unidade não liga sem ele.
2. Na seção **Acesso por unidade**, leia "O que mudaria se você ligasse agora". Se aparecer "Antes de ligar, complete a
   estrutura", a própria seção lista os números e departamentos que faltam: volte ao passo 1.
3. Se a prévia disser que atendentes ficariam sem funil, use **Liberar todos os funis atuais aos atendentes atuais** (dá acesso,
   nunca tira) ou ajuste na Equipe.
4. **Ligar acesso por unidade** e confirme.
5. Repita os passos 1 a 3 na outra unidade de negócio.

## 4. Conferir pela tela, com as contas de verdade

Faça logado como cada perfil. Uma janela anônima por pessoa evita misturar sessões.

| Quem | O que deve acontecer |
|---|---|
| Você (administrador da plataforma) | Cai em Gestão › Unidades de negócio. "Entrar" leva à Central de Gestão daquela unidade. |
| Gerente das duas unidades de negócio | Cai direto numa delas e troca pelo seletor no topo, sem sair da sessão. Só vê as unidades marcadas para ele. |
| Atendente de uma unidade de negócio só | Cai direto nela, sem seletor. Vê só as conversas dos seus departamentos e os negócios dos funis liberados. |
| Atendente da Cone Sul | Não vê nenhuma conversa, contato, negócio ou agenda da Montañés (e vice-versa). |
| Gerente, na Central de Gestão | Os números e funis refletem só o que ele alcança. |

Confira também uma conversa chegando por cada número: ela aparece para a equipe do departamento daquele número, e não para a
outra unidade de negócio.

## 5. Conferir no banco (sem confiar nesta página)

```bash
# o interruptor de cada unidade de negócio
psql "$SUPABASE_DB_URL" -c "select display_name, settings #> '{unit_access,enabled}' as acesso_por_unidade,
  settings #> '{department_isolation,enabled}' as isolamento from organizations;"
# estrutura que travaria a ativação (as duas devem voltar vazias)
psql "$SUPABASE_DB_URL" -c "select o.display_name, s.display_name, s.phone_number from channel_sessions s
  join organizations o on o.id = s.organization_id where s.department_id is null or s.entry_pipeline_id is null;"
psql "$SUPABASE_DB_URL" -c "select o.display_name, d.name from departments d
  join organizations o on o.id = d.organization_id where d.unit_id is null;"
# a ativação ficou no audit log
psql "$SUPABASE_DB_URL" -c "select created_at, organization_id, metadata from api_audit_log
  where action = 'unit_access.changed' order by created_at desc limit 5;"
```

E as pendências de segurança, no código da versão instalada (nenhum `id:` = nenhuma pendência):

```bash
grep -n "id:" lib/visibilidade/pendencias-ativacao.ts
```

## 6. Se algo der errado

- **Desligar é sempre permitido** e imediato: o mesmo botão na seção Acesso por unidade. O sistema volta ao comportamento
  anterior; os cadastros (unidades, departamentos, funis liberados) ficam guardados para a próxima vez.
- **Alguém parou de ver o que devia:** confira, nesta ordem, o departamento da pessoa, os funis liberados a ela e, se for
  gerente, as unidades marcadas. Conversa antiga sem departamento com unidade fica só com o administrador: é a regra, não defeito.
- **Número novo conectado depois de ligar:** dê a ele departamento e funil de entrada logo. Até isso, as conversas dele ficam só
  com o administrador.

## O que ainda não está no piloto

- Ter acesso ao **funil de entrada** do número não basta para ver a conversa: o atendente também precisa ser **membro do
  departamento** (decisão de 2026-12-14, item 4, ainda não implementada). É mais restrito que o decidido, não vaza nada.
- Token de API e MCP: só o administrador cria, e o token lê a unidade de negócio inteira (decisão do P1c).
