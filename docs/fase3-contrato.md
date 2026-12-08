# Fase 3 — Roteamento regional: contrato entre as partes

Documento de trabalho do time (coordenador Ruflo). Nomes de colunas, funções
e regras abaixo são o contrato: banco, API e telas usam exatamente estes nomes.

## Regras de negócio
- 4 Regiões de Zeladoria Urbana (`regioes`, ids 1..4), cada uma com secretário, equipe e coordenadores próprios.
- O cidadão não sabe de regiões. O.S. criada com bairro que tem região → vai DIRETO para a regional
  (`status='Na Secretaria'`, `regiao_id`, `na_secretaria_em`). Sem região → fica `Pendente` na Central,
  que escolhe a região ao enviar ("Enviar à regional", região obrigatória, pré-preenchida pela sugestão).
- Central: acompanha cada regional (números/gráficos) e pode COBRAR cada regional. Continua tratando O.S. sem região,
  cancelando e respondendo ao cidadão.
- Regional (papel `secretaria` com região): vê só O.S. da sua região; escolhe coordenador só da sua região;
  confirma conclusão; devolve à Central ("não é da nossa região") por RPC.
- Coordenador: pertence a uma região (`profiles.regiao_id`); vê só as O.S. dele (igual a hoje).
- Admin: vê tudo; define a região de usuários/coordenadores.
- LEGADO (compatibilidade): servidor de papel `secretaria` SEM `regiao_id` atua só nas O.S. com `regiao_id IS NULL`
  (todas as atuais). Regra uniforme: `chamados.regiao_id IS NOT DISTINCT FROM profiles.regiao_id`.
  Ninguém perde acesso no dia da publicação.
- Pendentes antigos NÃO mudam sozinhos quando o bairro ganha região; a Central tem o botão
  "Rotear pendentes com sugestão" (RPC `rotear_pendentes_sugeridos`).
- Decisões do coordenador: prazo (sla) das O.S. roteadas é definido pela regional (o painel mostra a fila mais antiga);
  a cobrança de região grava histórico só nas O.S. ATRASADAS (sla vencido) ou PARADAS NA FILA (status 'Na Secretaria'
  há mais de 24h); admin também é barrado ao atribuir coordenador de outra região.

## A. Migration `supabase/migrations/20261208000003_roteamento_regional.sql`

Colunas e tabela:
- `chamados.regiao_id SMALLINT REFERENCES regioes(id)`; índice `(regiao_id, status)`;
  `CHECK (status::text <> 'Pendente' OR regiao_id IS NULL)` (nome: `chamados_pendente_sem_regiao`);
  `GRANT SELECT (regiao_id) ON chamados TO authenticated`.
- `profiles.regiao_id SMALLINT REFERENCES regioes(id) ON DELETE SET NULL` + índice.
- `cobrancas_regiao(id bigint identity pk, regiao_id smallint not null FK, autor_id uuid, autor_nome text, texto text not null,
  qtd_os int not null default 0, created_at timestamptz default now())`; RLS ligado; REVOKE ALL de PUBLIC/anon/authenticated
  (só RPCs acessam, como `cobrancas_coordenador`).

Helpers:
- `papel_os(uid)`: para `atendente`/`fiscal`: `regiao_id IS NOT NULL` → 'secretaria' (precedência); senão
  `secretaria='INFRAESTRUTURA'` → 'secretaria'; senão 'central'. `gestor` → 'secretaria'. Resto igual.
- `meu_papel_os() RETURNS text` e `minha_regiao_os() RETURNS smallint`: STABLE, SECURITY DEFINER,
  search_path=public, usam auth.uid(), exigem usuário ativo; GRANT EXECUTE TO authenticated.

Policies em `chamados`:
- SELECT `chamados_select_servidores` (recriar):
  `USING ( (select meu_papel_os()) IN ('admin','central') OR ((select meu_papel_os())='secretaria' AND regiao_id IS NOT DISTINCT FROM (select minha_regiao_os())) )`
- UPDATE `chamados_update_servidores`: mesmo USING; `WITH CHECK ((select meu_papel_os()) IN ('admin','central','secretaria'))`.
- INSERT `chamados_insert_publico`: mantém as exigências atuais de campos nulos/default, trocando a parte de
  status/na_secretaria_em/regiao_id/secretaria por:
  `( (status='Pendente' AND regiao_id IS NULL AND na_secretaria_em IS NULL AND secretaria IS NULL)
    OR (status='Na Secretaria' AND na_secretaria_em IS NOT NULL AND secretaria='INFRAESTRUTURA' AND regiao_id IS NOT NULL
        AND regiao_id = (SELECT b.regiao_id FROM bairros b WHERE b.id = bairro_id)) )`.
  Manter `(select auth.uid())` em cidadao_id como em 20261011000001.

