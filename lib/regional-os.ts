/**
 * Ações da regional (Zeladoria Urbana) sobre a O.S.
 *
 * Com o banco: regional_devolver_os() confere se a O.S. é da região da pessoa
 * e grava o motivo no histórico. Modo demonstração: muda o chamado guardado
 * no navegador. Devolve null se deu certo ou a mensagem de erro.
 */
import { supabase, isSupabaseConfigured, getStoredChamadosList, saveStoredChamadoItem } from '@/lib/supabase/client';

export async function devolverACentral(chamadoId: string, motivo: string): Promise<void> {
  const texto = (motivo || '').trim();
  if (!texto) throw new Error('Informe por que a O.S. está voltando para a central.');
  if (texto.length > 500) throw new Error('O motivo pode ter no máximo 500 caracteres.');

  if (isSupabaseConfigured) {
    const { error } = await (supabase as any).rpc('regional_devolver_os', {
      p_chamado: chamadoId,
      p_motivo: texto,
    });
    if (error) throw new Error(error.message || 'Não foi possível devolver a O.S. à central.');
    return;
  }

  try {
    const os = getStoredChamadosList().find((c: any) => c.id === chamadoId);
    if (!os) throw new Error('O.S. não encontrada.');
    saveStoredChamadoItem({
      id: chamadoId,
      status: 'Pendente',
      regiao_id: null,
      na_secretaria_em: null,
      coordenador_id: null,
    });
  } catch (e: any) {
    throw new Error(e?.message || 'Não foi possível devolver a O.S. neste navegador.');
  }
}
