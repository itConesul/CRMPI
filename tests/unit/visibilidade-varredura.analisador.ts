/**
 * ANALISADOR da varredura "quem lê conversa, ou tabela do F6, sem passar pela função de visibilidade"
 * (T3.4 da #67, `docs/specs/sdd/67-t3-4-filtro-de-setor-no-servidor/02-design.md` §2.7).
 *
 * Mora fora de `lib/` de propósito: importa `typescript`, que é dependência de desenvolvimento, e nada de
 * produção pode alcançá-lo. O teste que o usa é `tests/unit/visibilidade-varredura.test.ts`.
 *
 * Segue o precedente de `tests/unit/cron-audita-so-quando-ha-efeito.test.ts`: a análise é sobre o AST e NÃO
 * sobre texto, porque a prosa deste repositório cita `.from("conversations")` em comentário o tempo todo, e um
 * regex acusaria o texto que descreve a regra. A função de análise é exportada e testada com fonte sintética.
 *
 * **Só LEITURA.** A varredura vigia quem LÊ. Cadeia `.from("t")` que termina em `.insert`, `.update`, `.delete`
 * ou `.upsert` SEM `.select(` depois é escrita e não é acusada (escrita com a mesma regra é a T4b, no banco).
 *
 * As quatro formas de leitura que acusa (cada uma com um caso sintético em `visibilidade-varredura.test.ts`):
 *   1. `admin`                 — `.from("<tabela protegida>")` com literal, cujo client é admin;
 *   2. `indeterminado-tabela`  — `.from(<não literal>)` com client admin: a tabela não é conhecida na leitura;
 *   3. `pg`                    — SQL em `.query(...)` cujo texto cita tabela protegida;
 *   4. `embutida`              — `.select("… tabela(…) …")` que traz tabela protegida como recurso embutido.
 * Mais uma categoria própria, que NÃO é tratada como segura:
 *   5. `indeterminado`         — `.from("<tabela protegida>")` num client que chegou por PARÂMETRO: o AST local
 *      não resolve se é admin ou sessão. Só sai da lista quando o chamador é classificado.
 *
 * NÃO COBERTO (declarado, não escondido): SQL montado por concatenação de pedaços ou guardado em outro arquivo;
 * `.from(<variável>)` cujo client também é parâmetro; client admin guardado em propriedade de objeto fora do padrão de
 * nome (`admin`, `supabase`, `client`, `db`…); cadeia montada em PASSOS (`let q = db.from(…); q = q.or(f)`), que é
 * acusada mesmo filtrada; a CONFERÊNCIA por `podeVer*` só é vista quando o resultado está numa declaração
 * (`const { data: row } = await …`) e o predicado menciona o que ela ligou; e `.rpc()`, que lê por função. Cada um é um
 * buraco conhecido da varredura, não uma garantia.
 *
 * A legitimidade é POR CONSULTA (§2.7), não por função: uma consulta filtrada não silencia as outras da mesma função.
 * Só a declaração de ator `sistema` com motivo vale para o ESCOPO da função, porque é o ator que se declara, não a consulta.
 * `createClient` importado DIRETO de `@supabase/supabase-js` é tratado como client admin (aceita a service role).
 * SQL é visto em QUALQUER `.query(…)` cujo texto cite tabela protegida, importe o arquivo `pg` ou não.
 */
import ts from "typescript";

/** O conjunto protegido: as 20 tabelas do F6 + `conversations`, `messages`, `ai_reply_drafts`,
 *  `conversation_assignment_events` e `crm_lead_activities` (`02-design.md` §1). `ai_chunks` fica de fora (P-B). */