Gatilhos:
- `chamado_rotear_novo()` BEFORE INSERT, SECURITY DEFINER, trigger `trg_chamados_zz_rotear`
  (nome ordena DEPOIS de `trg_chamados_vincular_bairro`). Só atua se status IN ('Pendente','Em Análise','Na Secretaria'):
  zera regiao_id/na_secretaria_em, força 'Pendente'; se `bairros.regiao_id` do `NEW.bairro_id` não for nulo →
  status 'Na Secretaria', regiao_id, na_secretaria_em=now(), secretaria='INFRAESTRUTURA'. REVOKE ALL da função.
- `chamado_historico_abertura()` (AFTER INSERT, substituir): linha "Chamado aberto" com status_novo='Pendente';
  se roteado, segunda linha Pendente→'Na Secretaria', detalhe 'Encaminhada automaticamente à Região N',
  autor_nome='Sistema', created_at=clock_timestamp().
- `chamado_fluxo_os()`: copiar a versão de 20261009000007 e acrescentar:
  - qualquer mudança para 'Pendente' → `regiao_id := NULL`, `na_secretaria_em := NULL` (e coordenador_id NULL como já for regra);
  - 'Pendente'→'Na Secretaria': `regiao_id := COALESCE(NEW.regiao_id, região do bairro_id)`; se nulo e auth.uid() não nulo
    → erro 'Escolha a região antes de enviar.'; `na_secretaria_em := now()`; `secretaria := COALESCE(secretaria,'INFRAESTRUTURA')`;
  - mudou regiao_id (com auth.uid() não nulo): admin livre; central só no passo Pendente→Na Secretaria;
    secretaria nunca → erro 'A regional não muda a região; devolva à central.';
  - papel 'secretaria' e `OLD.regiao_id IS DISTINCT FROM minha_regiao_os()` → erro (defesa em profundidade);
  - coordenador: ao definir coordenador_id (ou mudar região com coordenador), se NEW.regiao_id não nulo e
    profiles.regiao_id do coordenador diferente → erro 'O coordenador não pertence à região desta O.S.'
    (O.S. legada, região nula, aceita qualquer coordenador);
  - histórico: prefixar motivo com 'Enviada à Região N. ' no envio; 'Devolvida pela Região N: ' na devolução.
- `protect_profile_role()`: copiar a versão de 20261010000002 e acrescentar: quem não é admin não define/altera regiao_id
  (INSERT nem UPDATE).

RPCs novos (SECURITY DEFINER, search_path=public, REVOKE de PUBLIC/anon, GRANT a authenticated):
- `regional_devolver_os(p_chamado uuid, p_motivo text) RETURNS text` — papel secretaria (da região da O.S.) ou admin;
  só de 'Na Secretaria'; motivo obrigatório (até 500); UPDATE status='Pendente', motivo_acao='Devolvida pela Região N: '||motivo.
- `registrar_cobranca_regiao(p_regiao smallint, p_texto text) RETURNS integer` — só central/admin; texto 1..500;
  grava em cobrancas_regiao; grava histórico 'Região cobrada pela central: <texto>' nas O.S. da região ATRASADAS
  (sla_limite < now(), abertas) ou PARADAS NA FILA ('Na Secretaria' com na_secretaria_em < now()-24h); retorna quantas.
- `cobrancas_da_regiao(p_regiao smallint DEFAULT NULL, p_limite int DEFAULT 10)` →
  `(id, regiao_id, autor_nome, texto, qtd_os, created_at)`; central/admin qualquer região; regional só a própria; resto vazio.
- `painel_regioes()` → uma linha por região (1..4) + uma linha com regiao_id NULL. Colunas:
  `regiao_id, nome, secretario_nome, abertas, na_fila, com_coordenador, aguardando, atrasadas, sem_prazo, concluidas_30d,
  concluidas_no_prazo_30d, pct_no_prazo_30d, tempo_medio_conclusao_horas, tempo_medio_fila_horas, fila_mais_antiga_horas,
  ultima_cobranca, ultima_cobranca_por, cobrancas_7d, na_central, legado_abertas`.
  abertas = status IN ('Na Secretaria','Encaminhada','Em Andamento','Aguardando Confirmação'); na_fila='Na Secretaria';
  com_coordenador IN ('Encaminhada','Em Andamento'); aguardando='Aguardando Confirmação'; atrasadas = abertas com sla_limite<now();
  sem_prazo = abertas sem sla; no prazo = concluido_em <= sla_limite (30 dias); pct NULL se nenhum concluído com prazo;
  tempo conclusão = created_at→concluido_em; tempo fila = na_secretaria_em→encaminhado_em.
  Linha NULL só preenche na_central (Pendentes) e legado_abertas (não Pendentes com região nula, não concluídos/cancelados).
  Escopo: admin/central tudo; regional só a sua linha; legado/coordenador nada.
