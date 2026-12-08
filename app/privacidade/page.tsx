import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { PRIVACIDADE } from '@/lib/privacidade';

export const metadata: Metadata = {
  title: 'Privacidade e proteção de dados · Conecta Trindade',
  description: 'Como o Conecta Trindade usa e protege os seus dados pessoais (LGPD).',
};

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold text-gray-900">{titulo}</h2>
      <div className="space-y-2 text-[15px] leading-relaxed text-gray-800">{children}</div>
    </section>
  );
}

export default function PrivacidadePage() {
  const p = PRIVACIDADE;
  return (
    <main className="max-w-3xl mx-auto px-4 py-8 pb-28 space-y-7">
      <header className="space-y-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-[#006653]">
          <ShieldCheck className="w-5 h-5" aria-hidden />
          Lei Geral de Proteção de Dados (Lei 13.709/2018)
        </p>
        <h1 className="text-2xl font-bold text-gray-900">Privacidade e proteção dos seus dados</h1>
        <p className="text-sm text-gray-700">Atualizada em {p.atualizadaEm}.</p>
      </header>

      <Secao titulo="Quem cuida dos seus dados">
        <p>
          O responsável (controlador) é a <strong>{p.controlador}</strong>. O Conecta Trindade serve para registrar e
          acompanhar pedidos de zeladoria urbana: buraco, mato alto, entulho, iluminação e outros serviços da cidade.
        </p>
        <p>
          Encarregado de dados:{' '}
          {p.encarregadoNome ? <strong>{p.encarregadoNome}</strong> : <span>a ser nomeado pela Prefeitura</span>}. Pedidos
          sobre seus dados: <strong>{p.contato}</strong> ou {p.telefone}.
        </p>
      </Secao>

      <Secao titulo="Quais dados pedimos e por quê">
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Nome e CPF:</strong> identificam quem fez o pedido, evitam pedidos falsos ou repetidos e permitem que
            só você veja os seus dados em &quot;Meus chamados&quot;.
          </li>
          <li>
            <strong>Telefone (opcional):</strong> para a equipe falar com você se precisar de mais informação sobre o local.
          </li>
          <li>
            <strong>Endereço, bairro e localização no mapa:</strong> para a equipe encontrar o problema e para a O.S. ir à
            regional certa.
          </li>
          <li>
            <strong>Foto e descrição:</strong> mostram o problema à equipe. Evite fotografar pessoas e placas de carro.
          </li>
        </ul>
        <p>
          Se você fez o pedido com a sua conta, enviamos ao seu e-mail avisos sobre o andamento: quando a equipe é
          designada e quando o serviço é concluído ou encerrado.
        </p>
        <p>
          Base legal: execução de políticas públicas e cumprimento das atribuições do Município (art. 7º, III, e art. 23
          da LGPD). Não pedimos dados sensíveis e não usamos seus dados para propaganda.
        </p>
      </Secao>

      <Secao titulo="Quem vê os seus dados">
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Público:</strong> a consulta pelo protocolo mostra só o serviço, o andamento e o local. Nunca mostra
            CPF, telefone ou nome completo.
          </li>
          <li>
            <strong>Servidores da Prefeitura:</strong> só quem atende a O.S. (central, regional e coordenador do serviço),
            cada um com acesso limitado ao que precisa.
          </li>
          <li>Seus dados não são vendidos nem repassados a empresas.</li>
        </ul>
      </Secao>

      <Secao titulo="Por quanto tempo guardamos">
        <p>
          As fotos são apagadas {p.diasFotos} dias depois que o serviço é concluído. Os demais dados da O.S. ficam
          guardados como registro do serviço público, pelo prazo exigido pelas regras de arquivo da administração.
        </p>
      </Secao>

      <Secao titulo="Como protegemos">
        <p>
          Conexão criptografada (HTTPS), acesso só com login, regras de permissão no próprio banco de dados e registro de
          cada mudança feita em uma O.S.
        </p>
      </Secao>

      <Secao titulo="Seus direitos">
        <p>
          Você pode pedir para confirmar quais dados temos, corrigir dados errados, saber com quem foram compartilhados e
          tirar dúvidas. É só escrever para <strong>{p.contato}</strong> informando o número do protocolo.
        </p>
      </Secao>

      <div className="flex flex-wrap gap-3 pt-2">
        <Link
          href="/solicitar"
          className="inline-flex items-center h-11 px-5 rounded-lg bg-[#006653] text-white text-sm font-semibold hover:bg-[#005242]"
        >
          Fazer um pedido
        </Link>
        <Link
          href="/"
          className="inline-flex items-center h-11 px-5 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50"
        >
          Voltar ao início
        </Link>
      </div>
    </main>
  );
}
