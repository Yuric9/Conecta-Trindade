// @ts-nocheck (importa com extensão .ts para rodar com node --experimental-strip-types)
/**
 * Testa papelOS/escopoOS (espelho de papel_os() no banco).
 * Rodar: node --experimental-strip-types scripts/testar-papeis.ts   (ou npx tsx scripts/testar-papeis.ts)
 */
import { papelOS, escopoOS, nomePapel } from '../lib/os-status.ts';

type Caso = [string, { role: string; secretaria: string | null; regiao_id: number | null }, string | null, string];

const casos: Caso[] = [
  ['admin', { role: 'admin', secretaria: null, regiao_id: null }, 'admin', 'todas'],
  ['coordenador com região', { role: 'coordenador', secretaria: null, regiao_id: 2 }, 'coordenador', 'nenhum'],
  ['gestor com região', { role: 'gestor', secretaria: 'INFRAESTRUTURA', regiao_id: 3 }, 'secretaria', 'regiao'],
  ['gestor sem região (legado)', { role: 'gestor', secretaria: 'INFRAESTRUTURA', regiao_id: null }, 'secretaria', 'legado'],
  ['atendente sem lotação, sem região', { role: 'atendente', secretaria: null, regiao_id: null }, 'central', 'todas'],
  ['atendente INFRAESTRUTURA, sem região', { role: 'atendente', secretaria: 'INFRAESTRUTURA', regiao_id: null }, 'secretaria', 'legado'],
  ['atendente com região (precedência)', { role: 'atendente', secretaria: null, regiao_id: 1 }, 'secretaria', 'regiao'],
  ['atendente TODAS sem região', { role: 'atendente', secretaria: 'TODAS', regiao_id: null }, 'central', 'todas'],
  ['fiscal sem lotação, sem região', { role: 'fiscal', secretaria: null, regiao_id: null }, 'central', 'todas'],
  ['fiscal INFRAESTRUTURA, região 4', { role: 'fiscal', secretaria: 'INFRAESTRUTURA', regiao_id: 4 }, 'secretaria', 'regiao'],
  ['fiscal TODAS com região 2 (precedência)', { role: 'fiscal', secretaria: 'TODAS', regiao_id: 2 }, 'secretaria', 'regiao'],
  ['cidadão', { role: 'cidadao', secretaria: null, regiao_id: null }, null, 'nenhum'],
];

let falhas = 0;
for (const [nome, perfil, papelEsperado, escopoEsperado] of casos) {
  const papel = papelOS({ ...perfil, status: 'ativo' });
  const escopo = escopoOS({ ...perfil, status: 'ativo' });
  const ok = papel === papelEsperado && escopo.tipo === escopoEsperado;
  if (!ok) falhas++;
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${nome}: papel=${papel} escopo=${escopo.tipo}${escopo.regiaoId ? ':' + escopo.regiaoId : ''} | ${nomePapel({ ...perfil, status: 'ativo' })}`);
}

// inativo não tem papel
const inativo = papelOS({ role: 'admin', status: 'inativo' });
if (inativo !== null) { falhas++; console.log('FALHA inativo deveria ser null'); } else console.log('OK   inativo: null');

console.log(falhas ? `\n${falhas} falha(s)` : `\nTodos os ${casos.length + 1} casos passaram`);
process.exit(falhas ? 1 : 0);
