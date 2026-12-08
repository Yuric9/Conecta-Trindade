/**
 * Avisos por e-mail: monta o texto de cada aviso e envia pela fila do
 * banco (public.notificacoes). SÓ NO SERVIDOR.
 *
 * Configuração (Vercel → Settings → Environment Variables):
 *   SMTP_HOST, SMTP_PORT (465 ou 587), SMTP_USER, SMTP_PASS, SMTP_FROM
 * Para o teste dá para usar um Gmail com "senha de app":
 *   SMTP_HOST=smtp.gmail.com  SMTP_PORT=465
 * Sem essas variáveis nada é enviado e a fila espera (até 3 dias).
 */
import nodemailer from 'nodemailer';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CATEGORIAS } from '@/lib/types';

export interface AvisoFila {
  id: number;
  tipo: string;
  email: string;
  nome: string | null;
  detalhe: string | null;
  protocolo: string | null;
  categoria: string | null;
  endereco: string | null;
  bairro: string | null;
  resposta: string | null;
}

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://conecta-trindade.vercel.app').replace(/\/$/, '');

export function smtpConfigurado(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function nomeServico(cat: string | null): string {
  if (!cat) return 'serviço';
  const achado = CATEGORIAS.find((c) => c.id === cat || c.label === cat);
  return achado ? achado.label : cat;
}

function local(a: AvisoFila): string {
  return [a.endereco, a.bairro].filter(Boolean).join(' – ') || 'local informado no pedido';
}

/** Assunto e texto de cada tipo de aviso (texto simples, fácil de ler no celular). */
export function montarAviso(a: AvisoFila): { assunto: string; texto: string } {
  const ola = a.nome ? `Olá, ${a.nome}.` : 'Olá.';
  const os = a.protocolo ? `O.S. ${a.protocolo}` : 'O.S.';
  const servico = nomeServico(a.categoria);
  const acompanhar = a.protocolo ? `${SITE}/acompanhar?protocolo=${encodeURIComponent(a.protocolo)}` : `${SITE}/acompanhar`;
  const rodape = '\n\n—\nConecta Trindade · Prefeitura de Trindade\nEste é um aviso automático, não responda este e-mail.';

  switch (a.tipo) {
    case 'regional_nova_os':
      return {
        assunto: `Nova ${os} na fila da sua região`,
        texto: `${ola}\n\nChegou uma nova ${os} para a sua região:\n\nServiço: ${servico}\nLocal: ${local(a)}\n\nEncaminhe a um coordenador. Depois de 24 horas parada na fila, ela aparece como atrasada.\n\nAbrir o painel: ${SITE}/admin${rodape}`,
      };
    case 'regional_cobrada':
      return {
        assunto: 'Cobrança da Central: O.S. atrasadas na sua região',
        texto: `${ola}\n\nA Central registrou uma cobrança para a sua região:\n\n"${a.detalhe ?? ''}"\n\nVeja as O.S. atrasadas ou paradas: ${SITE}/admin${rodape}`,
      };
    case 'coordenador_nova_os':
      return {
        assunto: `Você recebeu a ${os}`,
        texto: `${ola}\n\nA ${os} foi encaminhada para você:\n\nServiço: ${servico}\nLocal: ${local(a)}\n\nVeja os detalhes e inicie o serviço: ${SITE}/coordenador${rodape}`,
      };
    case 'coordenador_cobrado':
      return {
        assunto: 'Cobrança: O.S. em aberto com você',
        texto: `${ola}\n\nA Secretaria registrou uma cobrança sobre as suas O.S. (${a.detalhe ?? ''}).\n\nVeja a sua lista: ${SITE}/coordenador${rodape}`,
      };
    case 'cidadao_designada':
      return {
        assunto: `Seu pedido ${a.protocolo ?? ''} já tem equipe`,
        texto: `${ola}\n\nBoa notícia: uma equipe foi designada para o seu pedido.\n\nProtocolo: ${a.protocolo ?? '-'}\nServiço: ${servico}\nLocal: ${local(a)}\n\nAcompanhe: ${acompanhar}${rodape}`,
      };
    case 'cidadao_concluida':
      return {
        assunto: `Seu pedido ${a.protocolo ?? ''} foi concluído`,
        texto: `${ola}\n\nO serviço do seu pedido foi concluído.\n\nProtocolo: ${a.protocolo ?? '-'}\nServiço: ${servico}\nLocal: ${local(a)}${a.resposta ? `\n\nMensagem da Prefeitura: ${a.resposta}` : ''}\n\nVeja os detalhes: ${acompanhar}\n\nSe o problema continuar, faça um novo pedido em ${SITE}/solicitar${rodape}`,
      };
    case 'cidadao_cancelada':
      return {
        assunto: `Seu pedido ${a.protocolo ?? ''} foi encerrado`,
        texto: `${ola}\n\nSeu pedido foi encerrado sem execução.\n\nProtocolo: ${a.protocolo ?? '-'}\nServiço: ${servico}${a.detalhe ? `\nMotivo: ${a.detalhe}` : ''}\n\nVeja os detalhes: ${acompanhar}${rodape}`,
      };
    default:
      return { assunto: `Atualização da ${os}`, texto: `${ola}\n\nHouve uma atualização: ${acompanhar}${rodape}` };
  }
}

/**
 * Envia um lote da fila. Devolve quantos foram enviados e quantos falharam.
 * Aviso que falha volta para a fila (até 5 tentativas).
 */
export async function enviarAvisosPendentes(
  admin: SupabaseClient,
  limite = 30
): Promise<{ enviados: number; falhas: number; motivo?: string }> {
  if (!smtpConfigurado()) return { enviados: 0, falhas: 0, motivo: 'smtp_nao_configurado' };

  const { data, error } = await admin.rpc('reservar_avisos', { p_limite: limite });
  if (error) {
    // Migração ainda não aplicada: não é erro do site
    if (error.code === 'PGRST202' || error.code === '42883') return { enviados: 0, falhas: 0, motivo: 'fila_inexistente' };
    throw error;
  }
  const lote = (data ?? []) as AvisoFila[];
  if (lote.length === 0) return { enviados: 0, falhas: 0 };

  const porta = Number(process.env.SMTP_PORT || 465);
  const transporte = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: porta,
    secure: porta === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const de = process.env.SMTP_FROM || `Conecta Trindade <${process.env.SMTP_USER}>`;

  let enviados = 0;
  let falhas = 0;
  for (const aviso of lote) {
    const { assunto, texto } = montarAviso(aviso);
    try {
      await transporte.sendMail({ from: de, to: aviso.email, subject: assunto.trim(), text: texto });
      await admin.from('notificacoes').update({ enviado_em: new Date().toISOString(), erro: null }).eq('id', aviso.id);
      enviados++;
    } catch (e) {
      falhas++;
      const msg = e instanceof Error ? e.message : String(e);
      await admin.from('notificacoes').update({ erro: msg.slice(0, 300) }).eq('id', aviso.id);
    }
  }
  return { enviados, falhas };
}
