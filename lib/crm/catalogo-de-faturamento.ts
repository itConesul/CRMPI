/**
 * O CATÁLOGO de faturamento da organização, aninhado por empresa (spec exigir-dados-no-ganho,
 * §2.3, RF-8, RF-17 e RF-18): `settings.faturamento.catalogo`.
 *
 * Puro e sem I/O. O tipo mora aqui (e não em `validar-ganho.ts`) porque quem o grava (G2: Zod
 * e tela) e quem o lê (a regra do ganho, o webhook do G6) precisam do mesmo formato.
 *
 * O `id` do serviço é a CHAVE DE INTEGRAÇÃO (na Cone Sul, o código do Omie). Único em todo o
 * catálogo da organização, e nunca o nome: renomear o serviço não pode mudar o que o consumidor
 * recebe. Por que único no catálogo inteiro (e não só por empresa): afrouxar depois é seguro,
 * apertar exigiria deduplicar dados de clientes já gravados (spec, Q11).
 */
export interface ServicoDoCatalogo {
  id: string;
  nome: string;
}

export interface EmpresaDoCatalogo {
  id: string;
  nome: string;
  /** Formas de pagamento aceitas por essa empresa emissora (configuração, nunca no código). */
  formas: readonly string[];
  /** Serviços que ESSA empresa presta. Um serviço pertence a exatamente uma empresa. */
  servicos: ReadonlyArray<ServicoDoCatalogo>;
}

export interface CatalogoDeFaturamento {
  empresas: ReadonlyArray<EmpresaDoCatalogo>;
}

export type DefeitoDoCatalogo =
  | { codigo: "empresa_id_repetido"; id: string }
  | { codigo: "servico_id_repetido"; id: string };

/**
 * Ids repetidos no catálogo: de empresa com empresa, e de serviço com serviço, na MESMA empresa
 * ou entre empresas diferentes (CA-14). O id vazio também entra: sem id não há chave de
 * integração. Devolve uma entrada por id repetido, na ordem em que o catálogo o repete.
 *
 * Quem grava o catálogo (G2) recusa o salvamento enquanto esta lista não estiver vazia.
 */
export function defeitosDoCatalogo(catalogo: CatalogoDeFaturamento): DefeitoDoCatalogo[] {
  const defeitos: DefeitoDoCatalogo[] = [];
  const empresas = new Set<string>();
  const servicos = new Set<string>();
  const jaDito = new Set<string>();
  const registra = (visto: Set<string>, id: string, codigo: DefeitoDoCatalogo["codigo"]) => {
    const chave = `${codigo}:${id}`;
    if (visto.has(id) && !jaDito.has(chave)) {
      jaDito.add(chave);
      defeitos.push({ codigo, id });
    }
    visto.add(id);
  };
  for (const e of catalogo.empresas) {
    registra(empresas, e.id, "empresa_id_repetido");
    for (const s of e.servicos) registra(servicos, s.id, "servico_id_repetido");
  }
  return defeitos;
}
