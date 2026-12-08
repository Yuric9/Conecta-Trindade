/**
 * Dados da política de privacidade (LGPD) num lugar só.
 * Quando a Prefeitura nomear o encarregado de dados (art. 41 da LGPD),
 * basta preencher aqui.
 */
export const PRIVACIDADE = {
  /** Data da última revisão do texto (mostrada na página) */
  atualizadaEm: '09/12/2026',
  controlador: 'Prefeitura Municipal de Trindade (GO)',
  /** Nome do encarregado (DPO). Vazio = ainda não nomeado. */
  encarregadoNome: '',
  /** Canal para pedidos sobre dados pessoais */
  contato: 'ouvidoria@trindade.go.gov.br',
  telefone: '(62) 3506-7000',
  /** Dias depois da conclusão em que as fotos da O.S. são apagadas */
  diasFotos: 30,
};

/** Frase curta mostrada ao lado do campo CPF */
export const MOTIVO_CPF =
  'Pedimos o CPF para identificar quem fez o pedido, evitar pedidos falsos ou repetidos e permitir que só você consulte os seus dados. Ele não aparece para o público.';
