'use client';

import { useEffect, useId, useState } from 'react';
import { carregarRegioes } from '@/lib/regioes-api';
import { normalizarBairro } from '@/lib/regioes';

/** Carrega uma vez os bairros ativos cadastrados (nomes). Em caso de erro, sem sugestões. */
export function useBairrosAtivos(): string[] {
  const [nomes, setNomes] = useState<string[]>([]);
  useEffect(() => {
    let vivo = true;
    carregarRegioes()
      .then(({ bairros }) => {
        if (vivo) setNomes(bairros.filter((b) => b.ativo).map((b) => b.nome));
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  return nomes;
}

/** Usa a grafia cadastrada quando o nome bate (sem acento/maiúsculas); senão, devolve o texto como veio. */
export function grafiaCadastrada(nome: string, cadastrados: string[]): string {
  const chave = normalizarBairro(nome);
  return cadastrados.find((n) => normalizarBairro(n) === chave) ?? nome.trim();
}

interface Props {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  sugestoes: string[];
  className?: string;
  disabled?: boolean;
}

/** Campo de texto livre com sugestões dos bairros cadastrados (datalist nativo). */
export function CampoBairro({ id, value, onChange, onBlur, sugestoes, className, disabled }: Props) {
  const listaId = `${useId()}-bairros`;
  return (
    <>
      <input
        id={id}
        type="text"
        list={sugestoes.length > 0 ? listaId : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        maxLength={120}
        autoComplete="off"
        placeholder="Ex.: Setor Central"
        className={className}
        disabled={disabled}
      />
      {sugestoes.length > 0 && (
        <datalist id={listaId}>
          {sugestoes.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      )}
    </>
  );
}
