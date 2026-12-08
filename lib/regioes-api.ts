/** Regiões e bairros, lidos e gravados no banco via /api/regioes. */
import { authHeaders } from '@/lib/auth-headers';
import type { Bairro, Regiao, RegiaoId } from '@/lib/regioes';

async function resposta(res: Response, mensagemPadrao: string) {
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.error || mensagemPadrao);
  return data;
}

async function enviar(method: 'PUT' | 'POST', corpo: unknown, mensagemPadrao: string) {
  const res = await fetch('/api/regioes', {
    method,
    headers: await authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(corpo),
  });
  return resposta(res, mensagemPadrao);
}

export async function carregarRegioes(): Promise<{ regioes: Regiao[]; bairros: Bairro[] }> {
  const res = await fetch('/api/regioes', { cache: 'no-store' });
  const data = await resposta(res, 'Não foi possível carregar as regiões e os bairros.');
  return { regioes: data.regioes, bairros: data.bairros };
}

export async function salvarRegiao(regiao: Regiao): Promise<Regiao> {
  const data = await enviar('PUT', { tipo: 'regiao', ...regiao }, 'Não foi possível salvar a região.');
  return data.regiao;
}

/** Grava o desenho da região (texto do arquivo KML); null apaga o desenho. */
export async function salvarContornoRegiao(id: RegiaoId, kml: string | null): Promise<Regiao> {
  const data = await enviar('PUT', { tipo: 'contorno', id, kml }, 'Não foi possível salvar o desenho da região.');
  return data.regiao;
}

export async function salvarBairro(bairro: Omit<Bairro, 'id'> & { id?: string }): Promise<Bairro> {
  const data = await enviar('PUT', { tipo: 'bairro', ...bairro }, 'Não foi possível salvar o bairro.');
  return data.bairro;
}

export async function apagarBairro(id: string): Promise<void> {
  const res = await fetch(`/api/regioes?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: await authHeaders(),
  });
  await resposta(res, 'Não foi possível apagar o bairro.');
}

/** Devolve quantos bairros foram alterados */
export async function definirRegiaoDosBairros(ids: string[], regiaoId: RegiaoId | null): Promise<number> {
  const data = await enviar('POST', { acao: 'definir_regiao', ids, regiaoId }, 'Não foi possível mudar a região dos bairros.');
  return data.alterados;
}

export async function importarBairrosDoCronograma(): Promise<number> {
  const data = await enviar('POST', { acao: 'importar_cronograma' }, 'Não foi possível importar os bairros.');
  return data.importados;
}
