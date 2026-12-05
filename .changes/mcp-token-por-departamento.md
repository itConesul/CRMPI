---
impacto: capacidade_nova
secao: adicionado
titulo: O token de API pode ser restrito a departamentos nas integrações (MCP)
---

O token de API passa a ter um alcance: a empresa inteira ou departamentos escolhidos, definido na criação pela API
(`/api/v1/settings/api-tokens`). Ainda não há escolha na tela.

O alcance só vale com o isolamento por setor ligado, que vem desligado. Quando for ligado, os tokens que já existem
passam a ver apenas as conversas sem departamento: uma integração que precisa de mais tem de ganhar um token novo com o
alcance certo.

**Não ligue o isolamento ainda:** a equipe de outro setor continua lendo as conversas pela aplicação.

A atualização não pede nada de você.