export const TABELAS_PROTEGIDAS: readonly string[] = [
  "conversations",
  "messages",
  "ai_reply_drafts",
  "conversation_assignment_events",
  "conversation_notes",
  "agent_inbox_items",
  "agent_case_events",
  "agent_cases",
  "lead_notes",
  "contact_field_proposals",
  "lead_checkpoints",
  "followup_enrollments",
  "demandas",
  "demanda_conversas",
  "calendar_appointments",
  "ai_agent_runs",
  "ai_invocations",
  "ai_router_decisions",
  "outbound_copies",
  "lead_state",
  "lead_state_transitions",
  "event_log",
  "job_queue",
  "crm_lead_reactivations",
  "crm_lead_activities",
  // P1d-3 (decisão do dono, 2026-12-17): card, funil, etapa e vínculo entram na varredura, com os 55 pontos classificados.
  "crm_leads",
  "crm_pipelines",
  "crm_stages",
  "crm_lead_links",
];

export type FormaDeLeitura = "admin" | "indeterminado-tabela" | "pg" | "embutida" | "indeterminado";

export interface Achado {
  arquivo: string;
  /** 1-based. */
  linha: number;
  forma: FormaDeLeitura;
  /** A tabela protegida, ou `null` quando ela não é conhecida (`indeterminado-tabela`). */
  tabela: string | null;
}

/** O que, dentro da mesma função, torna a leitura legítima (condição 1 e 2 de §2.7). */
const CLIENTES_ADMIN = new Set(["createAdminClient"]);
const CLIENTES_SESSAO = new Set(["createClient", "createServerClient", "createBrowserClient"]);
const ESCRITAS = new Set(["insert", "update", "delete", "upsert"]);
const AUTENTICA_PESSOA = new Set(["requireRole", "loadAuthUser"]);

type Cliente = "admin" | "sessao" | "parametro";

function desembrulha(e: ts.Expression): ts.Expression {
  let atual = e;
  for (;;) {
    if (ts.isAwaitExpression(atual) || ts.isParenthesizedExpression(atual) || ts.isNonNullExpression(atual)) {
      atual = atual.expression;
    } else if (ts.isAsExpression(atual) || ts.isTypeAssertionExpression(atual) || ts.isSatisfiesExpression(atual)) {
      atual = atual.expression;
    } else return atual;
  }
}

/** Nome que, por convenção do repositório, indica o client de service role (`admin`, `ctx.admin`, `adminClient`). */
const NOME_DE_ADMIN = /admin/i;
/** Nome que indica um client Supabase de qualquer credencial, vindo de parâmetro ou de contexto (`ctx.supabase`). */
const NOME_DE_CLIENT = /(supabase|client|db|cliente|leitor)$/i;

/** Nomes locais de `createClient` importado DIRETO de `@supabase/supabase-js`: aceita qualquer chave, inclusive a service role. */
function importadosDoSupabaseJs(arq: ts.SourceFile): Set<string> {
  const locais = new Set<string>();
  for (const st of arq.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || st.moduleSpecifier.text !== "@supabase/supabase-js") continue;
    const nb = st.importClause?.namedBindings;
    if (!nb || !ts.isNamedImports(nb)) continue;
    for (const el of nb.elements) {
      if ((el.propertyName ?? el.name).text === "createClient") locais.add(el.name.text);
    }
  }
  return locais;
}

function nomeDaChamada(e: ts.Expression): string | null {
  const x = desembrulha(e);
  if (ts.isCallExpression(x) && ts.isIdentifier(x.expression)) return x.expression.text;
  return null;
}

function ehFuncao(n: ts.Node): n is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(n) ||
    ts.isFunctionExpression(n) ||
    ts.isArrowFunction(n) ||
    ts.isMethodDeclaration(n) ||
    ts.isGetAccessorDeclaration(n) ||
    ts.isSetAccessorDeclaration(n) ||
    ts.isConstructorDeclaration(n)
  );
}

function funcaoQueContem(n: ts.Node): ts.Node {
  let p: ts.Node | undefined = n.parent;
  while (p && !ts.isSourceFile(p)) {
    if (ehFuncao(p)) return p;
    p = p.parent;
  }
  return p ?? n;
}

