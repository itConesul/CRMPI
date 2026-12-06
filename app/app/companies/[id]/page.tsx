import { notFound, redirect } from "next/navigation";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { createClient } from "@/lib/supabase/server";
import { CompanyDetailClient } from "./_client";

export const dynamic = "force-dynamic";

export default async function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");

  const { id } = await params;
  // Filtra a organização ATIVA, não só a RLS (quem é membro de duas vê as duas pela policy).
  const { data: company } = await createClient()
    .then((s) => s.from("crm_companies").select("id").eq("organization_id", activeOrg.orgId).eq("id", id).maybeSingle());
  if (!company) notFound();
  return <CompanyDetailClient companyId={id} />;
}
