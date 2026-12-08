-- =====================================================================
-- Avisos por e-mail
--
-- Quando uma O.S. muda de etapa, o banco põe um aviso na fila
-- (public.notificacoes). O site lê a fila e manda os e-mails
-- (app/api/notificacoes). Quem recebe:
--   - Regional: O.S. chegou na fila da região; região cobrada pela central.
--   - Coordenador: recebeu uma O.S.; foi cobrado.
--   - Cidadão com conta: equipe designada, serviço concluído, pedido
--     cancelado. (Pedido feito sem conta não tem e-mail: fica só o
--     acompanhamento pelo protocolo.)
--
-- Logo depois de cada aviso, o banco "acorda" o site pela extensão pg_net
-- (URL em notificacoes_config). Se isso falhar, a rotina diária do site
-- envia o que ficou. Um aviso nunca impede a mudança da O.S.
-- =====================================================================

-- pg_net existe no Supabase; em outro Postgres a migração segue sem ele
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_net;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_net indisponível: os avisos saem pela rotina do site';
END;
$$;

CREATE TABLE IF NOT EXISTS public.notificacoes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN (
    'regional_nova_os', 'regional_cobrada',
    'coordenador_nova_os', 'coordenador_cobrado',
    'cidadao_designada', 'cidadao_concluida', 'cidadao_cancelada'
  )),
  email TEXT NOT NULL,
  nome TEXT,
  chamado_id UUID REFERENCES public.chamados(id) ON DELETE CASCADE,
  -- Texto extra (ex.: o texto da cobrança)
  detalhe TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reservado_em TIMESTAMPTZ,
  enviado_em TIMESTAMPTZ,
  tentativas SMALLINT NOT NULL DEFAULT 0,
  erro TEXT
);

CREATE INDEX IF NOT EXISTS idx_notificacoes_pendentes
  ON public.notificacoes (created_at) WHERE enviado_em IS NULL;

-- Só o servidor (chave secreta) lê e grava
ALTER TABLE public.notificacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notificacoes FROM PUBLIC, anon, authenticated;

