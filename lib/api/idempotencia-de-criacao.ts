/**
 * `Idempotency-Key` num POST de criação (CLAUDE.md: TTL 24 h), pela tabela `idempotency_keys`: a mesma que
 * `POST /companies` usa, com a mesma regra.
 *
 *  - sem a chave: cria, como sempre;
 *  - chave nova: cria e guarda a resposta junto do hash do corpo;
 *  - mesma chave e mesmo corpo (até 24 h): devolve a resposta guardada com 200 e `Idempotent-Replay: true`, sem criar nada;
 *  - mesma chave e OUTRO corpo: `409 idempotency_conflict`, sem criar.
 *
 * A chave é por organização e por endpoint (`unique (organization_id, key, endpoint)`), e a organização vem da SESSÃO.
 *
 * ⚠️ Limite conhecido, o mesmo de `POST /companies`: a chave só é gravada DEPOIS de criar. Duas requisições com a mesma chave
 * que cheguem no mesmo instante, antes de a primeira gravar, criam as duas (a segunda perde só a gravação da chave). O retry
 * de um cliente que perdeu a resposta, que é o caso que a chave existe para cobrir, vem depois e é coberto.
 */
import { createHash } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";
import type { createClient } from "@/lib/supabase/server";

type Sessao = Awaited<ReturnType<typeof createClient>>;

interface Guardada {
  request_hash: string;
  response_body: unknown;
}

/** Cria (ou reproduz) e devolve a `Response` pronta: 201 ao criar, 200 + `Idempotent-Replay` ao reproduzir. */
export async function criarComIdempotencia(args: {
  supabase: Sessao;
  organizationId: string;
  endpoint: string;
  /** O header cru; `null`/vazio = sem idempotência. */
  chave: string | null | undefined;
  /** O corpo JÁ validado: é o que se compara entre a primeira chamada e o retry. */
  corpo: unknown;
  requestId: string;
  idioma?: Idioma;
  criar: () => Promise<unknown>;
}): Promise<Response> {
  const { supabase, organizationId, endpoint, requestId } = args;
  const chave = args.chave?.trim().slice(0, 200) || null;

  if (!chave) return ok(await args.criar(), { status: 201, requestId });

  // A coluna é `bytea`: o PostgREST a lê e a grava como `\x` + hexadecimal. É este mesmo valor que se compara no retry.
  const hash = `\\x${createHash("sha256").update(JSON.stringify(args.corpo)).digest("hex")}`;

  /** A chave guardada que ainda vale: as que passaram de 24 h (`expires_at`) NÃO reproduzem. */
  const ler = async (): Promise<Guardada | null> => {
    const { data } = await supabase
      .from("idempotency_keys")
      .select("request_hash, response_body")
      .eq("organization_id", organizationId)
      .eq("key", chave)
      .eq("endpoint", endpoint)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    return data as Guardada | null;
  };

  const decidir = (guardada: Guardada): Response => {
    if (guardada.request_hash !== hash) {
      return fail(
        "idempotency_conflict",
        traduzir("Esta Idempotency-Key já foi usada com outro corpo.", args.idioma ?? "pt-BR"),
        409,
        { requestId },
      );
    }
    const res = ok(guardada.response_body, { requestId, status: 200 });
    res.headers.set("Idempotent-Replay", "true");
    return res;
  };

  const anterior = await ler();
  if (anterior) return decidir(anterior);

  const criado = await args.criar();

  const { error } = await supabase.from("idempotency_keys").insert({
    organization_id: organizationId,
    key: chave,
    endpoint,
    request_hash: hash,
    response_body: criado,
    status_code: 201,
  });
  if (error?.code === "23505") {
    const guardada = await ler();
    if (guardada && guardada.request_hash === hash) return decidir(guardada);
    logger.warn("criacao_chave_de_idempotencia_ja_usada", { organizationId, requestId, endpoint });
  } else if (error) {
    // O recurso JÁ foi criado: não se desfaz por causa da chave. Só o retry deixa de ser idempotente.
    logger.warn("criacao_chave_de_idempotencia_nao_guardada", { organizationId, requestId, endpoint, detalhe: error.message });
  }
  return ok(criado, { status: 201, requestId });
}
