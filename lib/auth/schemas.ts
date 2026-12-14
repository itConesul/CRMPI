import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email("Email inválido"),
  password: z.string().min(8, "Senha deve ter pelo menos 8 caracteres"),
});

export type LoginInput = z.infer<typeof loginSchema>;

/** A senha de quem aceita um convite sem ter conta. 72 é o que o bcrypt do provedor lê. */
export const senhaDoConviteSchema = z
  .object({
    password: z.string().min(8, "Senha deve ter pelo menos 8 caracteres").max(72, "Senha longa demais"),
    password_confirm: z.string(),
  })
  .refine((v) => v.password === v.password_confirm, {
    path: ["password_confirm"],
    message: "As senhas não coincidem",
  });

export type SenhaDoConviteInput = z.infer<typeof senhaDoConviteSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().email("Email inválido"),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: z.string().min(8, "Senha deve ter pelo menos 8 caracteres"),
    password_confirm: z.string(),
    // Código TOTP: só exigido quando a conta tem MFA (a sessão de recovery é
    // AAL1 e o GoTrue pede AAL2 para trocar a senha). Opcional no schema; a
    // action decide se é obrigatório.
    mfa_code: z.string().optional(),
  })
  .refine((v) => v.password === v.password_confirm, {
    path: ["password_confirm"],
    message: "As senhas não coincidem",
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/**
 * Trocar a PRÓPRIA senha, já logado (Configurações › Segurança).
 *
 * Difere do `resetPasswordSchema` em um campo: a senha ATUAL. A recuperação por
 * e-mail prova a posse da caixa de entrada; aqui a prova é a senha de hoje —
 * sem ela, uma sessão esquecida aberta trocaria a senha de quem sentou nela.
 * A regra da senha nova (mínimo, confirmação) é a mesma, de propósito.
 */
export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Informe a senha atual"),
    password: z.string().min(8, "Senha deve ter pelo menos 8 caracteres"),
    password_confirm: z.string(),
  })
  .refine((v) => v.password === v.password_confirm, {
    path: ["password_confirm"],
    message: "As senhas não coincidem",
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
