"use client";
import { forwardRef } from "react";

import { Input } from "@/components/ui/input";
import { formatarCpfParaDigitacao } from "@/lib/contacts/cpf-formato";

type Props = Omit<React.ComponentProps<typeof Input>, "onChange" | "value"> & {
  value: string;
  onChange: (v: string) => void;
};

/** Campo de CPF com máscara de digitação. O valor guardado no estado é o texto formatado; o servidor normaliza. */
export const CpfInput = forwardRef<HTMLInputElement, Props>(function CpfInput({ value, onChange, ...rest }, ref) {
  return (
    <Input
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      placeholder="000.000.000-00"
      maxLength={14}
      value={value}
      onChange={(e) => onChange(formatarCpfParaDigitacao(e.target.value))}
      {...rest}
    />
  );
});
