---
impacto: exige_acao
secao: alterado
titulo: O cadastro público acabou; contas novas nascem só por convite
---

Não há mais "Criar conta" no login. Quem for convidado define a senha na própria tela do convite e entra direto na
organização, com o papel escolhido por quem convidou.

## Requer atenção

Desligue o cadastro no provedor de login. No Supabase Cloud, em Authentication → Sign In / Providers,
desligue "Allow new users to sign up" (ou rode `bash setup-kit/marca-emails.sh` com o `SUPABASE_ACCESS_TOKEN`). Em
Supabase próprio, defina `GOTRUE_DISABLE_SIGNUP=true` no serviço de autenticação e reinicie-o.
