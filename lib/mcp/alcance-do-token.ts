/**
 * O alcance de um token de API sobre departamentos (#67, T3.6): `api_tokens.department_scope`.
 * Empresa inteira só por escolha explícita; o padrão, no banco e aqui, é o restrito.
 */
export type EscopoDeDepartamento = "organization" | "departments";
