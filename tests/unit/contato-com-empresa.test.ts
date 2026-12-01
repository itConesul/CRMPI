/**
 * #171 — o contato aceita `company_id`, e empresa de outra organização vira 422 (a FK composta recusa).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { patchContactHandler } from "@/app/api/v1/contacts/_handler";
import { contactCreateSchema, contactPatchSchema } from "@/lib/schemas";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));

const ORG = "22222222-2222-4222-8222-222222222222";
const EMPRESA = "44444444-4444-4444-8444-444444444444";
const CONTATO = "33333333-3333-4333-8333-333333333333";

describe("schema do contato", () => {
  it("aceita vincular, desvincular com null e omitir", () => {
    expect(contactPatchSchema.parse({ company_id: EMPRESA }).company_id).toBe(EMPRESA);
    expect(contactPatchSchema.parse({ company_id: null }).company_id).toBeNull();
    expect(contactCreateSchema.parse({ name: "X" }).company_id).toBeUndefined();
    expect(contactPatchSchema.safeParse({ company_id: "padaria" }).success).toBe(false);
  });
});

describe("empresa que não é desta organização", () => {
  it("a violação da FK composta vira 422", async () => {
    const supabase = {
      from: () => {
        let escrevendo = false;
        const cadeia: Record<string, unknown> = {
          select: () => cadeia,
          eq: () => cadeia,
          update: () => {
            escrevendo = true;
            return cadeia;
          },
          maybeSingle: async () =>
            escrevendo
              ? { data: null, error: { code: "23503", message: 'violates foreign key constraint "contacts_company_fk"' } }
              : { data: { id: CONTATO, organization_id: ORG, is_anonymized: false, tags: [] }, error: null },
        };
        return cadeia;
      },
    } as unknown as SupabaseClient;

    await expect(
      patchContactHandler(
        supabase,
        { organization_id: ORG, actor: { type: "user", id: CONTATO }, requestId: "req-1" },
        CONTATO,
        { company_id: EMPRESA },
      ),
    ).rejects.toMatchObject({ status: 422, code: "validation_failed" });
  });
});
