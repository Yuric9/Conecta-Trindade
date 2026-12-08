import { NextResponse } from 'next/server';
import { clienteAdminSupabase } from '@/lib/supabase/server-admin';
import { enviarAvisosPendentes } from '@/lib/avisos-email';

/**
 * Envia os avisos por e-mail que estão na fila do banco.
 *
 * O próprio banco chama esta rota logo depois de pôr um aviso na fila
 * (pg_net), e a rotina diária chama de novo para o que sobrou. Ela não
 * recebe dados: só esvazia a fila, que fica no banco e só o servidor lê.
 * Por isso pode ser chamada sem senha; no máximo envia mais cedo o que já
 * ia ser enviado.
 */
export const dynamic = 'force-dynamic';

async function processar() {
  const admin = clienteAdminSupabase();
  if (!admin) return NextResponse.json({ success: true, enviados: 0, motivo: 'sem_chave_servidor' });
  try {
    const r = await enviarAvisosPendentes(admin);
    return NextResponse.json({ success: true, ...r });
  } catch (e) {
    console.error('[notificacoes] falha ao enviar avisos:', e);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const POST = processar;
export const GET = processar;
