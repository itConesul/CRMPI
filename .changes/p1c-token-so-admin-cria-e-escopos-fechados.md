---
impacto: nada_mudou
secao: alterado
titulo: Token de API: só o administrador cria, os escopos têm lista fechada e o token do agente nativo deixa de funcionar por HTTP
---

Só o administrador da organização cria token de API, e o token age como esse administrador. Os escopos aceitos ao criar são os
que a tela já oferece (leitura e ação do MCP, papel do token e os acessos por área); texto fora dessa lista passa a ser
recusado em vez de ser ignorado, e um token não leva dois papéis. Tokens já criados continuam como estão.

O token temporário que o agente de IA nativo usa por dentro do sistema deixa de ter uma pessoa como dono e passa a não valer
por HTTP: ele só serve dentro do próprio sistema. A atualização não pede nada de você.
