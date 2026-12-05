import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * O TESTE DE DUAS EQUIPES (T3.7 da #67; `docs/specs/sdd/67-expediente-e-setor/04-tarefas.md` e `02-design.md` §1, F6).
 *
 * É a prova que o dono pediu ANTES de liberar o isolamento por setor para clientes: "equipes distintas não veem as
 * conversas umas das outras". Dois departamentos, um `agent` em cada (mais um `viewer`), uma conversa em cada
 * departamento e uma sem setor; cada tabela do F6 é lida **pelo papel `authenticated` com o JWT de cada pessoa** (o
 * mesmo caminho do PostgREST), nunca pelo superusuário, que tem `rolbypassrls` e passaria em tudo.
 *
 * ─── COMO ESTE TESTE ESTÁ "VERMELHO" SEM DERRUBAR O CI ────────────────────────────────────────────────────────────
 * O isolamento só existe depois da T4b. Até lá, `fn_can_view_conversation` tem dois argumentos e não conhece setor:
 * o `agent` do departamento B LÊ a conversa do A, e este arquivo tem de provar que sabe medir isso. Mas o job
 * `invariants` é check obrigatório, e um teste vermelho de verdade bloquearia toda a `develop`. A saída é a catraca
 * que o repositório já usa (`followup-reactivity.test.ts`): **`it.fails`**. Ela EXECUTA a asserção "não vê" e exige
 * que ela FALHE hoje. No dia em que a T4b ligar a regra, a asserção passa, a catraca REPROVA por ter passado, e
 * quem ligou a regra é obrigado a vir tirar o `.fails`. É assim que o vermelho acompanha a T4b sem ser esquecido.
 *
 * `it.fails` é satisfeito por QUALQUER falha, inclusive seed quebrada. Por isso:
 *  - o seed roda em `beforeAll` e confere, como superusuário, que cada linha existe (falha ALTA se não existir);
 *  - cada tabela tem um CONTROLE `it` normal: o `agent` do setor A lê a linha da conversa do setor A. Se a fixture
 *    ou o JWT estiverem errados, o controle reprova alto, e a catraca não pode ficar verde "por não conseguir montar".
 *  - o helper de leitura nunca lança por `permission denied`/RLS; devolve `{ negado: true }`. Outro erro relança:
 *    é defeito do teste, não uma resposta.
 *
 * O que está sob prova, tabela a tabela, e o que NÃO está (ver "o que este teste ainda não cobre").
 *
 * Arquivo NOVO de propósito: `tests/invariants/**` é congelado contra modificação.
 */

const ORG = "37e70000-0000-4000-8000-000000000001";
const CANAL = "37e70000-2222-4000-8000-000000000001";
const DEP_A = "37e70000-5555-4000-8000-00000000000a";
const DEP_B = "37e70000-5555-4000-8000-00000000000b";

const PESSOA = {
  agentA: "37e70000-1111-4000-8000-00000000000a",
  agentB: "37e70000-1111-4000-8000-00000000000b",
  viewerA: "37e70000-1111-4000-8000-00000000000c",
  manager: "37e70000-1111-4000-8000-00000000000d",
} as const;
type Quem = keyof typeof PESSOA;

/** As três conversas: uma em cada setor e uma SEM setor (Q10: o `viewer` e o `agent` a veem). */
type Conversa = "A" | "B" | "SEM";
const CONVERSA: Record<Conversa, { id: string; contato: string; setor: string | null }> = {
  A: { id: "37e70000-3333-4000-8000-00000000000a", contato: "37e70000-4444-4000-8000-00000000000a", setor: DEP_A },
  B: { id: "37e70000-3333-4000-8000-00000000000b", contato: "37e70000-4444-4000-8000-00000000000b", setor: DEP_B },
  SEM: { id: "37e70000-3333-4000-8000-00000000000c", contato: "37e70000-4444-4000-8000-00000000000c", setor: null },
};
const CONVERSAS: Conversa[] = ["A", "B", "SEM"];

type Leitura = { linhas: number } | { negado: true };

/** Lê com o JWT da pessoa (papel `authenticated`). `permission denied` e RLS viram resposta; o resto relança. */
function contarComo(quem: Quem, consulta: string): Leitura {
  try {
    const out = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${PESSOA[quem]}"}', false);
      ${consulta}
    `);
    const ultima = out.split("\n").pop() ?? "";
    if (!/^\d+$/.test(ultima)) throw new Error(`saída inesperada do psql: ${out}`);
    return { linhas: Number(ultima) };
  } catch (err) {
    const stderr = String((err as { stderr?: Buffer | string }).stderr ?? "");
    if (stderr.includes("permission denied")) return { negado: true };
    throw err;
  }
}

/** Escreve com o JWT da pessoa. RLS que filtra (0 linhas) e `with check` violado contam como "não escreveu". */
function escreverComo(quem: Quem, dml: string): Leitura {
  try {
    const out = sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${PESSOA[quem]}"}', false);
      with w as (${dml} returning 1) select count(*) from w;
    `);
    return { linhas: Number(out.split("\n").pop()) };
  } catch (err) {
    const stderr = String((err as { stderr?: Buffer | string }).stderr ?? "");
    if (stderr.includes("permission denied")) return { negado: true };
    if (stderr.includes("row-level security")) return { linhas: 0 };
    // a guarda de department_id (fn_guard_department_change, T4b) recusa com exceção própria
    if (stderr.includes("só pode ser alterado")) return { linhas: 0 };
    throw err;
  }
}