function algumDescendente(raiz: ts.Node, teste: (n: ts.Node) => boolean): boolean {
  let achou = false;
  const ir = (n: ts.Node): void => {
    if (achou) return;
    if (teste(n)) {
      achou = true;
      return;
    }
    ts.forEachChild(n, ir);
  };
  ir(raiz);
  return achou;
}

/** `{ tipo: "sistema", motivo: "<texto não vazio>" }` em algum ponto do escopo. */
function declaraSistemaComMotivo(escopo: ts.Node): boolean {
  return algumDescendente(escopo, (n) => {
    if (!ts.isObjectLiteralExpression(n)) return false;
    let tipoSistema = false;
    let motivo = false;
    for (const p of n.properties) {
      if (!ts.isPropertyAssignment(p) || !ts.isIdentifier(p.name)) continue;
      const v = p.initializer;
      if (p.name.text === "tipo" && ts.isStringLiteralLike(v) && v.text === "sistema") tipoSistema = true;
      if (p.name.text === "motivo" && ts.isStringLiteralLike(v) && v.text.trim() !== "") motivo = true;
    }
    return tipoSistema && motivo;
  });
}

const FILTROS = new Set(["filtroPostgrest", "fragmentoSql"]);
const PREDICADOS = new Set(["podeVerConversa", "podeVerLead"]);

function chamaUmDe(n: ts.Node, nomes: ReadonlySet<string>): boolean {
  if (!ts.isCallExpression(n)) return false;
  const c = n.expression;
  if (ts.isIdentifier(c)) return nomes.has(c.text);
  return ts.isPropertyAccessExpression(c) && nomes.has(c.name.text);
}

const contemChamada = (raiz: ts.Node, nomes: ReadonlySet<string>): boolean => algumDescendente(raiz, (n) => chamaUmDe(n, nomes));
const mencionaNome = (raiz: ts.Node, nomes: ReadonlySet<string>): boolean =>
  algumDescendente(raiz, (n) => ts.isIdentifier(n) && nomes.has(n.text));

function nomesDoBinding(nome: ts.BindingName): string[] {
  if (ts.isIdentifier(nome)) return [nome.text];
  return nome.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : nomesDoBinding(e.name)));
}

/**
 * Os identificadores da função que CARREGAM um filtro da visibilidade: declarados com um `filtroPostgrest`/`fragmentoSql`
 * no inicializador, ou com um identificador já filtrado (ponto fixo: `const w = fragmentoSql(…); const texto = "… " + w.sql`).
 */
function nomesFiltrados(escopo: ts.Node): Set<string> {
  const decls: ts.VariableDeclaration[] = [];
  const colhe = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && n.initializer) decls.push(n);
    ts.forEachChild(n, colhe);
  };
  colhe(escopo);
  const filtrados = new Set<string>();
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (const d of decls) {
      const ligados = nomesDoBinding(d.name);
      if (ligados.every((l) => filtrados.has(l))) continue;
      if (contemChamada(d.initializer as ts.Expression, FILTROS) || mencionaNome(d.initializer as ts.Expression, filtrados)) {
        for (const l of ligados) filtrados.add(l);
        mudou = true;
      }
    }
  }
  return filtrados;
}

/**
 * A CONSULTA passa pelo filtro: uma chamada a `filtroPostgrest`/`fragmentoSql` dentro dos argumentos da cadeia (ou da SQL e
 * dos parâmetros), ou um identificador que carrega um. É por consulta, não por função (§2.7 da spec): uma consulta
 * filtrada NÃO silencia as outras da mesma função. Cadeia montada em passos (`let q = …; q = q.or(f)`) NÃO é seguida, e
 * é acusada: ver "NÃO COBERTO".
 */
function consultaFiltrada(argumentos: readonly ts.Node[], escopo: ts.Node): boolean {
  const filtrados = nomesFiltrados(escopo);
  return argumentos.some((a) => contemChamada(a, FILTROS) || mencionaNome(a, filtrados));
}

/**
 * O resultado da leitura é conferido por `podeVerConversa`/`podeVerLead` (leitura de item único e depois o predicado):
 * a consulta está numa declaração (`const { data: row } = await …`) e uma chamada ao predicado menciona o que ela ligou.
 */
