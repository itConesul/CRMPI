---
impacto: nada_mudou
secao: corrigido
titulo: A caixa de entrada deixa de ficar lenta com muitas conversas
---

Com milhares de conversas, a contagem das abas da caixa de entrada passava de 8 segundos e o banco desistia da
consulta. O custo vinha da checagem de acesso, que recalculava a sessão de suporte a cada conversa lida. Agora ela
só é calculada quando a pessoa tem uma sessão de suporte aberta. Quem pode ver o quê não mudou. A atualização
aplica sozinha, sem nada a fazer.
