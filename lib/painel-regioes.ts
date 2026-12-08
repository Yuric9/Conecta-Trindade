/**
 * Painel da Central: números de cada regional (Região 1 a 4) e cobrança.
 *
 * Com o banco: painel_regioes(), registrar_cobranca_regiao(),
 * cobrancas_da_regiao() e rotear_pendentes_sugeridos().
 * Modo demonstração: calcula com os chamados guardados no navegador.
 * Nenhuma função aqui lança erro ao carregar: falha vira linhas zeradas
 * (carregar) ou texto de erro (ações).
 */
import { supabase, isSupabaseConfigured, getStoredChamadosList } from '@/lib/supabase/client';
import { normalizarStatusOS } from '@/lib/os-status';
import { REGIAO_IDS } from '@/lib/regioes';

/** Uma linha de painel_regioes(): regiao_id nulo é a linha da central/legado. */
export interface LinhaRegiao {
  regiao_id: number | null;
  nome: string | null;
  secretario_nome: string | null;
  abertas: number;
  na_fila: number;
  com_coordenador: number;
  aguardando: number;
  atrasadas: number;
  sem_prazo: number;
  concluidas_30d: number;
  concluidas_no_prazo_30d: number;
  pct_no_prazo_30d: number | null;
  tempo_medio_conclusao_horas: number | null;
  tempo_medio_fila_horas: number | null;
  fila_mais_antiga_horas: number | null;
  ultima_cobranca: string | null;
  ultima_cobranca_por: string | null;
  cobrancas_7d: number;
  /** só na linha regiao_id nulo */
  na_central: number;
  legado_abertas: number;
}

export interface CobrancaRegiao {
  id: number;
  regiao_id: number;
  autor_nome: string | null;
  texto: string;
  qtd_os: number;
  created_at: string;
}

const CHAVE_COBRANCAS_DEMO = 'conecta_trindade_cobrancas_regiao';
const ABERTAS = ['Na Secretaria', 'Encaminhada', 'Em Andamento', 'Aguardando Confirmação'];
const HORA = 3600000;

function linhaVazia(regiaoId: number | null): LinhaRegiao {
  return {
    regiao_id: regiaoId,
    nome: regiaoId ? `Regional ${regiaoId}` : null,
    secretario_nome: null,
    abertas: 0,
    na_fila: 0,
    com_coordenador: 0,
    aguardando: 0,
    atrasadas: 0,
    sem_prazo: 0,
    concluidas_30d: 0,
    concluidas_no_prazo_30d: 0,
    pct_no_prazo_30d: null,
    tempo_medio_conclusao_horas: null,
    tempo_medio_fila_horas: null,
    fila_mais_antiga_horas: null,
    ultima_cobranca: null,
    ultima_cobranca_por: null,
    cobrancas_7d: 0,
    na_central: 0,
    legado_abertas: 0,
  };
}

/** 4 regiões + linha da central, todas zeradas. */
export function painelRegioesVazio(): LinhaRegiao[] {
  return [...REGIAO_IDS.map((id) => linhaVazia(id)), linhaVazia(null)];
}

function lerCobrancasDemo(): CobrancaRegiao[] {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_COBRANCAS_DEMO) || '[]');
  } catch {
    return [];
  }
}

const media = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);