function resultadoConferido(consulta: ts.Node, escopo: ts.Node): boolean {
  let p: ts.Node | undefined = consulta.parent;
  while (p && !ts.isVariableDeclaration(p) && !ts.isStatement(p)) p = p.parent;
  if (!p || !ts.isVariableDeclaration(p)) return false;
  const ligados = new Set(nomesDoBinding(p.name));
  return algumDescendente(escopo, (n) => chamaUmDe(n, PREDICADOS) && mencionaNome(n, ligados));
}

function chamaAutenticacaoDePessoa(arq: ts.SourceFile): boolean {
  return algumDescendente(arq, (n) => {
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression)) return false;
    return AUTENTICA_PESSOA.has(n.expression.text);
  });
}

/** Cadeia `a.from(x).select(...).eq(...)`: devolve, na ordem, o nome e os argumentos de cada método. */
function cadeiaDepois(chamada: ts.CallExpression): Array<{ nome: string; args: readonly ts.Expression[] }> {
  const metodos: Array<{ nome: string; args: readonly ts.Expression[] }> = [];
  let atual: ts.Node = chamada;
  for (;;) {
    const pai: ts.Node | undefined = atual.parent;
    if (pai && ts.isPropertyAccessExpression(pai) && pai.expression === atual) {
      const neto: ts.Node | undefined = pai.parent;
      if (neto && ts.isCallExpression(neto) && neto.expression === pai) {
        metodos.push({ nome: pai.name.text, args: neto.arguments });
        atual = neto;
        continue;
      }
      // `.from(x).select` sem chamada, ou propriedade: encerra.
    }
    if (pai && (ts.isAwaitExpression(pai) || ts.isParenthesizedExpression(pai))) {
      atual = pai;
      continue;
    }
    break;
  }
  return metodos;
}

/** Leitura = a cadeia devolve linhas: não tem escrita, ou tem `.select(` DEPOIS da última escrita. */
function eLeitura(metodos: ReadonlyArray<{ nome: string }>): boolean {
  let ultimaEscrita = -1;
  metodos.forEach((m, i) => {
    if (ESCRITAS.has(m.nome)) ultimaEscrita = i;
  });
  if (ultimaEscrita === -1) return true;
  return metodos.some((m, i) => i > ultimaEscrita && m.nome === "select");
}

function textoDoLiteral(e: ts.Expression): string | null {
  const x = desembrulha(e);
  if (ts.isStringLiteralLike(x)) return x.text;
  return null;
}

const ALTERNATIVA = TABELAS_PROTEGIDAS.join("|");
// Recurso embutido: `tabela(`, `tabela!inner(`, `alias:tabela(`. O `\b` impede `xconversations(`.
const EMBUTIDA = new RegExp(`(?:^|[\\s,(:])(${ALTERNATIVA})(?:![a-z_]+)?\\(`, "g");
const SQL_LE = new RegExp(`\\b(from|join)\\s+(?:public\\.)?(${ALTERNATIVA})\\b`, "gi");
const SQL_ESCREVE = new RegExp(`\\b(?:insert\\s+into|update|delete\\s+from)\\s+(?:public\\.)?(${ALTERNATIVA})\\b`, "i");

/** Texto de um argumento de SQL: literal, template, ou identificador que aponta para um destes no mesmo arquivo. */
function textoDeSql(arg: ts.Expression, arq: ts.SourceFile): string | null {
  const x = desembrulha(arg);
  if (ts.isStringLiteralLike(x) || ts.isTemplateExpression(x)) return x.getText(arq);
  if (ts.isIdentifier(x)) {
    let achado: string | null = null;
    const ir = (n: ts.Node): void => {
      if (achado !== null) return;
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === x.text && n.initializer) {
        const i = desembrulha(n.initializer);
        if (ts.isStringLiteralLike(i) || ts.isTemplateExpression(i)) achado = i.getText(arq);
      }
      ts.forEachChild(n, ir);
    };
    ir(arq);
    return achado;
  }
  return null;
}