const viu = (l: Leitura): boolean => "linhas" in l && l.linhas > 0;

// ─── as tabelas do F6 que se ligam a uma conversa por coluna e que dá para semear sozinhas ───────────────────────
interface Tabela {
  nome: string;
  /** SQL do `insert` (superusuário) de UMA linha ligada à conversa. */
  semear: (c: Conversa, id: string) => string;
  /** Cláusula `where` que acha SÓ essa linha, pelo id explícito (nunca por uma subconsulta que a RLS esconderia). */
  onde: (c: Conversa, id: string) => string;
}

const cv = (c: Conversa) => CONVERSA[c];

const TABELAS: Tabela[] = [
  {
    nome: "conversations",
    semear: () => "select 1", // a própria conversa é semeada à parte
    onde: (c) => `id = '${cv(c).id}'`,
  },
  {
    nome: "messages",
    semear: (c, id) => `insert into public.messages (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body)
      values ('${id}', '${ORG}', '${cv(c).id}', '${CANAL}', '${cv(c).contato}', 'text', 'outbound', 'sent', 'duas-equipes')`,
    onde: (_c, id) => `id = '${id}'`,
  },
  {
    nome: "conversation_notes",
    semear: (c, id) => `insert into public.conversation_notes (id, organization_id, conversation_id, body)
      values ('${id}', '${ORG}', '${cv(c).id}', 'nota interna de teste')`,
    onde: (_c, id) => `id = '${id}'`,
  },
  {
    nome: "conversation_assignment_events",
    semear: (c, id) => `insert into public.conversation_assignment_events (id, organization_id, conversation_id, reason)
      values ('${id}', '${ORG}', '${cv(c).id}', 'routing')`,
    onde: (_c, id) => `id = '${id}'`,
  },
  {
    nome: "agent_cases",
    semear: (c, id) => `insert into public.agent_cases (id, organization_id, conversation_id, title, summary, blocker)
      values ('${id}', '${ORG}', '${cv(c).id}', 'caso de teste', 'resumo', 'bloqueio')`,
    onde: (_c, id) => `id = '${id}'`,
  },
  {
    nome: "contact_field_proposals",
    semear: (c, id) => `insert into public.contact_field_proposals (id, organization_id, contact_id, conversation_id, campo, valor_proposto, expires_at)
      values ('${id}', '${ORG}', '${cv(c).contato}', '${cv(c).id}', 'name', 'valor dito na conversa', now() + interval '1 day')`,
    onde: (_c, id) => `id = '${id}'`,
  },
  {
    nome: "calendar_appointments",
    semear: (c, id) => `insert into public.calendar_appointments (id, organization_id, title, starts_at, ends_at, contact_id, conversation_id)
      values ('${id}', '${ORG}', 'agendamento de teste', now() + interval '1 day', now() + interval '1 day 1 hour', '${cv(c).contato}', '${cv(c).id}')`,
    onde: (_c, id) => `id = '${id}'`,
  },
  {
    nome: "lead_checkpoints",
    semear: (c, id) => `insert into public.lead_checkpoints (id, organization_id, contact_id, conversation_id)
      values ('${id}', '${ORG}', '${cv(c).contato}', '${cv(c).id}')`,
    onde: (_c, id) => `id = '${id}'`,
  },
];