-- Endereço que o banco chama para o site enviar a fila (uma linha só)
CREATE TABLE IF NOT EXISTS public.notificacoes_config (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  url_envio TEXT
);
ALTER TABLE public.notificacoes_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notificacoes_config FROM PUBLIC, anon, authenticated;
INSERT INTO public.notificacoes_config (id, url_envio)
VALUES (true, 'https://conecta-trindade.vercel.app/api/notificacoes')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- Põe um aviso na fila e acorda o site (sem nunca dar erro)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enfileirar_aviso(
  p_tipo TEXT, p_email TEXT, p_nome TEXT, p_chamado UUID, p_detalhe TEXT DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_email IS NULL OR position('@' IN p_email) = 0 THEN
    RETURN;
  END IF;
  INSERT INTO public.notificacoes (tipo, email, nome, chamado_id, detalhe)
  VALUES (p_tipo, lower(btrim(p_email)), p_nome, p_chamado, left(p_detalhe, 500));
END;
$$;

CREATE OR REPLACE FUNCTION public.acordar_envio_avisos()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  destino TEXT;
BEGIN
  SELECT url_envio INTO destino FROM public.notificacoes_config WHERE id;
  IF destino IS NULL OR destino = '' THEN
    RETURN;
  END IF;
  -- Chamada dinâmica: funciona mesmo onde pg_net não está instalado
  EXECUTE 'SELECT net.http_post(url := $1, body := ''{}''::jsonb, timeout_milliseconds := 5000)' USING destino;
EXCEPTION WHEN OTHERS THEN
  NULL; -- a rotina diária envia o que ficou
END;
$$;

REVOKE ALL ON FUNCTION public.enfileirar_aviso(TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.acordar_envio_avisos() FROM PUBLIC, anon, authenticated;

-- Equipe ativa da regional (secretário e atendentes da região)
CREATE OR REPLACE FUNCTION public.equipe_da_regiao(p_regiao SMALLINT)
RETURNS TABLE (email TEXT, nome TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.email, p.nome
  FROM public.profiles p
  WHERE p.regiao_id = p_regiao
    AND public.papel_os(p.id) = 'secretaria';
$$;
REVOKE ALL ON FUNCTION public.equipe_da_regiao(SMALLINT) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- Mudança de etapa da O.S.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.avisar_mudanca_os()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  antes TEXT := CASE WHEN TG_OP = 'UPDATE' THEN OLD.status::text END;
  agora TEXT := NEW.status::text;
  pessoa RECORD;
  email_cidadao TEXT;
  nome_cidadao TEXT;
  houve BOOLEAN := false;
BEGIN
  -- Mesma etapa: só interessa a troca de coordenador (avisa o novo)
  IF agora IS NOT DISTINCT FROM antes THEN
    IF agora IN ('Encaminhada', 'Em Andamento')
       AND NEW.coordenador_id IS NOT NULL
       AND NEW.coordenador_id IS DISTINCT FROM OLD.coordenador_id THEN
      BEGIN
        SELECT p.email, p.nome INTO pessoa FROM public.profiles p WHERE p.id = NEW.coordenador_id;
        IF FOUND THEN
          PERFORM public.enfileirar_aviso('coordenador_nova_os', pessoa.email, pessoa.nome, NEW.id);
          PERFORM public.acordar_envio_avisos();
        END IF;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'aviso por e-mail não enfileirado: %', SQLERRM;
      END;
    END IF;
    RETURN NEW;
  END IF;

  BEGIN
    IF NEW.cidadao_id IS NOT NULL THEN
      SELECT u.email INTO email_cidadao FROM auth.users u WHERE u.id = NEW.cidadao_id;
      nome_cidadao := split_part(COALESCE(NEW.nome_cidadao, ''), ' ', 1);
    END IF;

    IF agora = 'Na Secretaria' AND NEW.regiao_id IS NOT NULL THEN
      FOR pessoa IN SELECT * FROM public.equipe_da_regiao(NEW.regiao_id) LOOP
        PERFORM public.enfileirar_aviso('regional_nova_os', pessoa.email, pessoa.nome, NEW.id);
        houve := true;
      END LOOP;

    ELSIF agora = 'Encaminhada' THEN
      IF NEW.coordenador_id IS NOT NULL THEN
        SELECT p.email, p.nome INTO pessoa FROM public.profiles p WHERE p.id = NEW.coordenador_id;
        IF FOUND THEN
          PERFORM public.enfileirar_aviso('coordenador_nova_os', pessoa.email, pessoa.nome, NEW.id);
          houve := true;
        END IF;
      END IF;
      -- Cidadão: só na primeira vez que a equipe é designada
      IF email_cidadao IS NOT NULL AND antes IS DISTINCT FROM 'Em Andamento' THEN
        PERFORM public.enfileirar_aviso('cidadao_designada', email_cidadao, nome_cidadao, NEW.id);
        houve := true;
      END IF;

    ELSIF agora = 'Concluído' AND email_cidadao IS NOT NULL THEN
      PERFORM public.enfileirar_aviso('cidadao_concluida', email_cidadao, nome_cidadao, NEW.id);
      houve := true;

    ELSIF agora = 'Cancelado' AND email_cidadao IS NOT NULL THEN
      PERFORM public.enfileirar_aviso('cidadao_cancelada', email_cidadao, nome_cidadao, NEW.id,
                                      NEW.resposta_cidadao);
      houve := true;
    END IF;

    IF houve THEN
      PERFORM public.acordar_envio_avisos();
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'aviso por e-mail não enfileirado: %', SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_chamados_avisar ON public.chamados;
CREATE TRIGGER trg_chamados_avisar
  AFTER INSERT OR UPDATE OF status, coordenador_id ON public.chamados
  FOR EACH ROW EXECUTE FUNCTION public.avisar_mudanca_os();

-- ---------------------------------------------------------------------
-- Cobranças
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.avisar_cobranca_regiao()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pessoa RECORD;
  houve BOOLEAN := false;
BEGIN
  BEGIN
    FOR pessoa IN SELECT * FROM public.equipe_da_regiao(NEW.regiao_id) LOOP
      PERFORM public.enfileirar_aviso('regional_cobrada', pessoa.email, pessoa.nome, NULL,
                                      NEW.texto || ' (' || NEW.qtd_os || ' O.S.)');
      houve := true;
    END LOOP;
    IF houve THEN
      PERFORM public.acordar_envio_avisos();
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'aviso de cobrança não enfileirado: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cobrancas_regiao_avisar ON public.cobrancas_regiao;
CREATE TRIGGER trg_cobrancas_regiao_avisar
  AFTER INSERT ON public.cobrancas_regiao
  FOR EACH ROW EXECUTE FUNCTION public.avisar_cobranca_regiao();

CREATE OR REPLACE FUNCTION public.avisar_cobranca_coordenador()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pessoa RECORD;
BEGIN
  BEGIN
    SELECT p.email, p.nome INTO pessoa FROM public.profiles p WHERE p.id = NEW.coordenador_id;
    IF FOUND THEN
      PERFORM public.enfileirar_aviso('coordenador_cobrado', pessoa.email, pessoa.nome, NULL,
                                      NEW.qtd_os || ' O.S. em aberto');
      PERFORM public.acordar_envio_avisos();
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'aviso de cobrança não enfileirado: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cobrancas_coordenador_avisar ON public.cobrancas_coordenador;
CREATE TRIGGER trg_cobrancas_coordenador_avisar
  AFTER INSERT ON public.cobrancas_coordenador
  FOR EACH ROW EXECUTE FUNCTION public.avisar_cobranca_coordenador();

REVOKE ALL ON FUNCTION public.avisar_mudanca_os() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.avisar_cobranca_regiao() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.avisar_cobranca_coordenador() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- O site pega um lote para enviar. Dois envios ao mesmo tempo nunca
-- pegam o mesmo aviso; aviso reservado e não enviado volta em 10 min.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reservar_avisos(p_limite INTEGER DEFAULT 30)
RETURNS TABLE (
  id BIGINT, tipo TEXT, email TEXT, nome TEXT, detalhe TEXT,
  protocolo TEXT, categoria TEXT, endereco TEXT, bairro TEXT, resposta TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH lote AS (
    SELECT n.id
    FROM public.notificacoes n
    WHERE n.enviado_em IS NULL
      AND n.tentativas < 5
      AND n.created_at > now() - interval '3 days'
      AND (n.reservado_em IS NULL OR n.reservado_em < now() - interval '10 minutes')
    ORDER BY n.created_at
    LIMIT LEAST(GREATEST(p_limite, 1), 100)
    FOR UPDATE SKIP LOCKED
  ), marcados AS (
    UPDATE public.notificacoes n
    SET reservado_em = now(), tentativas = n.tentativas + 1
    FROM lote
    WHERE n.id = lote.id
    RETURNING n.*
  )
  SELECT m.id, m.tipo, m.email, m.nome, m.detalhe,
         c.protocolo::text, c.categoria_servico::text, c.endereco::text, c.bairro::text, c.resposta_cidadao::text
  FROM marcados m
  LEFT JOIN public.chamados c ON c.id = m.chamado_id
  ORDER BY m.id;
$$;

REVOKE ALL ON FUNCTION public.reservar_avisos(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_avisos(INTEGER) TO service_role;
GRANT SELECT, UPDATE ON public.notificacoes TO service_role;
