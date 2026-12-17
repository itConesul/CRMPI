/**
 * O recibo de `Idempotency-Key` das rotas de criação (empresas, setores, negócios): a ÚNICA porta de acesso à tabela
 * `idempotency_keys` para quem chama pela sessão de um usuário.
 *
 * Por que NÃO é o cliente da sessão (P1d-3, decisão do dono, 2026-12-17). `response_body` guarda a resposta COMPLETA da
 * criação (o negócio, o contato, a empresa). Enquanto a tabela tinha política por organização, qualquer membro, inclusive um
 * leitor de outra unidade, lia o recibo de quem criou. Agora a sessão não toca na tabela (sem política e sem GRANT para
 * `authenticated`), e o acesso passa por aqui, com o cliente de serviço e DUAS travas que a RLS fazia pela pessoa:
 *
 *  - a organização vem do `authz` (cookie/JWT), nunca do corpo: quem chama só alcança recibos da própria organização;
 *  - o recibo é DE QUEM O GRAVOU (`created_by`): a mesma chave usada por outra pessoa não devolve a resposta alheia, vira
 *    chave nova (e a gravação dela colide em `unique (organization_id, key, endpoint)`, o que só avisa no log).
 *
 * Recibo sem `created_by` (gravado antes da 0280) nunca é reproduzido: o TTL é de 24 h, então some sozinho.
 */
import { createAdminClient } from "@/lib/supabase/admin";

export interface ReciboGuardado {
  request_hash: string;
  response_body: unknown;
}

export interface ReciboParaGravar {
  request_hash: string;
  response_body: unknown;
  status_code: number;
}

export function reciboDeIdempotencia(args: {
  organizationId: string;
  userId: string;
  endpoint: string;
  chave: string;
}) {
  const admin = createAdminClient();
  return {
    /** O recibo que ainda vale (as chaves com mais de 24 h, `expires_at`, NÃO reproduzem) e que é DESTA pessoa. */
    async ler(): Promise<ReciboGuardado | null> {
      const { data } = await admin
        .from("idempotency_keys")
        .select("request_hash, response_body")
        .eq("organization_id", args.organizationId)
        .eq("created_by", args.userId)
        .eq("key", args.chave)
        .eq("endpoint", args.endpoint)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      return data as ReciboGuardado | null;
    },
    /** Grava o recibo. O chamador trata `23505` (outra requisição guardou primeiro) e qualquer outro erro como aviso. */
    async gravar(recibo: ReciboParaGravar) {
      return admin.from("idempotency_keys").insert({
        organization_id: args.organizationId,
        created_by: args.userId,
        key: args.chave,
        endpoint: args.endpoint,
        ...recibo,
      } as never);
    },
  };
}