function calcularDemo(): LinhaRegiao[] {
  const agora = Date.now();
  const trintaDias = agora - 30 * 24 * HORA;
  const seteDias = agora - 7 * 24 * HORA;
  const chamados = getStoredChamadosList().map((c: any) => ({ ...c, status: normalizarStatusOS(c.status) }));
  const cobrancas = lerCobrancasDemo();

  return painelRegioesVazio().map((base) => {
    if (base.regiao_id === null) {
      return {
        ...base,
        na_central: chamados.filter((c: any) => c.status === 'Pendente').length,
        legado_abertas: chamados.filter(
          (c: any) => c.status !== 'Pendente' && !['Concluído', 'Cancelado'].includes(c.status) && !c.regiao_id
        ).length,
      };
    }
    const dela = chamados.filter((c: any) => Number(c.regiao_id) === base.regiao_id);
    const abertas = dela.filter((c: any) => ABERTAS.includes(c.status));
    const concluidas = dela.filter(
      (c: any) => c.status === 'Concluído' && c.concluido_em && new Date(c.concluido_em).getTime() >= trintaDias
    );
    const comPrazo = concluidas.filter((c: any) => c.sla_limite);
    const noPrazo = comPrazo.filter((c: any) => new Date(c.concluido_em) <= new Date(c.sla_limite));
    const fila = abertas.filter((c: any) => c.status === 'Na Secretaria' && c.na_secretaria_em);
    const minhas = cobrancas
      .filter((x) => x.regiao_id === base.regiao_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return {
      ...base,
      abertas: abertas.length,
      na_fila: abertas.filter((c: any) => c.status === 'Na Secretaria').length,
      com_coordenador: abertas.filter((c: any) => ['Encaminhada', 'Em Andamento'].includes(c.status)).length,
      aguardando: abertas.filter((c: any) => c.status === 'Aguardando Confirmação').length,
      // Mesma regra do banco: prazo vencido, ou parada na fila da regional há mais de 24 h
      atrasadas: abertas.filter(
        (c: any) =>
          (c.sla_limite && new Date(c.sla_limite).getTime() < agora) ||
          (!c.sla_limite && c.status === 'Na Secretaria' && c.na_secretaria_em &&
            agora - new Date(c.na_secretaria_em).getTime() > 24 * HORA)
      ).length,
      sem_prazo: abertas.filter((c: any) => !c.sla_limite).length,
      concluidas_30d: concluidas.length,
      concluidas_no_prazo_30d: noPrazo.length,
      pct_no_prazo_30d: comPrazo.length ? Math.round((noPrazo.length / comPrazo.length) * 100) : null,
      tempo_medio_conclusao_horas: media(
        concluidas.map((c: any) => (new Date(c.concluido_em).getTime() - new Date(c.created_at).getTime()) / HORA)
      ),
      fila_mais_antiga_horas: fila.length
        ? Math.round(Math.max(...fila.map((c: any) => (agora - new Date(c.na_secretaria_em).getTime()) / HORA)) * 10) / 10
        : null,
      ultima_cobranca: minhas[0]?.created_at ?? null,
      ultima_cobranca_por: minhas[0]?.autor_nome ?? null,
      cobrancas_7d: minhas.filter((x) => new Date(x.created_at).getTime() >= seteDias).length,
    };
  });
}

const numero = (v: any): number | null => (v === null || v === undefined ? null : Number(v));

/** Nunca lança: sem banco calcula localmente; com erro devolve as regiões zeradas. */
export async function carregarPainelRegioes(): Promise<LinhaRegiao[]> {
  if (!isSupabaseConfigured) {
    try {
      return calcularDemo();
    } catch {
      return painelRegioesVazio();
    }
  }
  try {
    const { data, error } = await (supabase as any).rpc('painel_regioes');
    if (error) {
      console.warn('[painel_regioes]', error.message);
      return painelRegioesVazio();
    }
    return ((data as any[]) || []).map((r) => ({
      ...linhaVazia(r.regiao_id ?? null),
      ...r,
      regiao_id: r.regiao_id ?? null,
      abertas: Number(r.abertas) || 0,
      na_fila: Number(r.na_fila) || 0,
      com_coordenador: Number(r.com_coordenador) || 0,
      aguardando: Number(r.aguardando) || 0,
      atrasadas: Number(r.atrasadas) || 0,
      sem_prazo: Number(r.sem_prazo) || 0,
      concluidas_30d: Number(r.concluidas_30d) || 0,
      concluidas_no_prazo_30d: Number(r.concluidas_no_prazo_30d) || 0,
      pct_no_prazo_30d: numero(r.pct_no_prazo_30d),
      tempo_medio_conclusao_horas: numero(r.tempo_medio_conclusao_horas),
      tempo_medio_fila_horas: numero(r.tempo_medio_fila_horas),
      fila_mais_antiga_horas: numero(r.fila_mais_antiga_horas),
      cobrancas_7d: Number(r.cobrancas_7d) || 0,
      na_central: Number(r.na_central) || 0,
      legado_abertas: Number(r.legado_abertas) || 0,
    }));
  } catch (e) {
    console.warn('[painel_regioes]', e);
    return painelRegioesVazio();
  }
}

/** Cobra a regional. Devolve quantas O.S. ganharam histórico; lança Error se não der certo. */
export async function registrarCobrancaRegiao(
  regiaoId: number,
  texto: string,
  autorNome = 'Central'
): Promise<number> {
  const t = (texto || '').trim();
  if (!t) throw new Error('Escreva a mensagem da cobrança.');
  if (t.length > 500) throw new Error('A mensagem pode ter no máximo 500 caracteres.');

  if (isSupabaseConfigured) {
    const { data, error } = await (supabase as any).rpc('registrar_cobranca_regiao', {
      p_regiao: regiaoId,
      p_texto: t,
    });
    if (error) throw new Error(error.message || 'Não foi possível registrar a cobrança.');
    return Number(data) || 0;
  }
  try {
    const lista = lerCobrancasDemo();
    lista.push({
      id: Date.now(),
      regiao_id: regiaoId,
      autor_nome: autorNome,
      texto: t,
      qtd_os: 0,
      created_at: new Date().toISOString(),
    });
    localStorage.setItem(CHAVE_COBRANCAS_DEMO, JSON.stringify(lista));
  } catch {
    // modo demonstração: sem armazenamento, só não guarda
  }
  return 0;
}

/** Últimas cobranças (da região, ou de todas se não informar). Nunca lança. */
export async function carregarCobrancasRegiao(regiaoId?: number, limite = 10): Promise<CobrancaRegiao[]> {
  if (!isSupabaseConfigured) {
    return lerCobrancasDemo()
      .filter((x) => !regiaoId || x.regiao_id === regiaoId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limite);
  }
  try {
    const { data, error } = await (supabase as any).rpc('cobrancas_da_regiao', {
      p_regiao: regiaoId ?? null,
      p_limite: limite,
    });
    if (error) {
      console.warn('[cobrancas_da_regiao]', error.message);
      return [];
    }
    return (data as CobrancaRegiao[]) || [];
  } catch {
    return [];
  }
}

/** Envia à regional as O.S. Pendentes cujo bairro já tem região. Devolve quantas; lança Error se falhar. */
export async function rotearPendentesSugeridos(): Promise<number> {
  // Demonstração: os bairros não têm região, então não há o que rotear
  if (!isSupabaseConfigured) return 0;
  const { data, error } = await (supabase as any).rpc('rotear_pendentes_sugeridos');
  if (error) throw new Error(error.message || 'Não foi possível rotear os pendentes.');
  return Number(data) || 0;
}
