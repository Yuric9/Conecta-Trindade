'use client';

import Link from 'next/link';
import { Lightbulb, Construction, Trash2, Droplet, FileText, ArrowRight, Truck, Search, Scissors, TreePine, MoreHorizontal, Brush } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';

const CATEGORIAS = [
  { icon: Lightbulb, label: 'Iluminação pública', cat: 'Iluminação Pública' },
  { icon: Construction, label: 'Buracos e pavimentação', cat: 'Buracos e Pavimentação' },
  { icon: Trash2, label: 'Limpeza e entulho', cat: 'Limpeza e Entulho' },
  { icon: Scissors, label: 'Roçagem e capina', cat: 'Roçagem e Capina' },
  { icon: Brush, label: 'Varrição', cat: 'Varrição de Vias' },
  { icon: TreePine, label: 'Poda de árvores', cat: 'Poda e Arborização' },
  { icon: Droplet, label: 'Vazamento de água', cat: 'Vazamento de Água' },
  { icon: MoreHorizontal, label: 'Outros serviços', cat: 'Outros Serviços' },
];

const PASSOS = [
  { titulo: 'Registre o problema', texto: 'Escolha a categoria, descreva o que aconteceu e informe o endereço. Se puder, envie uma foto.' },
  { titulo: 'Guarde o protocolo', texto: 'Ao enviar, você recebe um número de protocolo da sua solicitação.' },
  { titulo: 'Acompanhe', texto: 'Consulte o andamento pelo número do protocolo ou em "Meus Chamados" sempre que quiser.' },
];

export default function HomePage() {
  const { profile } = useAuth();

  return (
    <div className="bg-[#eef1ef]">
      {/* Abertura */}
      <section className="ct-malha-urbana text-white">
        <div className="max-w-6xl mx-auto px-4 pt-6 pb-8 md:py-20">
          <div className="max-w-2xl">
            <h1 className="text-2xl md:text-5xl font-bold font-heading leading-tight mb-2 md:mb-4">
              Conecta Trindade
            </h1>
            <p className="text-emerald-50 text-sm md:text-lg leading-relaxed md:mb-8">
              <span className="md:hidden">Viu um problema na rua? Registre e acompanhe pelo protocolo.</span>
              <span className="hidden md:inline">
                Registre problemas de iluminação, buracos, limpeza, vazamentos e outros serviços
                urbanos em Trindade, e acompanhe cada solicitação pelo número de protocolo.
              </span>
            </p>
            {/* No celular estes atalhos ficam na barra inferior */}
            <div className="hidden md:flex flex-row gap-3">
              <Link href="/solicitar">
                <Button size="lg" className="w-full sm:w-auto bg-[#FFC20E] text-[#173b32] hover:bg-yellow-300 font-semibold text-base h-12 px-7">
                  <FileText className="w-5 h-5 mr-2" />
                  Nova solicitação
                </Button>
              </Link>
              <Link href="/acompanhar">
                <Button
                  size="lg"
                  variant="outline"
                  className="w-full sm:w-auto bg-transparent border-white/40 text-white hover:bg-white/10 hover:text-white h-12 px-6 text-base"
                >
                  <Search className="w-4 h-4 mr-2" />
                  Acompanhar protocolo
                </Button>
              </Link>
              {profile && (
                <Link href="/meus-chamados">
                  <Button
                    size="lg"
                    variant="outline"
                    className="w-full sm:w-auto bg-transparent border-white/40 text-white hover:bg-white/10 hover:text-white h-12 px-6 text-base"
                  >
                    Meus chamados
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Categorias */}
      <section className="max-w-6xl mx-auto px-4 py-6 md:py-14">
        <h2 className="text-lg md:text-2xl font-bold font-heading text-gray-900 mb-1 md:mb-2">O que você precisa registrar?</h2>
        <p className="text-sm md:text-base text-gray-600 mb-4 md:mb-8">Toque em uma categoria para começar.</p>
        <div className="grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 md:gap-3">
          {CATEGORIAS.map((cat, i) => {
            const Icon = cat.icon;
            return (
              <Link
                key={cat.cat}
                href={`/solicitar?categoria=${encodeURIComponent(cat.cat)}`}
                style={{ animationDelay: `${i * 40}ms` }}
                className="ct-surgir group flex flex-col md:flex-row items-center gap-2 md:gap-3 p-3 md:p-4 rounded-xl md:rounded-lg border border-gray-200 bg-white text-center md:text-left transition-all duration-150 hover:border-[#006653] hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006653]"
              >
                <span className="w-11 h-11 md:w-9 md:h-9 rounded-full md:rounded-md bg-emerald-50 flex items-center justify-center flex-shrink-0 transition-colors group-hover:bg-[#006653]">
                  <Icon className="w-5 h-5 text-[#006653] transition-colors group-hover:text-white" />
                </span>
                <span className="text-xs md:text-sm font-medium text-gray-800 leading-tight md:leading-snug md:flex-1">{cat.label}</span>
                <ArrowRight className="hidden md:block w-4 h-4 text-gray-300 transition-all group-hover:text-[#006653] group-hover:translate-x-0.5" />
              </Link>
            );
          })}
        </div>
      </section>

      {/* Coleta de lixo */}
      <section className="max-w-6xl mx-auto px-4">
        <div className="bg-white rounded-xl md:rounded-lg border border-gray-200 p-4 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4 md:gap-6 transition-shadow hover:shadow-md">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-lg bg-emerald-50 text-[#006653] flex items-center justify-center flex-shrink-0">
              <Truck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base md:text-xl font-bold font-heading text-gray-900">Coleta de lixo por bairro</h2>
              <p className="text-sm text-gray-600 mt-1 max-w-xl leading-relaxed">
                Veja os dias e o turno em que a coleta domiciliar passa no seu bairro.
              </p>
            </div>
          </div>
          <Link href="/cronograma-rsu" className="group w-full md:w-auto">
            <Button className="w-full md:w-auto bg-[#006653] hover:bg-[#005242] text-white font-semibold h-11 px-6">
              Consultar meu bairro
              <ArrowRight className="w-4 h-4 ml-2 transition-transform group-hover:translate-x-1" />
            </Button>
          </Link>
        </div>
      </section>

      {/* Como funciona */}
      <section className="max-w-6xl mx-auto px-4 py-8 md:py-14">
        <h2 className="text-lg md:text-2xl font-bold font-heading text-gray-900 mb-6 md:mb-8">Como funciona</h2>
        <ol className="grid md:grid-cols-3 gap-6 md:gap-8">
          {PASSOS.map((passo, i) => (
            <li key={passo.titulo} className="relative pt-6">
              <span className="absolute top-0 left-0 right-0 h-0.5 bg-gray-200" aria-hidden />
              <span
                className="absolute top-0 left-0 h-0.5 bg-[#006653] ct-surgir"
                style={{ width: '100%', animationDelay: `${150 + i * 150}ms` }}
                aria-hidden
              />
              <span className="absolute -top-[7px] left-0 w-4 h-4 rounded-full bg-[#006653] ring-4 ring-[#eef1ef]" aria-hidden />
              <span className="text-sm font-semibold text-[#006653]">Passo {i + 1}</span>
              <h3 className="font-semibold text-base md:text-lg text-gray-900 mt-1 mb-1 md:mb-2">{passo.titulo}</h3>
              <p className="text-gray-600 text-sm leading-relaxed">{passo.texto}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
