/**
 * Tipos de empresa para a tela (#171). Espelham o que `app/api/v1/companies` devolve; o handler é código de
 * servidor, então a tela não o importa.
 */
export interface Company {
  id: string;
  organization_id: string;
  name: string;
  legal_name: string | null;
  cnpj: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  notes: string | null;
  postal_code: string | null;
  street: string | null;
  street_number: string | null;
  address_complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  state_registration: string | null;
  municipal_registration: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyListItem extends Company {
  contacts_count: number;
}

export interface CompanyContact {
  id: string;
  name: string | null;
  display_name: string | null;
  email: string | null;
  phone_number: string | null;
}

export interface CompanyLead {
  id: string;
  title: string;
  status: string;
  value_cents: number | null;
  currency: string | null;
  pipeline_id: string;
  stage_id: string;
  contact_id: string | null;
  created_at: string;
}

export interface CompanyPage {
  company: Company;
  contacts: CompanyContact[];
  leads: CompanyLead[];
  contacts_count: number;
  has_more_contacts: boolean;
  has_more_leads: boolean;
}
