'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertTriangle, CheckCircle2, Download, Edit2, Map as MapIcon, Phone, Plus, Search, Trash2, Upload, UserRound } from 'lucide-react';
import { esquecerRegioesCarregadas } from '@/lib/use-regioes';
import { COR_REGIAO, REGIAO_IDS, type Bairro, type Regiao, type RegiaoId } from '@/lib/regioes';
import {
  apagarBairro,
  carregarRegioes,
  definirRegiaoDosBairros,
  importarBairrosDoCronograma,
  salvarBairro,
  salvarRegiao,
  salvarContornoRegiao,
} from '@/lib/regioes-api';

type Filtro = 'TODAS' | 'SEM' | RegiaoId;
type Aviso = { tipo: 'ok' | 'erro'; texto: string } | null;

const selectClasse =
  'h-9 rounded-md border border-gray-300 bg-white px-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#006653]';

/** "" ↔ null; "1".."4" ↔ RegiaoId */
const paraRegiaoId = (v: string): RegiaoId | null => (v ? (Number(v) as RegiaoId) : null);

/**
 * Aba do admin: as 4 Regiões de Zeladoria Urbana (PLC 3/2026, art. 24)
 * e os bairros de cada uma. Enquanto o decreto não sai, os bairros podem
 * ficar "sem região".
 */