/** `agent_case_events` liga por `case_id`, e a ponte `demanda_conversas` não tem `id`: semeadas à parte. */
const SEMENTE_AGENT_CASE_EVENTS = (c: Conversa, id: string, caso: string) =>
  `insert into public.agent_case_events (id, organization_id, case_id, kind, actor_kind)
   values ('${id}', '${ORG}', '${caso}', 'opened', 'system')`;

const ids = new Map<string, string>(); // `${tabela}|${conversa}` -> id da linha semeada
const idDe = (tabela: string, c: Conversa): string => {
  const v = ids.get(`${tabela}|${c}`);
  if (!v) throw new Error(`linha semeada ausente: ${tabela} ${c}`);
  return v;
};
const demandaDe = new Map<Conversa, string>();

function semear(): void {
  sql(`
    insert into auth.users (id, email) values
      ${Object.entries(PESSOA).map(([q, id]) => `('${id}', 'duas-equipes-${q}@invariant.test')`).join(",\n      ")}
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings)
      values ('${ORG}', 'duas-equipes', 'Duas Equipes Inv', 'Duas Equipes',
              -- visibility_mode 'all': o ÚNICO motivo de um agent não ver uma conversa passa a ser o SETOR.
              -- department_isolation.enabled: o interruptor da T4b (Q-3 da T3.4). Hoje nada o lê.
              '{"visibility_mode":"all","department_isolation":{"enabled":true}}'::jsonb)
      on conflict (id) do update set settings = excluded.settings;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${PESSOA.agentA}', '${ORG}', 'agent', now()),
      ('${PESSOA.agentB}', '${ORG}', 'agent', now()),
      ('${PESSOA.viewerA}', '${ORG}', 'viewer', now()),
      ('${PESSOA.manager}', '${ORG}', 'manager', now())
      on conflict do nothing;
    insert into public.departments (id, organization_id, name) values
      ('${DEP_A}', '${ORG}', 'Equipe A'), ('${DEP_B}', '${ORG}', 'Equipe B') on conflict do nothing;
    insert into public.department_members (organization_id, department_id, user_id) values
      ('${ORG}', '${DEP_A}', '${PESSOA.agentA}'),
      ('${ORG}', '${DEP_A}', '${PESSOA.viewerA}'),
      ('${ORG}', '${DEP_B}', '${PESSOA.agentB}')
      on conflict do nothing;
    do $de$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${CANAL}', '${ORG}', 'duas-equipes', '\\x00'::bytea);
    exception when unique_violation then null; end $de$;
    ${CONVERSAS.map((c) => `
      insert into public.contacts (id, organization_id, display_name) values ('${cv(c).contato}', '${ORG}', 'Contato ${c}') on conflict do nothing;
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id)
        values ('${cv(c).id}', '${ORG}', '${cv(c).contato}', '${CANAL}', 'open', ${cv(c).setor ? `'${cv(c).setor}'` : "null"})
        on conflict do nothing;`).join("\n")}
  `);

  for (const t of TABELAS) {
    for (const c of CONVERSAS) {
      if (t.nome === "conversations") {
        ids.set(`${t.nome}|${c}`, cv(c).id);
        continue;
      }
      const id = randomUUID();
      sql(t.semear(c, id));
      ids.set(`${t.nome}|${c}`, id);
    }
  }
  for (const c of CONVERSAS) {
    const id = randomUUID();
    sql(SEMENTE_AGENT_CASE_EVENTS(c, id, idDe("agent_cases", c)));
    ids.set(`agent_case_events|${c}`, id);
    const demanda = randomUUID();
    sql(`insert into public.demandas (id, organization_id, contact_id) values ('${demanda}', '${ORG}', '${cv(c).contato}');
         insert into public.demanda_conversas (organization_id, demanda_id, conversation_id) values ('${ORG}', '${demanda}', '${cv(c).id}')`);
    demandaDe.set(c, demanda);
  }
}

