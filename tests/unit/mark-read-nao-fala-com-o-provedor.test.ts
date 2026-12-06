/**
 * CA-4 (#70): marcar como lida não envia confirmação de leitura. Hoje nenhum código envia; esta
 * trava impede que o caminho de `mark-read` passe a alcançar um adaptador de canal.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

const ler = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("mark-read não fala com o provedor", () => {
  it("a rota não importa lib/channels", () => {
    const rota = ler("app/api/v1/conversations/[id]/mark-read/route.ts");
    expect(rota).toContain("markConversationReadHandler");
    expect(rota).not.toMatch(/lib\/channels|lib\/waha/);
  });

  it("o handler não importa lib/channels", () => {
    const handler = ler("app/api/v1/conversations/_handler.ts");
    const inicio = handler.indexOf("export async function markConversationReadHandler");
    expect(inicio).toBeGreaterThan(0);
    const corpo = handler.slice(inicio, handler.indexOf("\n}", inicio));
    expect(corpo).not.toMatch(/getAdapter|sendSeen|readMessages|import\(/);
    expect(handler).not.toMatch(/from "@\/lib\/(channels|waha)(\/|")/);
  });
});
