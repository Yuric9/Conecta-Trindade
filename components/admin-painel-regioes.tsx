'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatData } from '@/lib/types';
import type { PapelOS } from '@/lib/os-status';
import { COR_REGIAO, REGIAO_IDS, ehRegiaoId, type RegiaoId } from '@/lib/regioes';
import { useRegioes } from '@/lib/use-regioes';
import {
  carregarPainelRegioes,
  registrarCobrancaRegiao,
  carregarCobrancasRegiao,
  type LinhaRegiao,
} from '@/lib/painel-regioes';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { AlertTriangle, CheckCircle2, Clock, Inbox, Loader2, Megaphone, RefreshCw } from 'lucide-react';

interface Props {
  papel: PapelOS | null;
  /** Região da pessoa logada (regional); nulo para admin/central */
  regiaoId: RegiaoId | null;
}

interface Cobranca {
  id: number | string;
  regiao_id: number;
  autor_nome: string | null;
  texto: string;
  qtd_os: number;
  created_at: string;
}

const TEXTO_PADRAO = 'Há O.S. atrasadas na sua região. Por favor, verifique.';

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOuNulo = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** 50 h → "há 2 dias"; 5 h → "há 5 h" */
function haQuanto(horas: number | null): string {
  if (horas === null) return 'Fila vazia';
  if (horas < 1) return 'há menos de 1 h';
  if (horas < 24) return `há ${Math.floor(horas)} h`;
  const dias = Math.floor(horas / 24);
  return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

function duracao(horas: number | null): string {
  if (horas === null) return '—';
  if (horas < 1) return 'menos de 1 h';
  if (horas < 48) return `${Math.round(horas)} h`;
  return `${(horas / 24).toFixed(1).replace('.', ',')} dias`;
}

function Numero({ rotulo, valor, alerta }: { rotulo: string; valor: string | number; alerta?: boolean }) {
  return (
    <div className={`rounded-lg border p-2 ${alerta ? 'border-red-200 bg-red-50' : 'border-gray-100 bg-gray-50'}`}>
      <p className={`text-lg font-bold leading-tight ${alerta ? 'text-red-700' : 'text-gray-900'}`}>{valor}</p>
      <p className={`text-[11px] ${alerta ? 'text-red-700 font-semibold' : 'text-gray-600'}`}>{rotulo}</p>
    </div>
  );
}

/** Painel das regionais: números por região, comparativo e cobrança pela Central. */
export default function AdminPainelRegioes({ papel, regiaoId }: Props) {
  const { regioes } = useRegioes();
  const [linhas, setLinhas] = useState<LinhaRegiao[]>([]);
  const [cobrancas, setCobrancas] = useState<Cobranca[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cobrando, setCobrando] = useState<RegiaoId | null>(null);
  const [texto, setTexto] = useState(TEXTO_PADRAO);
  const [enviando, setEnviando] = useState(false);
  const [erroCobranca, setErroCobranca] = useState<string | null>(null);

  const podeCobrar = papel === 'admin' || papel === 'central';
  const nomeRegiao = useCallback(
    (id: number) => regioes.find((r) => r.id === id)?.nome || `Região ${id}`,
    [regioes]
  );

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [l, c] = await Promise.all([
        carregarPainelRegioes().catch((e) => {
          throw e;
        }),
        carregarCobrancasRegiao(regiaoId ?? undefined).catch(() => []),
      ]);
      setLinhas(Array.isArray(l) ? l : []);
      setCobrancas(Array.isArray(c) ? (c as unknown as Cobranca[]) : []);
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar o painel.');
    } finally {
      setCarregando(false);
    }
  }, [regiaoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Uma linha por região (as que faltarem aparecem zeradas), mais a linha sem região
  const porRegiao = useMemo(() => {
    const visiveis = regiaoId ? [regiaoId] : REGIAO_IDS;
    return visiveis.map((id) => ({ id, linha: linhas.find((l) => Number(l.regiao_id) === id) ?? null }));
  }, [linhas, regiaoId]);
  const semRegiao = linhas.find((l) => l.regiao_id === null || l.regiao_id === undefined) ?? null;

  const maxAbertas = Math.max(1, ...porRegiao.map(({ linha }) => num(linha?.abertas)));

  const abrirCobranca = (id: RegiaoId) => {
    setCobrando(id);
    setTexto(TEXTO_PADRAO);
    setErroCobranca(null);
  };

  const enviarCobranca = async () => {
    if (!cobrando) return;
    if (!texto.trim()) {
      setErroCobranca('Escreva a mensagem da cobrança.');
      return;
    }
    setEnviando(true);
    setErroCobranca(null);
    try {
      const qtd = await registrarCobrancaRegiao(cobrando, texto.trim());
      const nome = nomeRegiao(cobrando);
      setAviso(
        qtd > 0
          ? `Cobrança enviada à ${nome}. Registrada em ${qtd} ${qtd === 1 ? 'O.S. atrasada ou parada' : 'O.S. atrasadas ou paradas'}.`
          : `Cobrança enviada à ${nome}. Nenhuma O.S. atrasada ou parada na fila no momento.`
      );
      setCobrando(null);
      carregar();
    } catch (e: any) {
      setErroCobranca(e?.message || 'Não foi possível registrar a cobrança.');
    } finally {
      setEnviando(false);
    }
  };

  if (papel === 'secretaria' && !regiaoId) {
    return (
      <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-600">
        O painel das regionais está disponível para quem é de uma região. Peça ao administrador para definir a sua região.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-gray-900">
            {regiaoId ? `Painel da ${nomeRegiao(regiaoId)}` : 'Painel das regionais'}
          </h2>
          <p className="text-xs text-gray-600">
            {regiaoId
              ? 'Números da sua região e cobranças recebidas da Central.'
              : 'Acompanhe cada regional e cobre quando houver O.S. atrasadas ou paradas na fila.'}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={carregar} disabled={carregando} className="text-xs h-8 gap-1.5">
          {carregando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Atualizar
        </Button>
      </div>

      {aviso && (
        <p role="status" className="flex items-start gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          {aviso}
        </p>
      )}
      {erro && (
        <p role="alert" className="flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
          {erro}
        </p>
      )}

      {carregando && linhas.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando…
        </p>
      ) : (
        <>
          {linhas.length === 0 && !erro && (
            <p className="rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-600">
              Ainda não há dados das regionais. Quando as O.S. forem enviadas às regiões, os números aparecem aqui.
            </p>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {porRegiao.map(({ id, linha }) => {
              const cor = COR_REGIAO[id];
              const atrasadas = num(linha?.atrasadas);
              const pct = numOuNulo(linha?.pct_no_prazo_30d);
              return (
                <section
                  key={id}
                  aria-label={nomeRegiao(id)}
                  className={`rounded-xl border bg-white p-4 shadow-sm ${cor.borda}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${cor.fundo} ${cor.texto} ${cor.borda}`}>
                        {nomeRegiao(id)}
                      </span>
                      <p className="mt-1 text-[11px] text-gray-600">
                        {linha?.secretario_nome ? `Secretário(a): ${linha.secretario_nome}` : 'Sem secretário(a) cadastrado'}
                      </p>
                    </div>
                    {podeCobrar && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => abrirCobranca(id)}
                        className="bg-amber-600 hover:bg-amber-700 text-white text-xs h-8 gap-1.5 font-semibold"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        Cobrar regional
                      </Button>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <Numero rotulo="Abertas" valor={num(linha?.abertas)} />
                    <Numero rotulo="Na fila" valor={num(linha?.na_fila)} />
                    <Numero rotulo="Com coordenador" valor={num(linha?.com_coordenador)} />
                    <Numero rotulo="Aguardando confirmação" valor={num(linha?.aguardando)} />
                    <Numero rotulo={atrasadas > 0 ? 'Atrasadas' : 'Atrasadas (nenhuma)'} valor={atrasadas} alerta={atrasadas > 0} />
                    <Numero rotulo="No prazo (30 dias)" valor={pct === null ? '—' : `${Math.round(pct)}%`} />
                  </div>

                  <dl className="mt-3 space-y-1 text-[11px] text-gray-700">
                    <div className="flex justify-between gap-2">
                      <dt className="flex items-center gap-1"><Clock className="w-3 h-3" /> Tempo médio de conclusão</dt>
                      <dd className="font-semibold">{duracao(numOuNulo(linha?.tempo_medio_conclusao_horas))}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="flex items-center gap-1"><Inbox className="w-3 h-3" /> Fila mais antiga</dt>
                      <dd className={`font-semibold ${num(linha?.fila_mais_antiga_horas) >= 24 ? 'text-red-700' : ''}`}>
                        {haQuanto(numOuNulo(linha?.fila_mais_antiga_horas))}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="flex items-center gap-1"><Megaphone className="w-3 h-3" /> Última cobrança</dt>
                      <dd className="font-semibold text-right">
                        {linha?.ultima_cobranca
                          ? `${formatData(linha.ultima_cobranca)}${linha.ultima_cobranca_por ? ` · ${linha.ultima_cobranca_por}` : ''}`
                          : 'Nenhuma'}
                      </dd>
                    </div>
                  </dl>
                </section>
              );
            })}
          </div>

          {/* Comparativo entre regiões */}
          {!regiaoId && (
            <section className="rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="titulo-comparativo">
              <h3 id="titulo-comparativo" className="text-sm font-bold text-gray-900">Comparativo entre as regiões</h3>
              <p className="text-[11px] text-gray-600 mb-3">O.S. abertas em cada região; a parte vermelha são as atrasadas.</p>
              <ul className="space-y-2">
                {porRegiao.map(({ id, linha }) => {
                  const abertas = num(linha?.abertas);
                  const atrasadas = Math.min(num(linha?.atrasadas), abertas);
                  return (
                    <li key={id} className="flex items-center gap-2 text-xs">
                      <span className="w-20 shrink-0 font-semibold text-gray-800">{nomeRegiao(id)}</span>
                      <div
                        className="relative h-5 flex-1 rounded bg-gray-100"
                        role="img"
                        aria-label={`${nomeRegiao(id)}: ${abertas} abertas, ${atrasadas} atrasadas`}
                      >
                        <div className="absolute inset-y-0 left-0 flex overflow-hidden rounded" style={{ width: `${(abertas / maxAbertas) * 100}%` }}>
                          <div className="bg-[#006653]" style={{ width: abertas ? `${((abertas - atrasadas) / abertas) * 100}%` : 0 }} />
                          <div className="bg-red-600" style={{ width: abertas ? `${(atrasadas / abertas) * 100}%` : 0 }} />
                        </div>
                      </div>
                      <span className="w-24 shrink-0 text-right tabular-nums text-gray-700">
                        {abertas} ({atrasadas} atras.)
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 flex flex-wrap gap-x-4 text-[11px] text-gray-600">
                <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#006653]" /> No prazo</span>
                <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-red-600" /> Atrasadas</span>
              </p>
            </section>
          )}

          {/* Central e O.S. antigas */}
          {!regiaoId && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-gray-200 bg-white p-4">
                <p className="text-2xl font-bold text-gray-900">{num(semRegiao?.na_central)}</p>
                <p className="text-sm font-semibold text-gray-800">Na Central</p>
                <p className="text-[11px] text-gray-600">Pedidos pendentes, ainda sem região.</p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-white p-4">
                <p className="text-2xl font-bold text-gray-900">{num(semRegiao?.legado_abertas)}</p>
                <p className="text-sm font-semibold text-gray-800">O.S. antigas sem região</p>
                <p className="text-[11px] text-gray-600">Abertas e atendidas pela Secretaria sem região (cadastro anterior).</p>
              </div>
            </div>
          )}

          {/* Cobranças */}
          <section className="rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="titulo-cobrancas">
            <h3 id="titulo-cobrancas" className="text-sm font-bold text-gray-900">
              {regiaoId ? 'Cobranças recebidas da Central' : 'Cobranças recentes'}
            </h3>
            {cobrancas.length === 0 ? (
              <p className="mt-2 text-xs text-gray-600">Nenhuma cobrança registrada.</p>
            ) : (
              <ul className="mt-2 divide-y divide-gray-100">
                {cobrancas.map((c) => (
                  <li key={c.id} className="py-2 text-xs">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-gray-600">
                      {ehRegiaoId(c.regiao_id) && (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${COR_REGIAO[c.regiao_id].fundo} ${COR_REGIAO[c.regiao_id].texto} ${COR_REGIAO[c.regiao_id].borda}`}>
                          {nomeRegiao(c.regiao_id)}
                        </span>
                      )}
                      <span>{formatData(c.created_at)}</span>
                      {c.autor_nome && <span>· {c.autor_nome}</span>}
                      <span>· {num(c.qtd_os)} {num(c.qtd_os) === 1 ? 'O.S.' : 'O.S.'}</span>
                    </p>
                    <p className="mt-0.5 text-gray-900">{c.texto}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <Dialog open={cobrando !== null} onOpenChange={(v) => !v && !enviando && setCobrando(null)}>
        <DialogContent className="max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-gray-900">
              Cobrar {cobrando ? nomeRegiao(cobrando) : 'regional'}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600">
            A cobrança fica registrada e aparece no histórico das O.S. atrasadas ou paradas na fila há mais de 24 h.
          </p>
          <div>
            <Label htmlFor="texto-cobranca" className="text-xs font-semibold text-gray-700">Mensagem *</Label>
            <Textarea
              id="texto-cobranca"
              rows={3}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              maxLength={500}
              className="mt-1 text-sm"
            />
          </div>
          {erroCobranca && (
            <p role="alert" className="flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
              {erroCobranca}
            </p>
          )}
          <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2">
            <Button type="button" variant="outline" onClick={() => setCobrando(null)} disabled={enviando} className="text-xs h-9">
              Voltar
            </Button>
            <Button type="button" onClick={enviarCobranca} disabled={enviando} className="bg-amber-600 hover:bg-amber-700 text-white text-xs h-9 gap-1.5 font-semibold">
              {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
              Enviar cobrança
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
