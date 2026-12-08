-- =====================================================================
-- Roteamento regional da O.S. (Fase 3)
--
-- Contrato: docs/fase3-contrato.md (seção A).
--
-- O cidadão não sabe de regiões: ele informa o bairro. Se o bairro já
-- tem região, a O.S. nasce JÁ na regional ('Na Secretaria' + regiao_id).
-- Sem região, fica 'Pendente' na Central, que escolhe a região ao enviar.
--
-- Quem vê o quê (regra única: chamados.regiao_id IS NOT DISTINCT FROM
-- profiles.regiao_id para o papel 'secretaria'):
--   admin / central  todas as O.S.
--   regional         só as da sua região
--   legado           servidor 'secretaria' SEM região: só as O.S. sem
--                    região (todas as atuais), então ninguém perde acesso
--                    no dia da publicação
--   coordenador      só as dele, pelas funções (igual a hoje)
--
-- As regras ficam no banco (gatilhos e funções): valem para a tela, para
-- a API e para qualquer outro caminho. O SQL Editor (sem usuário logado,
-- auth.uid() nulo) continua sem restrição.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Colunas e tabela
-- ---------------------------------------------------------------------
ALTER TABLE public.chamados
  ADD COLUMN IF NOT EXISTS regiao_id SMALLINT REFERENCES public.regioes(id);

CREATE INDEX IF NOT EXISTS chamados_regiao_status_idx ON public.chamados (regiao_id, status);

-- Pendente = ainda está na central, portanto sem região
ALTER TABLE public.chamados DROP CONSTRAINT IF EXISTS chamados_pendente_sem_regiao;
ALTER TABLE public.chamados
  ADD CONSTRAINT chamados_pendente_sem_regiao
  CHECK (status::text <> 'Pendente' OR regiao_id IS NULL);

-- Leitura por coluna (ver 20261009000006): coluna nova entra no GRANT
GRANT SELECT (regiao_id) ON public.chamados TO authenticated;

-- Região do servidor/coordenador. Só o admin define (ver protect_profile_role).
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS regiao_id SMALLINT REFERENCES public.regioes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS profiles_regiao_id_idx ON public.profiles (regiao_id);

-- Cobranças da central às regionais. Ninguém lê nem grava direto:
-- só pelas funções abaixo (igual a cobrancas_coordenador).
CREATE TABLE IF NOT EXISTS public.cobrancas_regiao (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  regiao_id SMALLINT NOT NULL REFERENCES public.regioes(id) ON DELETE CASCADE,
  autor_id UUID,
  autor_nome TEXT,
  texto TEXT NOT NULL,
  qtd_os INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cobrancas_regiao
  ON public.cobrancas_regiao (regiao_id, created_at DESC);

ALTER TABLE public.cobrancas_regiao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cobrancas_regiao FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Papel no fluxo e atalhos para as regras de acesso
--    Servidor (atendente/fiscal) com região vira regional: a região
--    tem precedência sobre a lotação antiga.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.papel_os(uid UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p.role = 'admin' THEN 'admin'
    WHEN p.role = 'coordenador' THEN 'coordenador'
    WHEN p.role = 'gestor' THEN 'secretaria'
    WHEN p.role IN ('atendente', 'fiscal') AND p.regiao_id IS NOT NULL THEN 'secretaria'
    WHEN p.role IN ('atendente', 'fiscal') AND p.secretaria = 'INFRAESTRUTURA' THEN 'secretaria'
    WHEN p.role IN ('atendente', 'fiscal') THEN 'central'
  END
  FROM public.profiles p
  WHERE p.id = uid AND COALESCE(p.status, 'ativo') = 'ativo';
$$;

REVOKE ALL ON FUNCTION public.papel_os(UUID) FROM PUBLIC, anon, authenticated;

-- Papel e região de quem está logado (usados nas políticas de chamados;
-- escritos como (select ...) nas políticas para calcular uma vez só)
CREATE OR REPLACE FUNCTION public.meu_papel_os()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.papel_os(auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.minha_regiao_os()
RETURNS SMALLINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.regiao_id
  FROM public.profiles p
  WHERE p.id = auth.uid() AND COALESCE(p.status, 'ativo') = 'ativo';
$$;

REVOKE ALL ON FUNCTION public.meu_papel_os() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meu_papel_os() TO authenticated;
REVOKE ALL ON FUNCTION public.minha_regiao_os() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.minha_regiao_os() TO authenticated;

-- ---------------------------------------------------------------------
-- 3. Regras de acesso em chamados
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "chamados_select_servidores" ON public.chamados;
CREATE POLICY "chamados_select_servidores" ON public.chamados
  FOR SELECT TO authenticated
  USING (
    (SELECT public.meu_papel_os()) IN ('admin', 'central')
    OR (
      (SELECT public.meu_papel_os()) = 'secretaria'
      AND regiao_id IS NOT DISTINCT FROM (SELECT public.minha_regiao_os())
    )
  );

DROP POLICY IF EXISTS "chamados_update_servidores" ON public.chamados;
CREATE POLICY "chamados_update_servidores" ON public.chamados
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.meu_papel_os()) IN ('admin', 'central')
    OR (
      (SELECT public.meu_papel_os()) = 'secretaria'
      AND regiao_id IS NOT DISTINCT FROM (SELECT public.minha_regiao_os())
    )
  )
  -- Depois da alteração a O.S. pode sair do alcance de quem alterou
  -- (ex.: regional devolve à central): por isso o WITH CHECK só confere o papel.
  WITH CHECK ((SELECT public.meu_papel_os()) IN ('admin', 'central', 'secretaria'));

-- Abrir O.S. continua livre, mas só de dois jeitos: Pendente (sem região)
-- ou já roteada para a região do bairro. O gatilho chamado_rotear_novo
-- decide qual; esta política impede quem tentar forçar outra combinação.
ALTER POLICY "chamados_insert_publico" ON public.chamados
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
        AND regiao_id = (SELECT b.regiao_id FROM public.bairros b WHERE b.id = chamados.bairro_id)
      )
    )
  );

