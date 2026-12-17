/**
 * `Idempotency-Key` num POST de criação (CLAUDE.md: TTL 24 h), pela tabela `idempotency_keys`: a mesma que
 * `POST /companies` usa, com a mesma regra.
 *
 *  - sem a chave: cria, como sempre;
 *  - chave nova: cria e guarda a resposta junto do hash do corpo;
 *  - mesma chave e mesmo corpo (até 24 h): devolve a resposta guardada com 200 e `Idempotent-Replay: true`, sem criar nada;
 *  - mesma chave e OUTRO corpo: `409 idempotency_conflict`, sem criar.
 *
 * A chave é por organização e por endpoint (`unique (organization_id, key, endpoint)`), e a organização vem da SESSÃO. O recibo é DE QUEM
 * criou (`created_by`) e a tabela só é alcançável pelo cliente de serviço (P1d-3): ver `recibo-de-idempotencia.ts`.
 *
 * ⚠️ Limite conhecido, o mesmo de `POST /companies`: a chave só é gravada DEPOIS de criar. Duas requisições com a mesma chave
 * que cheguem no mesmo instante, antes de a primeira gravar, criam as duas (a segunda perde só a gravação da chave). O retry
 * de um cliente que perdeu a resposta, que é o caso que a chave existe para cobrir, vem depois e é coberto.
 */
import { createHash } from "node:crypto";

import { reciboDeIdempotencia } from "@/lib/api/recibo-de-idempotencia";
import { fail, ok } from "@/lib/api/wrappers";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";
import { logger } from "@/lib/logger";

interface Guardada {
  request_hash: string;
  response_body: unknown;
}

/** Cria (ou reproduz) e devolve a `Response` pronta: 201 ao criar, 200 + `Idempotent-Replay` ao reproduzir. */
export async function criarComIdempotencia(args: {
  /** Quem cria: o recibo é DESTA pessoa (P1d-3). Vem da sessão, nunca do corpo. */
  userId: string;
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
  const { organizationId, endpoint, requestId } = args;
  const chave = args.chave?.trim().slice(0, 200) || null;

  if (!chave) return ok(await args.criar(), { status: 201, requestId });

  // A coluna é `bytea`: o PostgREST a lê e a grava como `\x` + hexadecimal. É este mesmo valor que se compara no retry.
  const hash = `\\x${createHash("sha256").update(JSON.stringify(args.corpo)).digest("hex")}`;

  const recibo = reciboDeIdempotencia({ organizationId, userId: args.userId, endpoint, chave });
  const ler = (): Promise<Guardada | null> => recibo.ler();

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

  const { error } = await recibo.gravar({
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