export default function AdminRegioesTab() {
  const [regioes, setRegioes] = useState<Regiao[]>([]);
  const [bairros, setBairros] = useState<Bairro[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState<Aviso>(null);

  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('TODAS');
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [regiaoEmLote, setRegiaoEmLote] = useState('');

  const [editandoRegiao, setEditandoRegiao] = useState<Regiao | null>(null);
  const [editandoBairro, setEditandoBairro] = useState<Partial<Bairro> | null>(null);
  const [apagando, setApagando] = useState<Bairro | null>(null);
  const [confirmarImportar, setConfirmarImportar] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const recarregar = async () => {
    try {
      const dados = await carregarRegioes();
      setRegioes(dados.regioes);
      setBairros(dados.bairros);
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    recarregar();
  }, []);

  // Trocar o filtro ou a busca limpa a seleção: assim "Mover" nunca pega bairro fora da tela
  useEffect(() => {
    setSelecionados(new Set());
  }, [busca, filtro]);

  // O aviso some sozinho depois de alguns segundos
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 5000);
    return () => clearTimeout(t);
  }, [aviso]);

  /** Executa uma gravação mostrando o resultado na faixa de aviso */
  const executar = async (acao: () => Promise<string | void>) => {
    setSalvando(true);
    try {
      const msg = await acao();
      esquecerRegioesCarregadas(); // mapa e fichas leem a versão nova
      if (msg) setAviso({ tipo: 'ok', texto: msg });
      return true;
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const nomeRegiao = (id: RegiaoId) => regioes.find((r) => r.id === id)?.nome || `Regional ${id}`;

  const contagem = useMemo(() => {
    const porRegiao: Record<string, number> = { SEM: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const b of bairros) porRegiao[b.regiaoId ?? 'SEM']++;
    return porRegiao;
  }, [bairros]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return bairros
      .filter((b) => (filtro === 'TODAS' ? true : filtro === 'SEM' ? b.regiaoId === null : b.regiaoId === filtro))
      .filter((b) => !termo || b.nome.toLowerCase().includes(termo))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [bairros, busca, filtro]);

  const todosMarcados = lista.length > 0 && lista.every((b) => selecionados.has(b.id));

  const alternarTodos = () => {
    const novo = new Set(selecionados);
    if (todosMarcados) lista.forEach((b) => novo.delete(b.id));
    else lista.forEach((b) => novo.add(b.id));
    setSelecionados(novo);
  };

  const alternar = (id: string) => {
    const novo = new Set(selecionados);
    if (novo.has(id)) novo.delete(id);
    else novo.add(id);
    setSelecionados(novo);
  };

  // ---------- Ações ----------
  const mudarRegiaoDoBairro = (bairro: Bairro, regiaoId: RegiaoId | null) =>
    executar(async () => {
      const salvo = await salvarBairro({ ...bairro, regiaoId });
      setBairros((atual) => atual.map((b) => (b.id === salvo.id ? salvo : b)));
      return `${salvo.nome}: ${regiaoId ? nomeRegiao(regiaoId) : 'sem região'}.`;
    });

  const moverSelecionados = () =>
    executar(async () => {
      const ids = Array.from(selecionados);
      const regiaoId = paraRegiaoId(regiaoEmLote);
      const alterados = await definirRegiaoDosBairros(ids, regiaoId);
      setBairros((atual) => atual.map((b) => (selecionados.has(b.id) ? { ...b, regiaoId } : b)));
      setSelecionados(new Set());
      return `${alterados} bairro(s) movido(s) para ${regiaoId ? nomeRegiao(regiaoId) : '"sem região"'}.`;
    });

  const gravarRegiao = async () => {
    if (!editandoRegiao) return;
    const ok = await executar(async () => {
      const salva = await salvarRegiao(editandoRegiao);
      // A resposta não traz o desenho: mantém o que já estava
      setRegioes((atual) => atual.map((r) => (r.id === salva.id ? { ...salva, contorno: r.contorno } : r)));
      return `${salva.nome} atualizada.`;
    });
    if (ok) setEditandoRegiao(null);
  };

  // Desenho da região no mapa: arquivo KML exportado do Google Earth
  const enviarContorno = (id: RegiaoId, arquivo: File | null) =>
    executar(async () => {
      const kml = arquivo ? await arquivo.text() : null;
      const salva = await salvarContornoRegiao(id, kml);
      setRegioes((atual) => atual.map((r) => (r.id === id ? { ...r, contorno: salva.contorno ?? null } : r)));
      return kml ? `Desenho da ${salva.nome} salvo: ela já aparece no mapa de O.S.` : `Desenho da ${salva.nome} removido do mapa.`;
    });

  const gravarBairro = async () => {
    if (!editandoBairro) return;
    const ok = await executar(async () => {
      const salvo = await salvarBairro({
        id: editandoBairro.id,
        nome: editandoBairro.nome || '',
        regiaoId: editandoBairro.regiaoId ?? null,
        ativo: editandoBairro.ativo !== false,
      });
      setBairros((atual) =>
        editandoBairro.id ? atual.map((b) => (b.id === salvo.id ? salvo : b)) : [...atual, salvo]
      );
      return editandoBairro.id ? `Bairro ${salvo.nome} atualizado.` : `Bairro ${salvo.nome} cadastrado.`;
    });
    if (ok) setEditandoBairro(null);
  };

  const confirmarApagar = async () => {
    if (!apagando) return;
    const alvo = apagando;
    const ok = await executar(async () => {
      await apagarBairro(alvo.id);
      setBairros((atual) => atual.filter((b) => b.id !== alvo.id));
      setSelecionados((atual) => {
        const novo = new Set(atual);
        novo.delete(alvo.id);
        return novo;
      });
      return `Bairro ${alvo.nome} apagado.`;
    });
    if (ok) setApagando(null);
  };

  const importar = async () => {
    const ok = await executar(async () => {
      const n = await importarBairrosDoCronograma();
      await recarregar();
      return n > 0 ? `${n} bairro(s) importado(s) do cronograma de coleta.` : 'Todos os bairros do cronograma já estavam cadastrados.';
    });
    if (ok) setConfirmarImportar(false);
  };

  if (carregando) {
    return <p className="py-10 text-center text-sm text-gray-500">Carregando regiões e bairros…</p>;
  }

  return (
    <div className="space-y-6">
      {aviso && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${
            aviso.tipo === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {aviso.tipo === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{aviso.texto}</span>
        </div>
      )}

      {/* Cabeçalho */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardContent className="p-6">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-emerald-50 p-2 text-[#006653]">
              <MapIcon className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Regiões de Zeladoria Urbana</h2>
              <p className="mt-1 text-sm text-gray-600">
                Cada região tem uma Secretaria Executiva de Zeladoria Urbana e cuida dos seus bairros. A divisão dos
                bairros será definida por decreto. Enquanto isso, os bairros podem ficar <strong>sem região</strong>.
              </p>
              {contagem.SEM > 0 && (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {contagem.SEM} bairro(s) ainda sem região
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* As 4 regiões */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {REGIAO_IDS.map((id) => {
          const regiao = regioes.find((r) => r.id === id) || { id, nome: `Regional ${id}`, secretarioNome: null, telefone: null };
          const cor = COR_REGIAO[id];
          return (
            <Card key={id} className={`border ${cor.borda} ${cor.fundo} shadow-sm`}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className={`text-base font-semibold ${cor.texto}`}>{regiao.nome}</p>
                    <p className="text-xs text-gray-600">{contagem[id]} bairro(s)</p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setEditandoRegiao({ ...regiao })} aria-label={`Editar ${regiao.nome}`}>
                    <Edit2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="mt-3 space-y-1 text-sm text-gray-700">
                  <p className="flex items-center gap-1.5">
                    <UserRound className="h-3.5 w-3.5 text-gray-500" />
                    {regiao.secretarioNome || <span className="italic text-gray-400">Secretário não informado</span>}
                  </p>
                  {regiao.telefone && (
                    <p className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-gray-500" />
                      {regiao.telefone}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setFiltro(id)}
                  className={`mt-3 text-xs font-medium underline-offset-2 hover:underline ${cor.texto}`}
                >
                  Ver bairros desta região
                </button>
                {/* Desenho no mapa de O.S. */}
                <div className="mt-3 border-t border-black/5 pt-3 text-xs">
                  <p className="mb-1.5 flex items-center gap-1.5 text-gray-700">
                    <MapIcon className="h-3.5 w-3.5 text-gray-500" />
                    {regiao.contorno ? 'Desenho no mapa ✓' : <span className="italic text-gray-400">Sem desenho no mapa</span>}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className={`inline-flex cursor-pointer items-center gap-1 rounded border bg-white px-2 py-1 font-medium ${cor.texto} ${cor.borda} ${salvando ? 'pointer-events-none opacity-50' : ''}`}>
                      <Upload className="h-3 w-3" />
                      {regiao.contorno ? 'Trocar KML' : 'Enviar KML'}
                      <input
                        type="file"
                        accept=".kml,application/vnd.google-earth.kml+xml"
                        className="sr-only"
                        onChange={(e) => {
                          const arquivo = e.target.files?.[0] ?? null;
                          e.target.value = '';
                          if (arquivo) enviarContorno(id, arquivo);
                        }}
                      />
                    </label>
                    {regiao.contorno && (
                      <button
                        type="button"
                        disabled={salvando}
                        onClick={() => enviarContorno(id, null)}
                        className="rounded px-2 py-1 text-gray-500 hover:text-red-600 disabled:opacity-50"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Bairros */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-gray-900">Bairros ({bairros.length})</h3>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirmarImportar(true)} disabled={salvando}>
                <Download className="mr-1.5 h-4 w-4" />
                Importar do cronograma de coleta
              </Button>
              <Button
                size="sm"
                className="bg-[#006653] hover:bg-[#00574a]"
                onClick={() => setEditandoBairro({ nome: '', regiaoId: filtro !== 'TODAS' && filtro !== 'SEM' ? filtro : null, ativo: true })}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Novo bairro
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar bairro…" className="pl-9" />
            </div>
            <select
              aria-label="Filtrar por região"
              className={selectClasse}
              value={String(filtro)}
              onChange={(e) => {
                const v = e.target.value;
                setFiltro(v === 'TODAS' || v === 'SEM' ? v : (Number(v) as RegiaoId));
              }}
            >
              <option value="TODAS">Todas as regiões</option>
              <option value="SEM">Sem região ({contagem.SEM})</option>
              {REGIAO_IDS.map((id) => (
                <option key={id} value={id}>
                  {nomeRegiao(id)} ({contagem[id]})
                </option>
              ))}
            </select>
          </div>

          {/* Mover vários de uma vez */}
          {selecionados.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
              <span className="font-medium text-emerald-900">{selecionados.size} selecionado(s). Mover para:</span>
              <select aria-label="Região de destino" className={selectClasse} value={regiaoEmLote} onChange={(e) => setRegiaoEmLote(e.target.value)}>
                <option value="">Sem região</option>
                {REGIAO_IDS.map((id) => (
                  <option key={id} value={id}>
                    {nomeRegiao(id)}
                  </option>
                ))}
              </select>
              <Button size="sm" className="bg-[#006653] hover:bg-[#00574a]" onClick={moverSelecionados} disabled={salvando}>
                Mover
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelecionados(new Set())}>
                Limpar seleção
              </Button>
            </div>
          )}

          {bairros.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-300 p-8 text-center text-sm text-gray-600">
              Nenhum bairro cadastrado ainda. Use <strong>Importar do cronograma de coleta</strong> para começar com os
              bairros que já existem no sistema, ou cadastre um por um.
            </div>
          ) : lista.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-500">Nenhum bairro encontrado com esse filtro.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-gray-200">
              <div className="flex items-center gap-3 border-b border-gray-200 bg-gray-50 px-3 py-2 text-xs font-medium text-gray-600">
                <Checkbox checked={todosMarcados} onCheckedChange={alternarTodos} aria-label="Selecionar todos da lista" />
                <span className="flex-1">Bairro</span>
                <span className="w-40">Região</span>
                <span className="w-16 text-right">Ações</span>
              </div>
              <ul className="divide-y divide-gray-100">
                {lista.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 px-3 py-2">
                    <Checkbox checked={selecionados.has(b.id)} onCheckedChange={() => alternar(b.id)} aria-label={`Selecionar ${b.nome}`} />
                    <span className={`flex-1 text-sm ${b.ativo ? 'text-gray-900' : 'text-gray-400 line-through'}`}>{b.nome}</span>
                    <select
                      aria-label={`Região de ${b.nome}`}
                      className={`${selectClasse} w-40 ${b.regiaoId ? '' : 'border-amber-300 bg-amber-50 text-amber-800'}`}
                      value={b.regiaoId ?? ''}
                      disabled={salvando}
                      onChange={(e) => mudarRegiaoDoBairro(b, paraRegiaoId(e.target.value))}
                    >
                      <option value="">Sem região</option>
                      {REGIAO_IDS.map((id) => (
                        <option key={id} value={id}>
                          {nomeRegiao(id)}
                        </option>
                      ))}
                    </select>
                    <div className="flex w-16 justify-end gap-1">
                      <button type="button" className="rounded p-1 text-gray-500 hover:bg-gray-100" onClick={() => setEditandoBairro({ ...b })} aria-label={`Editar ${b.nome}`}>
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button type="button" className="rounded p-1 text-red-500 hover:bg-red-50" onClick={() => setApagando(b)} aria-label={`Apagar ${b.nome}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Editar região */}
      <Dialog open={!!editandoRegiao} onOpenChange={(aberto) => !aberto && setEditandoRegiao(null)}>
        <DialogContent className="bg-white">
          <DialogHeader>
            <DialogTitle>Editar região</DialogTitle>
          </DialogHeader>
          {editandoRegiao && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="regiao-nome">Nome</Label>
                <Input id="regiao-nome" value={editandoRegiao.nome} maxLength={80} onChange={(e) => setEditandoRegiao({ ...editandoRegiao, nome: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="regiao-secretario">Secretário(a) executivo(a)</Label>
                <Input id="regiao-secretario" value={editandoRegiao.secretarioNome || ''} maxLength={120} onChange={(e) => setEditandoRegiao({ ...editandoRegiao, secretarioNome: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="regiao-telefone">Telefone</Label>
                <Input id="regiao-telefone" value={editandoRegiao.telefone || ''} maxLength={40} onChange={(e) => setEditandoRegiao({ ...editandoRegiao, telefone: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditandoRegiao(null)}>
              Cancelar
            </Button>
            <Button className="bg-[#006653] hover:bg-[#00574a]" onClick={gravarRegiao} disabled={salvando}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Novo / editar bairro */}
      <Dialog open={!!editandoBairro} onOpenChange={(aberto) => !aberto && setEditandoBairro(null)}>
        <DialogContent className="bg-white">
          <DialogHeader>
            <DialogTitle>{editandoBairro?.id ? 'Editar bairro' : 'Novo bairro'}</DialogTitle>
          </DialogHeader>
          {editandoBairro && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="bairro-nome">Nome do bairro</Label>
                <Input id="bairro-nome" value={editandoBairro.nome || ''} maxLength={120} onChange={(e) => setEditandoBairro({ ...editandoBairro, nome: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bairro-regiao">Região</Label>
                <select
                  id="bairro-regiao"
                  className={`${selectClasse} w-full`}
                  value={editandoBairro.regiaoId ?? ''}
                  onChange={(e) => setEditandoBairro({ ...editandoBairro, regiaoId: paraRegiaoId(e.target.value) })}
                >
                  <option value="">Sem região (decreto pendente)</option>
                  {REGIAO_IDS.map((id) => (
                    <option key={id} value={id}>
                      {nomeRegiao(id)}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <Checkbox checked={editandoBairro.ativo !== false} onCheckedChange={(v) => setEditandoBairro({ ...editandoBairro, ativo: v === true })} />
                Bairro ativo (aparece para o cidadão)
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditandoBairro(null)}>
              Cancelar
            </Button>
            <Button className="bg-[#006653] hover:bg-[#00574a]" onClick={gravarBairro} disabled={salvando}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmar apagar */}
      <Dialog open={!!apagando} onOpenChange={(aberto) => !aberto && setApagando(null)}>
        <DialogContent className="bg-white">
          <DialogHeader>
            <DialogTitle>Apagar bairro?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600">
            O bairro <strong>{apagando?.nome}</strong> sai da lista. Se ele só mudou de nome, prefira editar.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApagando(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={confirmarApagar} disabled={salvando}>
              Apagar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmar importação */}
      <Dialog open={confirmarImportar} onOpenChange={setConfirmarImportar}>
        <DialogContent className="bg-white">
          <DialogHeader>
            <DialogTitle>Importar bairros do cronograma de coleta?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600">
            Os bairros da planilha de coleta de lixo entram na lista <strong>sem região</strong>. Os que já estão
            cadastrados não se repetem. Depois, confira os nomes: a planilha original tem alguns erros de digitação.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarImportar(false)}>
              Cancelar
            </Button>
            <Button className="bg-[#006653] hover:bg-[#00574a]" onClick={importar} disabled={salvando}>
              Importar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