/** O seed confere, como superusuário, que cada linha existe: sem isto, a catraca ficaria verde por seed quebrado. */
function conferirSeed(): void {
  for (const t of [...TABELAS.map((x) => x.nome), "agent_case_events"]) {
    for (const c of CONVERSAS) {
      const where = t === "agent_case_events" ? `id = '${idDe(t, c)}'` : TABELAS.find((x) => x.nome === t)!.onde(c, idDe(t, c));
      const n = sql(`select count(*) from public.${t} where ${where}`);
      if (n !== "1") throw new Error(`seed quebrado: ${t} (${c}) tem ${n} linhas, esperava 1`);
    }
  }
  for (const c of CONVERSAS) {
    const n = sql(`select count(*) from public.demanda_conversas where conversation_id = '${cv(c).id}'`);
    if (n !== "1") throw new Error(`seed quebrado: demanda_conversas (${c}) tem ${n} linhas`);
  }
}

beforeAll(() => {
  semear();
  conferirSeed();
});

/** Todas as tabelas lidas por conversa, no formato `{ nome, where(c) }`, com a ponte `demanda_conversas` e os eventos. */
const LEITURAS: Array<{ nome: string; onde: (c: Conversa) => string }> = [
  ...TABELAS.map((t) => ({ nome: t.nome, onde: (c: Conversa) => t.onde(c, idDe(t.nome, c)) })),
  { nome: "agent_case_events", onde: (c) => `id = '${idDe("agent_case_events", c)}'` },
  { nome: "demandas", onde: (c) => `id = '${demandaDe.get(c)}'` },
];

const ler = (quem: Quem, nome: string, onde: string): Leitura =>
  contarComo(quem, `select count(*) from public.${nome} where ${onde};`);

describe("controle: o teste CONSEGUE medir (sem isto, uma catraca verde não vale nada)", () => {
  for (const t of LEITURAS) {
    it(`${t.nome}: o agent do setor A lê a linha da conversa do setor A; o do B, a do B; o manager lê as duas`, () => {
      expect(viu(ler("agentA", t.nome, t.onde("A")))).toBe(true);
      expect(viu(ler("agentB", t.nome, t.onde("B")))).toBe(true);
      expect(viu(ler("manager", t.nome, t.onde("A")))).toBe(true);
      expect(viu(ler("manager", t.nome, t.onde("B")))).toBe(true);
    });
  }

  it("a conversa SEM setor é lida pelos dois agents (Q10) e pelo viewer", () => {
    for (const t of LEITURAS) {
      expect(viu(ler("agentA", t.nome, t.onde("SEM"))), `${t.nome} agentA`).toBe(true);
      expect(viu(ler("agentB", t.nome, t.onde("SEM"))), `${t.nome} agentB`).toBe(true);
    }
  });

  it("o seed é o que o teste diz: A e B são setores distintos, e o interruptor de setor está LIGADO na organização", () => {
    expect(sql(`select count(distinct department_id) from public.conversations where organization_id = '${ORG}' and department_id is not null`)).toBe("2");
    expect(sql(`select settings->'department_isolation'->>'enabled' from public.organizations where id = '${ORG}'`)).toBe("true");
    expect(sql(`select count(*) from public.department_members where organization_id = '${ORG}'`)).toBe("3");
  });
});

/**
 * UMA CATRACA POR TABELA **E POR DIREÇÃO.** A primeira versão juntava os três vazamentos (agent B → A, agent A → B,
 * viewer A → B) num só `expect`, e ela continuava "falhando como esperado" enquanto QUALQUER um existisse: se a T4b
 * fechasse o `agent` e esquecesse o `viewer`, o CI ficava verde e ninguém era obrigado a tirar o `.fails`
 * (review do Sciuba no #164). Agora cada direção é um caso próprio, e cada um reprova SOZINHO quando a regra o fechar.
 */
