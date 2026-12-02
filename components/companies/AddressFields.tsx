"use client";
import { useT } from "@/hooks/i18n/useT";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LIMITES_DO_ENDERECO } from "@/lib/schemas/endereco";
import { ROTULO_DO_CAMPO, type CampoDeEndereco } from "@/lib/enderecos/formulario";

interface Props {
  valores: Record<CampoDeEndereco, string>;
  onChange: (campo: CampoDeEndereco, valor: string) => void;
  /** Distingue os ids quando há dois formulários na mesma tela. */
  prefixo: string;
  disabled?: boolean;
}

/** As sete partes do endereço, as mesmas para a empresa e para o contato. Texto livre, nada de formato imposto. */
export function AddressFields({ valores, onChange, prefixo, disabled }: Props) {
  const t = useT();
  const campo = (c: CampoDeEndereco, classe = "") => (
    <div key={c} className={`space-y-1 ${classe}`}>
      <Label htmlFor={`${prefixo}-${c}`}>{t(ROTULO_DO_CAMPO[c])}</Label>
      <Input
        id={`${prefixo}-${c}`}
        value={valores[c]}
        maxLength={LIMITES_DO_ENDERECO[c]}
        disabled={disabled}
        onChange={(e) => onChange(c, e.target.value)}
      />
    </div>
  );
  return (
    <div className="grid grid-cols-6 gap-3">
      {campo("postal_code", "col-span-2")}
      {campo("street", "col-span-4")}
      {campo("street_number", "col-span-2")}
      {campo("address_complement", "col-span-4")}
      {campo("district", "col-span-3")}
      {campo("city", "col-span-3")}
      {campo("state", "col-span-6")}
    </div>
  );
}
