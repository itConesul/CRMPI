import type { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";

/** Resolve a entrada padrão depois que a autenticação foi concluída. */
export async function destinoAposLogin(
  supabase: Awaited<ReturnType<typeof createClient>>,
  next?: string,
): Promise<string> {
  const destino = safeNext(next, "/app");
  // A raiz pública manda o visitante para /app. Links diretos mantêm o destino.
  if (destino !== "/app" && destino !== "/app/") return destino;

  const { data, error } = await supabase.rpc("fn_is_platform_admin");
  return !error && data === true ? "/admin/tenants" : "/app";
}
