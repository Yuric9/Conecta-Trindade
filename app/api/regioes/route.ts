import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { requireStaff } from '@/lib/supabase/server-auth';
import {
  REGIOES_PADRAO,
  bairrosDoCronograma,
  ehRegiaoId,
  kmlParaContorno,
  normalizarBairro,
  regiaoPadraoDoSetor,
  setoresNormalizadosPorRegiao,
  type Bairro,
  type Regiao,
} from '@/lib/regioes';

/**
 * Regiões de Zeladoria Urbana e bairros (tabelas regioes e bairros).
 *  - GET: lista pública das 4 regiões e dos bairros.
 *  - PUT { tipo: 'regiao', id, nome, secretarioNome, telefone }: altera uma região (admin).
 *  - PUT { tipo: 'bairro', id?, nome, regiaoId, ativo }: cria ou altera um bairro (admin).
 *  - PUT { tipo: 'contorno', id, kml }: grava o desenho da região no mapa; kml null apaga (admin).
 *  - DELETE ?id=...: apaga um bairro (admin).
 *  - POST { acao: 'definir_regiao', ids, regiaoId }: muda a região de vários bairros (admin).
 *  - POST { acao: 'importar_cronograma' }: cadastra os bairros do cronograma de coleta (admin).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Modo demonstração (sem Supabase): dados em memória do servidor
let memRegioes: Regiao[] = REGIOES_PADRAO.map((r) => ({ ...r }));
let memBairros: Bairro[] = [];

const erro = (status: number, mensagem: string) =>
  NextResponse.json({ success: false, error: mensagem }, { status });

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

const paraRegiao = (l: any): Regiao => ({
  id: l.id,
  nome: l.nome,
  secretarioNome: l.secretario_nome ?? null,
  telefone: l.telefone ?? null,
  contorno: l.contorno ?? null,
});

const paraBairro = (l: any): Bairro => ({
  id: l.id,
  nome: l.nome,
  regiaoId: l.regiao_id ?? null,
  ativo: l.ativo !== false,
});

/** regiaoId do corpo: 1 a 4, ou null (sem região). undefined = valor inválido. */
function lerRegiaoId(v: unknown): Bairro['regiaoId'] | undefined {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  return ehRegiaoId(n) ? n : undefined;
}

const ehNomeRepetido = (e: any) => e?.code === '23505';

// Banco ainda sem a migration 20261208000004 (coluna contorno)
const faltaContorno = (e: any) =>
  (e?.code === 'PGRST204' || e?.code === '42703') && /contorno/.test(String(e?.message ?? ''));

const COLUNAS_REGIAO = 'id, nome, secretario_nome, telefone';