const DIRECOES: Array<{ id: string; quem: Quem; le: Conversa; rotulo: string }> = [
  { id: "agentB-A", quem: "agentB", le: "A", rotulo: "o agent do setor B não lê a linha da conversa do setor A" },
  { id: "agentA-B", quem: "agentA", le: "B", rotulo: "o agent do setor A não lê a linha da conversa do setor B" },
  { id: "viewerA-B", quem: "viewerA", le: "B", rotulo: "o viewer do setor A não lê a linha da conversa do setor B" },
];

/**
 * O que o banco JÁ fecha hoje (tabela|direção). Vira `it` NORMAL: uma regra nova da T4b não pode reabri-lo sem o teste
 * reprovar. `conversation_notes` × viewer: a policy de notas (migration 0244) é de `agent+`, então o `viewer` não lê
 * nota nenhuma, nem a do próprio setor. É um "não vê" por papel, não por setor, e por isso já está verde.
 */
const JA_FECHADO = new Set<string>([
  "conversation_notes|viewerA-B",
  // T4b, PR 1 (migration 0253): a conversa e o que herda dela pela RLS.
  // PR 2 (migration 0254): as tabelas que seguem a conversa.
  ...[
    "conversations", "messages", "conversation_notes", "conversation_assignment_events", "agent_cases", "agent_case_events",
    "contact_field_proposals", "calendar_appointments", "lead_checkpoints", "demandas",
  ].flatMap((t) =>
    ["agentB-A", "agentA-B", "viewerA-B"].map((d) => `${t}|${d}`),
  ),
]);

describe("T4b · a ponte demanda_conversas sai do alcance da sessão", () => {
  it("nem quem vê a conversa lê a ponte: só o servidor", () => {
    expect(ler("manager", "demanda_conversas", `conversation_id = '${cv("A").id}'`)).toEqual({ negado: true });
  });
});

describe("T3.7 · equipes distintas NÃO se veem — uma catraca por tabela e por direção (RF-7, RF-8, CA-1, CA-2)", () => {
  for (const t of LEITURAS) {
    for (const d of DIRECOES) {
      const caso = () => expect(viu(ler(d.quem, t.nome, t.onde(d.le))), `${t.nome}: ${d.rotulo}`).toBe(false);
      if (JA_FECHADO.has(`${t.nome}|${d.id}`)) {
        it(`${t.nome}: ${d.rotulo} (JÁ fechado hoje; guarda normal)`, caso);
      } else {
        // `it.fails`: hoje esta direção VAZA. Quando a T4b a fechar, este caso REPROVA por ter passado, e o commit da
        // T4b tira o `.fails` DELE, e só dele. Ver o cabeçalho do arquivo.
        it.fails(`${t.nome}: ${d.rotulo}`, caso);
      }
    }
  }
});

// ─── escrita (RF-14): cada catraca com o seu controle positivo, cada uma sobre linha NOVA (a anterior não é consumida) ──
function novoContato(): string {
  const id = randomUUID();
  sql(`insert into public.contacts (id, organization_id, display_name) values ('${id}', '${ORG}', 'Escrita ${id.slice(0, 8)}')`);
  return id;
}

/** Conversa NOVA no setor dado (superusuário). Cada caso de escrita usa a sua, para um `delete`/`update` não estragar o seguinte. */
function novaConversa(setor: string | null): { id: string; contato: string } {
  const id = randomUUID();
  const contato = novoContato();
  sql(`insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id)
       values ('${id}', '${ORG}', '${contato}', '${CANAL}', 'open', ${setor ? `'${setor}'` : "null"})`);
  return { id, contato };
}

function novaMensagemEm(c: { id: string; contato: string }): string {
  const id = randomUUID();
  sql(`insert into public.messages (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body)
       values ('${id}', '${ORG}', '${c.id}', '${CANAL}', '${c.contato}', 'text', 'outbound', 'sent', 'rf14')`);
  return id;
}