-- Histórico da O.S.: quem enxerga a O.S. enxerga o histórico dela
-- (a subconsulta passa pela política de chamados do próprio usuário)
DROP POLICY IF EXISTS "chamado_historico_select_servidores" ON public.chamado_historico;
CREATE POLICY "chamado_historico_select_servidores" ON public.chamado_historico
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.chamados c WHERE c.id = chamado_id));

-- ---------------------------------------------------------------------
-- 4. O.S. nova: roteia pelo bairro
--    Roda depois de trg_chamados_vincular_bairro (ordem alfabética:
--    "vincular" < "zz"), então bairro_id já está preenchido.
--    O cidadão não escolhe região nem status: o que vier é descartado.
-- ---------------------------------------------------------------------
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

  IF NEW.bairro_id IS NOT NULL THEN
    SELECT b.regiao_id INTO v_regiao FROM public.bairros b WHERE b.id = NEW.bairro_id;
    IF v_regiao IS NOT NULL THEN
      NEW.status := 'Na Secretaria';
      NEW.regiao_id := v_regiao;
      NEW.na_secretaria_em := now();
      NEW.secretaria := 'INFRAESTRUTURA';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.chamado_rotear_novo() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_chamados_zz_rotear ON public.chamados;
CREATE TRIGGER trg_chamados_zz_rotear
  BEFORE INSERT ON public.chamados
  FOR EACH ROW EXECUTE FUNCTION public.chamado_rotear_novo();