export async function GET() {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ success: true, regioes: memRegioes, bairros: memBairros, source: 'memory' });
  }
  const lerRegioes = (colunas: string) => (supabase.from('regioes') as any).select(colunas).order('id');
  let [r, b] = await Promise.all([
    lerRegioes(`${COLUNAS_REGIAO}, contorno`),
    (supabase.from('bairros') as any).select('id, nome, regiao_id, ativo').order('nome'),
  ]);
  if (r.error && faltaContorno(r.error)) r = await lerRegioes(COLUNAS_REGIAO);
  if (r.error || b.error) {
    console.error('[API Regiões] erro ao listar:', r.error || b.error);
    return erro(500, 'Não foi possível carregar as regiões e os bairros.');
  }
  return NextResponse.json({
    success: true,
    regioes: (r.data || []).map(paraRegiao),
    bairros: (b.data || []).map(paraBairro),
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireStaff(req, { adminOnly: true });
  if ('response' in auth) return auth.response;

  const body = await req.json().catch(() => null);
  if (!body) return erro(400, 'Dados inválidos.');

  // ---- Região ----
  if (body.tipo === 'regiao') {
    const id = Number(body.id);
    if (!ehRegiaoId(id)) return erro(400, 'Região inválida.');
    const nome = texto(body.nome, 80);
    if (nome.length < 3) return erro(400, 'Informe o nome da região.');
    const regiao: Regiao = {
      id,
      nome,
      secretarioNome: texto(body.secretarioNome, 120) || null,
      telefone: texto(body.telefone, 40) || null,
    };

    if (!auth.client) {
      memRegioes = memRegioes.map((r) => (r.id === id ? regiao : r));
      return NextResponse.json({ success: true, regiao });
    }
    const { data, error } = await (auth.client.from('regioes') as any)
      .update({ nome: regiao.nome, secretario_nome: regiao.secretarioNome, telefone: regiao.telefone })
      .eq('id', id)
      .select(COLUNAS_REGIAO)
      .single();
    if (error) {
      console.error('[API Regiões] erro ao salvar região:', error);
      return erro(500, 'Não foi possível salvar a região.');
    }
    return NextResponse.json({ success: true, regiao: paraRegiao(data) });
  }

  // ---- Desenho da região no mapa (KML do Google Earth) ----
  if (body.tipo === 'contorno') {
    const id = Number(body.id);
    if (!ehRegiaoId(id)) return erro(400, 'Região inválida.');
    let contorno = null;
    if (body.kml !== null) {
      if (typeof body.kml !== 'string' || body.kml.length > 5_000_000) return erro(400, 'Envie o arquivo KML da região.');
      try {
        contorno = kmlParaContorno(body.kml);
      } catch (e) {
        return erro(400, e instanceof Error ? e.message : 'Arquivo KML inválido.');
      }
    }

    if (!auth.client) {
      memRegioes = memRegioes.map((r) => (r.id === id ? { ...r, contorno } : r));
      return NextResponse.json({ success: true, regiao: memRegioes.find((r) => r.id === id) });
    }
    const { data, error } = await (auth.client.from('regioes') as any)
      .update({ contorno })
      .eq('id', id)
      .select(`${COLUNAS_REGIAO}, contorno`)
      .single();
    if (error) {
      if (faltaContorno(error)) return erro(500, 'O banco ainda não tem o desenho das regiões: aplique a migration 20261208000004.');
      console.error('[API Regiões] erro ao salvar contorno:', error);
      return erro(500, 'Não foi possível salvar o desenho da região.');
    }
    return NextResponse.json({ success: true, regiao: paraRegiao(data) });
  }

  // ---- Bairro ----
  if (body.tipo === 'bairro') {
    const id = body.id ? String(body.id) : null;
    if (id && !UUID.test(id)) return erro(400, 'Bairro inválido.');
    const nome = texto(body.nome, 120);
    if (nome.length < 2) return erro(400, 'Informe o nome do bairro.');
    const regiaoId = lerRegiaoId(body.regiaoId);
    if (regiaoId === undefined) return erro(400, 'Região inválida.');
    const ativo = body.ativo !== false;

    if (!auth.client) {
      const chave = normalizarBairro(nome);
      if (memBairros.some((b) => b.id !== id && normalizarBairro(b.nome) === chave)) {
        return erro(409, 'Já existe um bairro com esse nome.');
      }
      const bairro: Bairro = { id: id || randomUUID(), nome, regiaoId, ativo };
      memBairros = id ? memBairros.map((b) => (b.id === id ? bairro : b)) : [...memBairros, bairro];
      return NextResponse.json({ success: true, bairro });
    }

    const linha = { nome, regiao_id: regiaoId, ativo };
    const consulta = id
      ? (auth.client.from('bairros') as any).update(linha).eq('id', id)
      : (auth.client.from('bairros') as any).insert(linha);
    const { data, error } = await consulta.select('id, nome, regiao_id, ativo').single();
    if (error) {
      if (ehNomeRepetido(error)) return erro(409, 'Já existe um bairro com esse nome.');
      if (error.code === 'PGRST116') return erro(404, 'Bairro não encontrado.');
      console.error('[API Regiões] erro ao salvar bairro:', error);
      return erro(500, 'Não foi possível salvar o bairro.');
    }
    return NextResponse.json({ success: true, bairro: paraBairro(data) });
  }

  return erro(400, 'Tipo de cadastro desconhecido.');
}

export async function DELETE(req: NextRequest) {
  const auth = await requireStaff(req, { adminOnly: true });
  if ('response' in auth) return auth.response;

  const id = new URL(req.url).searchParams.get('id') || '';
  if (!UUID.test(id)) return erro(400, 'Bairro inválido.');

  if (!auth.client) {
    memBairros = memBairros.filter((b) => b.id !== id);
    return NextResponse.json({ success: true });
  }
  const { error } = await (auth.client.from('bairros') as any).delete().eq('id', id);
  if (error) {
    console.error('[API Regiões] erro ao apagar bairro:', error);
    return erro(500, 'Não foi possível apagar o bairro.');
  }
  return NextResponse.json({ success: true });
}

export async function POST(req: NextRequest) {
  const auth = await requireStaff(req, { adminOnly: true });
  if ('response' in auth) return auth.response;

  const body = await req.json().catch(() => null);

  // ---- Muda a região de vários bairros de uma vez ----
  if (body?.acao === 'definir_regiao') {
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).filter((i: string) => UUID.test(i)) : [];
    if (ids.length === 0 || ids.length > 500) return erro(400, 'Selecione os bairros.');
    const regiaoId = lerRegiaoId(body.regiaoId);
    if (regiaoId === undefined) return erro(400, 'Região inválida.');

    if (!auth.client) {
      memBairros = memBairros.map((b) => (ids.includes(b.id) ? { ...b, regiaoId } : b));
      return NextResponse.json({ success: true, alterados: ids.length });
    }
    const { error, count } = await (auth.client.from('bairros') as any)
      .update({ regiao_id: regiaoId }, { count: 'exact' })
      .in('id', ids);
    if (error) {
      console.error('[API Regiões] erro ao definir região:', error);
      return erro(500, 'Não foi possível mudar a região dos bairros.');
    }
    return NextResponse.json({ success: true, alterados: count ?? ids.length });
  }

  // ---- Importa os bairros do cronograma de coleta (só os que ainda não existem) ----
  if (body?.acao === 'importar_cronograma') {
    const nomes = bairrosDoCronograma();

    if (!auth.client) {
      const existentes = new Set(memBairros.map((b) => normalizarBairro(b.nome)));
      const novos = nomes.filter((n) => !existentes.has(normalizarBairro(n)));
      memBairros = [
        ...memBairros.map((b) => (b.regiaoId ? b : { ...b, regiaoId: regiaoPadraoDoSetor(b.nome) })),
        ...novos.map((nome) => ({ id: randomUUID(), nome, regiaoId: regiaoPadraoDoSetor(nome), ativo: true })),
      ];
      return NextResponse.json({ success: true, importados: novos.length });
    }

    const { data: atuais, error: erroLer } = await (auth.client.from('bairros') as any).select('nome_normalizado');
    if (erroLer) {
      console.error('[API Regiões] erro ao ler bairros:', erroLer);
      return erro(500, 'Não foi possível importar os bairros.');
    }
    const existentes = new Set((atuais || []).map((l: any) => l.nome_normalizado));
    const novos = nomes.filter((n) => !existentes.has(normalizarBairro(n)));
    if (novos.length > 0) {
      // Se outro admin cadastrou o mesmo bairro no meio do caminho, ele é ignorado em vez de falhar tudo
      const { error } = await (auth.client.from('bairros') as any).upsert(
        novos.map((nome) => ({ nome, regiao_id: regiaoPadraoDoSetor(nome) })),
        { onConflict: 'nome_normalizado', ignoreDuplicates: true }
      );
      if (error) {
        console.error('[API Regiões] erro ao importar:', error);
        return erro(500, 'Não foi possível importar os bairros.');
      }
    }
    // Setores já cadastrados e ainda sem região recebem a região do mapa.
    // Quem já tem região (escolhida pelo admin) não muda.
    for (const { regiaoId, nomes } of setoresNormalizadosPorRegiao()) {
      const { error } = await (auth.client.from('bairros') as any)
        .update({ regiao_id: regiaoId })
        .is('regiao_id', null)
        .in('nome_normalizado', nomes);
      if (error) {
        console.error('[API Regiões] erro ao definir região padrão:', error);
        return erro(500, 'Os bairros foram importados, mas não foi possível definir as regiões.');
      }
    }
    return NextResponse.json({ success: true, importados: novos.length });
  }

  return erro(400, 'Ação desconhecida.');
}
