-- =====================================================================
-- Região da O.S. pelo ponto no mapa
--
-- Bairros da divisa ficam divididos entre duas regiões. Por isso a região
-- da O.S. sai primeiro do ponto marcado no mapa (dentro de qual desenho
-- ele cai) e, só quando não há ponto ou ele cai fora dos desenhos, do
-- bairro cadastrado.
-- =====================================================================

-- Região cujo desenho contém o ponto (ou NULL). Ray casting no contorno
-- externo de cada polígono do MultiPolygon [lng, lat].
CREATE OR REPLACE FUNCTION public.regiao_do_ponto(p_lat double precision, p_lng double precision)
RETURNS smallint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  poligono jsonb;
  anel jsonb;
  n int;
  j int;
  xi float8; yi float8; xj float8; yj float8;
  dentro boolean;
BEGIN
  IF p_lat IS NULL OR p_lng IS NULL THEN
    RETURN NULL;
  END IF;
  FOR r IN SELECT id, contorno FROM public.regioes WHERE contorno IS NOT NULL ORDER BY id LOOP
    FOR poligono IN SELECT value FROM jsonb_array_elements(r.contorno -> 'coordinates') LOOP
      anel := poligono -> 0;
      n := jsonb_array_length(anel);
      dentro := false;
      j := n - 1;
      FOR i IN 0 .. n - 1 LOOP
        xi := (anel -> i ->> 0)::float8; yi := (anel -> i ->> 1)::float8;
        xj := (anel -> j ->> 0)::float8; yj := (anel -> j ->> 1)::float8;
        IF ((yi > p_lat) <> (yj > p_lat))
           AND (p_lng < (xj - xi) * (p_lat - yi) / (yj - yi) + xi) THEN
          dentro := NOT dentro;
        END IF;
        j := i;
      END LOOP;
      IF dentro THEN
        RETURN r.id;
      END IF;
    END LOOP;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Ponto no mapa primeiro; sem ponto (ou fora dos desenhos), o bairro.
CREATE OR REPLACE FUNCTION public.regiao_do_chamado(p_lat double precision, p_lng double precision, p_bairro_id uuid)
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    public.regiao_do_ponto(p_lat, p_lng),
    (SELECT b.regiao_id FROM public.bairros b WHERE b.id = p_bairro_id)
  );
$$;

REVOKE ALL ON FUNCTION public.regiao_do_ponto(double precision, double precision) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.regiao_do_chamado(double precision, double precision, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.regiao_do_ponto(double precision, double precision) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.regiao_do_chamado(double precision, double precision, uuid) TO anon, authenticated;

-- O.S. nova: nasce na regional do ponto (ou do bairro)
CREATE OR REPLACE FUNCTION public.chamado_rotear_novo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_regiao SMALLINT;
BEGIN
  IF NEW.status::text NOT IN ('Pendente', 'Em Análise', 'Na Secretaria') THEN
    RETURN NEW;
  END IF;

  NEW.status := 'Pendente';
  NEW.regiao_id := NULL;
  NEW.na_secretaria_em := NULL;

  v_regiao := public.regiao_do_chamado(NEW.latitude, NEW.longitude, NEW.bairro_id);
  IF v_regiao IS NOT NULL THEN
    NEW.status := 'Na Secretaria';
    NEW.regiao_id := v_regiao;
    NEW.na_secretaria_em := now();
    NEW.secretaria := 'INFRAESTRUTURA';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.chamado_rotear_novo() FROM PUBLIC, anon, authenticated;

-- Pedido do cidadão: a região aceita é a mesma que o roteamento calcula
DROP POLICY IF EXISTS "chamados_insert_publico" ON public.chamados;
CREATE POLICY "chamados_insert_publico" ON public.chamados
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    prioridade = 'MEDIA'
    AND sla_limite IS NULL
    AND observacoes_internas IS NULL
    AND resposta_cidadao IS NULL
    AND coordenador_id IS NULL
    AND encaminhado_em IS NULL
    AND iniciado_em IS NULL
    AND executado_em IS NULL
    AND concluido_em IS NULL
    AND motivo_acao IS NULL
    AND visualizado_em IS NULL
    AND foto_execucao_url IS NULL
    AND respondido_em IS NULL
    AND cobrado_em IS NULL
    AND cobrancas = 0
    AND (cidadao_id IS NULL OR cidadao_id = (SELECT auth.uid()))
    AND (
      (
        status = 'Pendente'::status_chamado
        AND regiao_id IS NULL
        AND na_secretaria_em IS NULL
        AND secretaria IS NULL
      )
      OR (
        status = 'Na Secretaria'::status_chamado
        AND na_secretaria_em IS NOT NULL
        AND secretaria = 'INFRAESTRUTURA'
        AND regiao_id IS NOT NULL
        AND regiao_id = public.regiao_do_chamado(latitude, longitude, bairro_id)
      )
    )
  );