/** Quem é cada identificador do arquivo: client admin, de sessão ou parâmetro de função. Sem escopo fino. */
function classificaClientes(arq: ts.SourceFile): Map<string, Cliente> {
  const mapa = new Map<string, Cliente>();
  const direto = importadosDoSupabaseJs(arq);
  const marca = (nome: string, c: Cliente): void => {
    // O mais perigoso vence: o mesmo nome admin num lugar e sessão em outro é tratado como admin.
    const atual = mapa.get(nome);
    if (atual === "admin") return;
    if (c === "admin" || atual === undefined || (atual === "parametro" && c === "sessao")) mapa.set(nome, c);
  };
  const ir = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const f = nomeDaChamada(n.initializer);
      if (f && (CLIENTES_ADMIN.has(f) || direto.has(f))) marca(n.name.text, "admin");
      else if (f && CLIENTES_SESSAO.has(f)) marca(n.name.text, "sessao");
      else {
        // `const cliente = pode ? admin : supabase`: se QUALQUER ramo é admin, o nome é admin (o mais perigoso vence).
        const i = desembrulha(n.initializer);
        if (ts.isConditionalExpression(i)) {
          for (const ramo of [i.whenTrue, i.whenFalse]) {
            const r = desembrulha(ramo);
            if (ts.isIdentifier(r) && mapa.get(r.text) === "admin") marca(n.name.text, "admin");
            else if (nomeDaChamada(r) && CLIENTES_ADMIN.has(nomeDaChamada(r) as string)) marca(n.name.text, "admin");
          }
        }
      }
    }
    if (ts.isParameter(n) && ts.isIdentifier(n.name)) {
      marca(n.name.text, "parametro");
    }
    // Client DESESTRUTURADO: `({ db }: Deps)` e `const { supabase } = ctx`. Só o NOME diz o que é (heurística declarada).
    if ((ts.isParameter(n) || ts.isVariableDeclaration(n)) && ts.isObjectBindingPattern(n.name)) {
      for (const el of n.name.elements) {
        if (!ts.isIdentifier(el.name)) continue;
        const propriedade = el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : el.name.text;
        if (NOME_DE_ADMIN.test(propriedade) || NOME_DE_ADMIN.test(el.name.text)) marca(el.name.text, "admin");
        else if (NOME_DE_CLIENT.test(propriedade) || NOME_DE_CLIENT.test(el.name.text)) marca(el.name.text, "parametro");
      }
    }
    ts.forEachChild(n, ir);
  };
  ir(arq);
  return mapa;
}

function clienteDe(recv: ts.Expression, clientes: Map<string, Cliente>, direto: ReadonlySet<string>): Cliente | null {
  const x = desembrulha(recv);
  if (ts.isIdentifier(x)) {
    const c = clientes.get(x.text);
    if (c) return c;
    // Identificador que nunca foi atribuído nem é parâmetro (importado, global): só o NOME diz algo.
    return NOME_DE_ADMIN.test(x.text) ? "admin" : null;
  }
  // `ctx.admin`, `deps.supabase`: client que chega pelo CONTEXTO. Pelo nome: admin é admin; o resto é parâmetro.
  if (ts.isPropertyAccessExpression(x)) {
    if (NOME_DE_ADMIN.test(x.name.text)) return "admin";
    if (NOME_DE_CLIENT.test(x.name.text)) return "parametro";
    return null;
  }
  const f = nomeDaChamada(x);
  if (f && (CLIENTES_ADMIN.has(f) || direto.has(f))) return "admin";
  if (f && CLIENTES_SESSAO.has(f)) return "sessao";
  return null;
}

export interface OpcoesDeAnalise {
  /** Arquivo que declara ator `sistema`: só vale se NÃO autentica pessoa (R-7). Default: `true`. */
  permiteSistema?: boolean;
}

