-- =====================================================================
-- O.S. roteada parada na fila da regional conta como atrasada
--
-- A O.S. que cai sozinha na regional (status "Na Secretaria") ainda não
-- tem prazo: o prazo só é definido quando a regional encaminha ao
-- coordenador. Antes, por isso, ela nunca aparecia como atrasada no
-- painel das regiões, por mais tempo que ficasse parada.
--
-- Agora vale a mesma regra da cobrança (registrar_cobranca_regiao):
-- parada na fila há mais de 24 horas conta como atrasada.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.painel_regioes()
RETURNS TABLE (
  regiao_id SMALLINT,
  nome TEXT,
  secretario_nome TEXT,
  abertas INTEGER,
  na_fila INTEGER,
  com_coordenador INTEGER,
  aguardando INTEGER,
  atrasadas INTEGER,
  sem_prazo INTEGER,
  concluidas_30d INTEGER,
  concluidas_no_prazo_30d INTEGER,
  pct_no_prazo_30d NUMERIC,
  tempo_medio_conclusao_horas NUMERIC,
  tempo_medio_fila_horas NUMERIC,
  fila_mais_antiga_horas NUMERIC,
  ultima_cobranca TIMESTAMPTZ,
  ultima_cobranca_por TEXT,
  cobrancas_7d INTEGER,
  na_central INTEGER,
  legado_abertas INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.*
  FROM (
    SELECT
      r.id AS regiao_id,
      r.nome,
      r.secretario_nome,
      COALESCE(n.abertas, 0) AS abertas,
      COALESCE(n.na_fila, 0) AS na_fila,
      COALESCE(n.com_coordenador, 0) AS com_coordenador,
      COALESCE(n.aguardando, 0) AS aguardando,
      COALESCE(n.atrasadas, 0) AS atrasadas,
      COALESCE(n.sem_prazo, 0) AS sem_prazo,
      COALESCE(n.concluidas_30d, 0) AS concluidas_30d,
      COALESCE(n.no_prazo, 0) AS concluidas_no_prazo_30d,
      CASE WHEN COALESCE(n.com_prazo, 0) = 0 THEN NULL
           ELSE round(100.0 * n.no_prazo / n.com_prazo, 1) END AS pct_no_prazo_30d,
      n.tempo_conclusao AS tempo_medio_conclusao_horas,
      n.tempo_fila AS tempo_medio_fila_horas,
      n.fila_antiga AS fila_mais_antiga_horas,
      cb.created_at AS ultima_cobranca,
      cb.autor_nome AS ultima_cobranca_por,
      COALESCE(cb7.qtd, 0) AS cobrancas_7d,
      0 AS na_central,
      0 AS legado_abertas
    FROM public.regioes r
    LEFT JOIN LATERAL (
      SELECT
        count(*) FILTER (WHERE c.status IN ('Na Secretaria', 'Encaminhada', 'Em Andamento', 'Aguardando Confirmação'))::int AS abertas,
        count(*) FILTER (WHERE c.status = 'Na Secretaria')::int AS na_fila,
        count(*) FILTER (WHERE c.status IN ('Encaminhada', 'Em Andamento'))::int AS com_coordenador,
        count(*) FILTER (WHERE c.status = 'Aguardando Confirmação')::int AS aguardando,
        count(*) FILTER (WHERE c.status IN ('Na Secretaria', 'Encaminhada', 'Em Andamento', 'Aguardando Confirmação')
                           AND (c.sla_limite < now()
                                OR (c.status = 'Na Secretaria' AND c.sla_limite IS NULL
                                    AND c.na_secretaria_em < now() - interval '24 hours')))::int AS atrasadas,
        count(*) FILTER (WHERE c.status IN ('Na Secretaria', 'Encaminhada', 'Em Andamento', 'Aguardando Confirmação')
                           AND c.sla_limite IS NULL)::int AS sem_prazo,
        count(*) FILTER (WHERE c.status = 'Concluído' AND c.concluido_em >= now() - interval '30 days')::int AS concluidas_30d,
        count(*) FILTER (WHERE c.status = 'Concluído' AND c.concluido_em >= now() - interval '30 days'
                           AND c.sla_limite IS NOT NULL)::int AS com_prazo,
        count(*) FILTER (WHERE c.status = 'Concluído' AND c.concluido_em >= now() - interval '30 days'
                           AND c.sla_limite IS NOT NULL AND c.concluido_em <= c.sla_limite)::int AS no_prazo,
        round((avg(extract(epoch FROM (c.concluido_em - c.created_at)))
                 FILTER (WHERE c.status = 'Concluído' AND c.concluido_em >= now() - interval '30 days') / 3600)::numeric, 1) AS tempo_conclusao,
        round((avg(extract(epoch FROM (c.encaminhado_em - c.na_secretaria_em)))
                 FILTER (WHERE c.na_secretaria_em IS NOT NULL AND c.encaminhado_em IS NOT NULL
                           AND c.encaminhado_em >= c.na_secretaria_em
                           AND c.encaminhado_em >= now() - interval '30 days') / 3600)::numeric, 1) AS tempo_fila,
        round((max(extract(epoch FROM (now() - c.na_secretaria_em)))
                 FILTER (WHERE c.status = 'Na Secretaria' AND c.na_secretaria_em IS NOT NULL) / 3600)::numeric, 1) AS fila_antiga
      FROM public.chamados c
      WHERE c.regiao_id = r.id
    ) n ON true
    LEFT JOIN LATERAL (
      SELECT x.created_at, x.autor_nome
      FROM public.cobrancas_regiao x
      WHERE x.regiao_id = r.id
      ORDER BY x.created_at DESC, x.id DESC
      LIMIT 1
    ) cb ON true
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS qtd
      FROM public.cobrancas_regiao x
      WHERE x.regiao_id = r.id AND x.created_at >= now() - interval '7 days'
    ) cb7 ON true
    WHERE (SELECT public.meu_papel_os()) IN ('admin', 'central')
       OR (
         (SELECT public.meu_papel_os()) = 'secretaria'
         AND (SELECT public.minha_regiao_os()) IS NOT NULL
         AND r.id = (SELECT public.minha_regiao_os())
       )

    UNION ALL

    SELECT
      NULL::smallint, 'Sem região'::text, NULL::text,
      0, 0, 0, 0, 0, 0, 0, 0,
      NULL::numeric, NULL::numeric, NULL::numeric, NULL::numeric,
      NULL::timestamptz, NULL::text, 0,
      (SELECT count(*)::int FROM public.chamados c WHERE c.status = 'Pendente'),
      (SELECT count(*)::int FROM public.chamados c
        WHERE c.regiao_id IS NULL
          AND c.status NOT IN ('Pendente', 'Concluído', 'Cancelado'))
    WHERE (SELECT public.meu_papel_os()) IN ('admin', 'central')
  ) t
  ORDER BY t.regiao_id NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.painel_regioes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.painel_regioes() TO authenticated;
