'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import { carregarRegioes } from '@/lib/regioes-api';

/** Abas para onde o admin vai resolver cada pendência */
export type AbaPendencia = 'regioes' | 'usuarios' | 'chamados';

interface RegiaoPend {
  id: number;
  nome: string;
  secretario: boolean;
  /** null = não dá para saber (modo demonstração) */
  equipe: number | null;
  coordenadores: number | null;
  bairros: number;
  contorno: boolean;
}

interface Dados {
  bairros_total: number;
  bairros_sem_regiao: number;
  os_central_sem_regiao: number | null;
  regioes: RegiaoPend[];
}

interface Item {
  texto: string;
  ajuda: string;
  aba: AbaPendencia;
  grave: boolean;
}

/** Monta a lista do que falta, do mais grave ao mais leve */
function listarPendencias(d: Dados): Item[] {
  const itens: Item[] = [];
  if (d.bairros_total === 0) {
    itens.push({
      texto: 'Nenhum bairro cadastrado',
      ajuda: 'Sem bairros, toda O.S. fica na Central. Use "Importar do cronograma" na aba Regiões e bairros.',
      aba: 'regioes',
      grave: true,
    });
  } else if (d.bairros_sem_regiao > 0) {
    itens.push({
      texto: `${d.bairros_sem_regiao} ${d.bairros_sem_regiao === 1 ? 'bairro sem região' : 'bairros sem região'}`,
      ajuda: 'O.S. desses bairros ficam na Central até você escolher a região de cada um.',
      aba: 'regioes',
      grave: true,
    });
  }
  for (const r of d.regioes) {
    if (r.equipe === 0) {
      itens.push({
        texto: `${r.nome}: ninguém da regional cadastrado`,
        ajuda: 'As O.S. chegam na região, mas ninguém vê nem recebe o aviso. Cadastre o secretário com a região certa na aba Usuários.',
        aba: 'usuarios',
        grave: true,
      });
    }
    if (r.coordenadores === 0) {
      itens.push({
        texto: `${r.nome}: nenhum coordenador`,
        ajuda: 'A regional não tem para quem encaminhar. Cadastre um "Coordenador de Serviço" com essa região na aba Usuários.',
        aba: 'usuarios',
        grave: true,
      });
    }
    if (!r.secretario) {
      itens.push({
        texto: `${r.nome}: falta o nome do secretário`,
        ajuda: 'Aparece no painel das regionais e na cobrança. Preencha na aba Regiões e bairros.',
        aba: 'regioes',
        grave: false,
      });
    }
    if (!r.contorno) {
      itens.push({
        texto: `${r.nome}: sem desenho no mapa`,
        ajuda: 'Envie o arquivo KML da região na aba Regiões e bairros para ela aparecer no mapa.',
        aba: 'regioes',
        grave: false,
      });
    }
  }
  if (d.os_central_sem_regiao) {
    itens.push({
      texto: `${d.os_central_sem_regiao} O.S. na Central sem região`,
      ajuda: 'O bairro não está cadastrado ou não tem região: a Central precisa enviar à mão.',
      aba: 'chamados',
      grave: false,
    });
  }
  return itens.sort((a, b) => Number(b.grave) - Number(a.grave));
}

/** Modo demonstração: só o que dá para saber pelas regiões e bairros */
async function dadosDemonstracao(): Promise<Dados> {
  const { regioes, bairros } = await carregarRegioes();
  const ativos = bairros.filter((b) => b.ativo);
  return {
    bairros_total: ativos.length,
    bairros_sem_regiao: ativos.filter((b) => !b.regiaoId).length,
    os_central_sem_regiao: null,
    regioes: regioes.map((r) => ({
      id: r.id,
      nome: r.nome,
      secretario: Boolean(r.secretarioNome?.trim()),
      equipe: null,
      coordenadores: null,
      bairros: ativos.filter((b) => b.regiaoId === r.id).length,
      contorno: Boolean(r.contorno),
    })),
  };
}

/** Cartão "O que falta no cadastro", na Visão geral do admin. */
export default function AdminPendenciasCadastro({ onIr }: { onIr: (aba: AbaPendencia) => void }) {
  const [dados, setDados] = useState<Dados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(false);
    try {
      if (!isSupabaseConfigured) {
        setDados(await dadosDemonstracao());
      } else {
        const { data, error } = await (supabase as any).rpc('pendencias_cadastro');
        if (error) throw error;
        setDados(data as Dados);
      }
    } catch {
      setErro(true);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (carregando && !dados) {
    return (
      <div className="mb-6 flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-600">
        <Loader2 className="h-4 w-4 animate-spin" /> Conferindo o cadastro…
      </div>
    );
  }
  // Função ainda não criada no banco (migração pendente): não atrapalha a tela
  if (erro || !dados) return null;

  const itens = listarPendencias(dados);
  const graves = itens.filter((i) => i.grave).length;

  if (itens.length === 0) {
    return (
      <div className="mb-6 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900">
        <CheckCircle2 className="h-5 w-5" /> Cadastro completo: bairros, regiões, equipes e coordenadores em ordem.
      </div>
    );
  }

  return (
    <section
      className={`mb-6 rounded-xl border p-4 ${graves ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-white'}`}
      aria-labelledby="titulo-pendencias"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="titulo-pendencias" className="flex items-center gap-2 font-bold text-gray-900">
            <AlertTriangle className={`h-5 w-5 ${graves ? 'text-amber-600' : 'text-gray-500'}`} aria-hidden />
            O que falta no cadastro
          </h3>
          <p className="text-sm text-gray-700">
            {graves
              ? `${graves} ${graves === 1 ? 'item impede' : 'itens impedem'} que as O.S. cheguem certas às regionais.`
              : 'Ajustes que deixam o sistema completo.'}
          </p>
        </div>
        <button
          type="button"
          onClick={carregar}
          className="flex h-10 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} aria-hidden />
          Conferir de novo
        </button>
      </div>
      <ul className="space-y-2">
        {itens.map((i) => (
          <li key={i.texto}>
            <button
              type="button"
              onClick={() => onIr(i.aba)}
              className="flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 text-left hover:border-[#006653]"
            >
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${i.grave ? 'bg-red-600' : 'bg-gray-400'}`} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-gray-900">
                  {i.texto}
                  <span className="sr-only">{i.grave ? ' (impede o roteamento)' : ' (ajuste)'}</span>
                </span>
                <span className="block text-sm text-gray-700">{i.ajuda}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-gray-500" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
