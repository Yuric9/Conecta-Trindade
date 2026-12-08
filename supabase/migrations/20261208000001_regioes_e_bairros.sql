-- =====================================================================
-- Regiões de Zeladoria Urbana e bairros (Fase 1 do roteamento regional)
--
-- PLC nº 3/2026 (altera a LC 69/2024), art. 24, § 1º: haverá uma
-- Secretaria Executiva de Zeladoria Urbana para cada uma das Regiões
-- 1, 2, 3 e 4, e os bairros de cada região serão definidos por decreto.
--
-- Por isso:
--  - as 4 regiões já nascem cadastradas (o admin só ajusta nome e
--    secretário);
--  - o bairro pode ficar SEM região até o decreto sair;
--  - nada no fluxo da O.S. muda nesta fase. Os chamados ainda não usam
--    estas tabelas.
--
-- Leitura: pública (o formulário do cidadão vai listar os bairros).
-- Gravação: só administradores.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.regioes (
  id SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 4),
  nome TEXT NOT NULL CHECK (length(nome) BETWEEN 3 AND 80),
  secretario_nome TEXT CHECK (secretario_nome IS NULL OR length(secretario_nome) <= 120),
  telefone TEXT CHECK (telefone IS NULL OR length(telefone) <= 40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trigger_regioes_updated_at
  BEFORE UPDATE ON public.regioes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Referência de cada região (desenhos no mapa enviados pela Prefeitura):
--  1 = Centro (com o cemitério), 2 = Setor Monte Sinay,
--  3 = Setor Pontakayana, 4 = Conjunto Dona Íris.
INSERT INTO public.regioes (id, nome) VALUES
  (1, 'Região 1 – Centro'),
  (2, 'Região 2 – Monte Sinay'),
  (3, 'Região 3 – Pontakayana'),
  (4, 'Região 4 – Dona Íris')
ON CONFLICT (id) DO NOTHING;

-- Banco que já tinha os nomes provisórios ("Região 1"...): troca só
-- esses, sem mexer em um nome que o admin já tenha editado.
UPDATE public.regioes r
SET nome = v.nome
FROM (VALUES
  (1, 'Região 1 – Centro'),
  (2, 'Região 2 – Monte Sinay'),
  (3, 'Região 3 – Pontakayana'),
  (4, 'Região 4 – Dona Íris')
) AS v(id, nome)
WHERE r.id = v.id AND r.nome = 'Região ' || v.id;

CREATE TABLE IF NOT EXISTS public.bairros (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 120),
  -- Nome sem acento, minúsculo e com espaços simples: impede cadastrar
  -- "Setor Central" e "SETOR  CENTRAL" como bairros diferentes.
  nome_normalizado TEXT GENERATED ALWAYS AS (
    regexp_replace(
      btrim(translate(lower(nome), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')),
      '\s+', ' ', 'g'
    )
  ) STORED,
  -- Vazio = bairro ainda sem região (decreto pendente)
  regiao_id SMALLINT REFERENCES public.regioes(id) ON DELETE SET NULL,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS bairros_nome_normalizado_key ON public.bairros (nome_normalizado);
CREATE INDEX IF NOT EXISTS bairros_regiao_id_idx ON public.bairros (regiao_id);

CREATE TRIGGER trigger_bairros_updated_at
  BEFORE UPDATE ON public.bairros
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------
-- Regras de acesso
-- ---------------------------------------------------------------------
ALTER TABLE public.regioes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bairros ENABLE ROW LEVEL SECURITY;

CREATE POLICY "regioes_ler" ON public.regioes
  FOR SELECT TO anon, authenticated USING (true);

-- As 4 regiões são fixas por lei: o admin só altera, não cria nem apaga
CREATE POLICY "regioes_admin_alterar" ON public.regioes
  FOR UPDATE TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

CREATE POLICY "bairros_ler" ON public.bairros
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "bairros_admin_inserir" ON public.bairros
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.is_admin()));

CREATE POLICY "bairros_admin_alterar" ON public.bairros
  FOR UPDATE TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

CREATE POLICY "bairros_admin_apagar" ON public.bairros
  FOR DELETE TO authenticated USING ((SELECT public.is_admin()));
