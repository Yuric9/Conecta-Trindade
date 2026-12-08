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

/** Desenho da região no mapa (GeoJSON, coordenadas [lng, lat]). */
export interface ContornoRegiao {
  type: 'MultiPolygon';
  coordinates: number[][][][];
}

export interface Regiao {
  id: RegiaoId;
  nome: string;
  secretarioNome: string | null;
  telefone: string | null;
  contorno?: ContornoRegiao | null;
}

export interface Bairro {
  id: string;
  nome: string;
  regiaoId: RegiaoId | null;
  ativo: boolean;
}

/** Cor de cada região no mapa (mesmos tons das telas) */
export const COR_MAPA_REGIAO: Record<RegiaoId, string> = {
  1: '#0284c7',
  2: '#d97706',
  3: '#7c3aed',
  4: '#e11d48',
};

/** Cor de cada região nas telas */
export const COR_REGIAO: Record<RegiaoId, { fundo: string; texto: string; borda: string }> = {
  1: { fundo: 'bg-sky-50', texto: 'text-sky-800', borda: 'border-sky-200' },
  2: { fundo: 'bg-amber-50', texto: 'text-amber-800', borda: 'border-amber-200' },
  3: { fundo: 'bg-violet-50', texto: 'text-violet-800', borda: 'border-violet-200' },
  4: { fundo: 'bg-rose-50', texto: 'text-rose-800', borda: 'border-rose-200' },
};

/** Bairro de referência de cada região (1 = Centro, com o cemitério). Só para consulta: na tela aparece "Regional N". */
export const REFERENCIA_REGIAO: Record<RegiaoId, string> = {
  1: 'Centro',
  2: 'Monte Sinay',
  3: 'Pontakayana',
  4: 'Dona Íris',
};

export const REGIOES_PADRAO: Regiao[] = REGIAO_IDS.map((id) => ({
  id,
  nome: `Regional ${id}`,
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

/**
 * Lê o arquivo KML do Google Earth (ou My Maps) e devolve o desenho da
 * região. Aceita polígonos e também caminhos fechados ("Caminho ou
 * polígono"). Só o contorno externo de cada polígono é usado.
 * Lança Error com mensagem para o admin quando o arquivo não serve.
 */
export function kmlParaContorno(kml: string): ContornoRegiao {
  const blocos: string[] = [];
  const poligonos = kml.match(/<Polygon[\s>][\s\S]*?<\/Polygon>/gi) || [];
  for (const p of poligonos) {
    const externo = p.match(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i);
    if (externo) blocos.push(externo[1]);
  }
  if (blocos.length === 0) {
    // Sem <Polygon>: usa caminhos (LineString) e anéis soltos
    const linhas = kml.match(/<(LineString|LinearRing)[\s>][\s\S]*?<\/\1>/gi) || [];
    for (const l of linhas) {
      const c = l.match(/<coordinates>([\s\S]*?)<\/coordinates>/i);
      if (c) blocos.push(c[1]);
    }
  }

  const coordinates: number[][][][] = [];
  for (const bloco of blocos) {
    const anel: number[][] = [];
    for (const trio of bloco.trim().split(/\s+/)) {
      const [lng, lat] = trio.split(',').map(Number);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      // Trindade fica perto de -16,6 / -49,5: rejeita pontos de outro lugar
      if (lat < -17.5 || lat > -15.5 || lng < -50.5 || lng > -48.5) {
        throw new Error('O desenho tem pontos fora de Trindade. Confira o arquivo KML.');
      }
      anel.push([Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]);
    }
    if (anel.length < 3) continue;
    const [p0, pn] = [anel[0], anel[anel.length - 1]];
    if (p0[0] !== pn[0] || p0[1] !== pn[1]) anel.push([...p0]); // fecha o desenho
    coordinates.push([anel]);
  }

  if (coordinates.length === 0) {
    throw new Error('Não encontrei nenhum desenho no arquivo. Exporte a região como KML no Google Earth.');
  }
  const pontos = coordinates.reduce((t, p) => t + p[0].length, 0);
  if (pontos > 20000) throw new Error('O desenho tem pontos demais. Simplifique o contorno e envie de novo.');
  return { type: 'MultiPolygon', coordinates };
}

/** O ponto (GPS da O.S.) está dentro do desenho da região? */
export function pontoNoContorno(lat: number, lng: number, contorno: ContornoRegiao): boolean {
  return contorno.coordinates.some(([anel]) => {
    let dentro = false;
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const [xi, yi] = anel[i];
      const [xj, yj] = anel[j];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  });
}
