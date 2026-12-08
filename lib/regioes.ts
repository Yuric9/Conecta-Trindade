/**
 * Regiões de Zeladoria Urbana e bairros.
 *
 * PLC nº 3/2026, art. 24, § 1º: uma Secretaria Executiva de Zeladoria
 * Urbana para cada Região (1 a 4). Os bairros de cada região saem por
 * decreto, por isso um bairro pode ficar sem região (regiaoId = null).
 */
import { CRONOGRAMA_OFICIAL_TRINDADE } from '@/lib/rsu-schedule';

export type RegiaoId = 1 | 2 | 3 | 4;
export const REGIAO_IDS: RegiaoId[] = [1, 2, 3, 4];

export interface Regiao {
  id: RegiaoId;
  nome: string;
  secretarioNome: string | null;
  telefone: string | null;
}

export interface Bairro {
  id: string;
  nome: string;
  regiaoId: RegiaoId | null;
  ativo: boolean;
}

/** Cor de cada região nas telas */
export const COR_REGIAO: Record<RegiaoId, { fundo: string; texto: string; borda: string }> = {
  1: { fundo: 'bg-sky-50', texto: 'text-sky-800', borda: 'border-sky-200' },
  2: { fundo: 'bg-amber-50', texto: 'text-amber-800', borda: 'border-amber-200' },
  3: { fundo: 'bg-violet-50', texto: 'text-violet-800', borda: 'border-violet-200' },
  4: { fundo: 'bg-rose-50', texto: 'text-rose-800', borda: 'border-rose-200' },
};

/** Bairro de referência de cada região (1 = Centro, com o cemitério). */
const REFERENCIA_REGIAO: Record<RegiaoId, string> = {
  1: 'Centro',
  2: 'Monte Sinay',
  3: 'Pontakayana',
  4: 'Dona Íris',
};

export const REGIOES_PADRAO: Regiao[] = REGIAO_IDS.map((id) => ({
  id,
  nome: `Região ${id} – ${REFERENCIA_REGIAO[id]}`,
  secretarioNome: null,
  telefone: null,
}));

export const ehRegiaoId = (v: unknown): v is RegiaoId => REGIAO_IDS.includes(v as RegiaoId);

/**
 * Mesma regra da coluna `bairros.nome_normalizado` do banco:
 * minúsculo, sem acento e com espaços simples.
 */
export function normalizarBairro(nome: string): string {
  return nome
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const ROMANOS = /^(ii|iii|iv|vi|vii|viii|ix|xi|xii)$/; // "i", "v" e "x" ficam de fora: podem ser palavras

/** "VILA SÃO COTTOLENGO" → "Vila São Cottolengo" */
export function nomeBairroLegivel(nome: string): string {
  return nome
    .replace(/\(.*?\)/g, ' ') // tira observações entre parênteses
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .split(' ')
    .map((p, i) => {
      if (ROMANOS.test(p)) return p.toUpperCase(); // "ii" → "II"
      if (i > 0 && MINUSCULAS.has(p)) return p;
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .join(' ');
}

/** Bairros do cronograma de coleta de lixo, sem repetição, para importar como ponto de partida */
export function bairrosDoCronograma(): string[] {
  const vistos = new Map<string, string>();
  for (const item of CRONOGRAMA_OFICIAL_TRINDADE) {
    const nome = nomeBairroLegivel(item.bairro);
    if (nome.length < 2) continue;
    const chave = normalizarBairro(nome);
    if (!vistos.has(chave)) vistos.set(chave, nome);
  }
  for (const nome of Object.values(SETORES_FORA_DO_CRONOGRAMA)) {
    const chave = normalizarBairro(nome);
    if (!vistos.has(chave)) vistos.set(chave, nome);
  }
  return Array.from(vistos.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Setores que não aparecem no cronograma de coleta, mas já têm região conhecida. */
const SETORES_FORA_DO_CRONOGRAMA = { donaIris: 'Conjunto Dona Iris' };

/**
 * Região de cada setor, tirada dos desenhos das 4 regiões no mapa.
 * Regra: o setor nunca é dividido; o setor inteiro pertence a uma região.
 * Aqui só os setores que estão claramente dentro de um desenho. Os
 * demais o admin define na aba Regiões.
 */
const SETORES_POR_REGIAO: Record<RegiaoId, string[]> = {
  1: [
    'Setor Central', 'Bairro Santuario', 'Setor Sul', 'Setor Sul - Parte Batalhão',
    'Setor Ana Rosa', 'Ana Rosa', 'Vila dos Sonhos', 'Jardim Imperial II',
    // Pela leitura das imagens (sobre a linha da divisa ou na faixa leste); o admin ajusta se preciso
    'Vila Pai Eterno', 'Jardim Imperial - Baixada Castori', 'Garavelo I, II',
  ],
  2: [
    'Setor Monte Sinai', 'Samarah', 'Setor Chacara Santa Luzia', 'Chacara Santa Luzia',
    // Pela leitura das imagens (ao norte da rodovia); o admin ajusta se preciso
    'Jardim Imperial - Norte Rodovia', 'Jardim Decolores', 'Chacara Decolores',
    'Setor Bela Vista', 'Chacara Cristo Redentor',
  ],
  3: [
    'Setor Pontakayana', 'Setor Cristina', 'Setor Cristina II', 'Setor Cristina II Expansão',
    'Jardim Marista', 'Setor Morada do Bosque', 'Setor Barcelos', 'Residencial Araguaia',
    'Setor California', 'Residencial Solar Embauba', 'Jardim Scala', 'Loteamento Scala',
    'Residencial Maria Monteiro', 'Maria Monteiro',
  ],
  4: [
    // Maysa: só os setores Maysa (I), II e III; os outros nomes do cronograma são referências da coleta
    'Setor Palmares', SETORES_FORA_DO_CRONOGRAMA.donaIris, 'Maysa', 'Maysa II', 'Maysa III',
    // Pela leitura das imagens; o admin ajusta se preciso
    'Jardim Ipanema', 'Setor dos Bandeirantes',
  ],
};

const REGIAO_POR_SETOR = new Map<string, RegiaoId>(
  REGIAO_IDS.flatMap((id) => SETORES_POR_REGIAO[id].map((nome) => [normalizarBairro(nome), id] as const))
);

/** Região conhecida do setor pelo mapa, ou null quando o admin ainda precisa definir. */
export function regiaoPadraoDoSetor(nome: string): RegiaoId | null {
  return REGIAO_POR_SETOR.get(normalizarBairro(nome)) ?? null;
}

/** Nomes (normalizados) dos setores de cada região, para preencher no banco. */
export function setoresNormalizadosPorRegiao(): Array<{ regiaoId: RegiaoId; nomes: string[] }> {
  return REGIAO_IDS.map((regiaoId) => ({
    regiaoId,
    nomes: SETORES_POR_REGIAO[regiaoId].map(normalizarBairro),
  }));
}
