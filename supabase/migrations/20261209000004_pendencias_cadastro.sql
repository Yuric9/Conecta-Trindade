-- =====================================================================
-- Pendências do cadastro (só o admin)
--
-- O que falta para o roteamento regional funcionar de verdade: bairros
-- sem região, região sem secretário, sem equipe ou sem coordenador, e
-- O.S. paradas na central por bairro desconhecido. Aparece em
-- "Visão geral" para o admin resolver antes do teste.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.pendencias_cadastro()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resultado jsonb;
BEGIN
  IF (SELECT public.meu_papel_os()) IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Apenas o administrador vê as pendências do cadastro';
  END IF;

  SELECT jsonb_build_object(
    'bairros_total', (SELECT count(*) FROM public.bairros WHERE ativo),
    'bairros_sem_regiao', (SELECT count(*) FROM public.bairros WHERE ativo AND regiao_id IS NULL),
    -- O.S. na central cujo bairro não está cadastrado (ou não tem região)
    'os_central_sem_regiao', (
      SELECT count(*) FROM public.chamados c
      LEFT JOIN public.bairros b ON b.id = c.bairro_id
      WHERE c.status = 'Pendente' AND (c.bairro_id IS NULL OR b.regiao_id IS NULL)
    ),
    'regioes', (
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id,
        'nome', r.nome,
        'secretario', r.secretario_nome IS NOT NULL AND btrim(r.secretario_nome) <> '',
        'equipe', (SELECT count(*) FROM public.profiles p
                   WHERE p.regiao_id = r.id AND public.papel_os(p.id) = 'secretaria'),
        'coordenadores', (SELECT count(*) FROM public.profiles p
                          WHERE p.regiao_id = r.id AND public.papel_os(p.id) = 'coordenador'),
        'bairros', (SELECT count(*) FROM public.bairros b WHERE b.ativo AND b.regiao_id = r.id),
        'contorno', r.contorno IS NOT NULL
      ) ORDER BY r.id)
      FROM public.regioes r
    )
  ) INTO resultado;

  RETURN resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.pendencias_cadastro() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pendencias_cadastro() TO authenticated;
