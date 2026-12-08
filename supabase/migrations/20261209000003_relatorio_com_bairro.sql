-- =====================================================================
-- Relatório com o bairro de cada O.S.
--
-- Para o relatório da gestão mostrar "bairros que mais pedem". Mesmo
-- alcance de antes (admin e central veem tudo; a regional, só a sua).
-- =====================================================================

DROP FUNCTION IF EXISTS public.relatorio_os_dados(TIMESTAMPTZ, TIMESTAMPTZ);
CREATE FUNCTION public.relatorio_os_dados(p_inicio TIMESTAMPTZ, p_fim TIMESTAMPTZ)
RETURNS TABLE (
  id UUID,
  categoria_servico VARCHAR,
  endereco TEXT,
  status status_chamado,
  created_at TIMESTAMPTZ,
  sla_limite TIMESTAMPTZ,
  encaminhado_em TIMESTAMPTZ,
  executado_em TIMESTAMPTZ,
  concluido_em TIMESTAMPTZ,
  coordenador_id UUID,
  cobrancas INTEGER,
  regiao_id SMALLINT,
  bairro TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, c.categoria_servico, c.endereco, c.status, c.created_at, c.sla_limite,
         c.encaminhado_em, c.executado_em, c.concluido_em, c.coordenador_id, c.cobrancas,
         c.regiao_id,
         -- Nome do bairro cadastrado; se não houver, o que o cidadão digitou
         COALESCE(b.nome, NULLIF(btrim(c.bairro), '')) AS bairro
  FROM public.chamados c
  LEFT JOIN public.bairros b ON b.id = c.bairro_id
  WHERE (
      (SELECT public.meu_papel_os()) IN ('admin', 'central')
      OR (
        (SELECT public.meu_papel_os()) = 'secretaria'
        AND c.regiao_id IS NOT DISTINCT FROM (SELECT public.minha_regiao_os())
      )
    )
    AND c.created_at >= p_inicio
    AND c.created_at < p_fim
  ORDER BY c.created_at
  LIMIT 20000;
$$;

REVOKE ALL ON FUNCTION public.relatorio_os_dados(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.relatorio_os_dados(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
