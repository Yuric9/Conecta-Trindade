'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Download, Share, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { papelOS } from '@/lib/os-status';

/** Evento do Chrome/Android que permite abrir a janela "Instalar app". */
interface EventoInstalar extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const CHAVE_DISPENSOU = 'conecta-instalar-dispensado';
const CHAVE_ABRIU = 'conecta-app-abriu';

function abertoComoApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // iPhone
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function ehIphone(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/** Tela de trabalho de cada um ao abrir o app. */
function telaInicial(perfil: Parameters<typeof papelOS>[0]): string | null {
  const papel = papelOS(perfil);
  if (papel === 'coordenador') return '/coordenador';
  if (papel === 'admin' || papel === 'secretaria' || papel === 'central') return '/admin';
  return null;
}

/**
 * App instalado (PWA):
 * - ao abrir pelo ícone, quem trabalha cai direto na sua tela
 *   (coordenador em Minhas O.S., regional/central/admin no painel);
 * - fora do app, mostra o convite "Instalar app" (Android: janela do
 *   próprio celular; iPhone: explica o caminho pelo Safari).
 */
export function AppInstalavel() {
  const { profile, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [evento, setEvento] = useState<EventoInstalar | null>(null);
  const [mostrar, setMostrar] = useState(false);
  const [iphone, setIphone] = useState(false);
  const [ajudaIphone, setAjudaIphone] = useState(false);

  // Abre direto na tela de trabalho (só na abertura do app, uma vez por sessão)
  useEffect(() => {
    if (loading || !abertoComoApp() || pathname !== '/') return;
    if (sessionStorage.getItem(CHAVE_ABRIU)) return;
    sessionStorage.setItem(CHAVE_ABRIU, '1');
    const destino = telaInicial(profile);
    if (destino) router.replace(destino);
  }, [loading, profile, pathname, router]);

  // Convite para instalar
  useEffect(() => {
    if (abertoComoApp() || localStorage.getItem(CHAVE_DISPENSOU)) return;
    const aoPoderInstalar = (e: Event) => {
      e.preventDefault();
      setEvento(e as EventoInstalar);
      setMostrar(true);
    };
    window.addEventListener('beforeinstallprompt', aoPoderInstalar);
    // iPhone não tem a janela automática: mostra o passo a passo
    if (ehIphone()) {
      setIphone(true);
      setMostrar(true);
    }
    const aoInstalar = () => setMostrar(false);
    window.addEventListener('appinstalled', aoInstalar);
    return () => {
      window.removeEventListener('beforeinstallprompt', aoPoderInstalar);
      window.removeEventListener('appinstalled', aoInstalar);
    };
  }, []);

  if (!mostrar) return null;

  const dispensar = () => {
    localStorage.setItem(CHAVE_DISPENSOU, '1');
    setMostrar(false);
  };

  const instalar = async () => {
    if (iphone) {
      setAjudaIphone(true);
      return;
    }
    if (!evento) return;
    await evento.prompt();
    const { outcome } = await evento.userChoice;
    setEvento(null);
    if (outcome === 'accepted') setMostrar(false);
  };

  return (
    <div
      role="region"
      aria-label="Instalar o aplicativo"
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md rounded-xl border border-emerald-200 bg-white p-3 shadow-lg lg:bottom-4"
    >
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="h-11 w-11 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-gray-900">Instale o Conecta Trindade</p>
          {ajudaIphone ? (
            <p className="mt-0.5 text-sm text-gray-700">
              No Safari, toque em <Share className="inline h-4 w-4 align-text-bottom" aria-label="Compartilhar" /> e
              depois em <strong>Adicionar à Tela de Início</strong>.
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-gray-700">Abra pelo ícone na tela do celular, como um aplicativo.</p>
          )}
          {!ajudaIphone && (
            <button
              type="button"
              onClick={instalar}
              className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#006653] px-4 text-sm font-semibold text-white hover:bg-[#005847]"
            >
              <Download className="h-4 w-4" aria-hidden />
              Instalar app
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={dispensar}
          aria-label="Agora não"
          className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