const inserirMensagem = (c: { id: string; contato: string }) => `insert into public.messages (id, organization_id, conversation_id, channel_session_id, contact_id, type, direction, status, body)
    values ('${randomUUID()}', '${ORG}', '${c.id}', '${CANAL}', '${c.contato}', 'text', 'outbound', 'sent', 'escrita-duas-equipes')`;
const inserirConversa = (setor: string) => {
  const contato = novoContato();
  return `insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, department_id)
    values ('${randomUUID()}', '${ORG}', '${contato}', '${CANAL}', 'open', '${setor}')`;
};
const inserirNota = (conversaId: string) => `insert into public.conversation_notes (id, organization_id, conversation_id, body)
    values ('${randomUUID()}', '${ORG}', '${conversaId}', 'nota de escrita')`;

describe("T3.7 · a ESCRITA também respeita o setor (RF-14, §4.3) — catraca até a T4b, cada uma com o seu controle", () => {
  // 1. INSERT de mensagem
  it("controle: o agent do setor A insere mensagem na conversa do setor A", () => {
    expect(escreverComo("agentA", inserirMensagem(novaConversa(DEP_A)))).toEqual({ linhas: 1 });
  });
  it("messages INSERT: o agent do setor B NÃO insere mensagem na conversa do setor A", () => {
    expect(viu(escreverComo("agentB", inserirMensagem(novaConversa(DEP_A))))).toBe(false);
  });

  // 2. UPDATE de mensagem
  it("controle: o agent do setor A altera mensagem da conversa do setor A", () => {
    const m = novaMensagemEm(novaConversa(DEP_A));
    expect(escreverComo("agentA", `update public.messages set body = 'editada' where id = '${m}'`)).toEqual({ linhas: 1 });
  });
  it("messages UPDATE: o agent do setor B NÃO altera mensagem da conversa do setor A", () => {
    const m = novaMensagemEm(novaConversa(DEP_A));
    expect(viu(escreverComo("agentB", `update public.messages set body = 'invadida' where id = '${m}'`))).toBe(false);
  });

  // 3. DELETE de mensagem
  it("controle: o agent do setor A apaga mensagem da conversa do setor A", () => {
    const m = novaMensagemEm(novaConversa(DEP_A));
    expect(escreverComo("agentA", `delete from public.messages where id = '${m}'`)).toEqual({ linhas: 1 });
  });
  it("messages DELETE: o agent do setor B NÃO apaga mensagem da conversa do setor A", () => {
    const m = novaMensagemEm(novaConversa(DEP_A));
    expect(viu(escreverComo("agentB", `delete from public.messages where id = '${m}'`))).toBe(false);
  });

  // 4. UPDATE de conversa
  it("controle: o agent do setor A altera a conversa do setor A", () => {
    const c = novaConversa(DEP_A);
    expect(escreverComo("agentA", `update public.conversations set status = 'open' where id = '${c.id}'`)).toEqual({ linhas: 1 });
  });
  it("conversations UPDATE: o agent do setor B NÃO altera a conversa do setor A", () => {
    const c = novaConversa(DEP_A);
    expect(viu(escreverComo("agentB", `update public.conversations set status = 'open' where id = '${c.id}'`))).toBe(false);
  });

  // 5. DELETE de conversa: JÁ fechado por PRIVILÉGIO (#99, migration 0240) para todo authenticated. Guarda normal.
  it("conversations DELETE: ninguém apaga conversa pela API, nem o agent do próprio setor (#99, já fechado; guarda normal)", () => {
    const c = novaConversa(DEP_A);
    expect(escreverComo("agentA", `delete from public.conversations where id = '${c.id}'`)).toEqual({ negado: true });
    expect(escreverComo("agentB", `delete from public.conversations where id = '${c.id}'`)).toEqual({ negado: true });
  });

  // 6. INSERT de conversa em setor alheio (§4.3: o WITH CHECK da policy de INSERT)
  it("controle: o agent do setor B cria conversa no setor B", () => {
    expect(escreverComo("agentB", inserirConversa(DEP_B))).toEqual({ linhas: 1 });
  });
  it("conversations INSERT: o agent do setor B NÃO cria conversa no setor A", () => {
    expect(viu(escreverComo("agentB", inserirConversa(DEP_A)))).toBe(false);
  });

  // 7. department_id: o agent não muda NEM zera o setor (a guarda aceita pelo dono em 2026-11-17); manager+ pode.
  it("controle: o manager muda o setor de uma conversa (de A para B)", () => {
    const c = novaConversa(DEP_A);
    expect(escreverComo("manager", `update public.conversations set department_id = '${DEP_B}' where id = '${c.id}'`)).toEqual({ linhas: 1 });
  });
  it("department_id MUDA: o agent NÃO troca o setor da conversa do próprio setor (de A para B)", () => {
    const c = novaConversa(DEP_A);
    expect(viu(escreverComo("agentA", `update public.conversations set department_id = '${DEP_B}' where id = '${c.id}'`))).toBe(false);
  });
  it("controle: o manager zera o setor de uma conversa", () => {
    const c = novaConversa(DEP_A);
    expect(escreverComo("manager", `update public.conversations set department_id = null where id = '${c.id}'`)).toEqual({ linhas: 1 });
  });
  it("department_id ZERA: o agent NÃO zera o setor da conversa do próprio setor (o que a tornaria visível a todos)", () => {
    const c = novaConversa(DEP_A);
    expect(viu(escreverComo("agentA", `update public.conversations set department_id = null where id = '${c.id}'`))).toBe(false);
  });

  // 8. nota interna (o RF-14 nomeia conversations e messages; a nota é o caso da #137, mantido da versão anterior)
  it("controle: o agent do setor A escreve nota interna na conversa do setor A", () => {
    expect(escreverComo("agentA", inserirNota(CONVERSA.A.id))).toEqual({ linhas: 1 });
  });
  it("conversation_notes INSERT: o agent do setor B NÃO escreve nota interna na conversa do setor A", () => {
    expect(viu(escreverComo("agentB", inserirNota(CONVERSA.A.id)))).toBe(false);
  });
});

