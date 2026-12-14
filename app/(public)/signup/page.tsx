import { redirect } from "next/navigation";

/**
 * Não existe cadastro público: contas nascem por convite. A rota só sobrevive para links antigos: com convite, leva à
 * tela do aceite; sem, ao login.
 */
export default async function SignupPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite } = await searchParams;
  redirect(invite ? `/team/accept-invite/${encodeURIComponent(invite)}` : "/login");
}