/**
 * Achados de UM arquivo: leituras de tabela protegida que NÃO passam por um renderizador do módulo e NÃO
 * estão num escopo com ator `sistema` e motivo. A lista de exceções por arquivo é aplicada fora daqui.
 */
export function analisar(fonte: string, nomeDoArquivo: string, opcoes: OpcoesDeAnalise = {}): Achado[] {
  const arq = ts.createSourceFile(nomeDoArquivo, fonte, ts.ScriptTarget.Latest, true);
  const clientes = classificaClientes(arq);
  const direto = importadosDoSupabaseJs(arq);
  const sistemaVale = (opcoes.permiteSistema ?? true) && !chamaAutenticacaoDePessoa(arq);
  const achados: Achado[] = [];

  const linhaDe = (n: ts.Node): number => arq.getLineAndCharacterOfPosition(n.getStart(arq)).line + 1;
  const legitima = (n: ts.Node, argumentos: readonly ts.Node[]): boolean => {
    const escopo = funcaoQueContem(n);
    return (
      consultaFiltrada(argumentos, escopo) ||
      resultadoConferido(n, escopo) ||
      (sistemaVale && declaraSistemaComMotivo(escopo))
    );
  };

  const ir = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const nome = n.expression.name.text;
      const recv = n.expression.expression;

      // ── supabase-js: `.from(...)`
      if (nome === "from" && n.arguments.length >= 1) {
        const ehStorage = ts.isPropertyAccessExpression(recv) && recv.name.text === "storage";
        const cliente = ehStorage ? null : clienteDe(recv, clientes, direto);
        if (cliente === "admin" || cliente === "parametro") {
          const arg = n.arguments[0] as ts.Expression;
          const literal = textoDoLiteral(arg);
          const metodos = cadeiaDepois(n);
          const leitura = eLeitura(metodos);
          const naCadeia = metodos.flatMap((m) => [...m.args]);
          const legitimaAqui = (): boolean => legitima(n, naCadeia);

          if (literal !== null && TABELAS_PROTEGIDAS.includes(literal)) {
            if (leitura && !legitimaAqui()) {
              achados.push({
                arquivo: nomeDoArquivo,
                linha: linhaDe(n),
                forma: cliente === "admin" ? "admin" : "indeterminado",
                tabela: literal,
              });
            }
          } else if (literal === null) {
            if (leitura && !legitimaAqui()) {
              achados.push({ arquivo: nomeDoArquivo, linha: linhaDe(n), forma: "indeterminado-tabela", tabela: null });
            }
          }

          // Leitura embutida: a partir de QUALQUER tabela, com client admin ou por parâmetro.
          if (leitura && !legitimaAqui()) {
            for (const m of metodos) {
              if (m.nome !== "select") continue;
              const txt = m.args[0] ? textoDoLiteral(m.args[0]) : null;
              if (txt === null) continue;
              for (const hit of txt.matchAll(EMBUTIDA)) {
                achados.push({ arquivo: nomeDoArquivo, linha: linhaDe(n), forma: "embutida", tabela: hit[1] ?? null });
              }
            }
          }
        }
      }

      // ── SQL: `.query(sql, ...)`. SEM a condição de o arquivo importar `pg` (review do #160): o pool chega também por
      // `getRequestPool()` e por parâmetro, e a barreira de verdade é o TEXTO citar tabela protegida em `from`/`join`.
      if (nome === "query" && n.arguments.length >= 1) {
        const txt = textoDeSql(n.arguments[0] as ts.Expression, arq);
        if (txt !== null) {
          const tabelasLidas = new Set<string>();
          for (const m of txt.matchAll(SQL_LE)) {
            const antes = txt.slice(Math.max(0, (m.index ?? 0) - 8), m.index ?? 0).toLowerCase();
            if (/delete\s+$/.test(antes)) continue; // `delete from t` é escrita
            if (m[2]) tabelasLidas.add(m[2].toLowerCase());
          }
          // `insert/update/delete ... returning` devolve linhas, e é leitura.
          if (/\breturning\b/i.test(txt)) {
            const w = SQL_ESCREVE.exec(txt);
            if (w?.[1]) tabelasLidas.add(w[1].toLowerCase());
          }
          if (tabelasLidas.size > 0 && !legitima(n, n.arguments)) {
            for (const t of tabelasLidas) achados.push({ arquivo: nomeDoArquivo, linha: linhaDe(n), forma: "pg", tabela: t });
          }
        }
      }
    }
    ts.forEachChild(n, ir);
  };
  ir(arq);
  return achados;
}