- `rotear_pendentes_sugeridos(p_limite int DEFAULT 200) RETURNS integer` — só central/admin; para cada Pendente com
  bairros.regiao_id, UPDATE para 'Na Secretaria' com a região (o gatilho de fluxo valida e grava histórico).

Funções existentes (DROP + CREATE quando o retorno muda; refazer GRANT):
- `equipe_coordenadores()` + coluna regiao_id; escopo: admin/central todos; regional os da região; legado os sem região.
- `painel_coordenadores()` + regiao_id, mesmo escopo.
- `relatorio_os_dados()` + regiao_id, escopo por meu_papel_os/minha_regiao_os.
- `registrar_cobranca_coordenador()`: secretaria só cobra coordenador da própria região (legado: sem região).
- `pode_ver_foto_os()`: trocar `IF is_staff() THEN true` por checagem de escopo (validar UUID, ler c.regiao_id).
- Policy `chamado_historico_select_servidores`: `USING (EXISTS (SELECT 1 FROM chamados c WHERE c.id = chamado_id))`.

## B. Permissões

| Ação | admin | central | regional | legado | coordenador | cidadão/anon |
|---|---|---|---|---|---|---|
| Ver O.S. | todas | todas | só da região | só região nula | só as suas (RPC) | as próprias (RPC) |
| Enviar à regional | sim | só Pendente, região obrigatória | não | não | não | não |
| Escolher coordenador | sim (da região) | não | só da região | qualquer (O.S. legada) | não | não |
| Confirmar conclusão | sim | não | sim | sim | não | não |
| Devolver à central | sim | não | RPC, só de 'Na Secretaria' | sim | não | não |
| Cobrar regional | sim | sim | não | não | não | não |
| Ver painel regional | todas | todas | só a sua | não | não | não |
| Definir região | sim | só ao enviar | não | não | não | não |

## C. Contrato TS / API
- `lib/os-status.ts`: `papelOS(perfil: {role, secretaria, status, regiao_id?: number|null})` — espelha o SQL acima.
  Novo `escopoOS(perfil): { tipo: 'todas'|'regiao'|'legado'|'nenhum'; regiaoId: RegiaoId|null }`.
  Novo `nomePapel(perfil, regioes?)` (ex.: 'Zeladoria Urbana – Região 2'; legado usa NOME_PAPEL.secretaria).
- `lib/types.ts`: `Chamado.regiao_id?: RegiaoId | null`; `Profile.regiao_id?: RegiaoId | null`.
- `app/api/usuarios` POST: aceita `regiao_id` (1..4 | null); obrigatório para coordenador e gestor; opcional para
  atendente/fiscal (null = central/legado); nulo para admin/cidadao; com região e lotação vazia → secretaria='INFRAESTRUTURA'.
- `app/api/chamados` PATCH: aceita `regiao_id` (1..4 | null; fora disso 400); `regiao_id` em COLUNAS_PAINEL com o
  fallback de coluna ausente (generalizar `comOuSemBairro` para as colunas novas). POST não muda.
- `lib/painel-regioes.ts` (novo): `carregarPainelRegioes()`, `registrarCobrancaRegiao(regiaoId, texto)`,
  `carregarCobrancasRegiao(regiaoId?)`, `rotearPendentesSugeridos()`; tipo `LinhaRegiao` = colunas de painel_regioes;
  modo demonstração (sem Supabase) devolve dados calculados/vazios sem quebrar.
- `lib/regional-os.ts` (novo): `devolverACentral(chamadoId, motivo)` via RPC `regional_devolver_os`.
- `lib/painel-coordenadores.ts`: `LinhaCoordenador.regiao_id`. `lib/relatorio-os.ts`: ler regiao_id.

## D. Donos dos arquivos
- builder-banco: só a migration 20261208000003.
- builder-api-papeis: lib/os-status.ts, lib/types.ts, lib/supabase.ts, lib/painel-coordenadores.ts, lib/relatorio-os.ts,
  lib/painel-regioes.ts (novo), lib/regional-os.ts (novo), lib/chamados-memory.ts, app/api/chamados/route.ts, app/api/usuarios/route.ts.
- builder-telas: components/*, app/admin/page.tsx, app/coordenador/*.