-- Histórico de abertura (substitui 20261009000002): quando a O.S. já nasce
-- na regional, registra o encaminhamento automático em uma 2ª linha.
CREATE OR REPLACE FUNCTION public.chamado_historico_abertura()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.chamado_historico (chamado_id, status_novo, detalhe, autor_id, autor_nome)
  VALUES (NEW.id, 'Pendente', 'Chamado aberto', auth.uid(), NEW.nome_cidadao);

  IF NEW.status::text = 'Na Secretaria' AND NEW.regiao_id IS NOT NULL THEN
    INSERT INTO public.chamado_historico (
      chamado_id, status_anterior, status_novo, detalhe, autor_nome, created_at
    ) VALUES (
      NEW.id, 'Pendente', 'Na Secretaria',
      'Encaminhada automaticamente à Região ' || NEW.regiao_id,
      'Sistema', clock_timestamp()
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.chamado_historico_abertura() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Regras do fluxo (substitui a versão de 20261009000007) + região
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chamado_fluxo_os()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  motivo TEXT := NULLIF(trim(COALESCE(NEW.motivo_acao, '')), '');
  -- "Em Análise" saiu do fluxo: vale como O.S. nova
  st_antes TEXT := CASE WHEN OLD.status::text = 'Em Análise' THEN 'Pendente' ELSE OLD.status::text END;
  st_depois TEXT;
  passo TEXT;
  papel TEXT;
  mudou_status BOOLEAN;
  mudou_coordenador BOOLEAN;
  mudou_resposta BOOLEAN := NEW.resposta_cidadao IS DISTINCT FROM OLD.resposta_cidadao;
  -- Medido ANTES de qualquer limpeza automática: só vale o que o usuário pediu
  mudou_regiao BOOLEAN := NEW.regiao_id IS DISTINCT FROM OLD.regiao_id;
  regiao_coord SMALLINT;
  nome_coordenador TEXT;
  nome_autor TEXT;
BEGIN
  -- Na central e na Secretaria a O.S. ainda não tem coordenador
  IF NEW.status IN ('Pendente', 'Na Secretaria') AND NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.coordenador_id := NULL;
  END IF;

  -- Voltou para a central: perde a região (o CHECK exige Pendente sem região)
  IF NEW.status = 'Pendente' AND NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.regiao_id := NULL;
    NEW.na_secretaria_em := NULL;
  END IF;

  mudou_status := NEW.status IS DISTINCT FROM OLD.status;
  mudou_coordenador := NEW.coordenador_id IS DISTINCT FROM OLD.coordenador_id;
  st_depois := NEW.status::text;
  passo := st_antes || ' > ' || st_depois;

  -- Quem pode fazer cada passo
  IF auth.uid() IS NOT NULL AND (mudou_status OR mudou_coordenador OR mudou_regiao) THEN
    papel := public.papel_os(auth.uid());
    IF papel IS NULL THEN
      RAISE EXCEPTION 'Sua conta não tem permissão para alterar O.S.';
    END IF;

    -- Defesa em profundidade (o RLS já esconde a O.S. de outra região)
    IF papel = 'secretaria' AND OLD.regiao_id IS DISTINCT FROM public.minha_regiao_os() THEN
      RAISE EXCEPTION 'Esta O.S. não pertence à sua região';
    END IF;

    IF papel <> 'admin' THEN
      -- Região: só o admin muda livremente; a central define ao enviar
      IF mudou_regiao AND NOT (papel = 'central' AND passo = 'Pendente > Na Secretaria') THEN
        IF papel = 'secretaria' THEN
          RAISE EXCEPTION 'A regional não muda a região; devolva à central.';
        ELSE
          RAISE EXCEPTION 'A região só é definida ao enviar a O.S. nova à regional';
        END IF;
      END IF;

      IF mudou_status THEN
        IF papel = 'central' AND passo NOT IN (
          'Pendente > Na Secretaria',
          'Pendente > Cancelado'
        ) THEN
          RAISE EXCEPTION 'A central só envia a O.S. nova à Secretaria ou cancela';
        ELSIF papel = 'secretaria' AND passo NOT IN (
          'Na Secretaria > Encaminhada',
          'Na Secretaria > Pendente',
          'Encaminhada > Em Andamento',
          'Encaminhada > Aguardando Confirmação',
          'Em Andamento > Aguardando Confirmação',
          'Aguardando Confirmação > Concluído',
          'Aguardando Confirmação > Em Andamento',
          'Encaminhada > Na Secretaria',
          'Em Andamento > Na Secretaria'
        ) THEN
          RAISE EXCEPTION 'A Secretaria não pode mudar a O.S. de "%" para "%"', st_antes, st_depois;
        ELSIF papel = 'coordenador' AND passo NOT IN (
          'Encaminhada > Em Andamento',
          'Encaminhada > Aguardando Confirmação',
          'Em Andamento > Aguardando Confirmação',
          'Encaminhada > Na Secretaria',
          'Em Andamento > Na Secretaria'
        ) THEN
          RAISE EXCEPTION 'Ação não permitida ao coordenador';
        END IF;
      END IF;

      IF mudou_coordenador AND NEW.coordenador_id IS NOT NULL AND papel <> 'secretaria' THEN
        RAISE EXCEPTION 'Só a Secretaria escolhe o coordenador';
      END IF;
    END IF;
  END IF;

  -- Envio da central à regional: a região vem do pedido ou da sugestão do bairro
  IF mudou_status AND passo = 'Pendente > Na Secretaria' THEN
    IF NEW.regiao_id IS NULL AND NEW.bairro_id IS NOT NULL THEN
      SELECT b.regiao_id INTO NEW.regiao_id FROM public.bairros b WHERE b.id = NEW.bairro_id;
    END IF;
    IF NEW.regiao_id IS NULL AND auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'Escolha a região antes de enviar.';
    END IF;
    NEW.na_secretaria_em := now();
    NEW.secretaria := COALESCE(NEW.secretaria, 'INFRAESTRUTURA');
  END IF;

  -- Resposta ao cidadão: quem fala com o cidadão é a central (e o admin)
  IF mudou_resposta THEN
    IF auth.uid() IS NOT NULL AND COALESCE(public.papel_os(auth.uid()), '') NOT IN ('central', 'admin') THEN
      RAISE EXCEPTION 'Só a central de atendimento responde ao cidadão';
    END IF;
    NEW.resposta_cidadao := NULLIF(trim(COALESCE(NEW.resposta_cidadao, '')), '');
    mudou_resposta := NEW.resposta_cidadao IS DISTINCT FROM OLD.resposta_cidadao;
    NEW.respondido_em := CASE WHEN NEW.resposta_cidadao IS NULL THEN NULL ELSE now() END;
  END IF;

  -- Só um coordenador ativo pode receber O.S.
  IF mudou_coordenador AND NEW.coordenador_id IS NOT NULL THEN
    SELECT nome INTO nome_coordenador
    FROM public.profiles
    WHERE id = NEW.coordenador_id AND role = 'coordenador' AND COALESCE(status, 'ativo') = 'ativo';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'O responsável escolhido não é um coordenador ativo';
    END IF;
  END IF;

  -- O coordenador é da região da O.S. (vale para o admin também).
  -- O.S. legada (sem região) aceita qualquer coordenador.
  IF NEW.coordenador_id IS NOT NULL AND NEW.regiao_id IS NOT NULL
     AND (mudou_coordenador OR mudou_regiao) THEN
    SELECT p.regiao_id INTO regiao_coord FROM public.profiles p WHERE p.id = NEW.coordenador_id;
    IF regiao_coord IS DISTINCT FROM NEW.regiao_id THEN
      RAISE EXCEPTION 'O coordenador não pertence à região desta O.S.';
    END IF;
  END IF;

  IF mudou_coordenador THEN
    NEW.visualizado_em := NULL;
  END IF;

  IF mudou_status THEN
    IF st_depois IN ('Encaminhada', 'Em Andamento', 'Aguardando Confirmação') AND NEW.coordenador_id IS NULL THEN
      RAISE EXCEPTION 'Escolha o coordenador responsável antes de encaminhar a O.S.';
    END IF;

    -- Passos que precisam de explicação
    IF motivo IS NULL THEN
      IF st_depois = 'Cancelado' THEN
        RAISE EXCEPTION 'Informe o motivo do cancelamento';
      ELSIF passo = 'Na Secretaria > Pendente' THEN
        RAISE EXCEPTION 'Informe por que a O.S. está voltando para a central';
      ELSIF passo = 'Aguardando Confirmação > Em Andamento' THEN
        RAISE EXCEPTION 'Informe por que a execução não foi aceita';
      ELSIF st_depois = 'Na Secretaria' AND st_antes IN ('Encaminhada', 'Em Andamento') THEN
        RAISE EXCEPTION 'Informe por que a O.S. está saindo do coordenador';
      END IF;
    END IF;

    CASE st_depois
      WHEN 'Na Secretaria' THEN NEW.na_secretaria_em := COALESCE(NEW.na_secretaria_em, now());
      WHEN 'Encaminhada' THEN NEW.encaminhado_em := now();
      WHEN 'Em Andamento' THEN NEW.iniciado_em := COALESCE(NEW.iniciado_em, now());
      WHEN 'Aguardando Confirmação' THEN NEW.executado_em := now();
      WHEN 'Concluído' THEN NEW.concluido_em := now();
      ELSE NULL;
    END CASE;
    IF st_antes = 'Concluído' AND st_depois <> 'Concluído' THEN
      NEW.concluido_em := NULL;
    END IF;

    -- Histórico diz de/para qual região a O.S. foi
    IF passo = 'Pendente > Na Secretaria' AND NEW.regiao_id IS NOT NULL THEN
      motivo := 'Enviada à Região ' || NEW.regiao_id || COALESCE('. ' || motivo, '');
    ELSIF passo = 'Na Secretaria > Pendente' AND OLD.regiao_id IS NOT NULL
          AND motivo NOT LIKE 'Devolvida pela Região%' THEN
      motivo := 'Devolvida pela Região ' || OLD.regiao_id || ': ' || motivo;
    END IF;
  ELSIF mudou_coordenador AND NEW.coordenador_id IS NOT NULL THEN
    NEW.encaminhado_em := now();
  END IF;

  IF mudou_resposta AND NEW.resposta_cidadao IS NOT NULL AND NOT mudou_status AND NOT mudou_coordenador AND motivo IS NULL THEN
    motivo := 'Resposta ao cidadão: ' || left(NEW.resposta_cidadao, 400);
  END IF;

  IF mudou_status OR mudou_coordenador OR motivo IS NOT NULL THEN
    SELECT nome INTO nome_autor FROM public.profiles WHERE id = auth.uid();
    IF nome_coordenador IS NULL AND mudou_coordenador AND NEW.coordenador_id IS NULL THEN
      nome_coordenador := '(sem coordenador)';
    END IF;

    INSERT INTO public.chamado_historico (
      chamado_id, status_anterior, status_novo, coordenador_id, coordenador_nome,
      detalhe, autor_id, autor_nome
    ) VALUES (
      NEW.id,
      CASE WHEN mudou_status THEN OLD.status::text END,
      CASE WHEN mudou_status THEN st_depois END,
      CASE WHEN mudou_coordenador THEN NEW.coordenador_id END,
      CASE WHEN mudou_coordenador THEN nome_coordenador END,
      motivo,
      auth.uid(),
      nome_autor
    );
  END IF;

  NEW.motivo_acao := NULL;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------
-- 6. Perfil: só o admin define a região (substitui 20261010000002)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role NOT IN ('admin', 'gestor', 'fiscal', 'atendente', 'coordenador', 'cidadao') THEN
    RAISE EXCEPTION 'Função de usuário inválida: %', NEW.role;
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.role <> 'cidadao' THEN
        RAISE EXCEPTION 'Cadastro público só pode criar cidadão';
      END IF;
      IF NEW.secretaria IS NOT NULL OR COALESCE(array_length(NEW.servicos, 1), 0) > 0 THEN
        RAISE EXCEPTION 'Cadastro público não define lotação nem serviços';
      END IF;
      IF NEW.regiao_id IS NOT NULL THEN
        RAISE EXCEPTION 'Cadastro público não define região';
      END IF;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION 'Somente um administrador pode alterar a função do usuário';
      END IF;
      IF NEW.servicos IS DISTINCT FROM OLD.servicos THEN
        RAISE EXCEPTION 'Somente um administrador pode alterar os serviços do coordenador';
      END IF;
      IF NEW.secretaria IS DISTINCT FROM OLD.secretaria THEN
        RAISE EXCEPTION 'Somente um administrador pode alterar a lotação';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Somente um administrador pode ativar ou desativar usuários';
      END IF;
      IF NEW.regiao_id IS DISTINCT FROM OLD.regiao_id THEN
        RAISE EXCEPTION 'Somente um administrador pode alterar a região do usuário';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------
-- 7. Devolver à central (regional, ou admin)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.regional_devolver_os(p_chamado UUID, p_motivo TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  papel TEXT := public.papel_os(auth.uid());
  motivo TEXT := NULLIF(trim(COALESCE(p_motivo, '')), '');
  os RECORD;
BEGIN
  IF papel IS NULL OR papel NOT IN ('secretaria', 'admin') THEN
    RAISE EXCEPTION 'Só a regional devolve a O.S. à central';
  END IF;
  IF motivo IS NULL THEN
    RAISE EXCEPTION 'Informe por que a O.S. está voltando para a central';
  END IF;
  IF length(motivo) > 500 THEN
    RAISE EXCEPTION 'O motivo pode ter no máximo 500 caracteres';
  END IF;

  SELECT c.id, c.status, c.regiao_id INTO os
  FROM public.chamados c WHERE c.id = p_chamado FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O.S. não encontrada';
  END IF;
  IF papel = 'secretaria' AND os.regiao_id IS DISTINCT FROM public.minha_regiao_os() THEN
    RAISE EXCEPTION 'Esta O.S. não pertence à sua região';
  END IF;
  IF os.status::text <> 'Na Secretaria' THEN
    RAISE EXCEPTION 'Só dá para devolver à central uma O.S. que ainda está na fila da regional';
  END IF;

  -- O gatilho limpa região e data de entrada na fila e grava o histórico
  UPDATE public.chamados
  SET status = 'Pendente',
      motivo_acao = CASE WHEN os.regiao_id IS NOT NULL
                         THEN 'Devolvida pela Região ' || os.regiao_id || ': ' || motivo
                         ELSE motivo END
  WHERE id = os.id;

  RETURN 'Pendente';
END;
$$;

REVOKE ALL ON FUNCTION public.regional_devolver_os(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.regional_devolver_os(UUID, TEXT) TO authenticated;

-- ---------------------------------------------------------------------
-- 8. Central cobra uma regional
--    Histórico só nas O.S. ATRASADAS (prazo vencido) ou PARADAS NA FILA
--    (na regional há mais de 24h sem coordenador): evita ruído nas demais.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.registrar_cobranca_regiao(p_regiao SMALLINT, p_texto TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  papel TEXT := public.papel_os(auth.uid());
  texto TEXT := NULLIF(trim(COALESCE(p_texto, '')), '');
  nome_autor TEXT;
  qtd INTEGER;
BEGIN
  IF papel IS NULL OR papel NOT IN ('central', 'admin') THEN
    RAISE EXCEPTION 'Só a central de atendimento cobra a regional';
  END IF;
  IF texto IS NULL THEN
    RAISE EXCEPTION 'Descreva a cobrança (quem cobrou e o que pediu)';
  END IF;
  IF length(texto) > 500 THEN
    RAISE EXCEPTION 'A cobrança pode ter no máximo 500 caracteres';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.regioes WHERE id = p_regiao) THEN
    RAISE EXCEPTION 'Região não encontrada';
  END IF;

  SELECT nome INTO nome_autor FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.chamado_historico (chamado_id, status_anterior, status_novo, detalhe, autor_id, autor_nome)
  SELECT c.id, c.status::text, c.status::text,
         'Região cobrada pela central: ' || texto, auth.uid(), nome_autor
  FROM public.chamados c
  WHERE c.regiao_id = p_regiao
    AND c.status IN ('Na Secretaria', 'Encaminhada', 'Em Andamento', 'Aguardando Confirmação')
    AND (
      c.sla_limite < now()
      OR (c.status = 'Na Secretaria' AND c.na_secretaria_em < now() - interval '24 hours')
    );
  GET DIAGNOSTICS qtd = ROW_COUNT;

  INSERT INTO public.cobrancas_regiao (regiao_id, autor_id, autor_nome, texto, qtd_os)
  VALUES (p_regiao, auth.uid(), nome_autor, texto, qtd);

  RETURN qtd;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_cobranca_regiao(SMALLINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_cobranca_regiao(SMALLINT, TEXT) TO authenticated;

-- Últimas cobranças: central/admin veem qualquer região; a regional só a sua;
-- o resto (legado, coordenador) não vê nada.
CREATE OR REPLACE FUNCTION public.cobrancas_da_regiao(p_regiao SMALLINT DEFAULT NULL, p_limite INTEGER DEFAULT 10)
RETURNS TABLE (
  id BIGINT,
  regiao_id SMALLINT,
  autor_nome TEXT,
  texto TEXT,
  qtd_os INTEGER,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT x.id, x.regiao_id, x.autor_nome, x.texto, x.qtd_os, x.created_at
  FROM public.cobrancas_regiao x
  WHERE (
      (SELECT public.meu_papel_os()) IN ('admin', 'central')
      AND (p_regiao IS NULL OR x.regiao_id = p_regiao)
    )
    OR (
      (SELECT public.meu_papel_os()) = 'secretaria'
      AND (SELECT public.minha_regiao_os()) IS NOT NULL
      AND x.regiao_id = (SELECT public.minha_regiao_os())
      AND (p_regiao IS NULL OR x.regiao_id = p_regiao)
    )
  ORDER BY x.created_at DESC, x.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limite, 10), 1), 100);
$$;

REVOKE ALL ON FUNCTION public.cobrancas_da_regiao(SMALLINT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobrancas_da_regiao(SMALLINT, INTEGER) TO authenticated;

-- ---------------------------------------------------------------------
-- 9. Painel das regionais
--    Uma linha por região (1..4) + uma linha com regiao_id NULL que só
--    preenche na_central (Pendentes) e legado_abertas (O.S. antigas sem
--    região ainda em andamento). Contagens vazias vêm como 0.
--    Escopo: admin/central tudo; regional só a sua linha; legado e
--    coordenador não veem nada.
-- ---------------------------------------------------------------------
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
                           AND c.sla_limite < now())::int AS atrasadas,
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

-- ---------------------------------------------------------------------
-- 10. Rotear pendentes antigos que já têm região sugerida pelo bairro
--     (o bairro ganhou região depois que a O.S. foi aberta). O gatilho do
--     fluxo valida o passo e grava o histórico de cada envio.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rotear_pendentes_sugeridos(p_limite INTEGER DEFAULT 200)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  papel TEXT := public.papel_os(auth.uid());
  qtd INTEGER;
BEGIN
  IF papel IS NULL OR papel NOT IN ('central', 'admin') THEN
    RAISE EXCEPTION 'Só a central envia O.S. às regionais';
  END IF;

  WITH alvo AS (
    SELECT c.id, b.regiao_id
    FROM public.chamados c
    JOIN public.bairros b ON b.id = c.bairro_id
    WHERE c.status = 'Pendente' AND b.regiao_id IS NOT NULL
    ORDER BY c.created_at
    LIMIT LEAST(GREATEST(COALESCE(p_limite, 200), 1), 1000)
    FOR UPDATE OF c SKIP LOCKED
  ), mudou AS (
    UPDATE public.chamados c
    SET status = 'Na Secretaria', regiao_id = alvo.regiao_id
    FROM alvo
    WHERE c.id = alvo.id
    RETURNING c.id
  )
  SELECT count(*)::int INTO qtd FROM mudou;

  RETURN COALESCE(qtd, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.rotear_pendentes_sugeridos(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rotear_pendentes_sugeridos(INTEGER) TO authenticated;

-- ---------------------------------------------------------------------
-- 11. Funções existentes passam a respeitar a região
--     (DROP + CREATE porque o retorno ganha a coluna regiao_id)
-- ---------------------------------------------------------------------

-- Coordenadores que o usuário pode escolher/ver: central e admin todos;
-- regional os da sua região; legado os sem região.
DROP FUNCTION IF EXISTS public.equipe_coordenadores();
CREATE FUNCTION public.equipe_coordenadores()
RETURNS TABLE (
  id UUID,
  nome TEXT,
  telefone TEXT,
  servicos TEXT[],
  status TEXT,
  regiao_id SMALLINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.nome, p.telefone, p.servicos, p.status, p.regiao_id
  FROM public.profiles p
  WHERE p.role = 'coordenador'
    AND (
      (SELECT public.meu_papel_os()) IN ('admin', 'central')
      OR (
        (SELECT public.meu_papel_os()) = 'secretaria'
        AND p.regiao_id IS NOT DISTINCT FROM (SELECT public.minha_regiao_os())
      )
    )
  ORDER BY p.nome;
$$;

REVOKE ALL ON FUNCTION public.equipe_coordenadores() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipe_coordenadores() TO authenticated;

-- Painel de cobrança por coordenador (versão de 20261009000008 + região)
DROP FUNCTION IF EXISTS public.painel_coordenadores();
CREATE FUNCTION public.painel_coordenadores()
RETURNS TABLE (
  coordenador_id UUID,
  nome TEXT,
  telefone TEXT,
  servicos TEXT[],
  status TEXT,
  regiao_id SMALLINT,
  abertas INTEGER,
  nao_vistas INTEGER,
  em_execucao INTEGER,
  atrasadas INTEGER,
  aguardando INTEGER,
  concluidas_30d INTEGER,
  tempo_medio_horas NUMERIC,
  ultima_cobranca TIMESTAMPTZ,
  ultima_cobranca_por TEXT,
  cobrancas_7d INTEGER,
  pendentes JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.nome,
    p.telefone,
    p.servicos,
    p.status,
    p.regiao_id,
    COALESCE(n.abertas, 0),
    COALESCE(n.nao_vistas, 0),
    COALESCE(n.em_execucao, 0),
    COALESCE(n.atrasadas, 0),
    COALESCE(n.aguardando, 0),
    COALESCE(n.concluidas_30d, 0),
    n.tempo_medio_horas,
    cb.created_at,
    cb.autor_nome,
    COALESCE(cb7.qtd, 0),
    COALESCE(pend.lista, '[]'::jsonb)
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT
      count(*) FILTER (WHERE c.status IN ('Encaminhada', 'Em Andamento'))::int AS abertas,
      count(*) FILTER (WHERE c.status = 'Encaminhada' AND c.visualizado_em IS NULL)::int AS nao_vistas,
      count(*) FILTER (WHERE c.status = 'Em Andamento')::int AS em_execucao,
      count(*) FILTER (WHERE c.status IN ('Encaminhada', 'Em Andamento') AND c.sla_limite < now())::int AS atrasadas,
      count(*) FILTER (WHERE c.status = 'Aguardando Confirmação')::int AS aguardando,
      count(*) FILTER (WHERE c.status = 'Concluído' AND c.concluido_em >= now() - interval '30 days')::int AS concluidas_30d,
      round(
        (avg(extract(epoch FROM (c.executado_em - c.encaminhado_em)))
          FILTER (WHERE c.executado_em >= now() - interval '30 days'
                    AND c.encaminhado_em IS NOT NULL
                    AND c.executado_em >= c.encaminhado_em) / 3600)::numeric,
        1
      ) AS tempo_medio_horas
    FROM public.chamados c
    WHERE c.coordenador_id = p.id
  ) n ON true
  LEFT JOIN LATERAL (
    SELECT x.created_at, x.autor_nome
    FROM public.cobrancas_coordenador x
    WHERE x.coordenador_id = p.id
    ORDER BY x.created_at DESC
    LIMIT 1
  ) cb ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS qtd
    FROM public.cobrancas_coordenador x
    WHERE x.coordenador_id = p.id AND x.created_at >= now() - interval '7 days'
  ) cb7 ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
      'id', o.id,
      'protocolo', o.protocolo,
      'categoria', o.categoria_servico,
      'endereco', o.endereco,
      'status', o.status,
      'sla_limite', o.sla_limite,
      'encaminhado_em', o.encaminhado_em,
      'visualizado_em', o.visualizado_em
    ) ORDER BY o.sla_limite NULLS LAST, o.encaminhado_em) AS lista
    FROM (
      SELECT *
      FROM public.chamados c
      WHERE c.coordenador_id = p.id AND c.status IN ('Encaminhada', 'Em Andamento')
      ORDER BY c.sla_limite NULLS LAST, c.encaminhado_em
      LIMIT 30
    ) o
  ) pend ON true
  WHERE p.role = 'coordenador'
    AND (
      (SELECT public.meu_papel_os()) IN ('admin', 'central')
      OR (
        (SELECT public.meu_papel_os()) = 'secretaria'
        AND p.regiao_id IS NOT DISTINCT FROM (SELECT public.minha_regiao_os())
      )
    )
  ORDER BY COALESCE(n.atrasadas, 0) DESC, COALESCE(n.abertas, 0) DESC, p.nome;
$$;

REVOKE ALL ON FUNCTION public.painel_coordenadores() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.painel_coordenadores() TO authenticated;

-- Cobrar coordenador: a regional só cobra os da sua região
-- (legado: só os sem região). O admin cobra qualquer um.
CREATE OR REPLACE FUNCTION public.registrar_cobranca_coordenador(p_coordenador UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  papel TEXT := public.papel_os(auth.uid());
  nome_autor TEXT;
  nome_coord TEXT;
  regiao_coord SMALLINT;
  qtd INTEGER;
BEGIN
  IF papel IS NULL OR papel NOT IN ('admin', 'secretaria') THEN
    RAISE EXCEPTION 'Só a Secretaria de Infraestrutura cobra o coordenador';
  END IF;

  SELECT nome, regiao_id INTO nome_coord, regiao_coord
  FROM public.profiles WHERE id = p_coordenador AND role = 'coordenador';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Coordenador não encontrado';
  END IF;
  IF papel = 'secretaria' AND regiao_coord IS DISTINCT FROM public.minha_regiao_os() THEN
    RAISE EXCEPTION 'Este coordenador não pertence à sua região';
  END IF;

  SELECT nome INTO nome_autor FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.chamado_historico (chamado_id, status_anterior, status_novo, coordenador_id, coordenador_nome, detalhe, autor_id, autor_nome)
  SELECT c.id, c.status::text, c.status::text, p_coordenador, nome_coord,
         'Coordenador cobrado pelo WhatsApp', auth.uid(), nome_autor
  FROM public.chamados c
  WHERE c.coordenador_id = p_coordenador AND c.status IN ('Encaminhada', 'Em Andamento');
  GET DIAGNOSTICS qtd = ROW_COUNT;

  INSERT INTO public.cobrancas_coordenador (coordenador_id, autor_id, autor_nome, qtd_os)
  VALUES (p_coordenador, auth.uid(), nome_autor, qtd);

  RETURN qtd;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_cobranca_coordenador(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_cobranca_coordenador(UUID) TO authenticated;

-- Relatório (versão de 20261010000004 + região): só as O.S. do alcance de quem pede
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
  regiao_id SMALLINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, c.categoria_servico, c.endereco, c.status, c.created_at, c.sla_limite,
         c.encaminhado_em, c.executado_em, c.concluido_em, c.coordenador_id, c.cobrancas,
         c.regiao_id
  FROM public.chamados c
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

-- Foto da O.S. (versão de 20261010000005): a equipe vê as fotos do seu
-- alcance, não mais todas. Coordenador e cidadão: igual a antes.
CREATE OR REPLACE FUNCTION public.pode_ver_foto_os(p_nome TEXT)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  partes TEXT[] := string_to_array(p_nome, '/');
  papel TEXT;
  os RECORD;
BEGIN
  IF auth.uid() IS NULL OR array_length(partes, 1) <> 2 THEN
    RETURN false;
  END IF;

  papel := public.papel_os(auth.uid());
  IF papel IN ('admin', 'central') THEN
    RETURN true;
  END IF;

  IF partes[1] !~ '^[0-9a-f-]{36}$' THEN
    RETURN false;
  END IF;

  SELECT c.coordenador_id, c.cidadao_id, c.status, c.regiao_id INTO os
  FROM public.chamados c WHERE c.id = partes[1]::uuid;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Regional (ou legado, com região nula): só as O.S. do seu alcance
  IF papel = 'secretaria' AND os.regiao_id IS NOT DISTINCT FROM public.minha_regiao_os() THEN
    RETURN true;
  END IF;

  -- Coordenador da O.S. (ativo)
  IF os.coordenador_id = auth.uid() AND papel = 'coordenador' THEN
    RETURN true;
  END IF;

  -- Cidadão dono do pedido: a própria foto sempre; a do serviço feito depois de concluída
  IF os.cidadao_id = auth.uid() THEN
    RETURN partes[2] LIKE 'cidadao-%' OR os.status = 'Concluído';
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.pode_ver_foto_os(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pode_ver_foto_os(TEXT) TO authenticated;