describe("tabelas internas: o `authenticated` não tem acesso nenhum (T3.0 e T3.1) — isto JÁ vale e fica como guarda", () => {
  for (const nome of ["outbound_copies", "ai_invocations", "ai_router_decisions", "event_log", "lead_state_transitions"]) {
    it(`${nome}: sem SELECT para authenticated e para anon`, () => {
      expect(sql(`select has_table_privilege('authenticated', 'public.${nome}', 'select')`)).toBe("f");
      expect(sql(`select has_table_privilege('anon', 'public.${nome}', 'select')`)).toBe("f");
      expect(contarComo("agentB", `select count(*) from public.${nome};`)).toEqual({ negado: true });
    });
  }
});

describe("o que este teste AINDA NÃO cobre (declarado, não escondido)", () => {
  it.todo("ai_reply_drafts, ai_agent_runs e followup_enrollments: a semente exige agente, versão e fluxo; entram quando houver helper de seed");
  it.todo("agent_inbox_items, lead_notes, demandas, lead_state, job_queue, crm_lead_reactivations e crm_lead_activities: não têm conversation_id (T3.3 e T3.3b); a regra delas, e a de linha sem conversa (só manager+), nasce lá");
  it.todo("a ESCRITA nas demais tabelas do F6 (UPDATE/DELETE de nota, agent_cases, followup_enrollments…): o RF-14 nomeia só conversations e messages; as outras entram com a regra delas na T3.3b e na T4b");
  it.todo("o INSERT de conversa por agent em visibility_mode=own (sem dono nega; com assigned_to_user_id = auth.uid() passa): §4.3 da T4b; este arquivo roda em all");
  it.todo("a leitura PELAS TELAS (e2e): precisa da tela de Departamentos (T5/T6); é a T8, não esta tarefa");
  it.todo("Realtime com transferência entre setores e o canal broadcast: é a T8 (RF-9) e a #103");
  it.todo("o MCP e as rotas com client admin: não passam pela RLS; é a T3.5 e a T3.6, vigiadas pela varredura da T3.4");
});
