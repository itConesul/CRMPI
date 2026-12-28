import { CONE_SUL_PNG_DATA_URI, NOME_DO_CONE } from "@/lib/branding/cone-sul";
import { unidadesDaFachada } from "@/lib/branding/fachada";
import { marcaDaSaida } from "@/lib/branding/saida";
import { createClient } from "@/lib/supabase/server";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

/**
 * A casca das telas de acesso — login, cadastro, recuperação, MFA.
 *
 * ── Por que o LOGO mora aqui, e não em `login/page.tsx` ───────────────────────
 *
 * São seis telas no grupo `(public)`, e todas são "antes de entrar": quem instala
 * o produto para clientes mostra a marca dele exatamente aí. Um `<img>` por
 * página seriam seis cópias que divergem na primeira vez que alguém mexer numa
 * só — e a que ficaria para trás é sempre a que ninguém abre (recuperação de
 * senha, cadastro de MFA), que é justamente onde o cliente do revendedor
 * aparece sozinho e sem contexto.
 *
 * ── Por que `marcaDaSaida(null)` ──────────────────────────────────────────────
 *
 * Aqui não existe organização resolvida: `null` é a declaração disso, e a pilha
 * resultante é a mesma do layout raiz (banco acima, `.env` embaixo). Montar a
 * pilha à mão nesta tela faria a fachada anunciar uma precedência que o resto do
 * produto não usa. E `marcaDaSaida` NUNCA lança (ver o cabeçalho dela): uma cor
 * ou um logo mal gravados não podem derrubar a única tela por onde se entra para
 * corrigi-los.
 *
 * O NOME continua saindo de `branding()` dentro de cada página — não é descuido,
 * está medido em `tests/e2e/icone-da-marca.spec.ts:64-77`: aquela spec cruza duas
 * resoluções independentes (o título da aba, que lê o banco, contra o texto sob
 * o "Entrar", que lê o `.env`). Trocar o texto para este mesmo resolvedor
 * deixaria a spec verde medindo nada.
 */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [marca, unidades] = await Promise.all([marcaDaSaida(null), unidadesDaFachada()]);
  // A maioria destas telas roda ANTES do login (não há usuário nenhum), mas
  // duas — `/login/mfa` e, em parte, `/login/recovery` — rodam com uma sessão
  // parcial já criada (primeiro fator verificado, segundo pendente). Onde há
  // sessão, o idioma salvo no perfil vale; sem ela, `IdiomaProvider` já cai no
  // padrão pt-BR sozinho (ver o cabeçalho do provider) — nunca lança.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const locale = (user?.user_metadata?.locale as string | undefined) ?? null;

  return (
    <IdiomaProvider locale={locale}>
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md space-y-6 rounded-[2rem] border border-border bg-surface p-8 shadow-xl shadow-accent/10 sm:p-10">
          {unidades.length > 0 && (
            /*
              O administrador da INSTALAÇÃO escolheu mostrar unidades de negócio aqui (`lib/branding/fachada.ts`): a marca do
              produto (o logo da instalação ou, sem ele, o cone) e, ao lado, o logo de cada unidade. Unidade sem logo enviado
              entra só no texto da página, sem deixar buraco aqui.
            */
            <div className="flex flex-wrap items-center justify-center gap-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                data-testid="logo-da-fachada"
                src={marca.logoUrl ?? CONE_SUL_PNG_DATA_URI}
                alt={marca.logoUrl ? marca.nome : NOME_DO_CONE}
                className="h-16 w-auto max-w-[9rem] object-contain"
              />
              {unidades.map((u) =>
                u.logoUrl ? (
                  <div key={u.id} className="flex items-center gap-6">
                    <span aria-hidden className="h-12 w-px bg-border" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      data-testid="logo-da-unidade"
                      src={u.logoUrl}
                      alt={u.nome}
                      className="h-16 w-auto max-w-[9rem] object-contain"
                    />
                  </div>
                ) : null,
              )}
            </div>
          )}
          {unidades.length === 0 && marca.logoUrl && (
            <div className="flex justify-center">
              {/*
                <img> em vez de next/image pelo mesmo motivo da barra lateral: a URL
                é de quem hospeda e o `next/image` exige allowlist de domínios
                fechada em BUILD — a imagem pré-buildada do self-host recusaria o
                domínio do operador. Altura fixa e largura livre para não distorcer
                arte de proporção desconhecida.

                O `alt` é o nome DESTA resolução (`marca.nome`), e não o de
                `branding()`: é a legenda da imagem que está ali, e nomeá-la com a
                marca de outra fonte descreveria uma marca que não é a do logo.

                O `data-testid` é lido por `tests/e2e/marca-logo.spec.ts`, que prova
                que o logo da EMPRESA não vaza para cá. Sem ele a spec caía na
                "primeira <img> da página", e uma asserção de negação com seletor
                largo passa sozinha assim que outra imagem entra na tela.
              */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                data-testid="logo-da-fachada"
                src={marca.logoUrl}
                alt={marca.nome}
                className="h-14 w-auto max-w-[14rem] object-contain"
              />
            </div>
          )}
          {children}
        </div>
      </div>
    </IdiomaProvider>
  );
}
