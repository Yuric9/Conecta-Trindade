# Avaliação geral do Conecta Trindade — 08/12/2026

Avaliação feita por 4 agentes independentes da Ruflo, cada um de um ponto de vista. No **site oficial** eles só leram páginas: não houve login nem pedido enviado. Os testes completos rodaram numa **cópia de demonstração** com o mesmo código. As regras de permissão foram testadas num PostgreSQL local.

## Notas

| Olhar | Nota | Resumo em uma frase |
|---|---|---|
| 🔧 Técnico (funciona?) | **8,0** | Funciona de ponta a ponta, rápido e com regras de acesso sólidas no banco. Falta CSP e testes automáticos. |
| 👔 Gestão (Central, regional, coordenador, admin) | **6,5 a 7,0** | O fluxo regional está bem montado, mas faltam prazo automático, avisos e filtros. Do jeito que está, O.S. podem ficar esquecidas. |
| 🙋 Cidadão | **6,5** | Pedir é fácil, mas o cidadão quase não recebe retorno e a confiança (CPF, privacidade) é fraca. |
| 🏛️ Prefeito (pronto para a gestão usar) | **6,5** | Organiza o atendimento e permite cobrar as regionais. Ainda não mostra quais bairros mais reclamam, nem tem painel público ou LGPD completa. |

**Parecer geral:** o **motor está pronto**. Pedido, roteamento por região, permissões e histórico funcionam. O que falta é a **"conversa"** do sistema com as pessoas: aviso ao cidadão, aviso ao coordenador, prazo automático e números públicos. Falta também **fechar o cadastro e a LGPD** antes de divulgar à população.

## O que já está bom (confirmado nos testes)
- Pedido do cidadão funciona de ponta a ponta, no celular (5 passos) e no computador. O protocolo sai na hora.
- A consulta pública pelo protocolo **não expõe** CPF, telefone nem nome completo.
- A O.S. cai sozinha na regional do bairro. As regras de quem vê o quê ficam **no banco**: 28 cenários testados, inclusive tentativas de burlar.
- Histórico com motivo obrigatório, cobrança de regional e de coordenador registrada, impressão com QR.
- Site rápido: o conteúdo principal aparece em 0,3 a 0,6 s em rede normal. Em 3G lento a página termina de carregar em 8,4 s, com o conteúdo aparecendo aos 2,6 s.
- O site pode ser instalado como aplicativo (PWA) e tem página offline. O TypeScript não tem nenhum erro.

## Problemas encontrados

### Bugs (corrigir já)
1. **Coordenador, modo Lista:** a ficha aberta pela Lista não tem os botões Iniciar, Executei e Devolver (`app/coordenador/page.tsx` ~602-640). O coordenador precisa voltar aos Cartões para trabalhar.
2. **Toque duplo no celular:** o serviço escolhido na página inicial aparece marcado, mas o cidadão precisa tocar de novo para avançar.
3. **O.S. roteada nasce sem prazo:** enquanto a regional não encaminha, ela **nunca aparece como atrasada**.
4. **O CPF não é validado:** 111.111.111-11 foi aceito.
5. **Aviso errado para o secretário regional:** a mensagem "cadastre na aba Usuários" aponta para uma aba que só o admin vê.

### Gestão
- Não há **aviso automático** para regional e coordenador. Hoje depende de alguém clicar no WhatsApp.
- A Central não tem **filtro por região ou bairro** nem seleção em lote para O.S. sem sugestão. Numa segunda com 40 O.S., isso dá cerca de 160 cliques.
- Não há **alerta de cadastro incompleto**: bairros sem região, região sem secretário ou sem coordenador.
- A foto na conclusão é **opcional**.

### Cidadão
- Não há **aviso de andamento** por WhatsApp, SMS ou e-mail. O cidadão precisa voltar ao site para consultar.
- Nenhuma tela diz **quando** o pedido será atendido. O status inicial aparece como "Pendente".
- **Acessibilidade:** contraste baixo (2,5:1) em textos cinza, botões e marcadores do mapa sem nome, alvos de toque menores que 44 px e textos de 11 a 12 px.

### Prefeito e transparência
- O sistema não mostra os **bairros que mais pedem** nem a comparação com o mês anterior.
- Não há **painel público** de números. As páginas /transparencia e /privacidade não existem, o que é um risco diante da LAI e do Ministério Público.
- **LGPD:** não há política de privacidade, encarregado nem base legal. O CPF é obrigatório sem explicação suficiente.
- **Infraestrutura:** o plano gratuito (o banco já pausou uma vez) não tem backup garantido nem SLA. Falta CSP. Não há testes automáticos e o lint é ignorado no deploy.

### Cadastro em produção
- **0 bairros cadastrados**. Até importar o cronograma, toda O.S. nova fica na Central.

## Prioridades recomendadas
1. **Corrigir os 5 bugs** acima (rápido, impacto direto).
2. **Fechar o cadastro e fazer um piloto de 30 dias** numa região: importar bairros, cadastrar secretários e coordenadores com região, enviar os KMLs.
3. **LGPD antes de divulgar:** página de privacidade, explicação do CPF (ou CPF opcional), validação do CPF.
4. **Avisos automáticos:** cidadão a cada etapa, coordenador ao receber O.S., regional ao ser cobrada.
5. **Prazo automático e "parada há 24 h" em vermelho**, mais filtros e envio em lote na Central.
6. **Painel do prefeito** (top bairros, variação mensal) e **painel público** sem dados pessoais.
7. **Infraestrutura:** plano pago com backup, domínio .gov.br, CSP e testes automáticos.

## Relatórios completos dos agentes
Os relatórios detalhados de cada agente, com prints, ficaram no ambiente de trabalho da sessão. Os números e as evidências estão resumidos acima.
