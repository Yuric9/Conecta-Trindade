'use client';

import { useCallback, useEffect, useState } from 'react';
import { carregarRegioes } from '@/lib/regioes-api';
import { normalizarBairro, pontoNoContorno, type Bairro, type Regiao } from '@/lib/regioes';

type Dados = { regioes: Regiao[]; bairros: Bairro[] };

let cache: Promise<Dados> | null = null;

/** Carrega uma vez por página; em caso de falha, listas vazias (e tenta de novo na próxima vez). */
function carregarUmaVez(): Promise<Dados> {
  if (!cache) {
    cache = carregarRegioes().catch(() => {
      cache = null;
      return { regioes: [], bairros: [] };
    });
  }
  return cache;
}

/** Depois de alterar regiões ou bairros: a próxima tela que abrir lê de novo. */
export function esquecerRegioesCarregadas() {
  cache = null;
}

export type SituacaoRegiao = 'sugerida' | 'sem_regiao' | 'sem_bairro' | 'bairro_nao_cadastrado';

export interface RegiaoSugerida {
  bairroNome: string | null;
  regiao: Regiao | null;
  situacao: SituacaoRegiao;
}

export function useRegioes() {
  const [dados, setDados] = useState<Dados>({ regioes: [], bairros: [] });
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let vivo = true;
    carregarUmaVez().then((d) => {
      if (!vivo) return;
      setDados(d);
      setCarregando(false);
    });
    return () => {
      vivo = false;
    };
  }, []);

  const { regioes, bairros } = dados;

  const regiaoSugerida = useCallback(
    (chamado: {
      bairro?: string | null;
      bairro_id?: string | null;
      latitude?: number | null;
      longitude?: number | null;
    }): RegiaoSugerida => {
      const texto = chamado.bairro?.trim() || null;
      let achado: Bairro | undefined;
      if (chamado.bairro_id) achado = bairros.find((b) => b.id === chamado.bairro_id);
      if (!achado && texto) {
        const chave = normalizarBairro(texto);
        achado = bairros.find((b) => normalizarBairro(b.nome) === chave);
      }
      // Bairro da divisa é dividido: o ponto no mapa decide a região (mesma regra do banco)
      const { latitude: lat, longitude: lng } = chamado;
      if (lat != null && lng != null) {
        const pelaArea = regioes.find((r) => r.contorno && pontoNoContorno(lat, lng, r.contorno));
        if (pelaArea) return { bairroNome: achado?.nome ?? texto, regiao: pelaArea, situacao: 'sugerida' };
      }
      if (achado) {
        const regiao = achado.regiaoId ? regioes.find((r) => r.id === achado!.regiaoId) ?? null : null;
        return regiao
          ? { bairroNome: achado.nome, regiao, situacao: 'sugerida' }
          : { bairroNome: achado.nome, regiao: null, situacao: 'sem_regiao' };
      }
      if (texto || chamado.bairro_id) {
        return { bairroNome: texto, regiao: null, situacao: 'bairro_nao_cadastrado' };
      }
      return { bairroNome: null, regiao: null, situacao: 'sem_bairro' };
    },
    [regioes, bairros],
  );

  return { regioes, bairros, carregando, regiaoSugerida };
}
