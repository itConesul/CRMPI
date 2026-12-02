---
impacto: capacidade_nova
secao: adicionado
titulo: Empresas dos contatos: lista, página da empresa, campo Empresa e Endereço no contato, e aviso ao anonimizar
---

Há uma tela de Empresas (no CRM, também pelo ⌘K) com busca por nome, razão social e CNPJ, e a página de cada
empresa mostra endereço, inscrições, contatos e negócios. No contato, os diálogos de novo e de edição ganham
o campo Empresa e o bloco Endereço. Quando um contato com empresa é anonimizado, a Central de avisos abre um
item para um gestor conferir os dados da empresa, sem repetir dado da pessoa. A atualização aplica uma
migration (`0249`) sozinha e não pede nada de você.
