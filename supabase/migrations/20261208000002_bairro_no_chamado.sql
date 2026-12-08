-- =====================================================================
-- Bairro no chamado (Fase 2 do roteamento regional)
--
-- O cidadão passa a informar o bairro ao abrir a O.S. O texto digitado
-- (ou escolhido na lista) fica em chamados.bairro. Quando ele bate com
-- um bairro cadastrado (ignorando acento, maiúscula e espaços extras),
-- o banco preenche chamados.bairro_id sozinho. Sem bairro digitado, o
-- banco procura o nome de um bairro cadastrado dentro do endereço. Assim, quando o decreto
-- definir a região de cada bairro, as O.S. já ficam ligadas à região.
--
-- Só acrescenta colunas e gatilhos: nada do fluxo da O.S. muda.
--
-- Regras de acesso:
--  - a política chamados_insert_publico NÃO lista bairro nem bairro_id,
--    então o cidadão continua conseguindo abrir O.S. com esses campos;
--  - o gatilho chamado_fluxo_os só reage a status, coordenador e
--    resposta. Mudar apenas bairro_id não gera histórico nem exige
--    permissão especial.
-- =====================================================================

ALTER TABLE public.chamados
  ADD COLUMN IF NOT EXISTS bairro TEXT CHECK (bairro IS NULL OR length(bairro) <= 120),
  ADD COLUMN IF NOT EXISTS bairro_id UUID REFERENCES public.bairros(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS chamados_bairro_id_idx ON public.chamados (bairro_id);

-- Mesma normalização da coluna bairros.nome_normalizado
CREATE OR REPLACE FUNCTION public.normalizar_bairro(p_nome TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT regexp_replace(
    btrim(translate(lower(p_nome), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')),
    '\s+', ' ', 'g'
  );
$$;

-- Texto "comparável": normalizado e sem pontuação, com espaço nas pontas.
-- " rua 10 setor central trindade go " contém " setor central ".
CREATE OR REPLACE FUNCTION public.texto_comparavel(p_texto TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT ' ' || btrim(regexp_replace(public.normalizar_bairro(p_texto), '[^a-z0-9]+', ' ', 'g')) || ' ';
$$;

-- ---------------------------------------------------------------------
-- Chamado novo, ou com bairro/endereço alterado: acha o bairro.
--  1. Pelo campo bairro (o que o cidadão digitou ou escolheu).
--  2. Sem bairro reconhecido: procura o nome de um bairro cadastrado
--     dentro do endereço. Se dois servirem ("Setor Cristina" e
--     "Setor Cristina II"), fica o nome mais longo.
-- O cidadão não precisa saber de regiões: o bairro basta.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chamado_vincular_bairro()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_achado public.bairros%ROWTYPE;
BEGIN
  NEW.bairro := NULLIF(btrim(COALESCE(NEW.bairro, '')), '');
  NEW.bairro_id := NULL;

  IF NEW.bairro IS NOT NULL THEN
    SELECT b.id INTO NEW.bairro_id
    FROM public.bairros b
    WHERE b.nome_normalizado = public.normalizar_bairro(NEW.bairro)
    LIMIT 1;
  END IF;

  IF NEW.bairro_id IS NULL AND NEW.endereco IS NOT NULL THEN
    SELECT b.* INTO v_achado
    FROM public.bairros b
    WHERE b.ativo
      AND public.texto_comparavel(NEW.endereco) LIKE '%' || public.texto_comparavel(b.nome) || '%'
    ORDER BY length(b.nome_normalizado) DESC
    LIMIT 1;

    IF FOUND THEN
      NEW.bairro_id := v_achado.id;
      -- Sem bairro digitado, guarda o nome achado no endereço
      NEW.bairro := COALESCE(NEW.bairro, v_achado.nome);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_chamados_vincular_bairro ON public.chamados;
CREATE TRIGGER trg_chamados_vincular_bairro
  BEFORE INSERT OR UPDATE OF bairro, endereco ON public.chamados
  FOR EACH ROW EXECUTE FUNCTION public.chamado_vincular_bairro();

-- ---------------------------------------------------------------------
-- Bairro cadastrado (ou renomeado): liga as O.S. antigas que ainda estão
-- sem bairro_id. Só mexe em bairro_id; chamado_fluxo_os não gera
-- histórico nem bloqueia (não mudou status, coordenador nem resposta).
-- Roda como dono da função, então vale mesmo com RLS.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bairro_vincular_chamados()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- O.S. com esse bairro digitado
  UPDATE public.chamados c
  SET bairro_id = NEW.id
  WHERE c.bairro_id IS NULL
    AND c.bairro IS NOT NULL
    AND public.normalizar_bairro(c.bairro) = NEW.nome_normalizado;

  -- O.S. ainda sem bairro reconhecido, com o nome dele no endereço.
  -- Liga pelo endereço e mantém o texto que o cidadão digitou; sem texto,
  -- guarda o nome do bairro. (Mudar só bairro_id não dispara
  -- chamado_vincular_bairro.)
  UPDATE public.chamados c
  SET bairro_id = NEW.id,
      bairro = COALESCE(c.bairro, NEW.nome)
  WHERE c.bairro_id IS NULL
    AND c.endereco IS NOT NULL
    AND public.texto_comparavel(c.endereco) LIKE '%' || public.texto_comparavel(NEW.nome) || '%';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_bairros_vincular_chamados ON public.bairros;
CREATE TRIGGER trg_bairros_vincular_chamados
  AFTER INSERT OR UPDATE OF nome ON public.bairros
  FOR EACH ROW EXECUTE FUNCTION public.bairro_vincular_chamados();

-- Funções de gatilho não precisam ser chamáveis pela API (/rest/v1/rpc).
REVOKE ALL ON FUNCTION public.chamado_vincular_bairro() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bairro_vincular_chamados() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- Leitura pela equipe (SELECT é por coluna em chamados)
-- ---------------------------------------------------------------------
GRANT SELECT (bairro, bairro_id) ON public.chamados TO authenticated;
