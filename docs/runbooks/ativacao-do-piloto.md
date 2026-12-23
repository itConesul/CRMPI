# Ativação do piloto Cone Sul — passo a passo

Para quem administra a VPS do piloto. Leva a instalação até a **regra do piloto valendo** nas duas unidades de negócio e diz o
que conferir depois. A regra completa está na seção 0 de [`docs/piloto/hierarquia-e-acesso.md`](../piloto/hierarquia-e-acesso.md).

## A regra, em uma tela

```
Escritório (você, em Gestão)
 ├─ Cone Sul (marcas e patentes)      → Paralegal, Financeiro, Comercial
 └─ Montañés Albuquerque Advogados     → Jurídico
        Departamento → seus funis → os números de WhatsApp que caem nesses funis
```

- Cada **unidade de negócio** é uma organização no sistema: dados separados, sem nada em comum.
- **Atendente e leitor** veem só as conversas, os funis e os negócios dos departamentos de que são membros.
- **Gerente e administrador** veem a unidade de negócio inteira.
- O interruptor é o **Isolamento por departamento**. O "Acesso por unidade" **não** é usado no piloto: deixe-o desligado.

## 0. Antes de começar

- A instalação precisa estar na **v3.6.0 ou mais nova** (funil por departamento e convite com departamento). Para atualizar,
  rode o `update.sh` do kit. Depois de qualquer deploy, confirme que o domínio responde **307** e não 404
  ([`deploy.md`](deploy.md)).
- Tenha à mão a lista de quem trabalha em cada unidade de negócio, o papel (gerente, atendente, leitor) e o departamento.

## 1. Estrutura de cada unidade de negócio

Entre na unidade de negócio (Gestão › Unidades de negócio › **Entrar**, ou pelo seletor no topo) e faça, nesta ordem:

1. **Departamentos** (Configurações › Distribuição de atendimento › Departamentos): Cone Sul com Paralegal, Financeiro e
   Comercial; Montañés com Jurídico. O campo "Unidade" de cada departamento pode ficar em "Sem unidade".
2. **Funis** (Configurações › Etapas do funil): crie os funis de cada departamento e ligue **cada** funil ao seu departamento.
   Funil sem departamento fica visível a todos da unidade de negócio.
3. **Números de WhatsApp** (Conexões): em cada número, escolha o **funil de entrada**. O departamento do número passa a ser o do
   funil, sozinho. Funil sem departamento não aparece na lista: volte ao passo 2.

## 2. Ligar

Em Configurações › Distribuição de atendimento, ligue o **Isolamento por departamento**. Repita na outra unidade de negócio.
Ligue **antes** de convidar: assim ninguém entra vendo mais do que deveria.

## 3. Pessoas

1. **Convide** cada pessoa na unidade de negócio em que ela trabalha (Equipe › Convidar membros), com o papel e os
   **departamentos** marcados. Ao aceitar, ela já entra neles. Um envio usa o mesmo papel e os mesmos departamentos para todos os
   e-mails da lista: faça um envio por grupo. Quem trabalha nas duas unidades de negócio recebe convite nas duas.
2. **Quem já é membro** não recebe convite de novo. Para pôr ou tirar alguém de um departamento: Configurações › Distribuição de
   atendimento › Departamentos, botão **Pessoas**.

Comece por um atendente de teste e faça a conferência da seção 4 com ele antes de convidar os demais.

## 4. Conferir pela tela, com as contas de verdade

Faça logado como cada perfil. Uma janela anônima por pessoa evita misturar sessões.

| Quem | O que deve acontecer |
|---|---|
| Você (administrador da plataforma) | Cai em Gestão › Unidades de negócio. "Entrar" leva à Central de Gestão daquela unidade. |
| Gerente das duas unidades de negócio | Cai direto numa delas e troca pelo seletor no topo. Vê todos os departamentos e funis de cada uma. |
| Atendente do Paralegal (Cone Sul) | Cai direto na Cone Sul, sem seletor. No funil e nas conversas, só o que é do Paralegal: nada do Financeiro nem do Comercial, nada da Montañés. |
| Atendente do Jurídico (Montañés) | O mesmo, do lado da Montañés. |

Confira também uma conversa chegando por cada número: ela aparece para a equipe do departamento daquele número, e não para os
outros departamentos.

## 5. Conferir no banco (sem confiar nesta página)

```bash
# o interruptor de cada unidade de negócio (isolamento true; acesso por unidade vazio ou false)
psql "$SUPABASE_DB_URL" -c "select display_name, settings #> '{department_isolation,enabled}' as isolamento,
  settings #> '{unit_access,enabled}' as acesso_por_unidade from organizations;"
# funis sem departamento (ficam visíveis a todos)
psql "$SUPABASE_DB_URL" -c "select o.display_name, p.name from crm_pipelines p join organizations o on o.id = p.organization_id
  where p.department_id is null and not p.is_archived;"
# números sem departamento ou sem funil de entrada
psql "$SUPABASE_DB_URL" -c "select o.display_name, s.display_name, s.phone_number from channel_sessions s
  join organizations o on o.id = s.organization_id where s.department_id is null or s.entry_pipeline_id is null;"
# atendentes e leitores sem departamento (não veem conversa nem funil de departamento nenhum)
psql "$SUPABASE_DB_URL" -c "select o.display_name, u.user_id, u.role from user_organizations u
  join organizations o on o.id = u.organization_id where u.role in ('agent', 'viewer') and not exists
  (select 1 from department_members m where m.organization_id = u.organization_id and m.user_id = u.user_id);"
```

## 6. Se algo der errado

- **Desligar o isolamento é imediato** e devolve a todos a unidade de negócio inteira. Os cadastros ficam guardados.
- **Alguém parou de ver o que devia:** confira se a pessoa é membro do departamento e se o funil está ligado ao departamento certo.
- **Número novo conectado:** escolha o funil de entrada dele logo; sem departamento, a conversa dele fica visível a todos.