/** O arquivo chama `requireRole`/`loadAuthUser`? (R-7: arquivo `sistema` não pode autenticar pessoa.) Só AST: comentário não conta. */
export function autenticaPessoa(fonte: string, nomeDoArquivo: string): boolean {
  return chamaAutenticacaoDePessoa(ts.createSourceFile(nomeDoArquivo, fonte, ts.ScriptTarget.Latest, true));
}

/** O que `conferirClassificada` lê de uma entrada `classificada` (estrutural: o analisador não importa a lista). */
export interface ClassificadaParaConferir {
  arquivo: string;
  motivo: string;
  propriedade: string;
  papelMinimo?: string;
  teste: string;
  leituras: ReadonlyArray<{ forma: string; tabela: string | null }>;
}

const chaveDeLeitura = (l: { forma: string; tabela: string | null }): string => `${l.forma} ${l.tabela ?? "(tabela em variável)"}`;

/**
 * Confere uma entrada `classificada` contra os achados REAIS do arquivo. Devolve os problemas (vazio = confere).
 * O que ela impede: (1) classificar sem motivo, sem propriedade válida ou sem papel mínimo `manager`/`admin` quando a
 * propriedade é `papel-minimo`; (2) o conjunto de leituras divergir do declarado, nos dois sentidos (leitura NOVA que ninguém
 * classificou; leitura declarada que já não existe), contando as repetições; (3) a prova da propriedade não existir
 * (`testeExiste`, passado por quem chama: o analisador não toca o disco). Comparar por forma e tabela, não por linha.
 */
export function conferirClassificada(
  e: ClassificadaParaConferir,
  achadosDoArquivo: readonly { forma: string; tabela: string | null }[],
  testeExiste: boolean,
): string[] {
  const problemas: string[] = [];
  if (e.motivo.trim() === "") problemas.push("sem motivo");
  if (!["sessao-primeiro", "papel-minimo", "alcance-do-token"].includes(e.propriedade)) problemas.push(`propriedade inválida: ${e.propriedade}`);
  if (e.propriedade === "papel-minimo" && e.papelMinimo !== "manager" && e.papelMinimo !== "admin") {
    problemas.push("papel-minimo exige papelMinimo manager ou admin: agent e viewer não dispensam a função");
  }
  if (e.propriedade !== "papel-minimo" && e.papelMinimo !== undefined) problemas.push("papelMinimo só vale em papel-minimo");
  if (e.teste.trim() === "" || !testeExiste) problemas.push(`o teste que prova a propriedade não existe: ${e.teste}`);
  if (e.leituras.length === 0) problemas.push("sem leituras declaradas: o que se classifica é a leitura, e a lista fixa é a trava");

  const conta = (l: ReadonlyArray<{ forma: string; tabela: string | null }>): Map<string, number> => {
    const m = new Map<string, number>();
    for (const x of l) m.set(chaveDeLeitura(x), (m.get(chaveDeLeitura(x)) ?? 0) + 1);
    return m;
  };
  const real = conta(achadosDoArquivo);
  const decl = conta(e.leituras);
  for (const [k, n] of real) {
    if ((decl.get(k) ?? 0) < n) problemas.push(`leitura NÃO classificada no arquivo (${n - (decl.get(k) ?? 0)}x): ${k}`);
  }
  for (const [k, n] of decl) {
    if ((real.get(k) ?? 0) < n) problemas.push(`leitura declarada que o analisador já não acusa (${n - (real.get(k) ?? 0)}x): ${k}`);
  }
  return problemas;
}
