-- =====================================================================
-- Contorno de cada Região de Zeladoria Urbana no mapa
--
-- O admin envia o desenho da região (arquivo KML exportado do Google
-- Earth) na aba Regiões. O servidor converte para GeoJSON e guarda aqui.
-- O mapa de O.S. (principalmente o da Central) pinta as 4 regiões.
--
-- A leitura continua pública (política regioes_ler) e só o admin altera
-- (política regioes_admin_alterar), como os demais campos da região.
-- =====================================================================

ALTER TABLE public.regioes
  ADD COLUMN IF NOT EXISTS contorno JSONB;

ALTER TABLE public.regioes DROP CONSTRAINT IF EXISTS regioes_contorno_geojson;
ALTER TABLE public.regioes
  ADD CONSTRAINT regioes_contorno_geojson CHECK (
    contorno IS NULL
    OR (
      jsonb_typeof(contorno) = 'object'
      AND contorno->>'type' IN ('Polygon', 'MultiPolygon')
      AND jsonb_typeof(contorno->'coordinates') = 'array'
    )
  );

COMMENT ON COLUMN public.regioes.contorno IS
  'Desenho da região no mapa (GeoJSON Polygon ou MultiPolygon, [lng, lat]).';
