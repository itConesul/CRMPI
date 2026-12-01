---
impacto: nada_mudou
secao: corrigido
titulo: O login não fica pendurado quando o Redis está no ar mas não responde
---

Antes de conferir a senha, o login consulta no Redis se aquele IP ou aquela conta
passou do limite de tentativas. Se o Redis aceitasse a conexão e não respondesse (um
proxy travado, uma rede que perde pacotes), essa consulta não tinha prazo e a tela de
login ficava esperando. Agora a consulta desiste em cerca de um segundo e meio e o
limite passa a ser contado na memória do aplicativo, como já acontecia com o Redis
fora do ar. Você não precisa fazer nada ao atualizar.
