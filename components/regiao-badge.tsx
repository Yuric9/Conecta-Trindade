import { COR_REGIAO, ehRegiaoId } from '@/lib/regioes';

/** Selo colorido "Região N". Sem região: não mostra nada (ou o texto de `vazio`). */
export function RegiaoBadge({
  regiaoId,
  nome,
  vazio,
  className = '',
}: {
  regiaoId?: number | null;
  nome?: string;
  vazio?: string;
  className?: string;
}) {
  if (!ehRegiaoId(regiaoId)) {
    return vazio ? (
      <span className={`inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-600 ${className}`}>
        {vazio}
      </span>
    ) : null;
  }
  const cor = COR_REGIAO[regiaoId];
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cor.fundo} ${cor.texto} ${cor.borda} ${className}`}>
      {nome || `Regional ${regiaoId}`}
    </span>
  );
}
