/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  LoaderCircle,
  Lock,
  LockKeyhole,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { Attendant, PanelData, PanelStats, PeriodPreset } from './types.ts';

const SYNC_CHANNEL = 'central_atendimento_sync';
const SYNC_STORAGE_KEY = 'central_atendimento_sync_ts';
const PANEL_TOKEN_KEY = 'central_atendimento_panel_token';
const DEFAULT_FALLBACK_PHONE = '5511949283716';

function normalizeBrPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

function isValidBrPhone(phone: string): boolean {
  return /^55[1-9]{2}\d{8,9}$/.test(phone);
}

function formatBrPhone(phone: string): string {
  if (!phone) return '';
  if (phone.length === 13) {
    return `+${phone.slice(0, 2)} (${phone.slice(2, 4)}) ${phone.slice(4, 9)}-${phone.slice(9)}`;
  }
  if (phone.length === 12) {
    return `+${phone.slice(0, 2)} (${phone.slice(2, 4)}) ${phone.slice(4, 8)}-${phone.slice(8)}`;
  }
  return phone;
}

function getTodayBrt(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatDayBr(dayStr: string): string {
  const parts = dayStr.split('-');
  if (parts.length !== 3) return dayStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

// Logo exclusivo inspirado no conceito de vitalidade, acolhimento e cuidado humano
function CareBrandLogo({ className = 'w-full h-full' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Logo da Central de Atendimento">
      <rect width="100" height="100" rx="22" fill="url(#care-logo-grad)" />
      {/* Cabeça do ícone de vitalidade */}
      <circle cx="48.5" cy="27" r="8" fill="#ffffff" />
      {/* Figura estilizada em asa/abraço dinâmico de cuidado */}
      <path
        d="M35 21C34.5 35 37 54 44 67L45.5 87L46.5 87C54 62 66 39 76 14C70 27 61 43 53 53C47 43 41 31 35 21Z"
        fill="#ffffff"
      />
      <defs>
        <linearGradient id="care-logo-grad" x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1a56b5" />
          <stop offset="1" stopColor="#0e3f8c" />
        </linearGradient>
      </defs>
    </svg>
  );
}

// SVG WhatsApp Icon
function WhatsAppIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  );
}

// Hook to manage live attendant rotation & WhatsApp redirection
function useAttendantRouting(wrapperRef: React.RefObject<HTMLDivElement | null>) {
  const [phone, setPhone] = useState<string>(DEFAULT_FALLBACK_PHONE);
  const [routingNotice, setRoutingNotice] = useState<string>('');
  const [fallbackHref, setFallbackHref] = useState<string>('');
  const routingLock = useRef<boolean>(false);
  const phoneRef = useRef<string>(DEFAULT_FALLBACK_PHONE);
  phoneRef.current = phone;

  useEffect(() => {
    let isMounted = true;
    const fetchAvailability = async () => {
      try {
        const res = await fetch('/api/availability', { cache: 'no-store' });
        const raw = await res.text();
        let data: any = {};
        try {
          data = raw ? JSON.parse(raw) : {};
        } catch {
          data = {};
        }
        if (res.ok && data.phone && isValidBrPhone(data.phone)) {
          if (isMounted) setPhone(data.phone);
        } else if (res.status === 503 && data?.paused && isMounted) {
          setPhone('');
        }
      } catch {
        // Keep the last known phone while offline.
      }
    };

    fetchAvailability();
    const interval = setInterval(fetchAvailability, 5000);
    const onVisibility = () => {
      if (!document.hidden) fetchAvailability();
    };
    const onFocus = () => fetchAvailability();
    const onStorage = (e: StorageEvent) => {
      if (e.key === SYNC_STORAGE_KEY) fetchAvailability();
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(SYNC_CHANNEL);
        channel.onmessage = () => fetchAvailability();
      }
    } catch {
      // BroadcastChannel unavailable in strict context.
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      channel?.close();
    };
  }, []);

  useEffect(() => {
    if (!routingNotice) return;
    const timer = setTimeout(() => {
      setRoutingNotice('');
      setFallbackHref('');
    }, 9000);
    return () => clearTimeout(timer);
  }, [routingNotice]);

  useEffect(() => {
    // Attach on window in the bubble phase so document-level GTM listeners
    // (gtm.click / gtm.linkClick) observe the real <a href="https://wa.me/...">
    // click BEFORE e.preventDefault() cancels stale navigation.
    const handleNativeWhatsAppClick = async (e: MouseEvent) => {
      const container = wrapperRef.current;
      if (!container) return;
      const target = (e.target instanceof Element ? e.target : null)?.closest('a[href], a[data-wa-link="true"]');
      if (!target || !container.contains(target)) return;

      const anchor = target as HTMLAnchorElement;
      if (anchor.dataset.waBypass === '1') return;

      const isWaHref = anchor.href && anchor.href.includes('wa.me');
      if (!anchor.dataset.waLink && !isWaHref) return;
      if (e.button !== 0 && e.button !== 1) return;
      if (routingLock.current) {
        e.preventDefault();
        return;
      }

      e.preventDefault();
      routingLock.current = true;
      setFallbackHref('');

      let message = anchor.dataset.waMessage || '';
      if (!message && isWaHref) {
        try {
          message = new URL(anchor.href).searchParams.get('text') || '';
        } catch {
          message = '';
        }
      }

      const isNewTab =
        e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey || anchor.target === '_blank';
      let newWin: Window | null = null;
      if (isNewTab) {
        try {
          newWin = window.open('about:blank', '_blank');
          if (newWin) newWin.opener = null;
        } catch {
          newWin = null;
        }
      }

      try {
        setRoutingNotice('Conectando ao canal seguro do WhatsApp…');

        let targetPhone = '';
        let attendantName = '';
        try {
          const res = await fetch('/api/route', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          });
          const raw = await res.text();
          let data: any = {};
          try {
            data = raw ? JSON.parse(raw) : {};
          } catch {
            data = {};
          }
          if (res.status === 503 && data?.paused) {
            if (newWin && !newWin.closed) newWin.close();
            throw new Error(data.error || 'Nenhum atendente disponível no momento.');
          }
          if (res.ok && data.phone && isValidBrPhone(data.phone)) {
            targetPhone = data.phone;
            attendantName = data.name || '';
            setPhone(targetPhone);
          }
        } catch (routeErr: any) {
          if (routeErr?.message && routeErr.message.includes('Nenhum atendente')) {
            throw routeErr;
          }
          // Fall back to currently displayed WhatsApp phone if routing endpoint is unreachable.
        }

        if (!targetPhone) {
          if (phoneRef.current && isValidBrPhone(phoneRef.current)) {
            targetPhone = phoneRef.current;
          } else {
            targetPhone = DEFAULT_FALLBACK_PHONE;
          }
        }

        const finalUrl = `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`;
        anchor.href = finalUrl;

        const win = window as Window & {
          dataLayer?: Array<Record<string, unknown>>;
          gtag?: (...args: unknown[]) => void;
        };
        win.dataLayer = win.dataLayer || [];
        win.dataLayer.push({
          event: 'whatsapp_click',
          click_url: finalUrl,
          link_url: finalUrl,
          link_domain: 'wa.me',
          wa_phone: targetPhone,
          attendant_name: attendantName,
        });
        if (typeof win.gtag === 'function') {
          win.gtag('event', 'whatsapp_click', {
            link_url: finalUrl,
            link_domain: 'wa.me',
            outbound: true,
          });
        }

        if (newWin && !newWin.closed) {
          try {
            newWin.location.replace(finalUrl);
            setRoutingNotice('');
            return;
          } catch {
            // Fall through if browser blocked cross-origin replace.
          }
        }

        const insideIframe = (() => {
          try {
            return window.top !== window.self;
          } catch {
            return true;
          }
        })();

        if (insideIframe) {
          setFallbackHref(finalUrl);
          setRoutingNotice('Clique no link abaixo para abrir o WhatsApp:');
        } else {
          setRoutingNotice('');
          window.location.assign(finalUrl);
        }
      } catch (err: any) {
        setRoutingNotice(err.message || 'Não foi possível conectar. Tente novamente.');
      } finally {
        routingLock.current = false;
      }
    };

    window.addEventListener('click', handleNativeWhatsAppClick, false);
    window.addEventListener('auxclick', handleNativeWhatsAppClick, false);
    return () => {
      window.removeEventListener('click', handleNativeWhatsAppClick, false);
      window.removeEventListener('auxclick', handleNativeWhatsAppClick, false);
    };
  }, [wrapperRef]);

  const buildWhatsAppUrl = (text: string) => {
    const activePhone = phone || DEFAULT_FALLBACK_PHONE;
    return `https://wa.me/${activePhone}?text=${encodeURIComponent(text)}`;
  };

  const contactLabel = phone ? formatBrPhone(phone) : 'Atendimento temporariamente pausado';

  return { phone, buildWhatsAppUrl, contactLabel, routingNotice, fallbackHref };
}

// Unified Customer Care Portal
function CustomerCareView({ navigate }: { navigate: (path: string) => void }) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { buildWhatsAppUrl, contactLabel, routingNotice, fallbackHref } = useAttendantRouting(wrapperRef);
  const [chatStep, setChatStep] = useState<number>(0);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [activePolicyTab, setActivePolicyTab] = useState<'privacidade' | 'termos' | 'cookies' | 'prazos'>('privacidade');

  const policyDialogRef = useRef<HTMLDialogElement>(null);

  // Progressive realistic chat simulation
  useEffect(() => {
    setChatStep(0);
    const t1 = setTimeout(() => setChatStep(1), 600);
    const t2 = setTimeout(() => setChatStep(2), 1600);
    const t3 = setTimeout(() => setChatStep(3), 2600);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, []);

  const openPolicyModal = (tab: 'privacidade' | 'termos' | 'cookies' | 'prazos') => {
    setActivePolicyTab(tab);
    policyDialogRef.current?.showModal();
  };

  const closePolicyModal = () => {
    policyDialogRef.current?.close();
  };

  const serviceChannels = [
    {
      title: 'Atendimento Geral & Suporte',
      description: 'Fale com nossa equipe para orientações, dúvidas e suporte geral.',
      badge: 'MAIS USADO',
      featured: true,
      Icon: MessageCircle,
      message: 'Olá! Gostaria de falar com o atendimento geral.',
    },
    {
      title: 'Agendamentos & Prazos',
      description: 'Consulte disponibilidades, confirme horários e gerencie solicitações.',
      badge: '',
      featured: false,
      Icon: CalendarDays,
      message: 'Olá! Gostaria de verificar informações sobre agendamentos e prazos.',
    },
    {
      title: 'Informações & Documentos',
      description: 'Solicite esclarecimentos cadastrais, orientações e envio de documentos.',
      badge: '',
      featured: false,
      Icon: FileText,
      message: 'Olá! Preciso de orientações sobre informações e documentações.',
    },
    {
      title: 'Dúvidas & Orientações Frequentes',
      description: 'Esclarecimentos diretos sobre procedimentos e canais de contato.',
      badge: '',
      featured: false,
      Icon: HelpCircle,
      message: 'Olá! Tenho algumas dúvidas e gostaria de atendimento.',
    },
  ];

  const faqs = [
    {
      q: 'Como funciona o atendimento via WhatsApp?',
      a: 'Ao selecionar qualquer uma das opções ou clicar no botão principal, você será redirecionado para o aplicativo do WhatsApp com uma mensagem inicial pré-formatada. Basta clicar em "Enviar" e um atendente da nossa equipe dará sequência imediata à sua solicitação.',
    },
    {
      q: 'Qual é o horário de funcionamento?',
      a: 'Nosso canal opera de Segunda a Sexta-feira das 08h00 às 18h00 e aos Sábados das 08h00 às 13h00 (horário de Brasília). Mensagens enviadas fora do horário comercial são respondidas por ordem de chegada no primeiro dia útil subsequente.',
    },
    {
      q: 'O atendimento via WhatsApp é seguro?',
      a: 'Sim. A comunicação é realizada exclusivamente através de canais criptografados de ponta a ponta pelo WhatsApp. Nossa equipe jamais solicitará senhas bancárias, dados sigilosos de pagamento ou envio de valores financeiros.',
    },
    {
      q: 'Como funciona o direcionamento por filial e região?',
      a: 'Contamos com atendimento multirregional integrado em diversas regiões (São Paulo, Grande SP, ABC e Interior). Nosso sistema direciona sua mensagem automaticamente para a filial e atendente disponível mais próximo de você, agilizando o seu contato.',
    },
    {
      q: 'Posso acessar tanto pelo celular quanto pelo computador?',
      a: 'Sim! Caso acesse por um smartphone, o aplicativo do WhatsApp será aberto diretamente. Se estiver pelo computador ou tablet, será aberto o WhatsApp Web ou o app para desktop.',
    },
    {
      q: 'Como posso entrar em contato por outros canais?',
      a: 'Atendimento registrado sob o CNPJ 34.431.308/0001-03. Além do telefone via WhatsApp, você pode entrar em contato pelo e-mail contato@prevent-atendimento.online.',
    },
  ];

  return (
    <div ref={wrapperRef} className="central-page-wrapper">
      {routingNotice && (
        <div className="routing-notice" role="status">
          <span>{routingNotice}</span>
          {fallbackHref && (
            <a
              href={fallbackHref}
              target="_blank"
              rel="noopener noreferrer"
              data-wa-bypass="1"
              className="ml-2 underline font-bold text-emerald-300"
            >
              Abrir WhatsApp →
            </a>
          )}
        </div>
      )}

      <div className="central-container">
        {/* SELO DE VERIFICAÇÃO SUPERIOR */}
        <div className="verified-header-badge">
          <ShieldCheck size={16} />
          <span>Central de Atendimento ao Cliente</span>
        </div>

        {/* CARD HERO COM A NOVA LOGO ESTILIZADA DE CUIDADO E VITALIDADE */}
        <header className="attendant-hero-card">
          <div className="attendant-hero-avatar-ring">
            <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-[#1a56b5]">
              <CareBrandLogo className="w-full h-full" />
            </div>
            <span className="attendant-hero-pulse" />
            <span className="attendant-hero-dot" />
          </div>
          <div className="attendant-hero-info">
            <div className="attendant-hero-name-row">
              <h2>Central de Atendimento</h2>
              <span className="attendant-hero-badge">
                <CircleCheck size={12} />
                Online
              </span>
            </div>
            <p className="attendant-hero-role">Suporte & Atendimento ao Cliente</p>
            <div className="attendant-hero-status">
              <Clock size={13} />
              <span>Resposta estimada: menos de 2 minutos</span>
            </div>
          </div>
        </header>

        {/* CONVERSA INTERATIVA SIMULADA */}
        <section className="chat-conversation-card" aria-label="Simulação de atendimento">
          {chatStep >= 1 ? (
            <div className="chat-bubble-wrapper fade-in-up">
              <div className="chat-bubble">
                <p className="chat-bubble-title">Olá! Seja muito bem-vindo(a) à nossa Central. 👋</p>
                <p className="chat-bubble-body">
                  Como podemos auxiliar você hoje? Estamos prontos para responder suas dúvidas e direcionar seu atendimento com rapidez.
                </p>
                <div className="chat-bubble-meta">
                  <span>Agora</span>
                  <CheckCheck size={14} className="text-[#0284c7]" />
                </div>
              </div>
            </div>
          ) : (
            <div className="chat-typing-bubble">
              <span className="chat-typing-dot" />
              <span className="chat-typing-dot" />
              <span className="chat-typing-dot" />
              <span className="chat-typing-label">Atendente digitando...</span>
            </div>
          )}

          {chatStep === 2 && (
            <div className="chat-typing-bubble fade-in">
              <span className="chat-typing-dot" />
              <span className="chat-typing-dot" />
              <span className="chat-typing-dot" />
              <span className="chat-typing-label">Atendente digitando...</span>
            </div>
          )}

          {chatStep >= 3 && (
            <div className="chat-bubble-wrapper fade-in-up">
              <div className="chat-bubble">
                <p className="chat-bubble-body">
                  Para um atendimento ágil e seguro, toque no botão abaixo para conversar com nossa equipe diretamente pelo WhatsApp:
                </p>
                <div className="chat-bubble-meta">
                  <span>Agora</span>
                  <CheckCheck size={14} className="text-[#0284c7]" />
                </div>
              </div>
            </div>
          )}

          {chatStep >= 3 && (
            <div className="fade-in-up mt-2">
              <a
                href={buildWhatsAppUrl('Olá! Gostaria de iniciar meu atendimento com a equipe.')}
                data-wa-link="true"
                data-wa-message="Olá! Gostaria de iniciar meu atendimento com a equipe."
                target="_blank"
                rel="noopener noreferrer"
                className="whatsapp-action-btn"
              >
                <WhatsAppIcon className="w-5 h-5 flex-shrink-0" />
                <span>Falar com Atendente no WhatsApp</span>
              </a>
              <p className="whatsapp-action-caption">
                Canal direto • Conexão criptografada de ponta a ponta
              </p>
            </div>
          )}
        </section>

        {/* CANAIS ESPECÍFICOS DE ATENDIMENTO */}
        <section className="departments-card">
          <div className="departments-header">
            <h3>Canais Diretos de Atendimento</h3>
            <p>Se preferir, selecione o departamento mais adequado para o seu contato:</p>
          </div>

          <div className="flex flex-col gap-2.5">
            {serviceChannels.map(({ title, description, badge, featured, Icon, message }) => (
              <a
                key={title}
                href={buildWhatsAppUrl(message)}
                data-wa-link="true"
                data-wa-message={message}
                target="_blank"
                rel="noopener noreferrer"
                className={`department-option-row ${featured ? 'featured' : ''}`}
              >
                <div className="department-option-icon">
                  <Icon size={20} />
                </div>
                <div className="department-option-content">
                  <div className="department-option-title">
                    <span>{title}</span>
                    {badge && <span className="department-option-badge">{badge}</span>}
                  </div>
                  <p className="department-option-desc">{description}</p>
                </div>
                <ChevronRight size={18} className="department-option-arrow" />
              </a>
            ))}
          </div>
        </section>

        {/* DÚVIDAS FREQUENTES (FAQ) */}
        <section className="faq-section-card">
          <div className="faq-title">
            <CircleHelp size={18} />
            <span>Dúvidas Frequentes</span>
          </div>
          <div className="faq-list">
            {faqs.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={idx} className={`faq-item ${isOpen ? 'open' : ''}`}>
                  <button
                    type="button"
                    className="faq-question-btn"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                  >
                    <span>{faq.q}</span>
                    <ChevronDown size={16} className={`faq-chevron ${isOpen ? 'rotate' : ''}`} />
                  </button>
                  {isOpen && (
                    <div className="faq-answer">
                      <p>{faq.a}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* BOTÃO ADICIONAL DE ATENDIMENTO */}
        <a
          href={buildWhatsAppUrl('Olá! Gostaria de ser atendido pela equipe.')}
          data-wa-link="true"
          data-wa-message="Olá! Gostaria de ser atendido pela equipe."
          target="_blank"
          rel="noopener noreferrer"
          className="whatsapp-action-btn"
        >
          <WhatsAppIcon className="w-5 h-5 flex-shrink-0" />
          <span>Abrir Conversa no WhatsApp</span>
        </a>

        {/* INFORMAÇÃO DE ATENDIMENTO MULTIRREGIONAL REPOSICIONADA EMBAIXO */}
        <div className="regional-network-box mt-1">
          <div className="flex items-start gap-2.5">
            <MapPin className="w-5 h-5 text-[#0284c7] flex-shrink-0 mt-0.5" />
            <div>
              <strong className="text-[13px] text-slate-800 font-bold block">Rede Multirregional Integrada</strong>
              <p className="text-[12px] text-slate-600 leading-relaxed mt-0.5">
                Atendimento por filiais: Conectamos você automaticamente ao atendente e filial mais próxima da sua localização (São Paulo, Grande SP, ABC e Interior) com distribuição inteligente de contatos.
              </p>
            </div>
          </div>
        </div>

        {/* OS 3 CARDS DE BENEFÍCIOS NO FINAL DA TELA */}
        <div className="trust-badges-bar mt-1">
          <div className="trust-badge-item">
            <Lock />
            <span>Criptografia de Ponta a Ponta</span>
          </div>
          <div className="trust-badge-item">
            <Zap />
            <span>Roteamento por Filial Mais Próxima</span>
          </div>
          <div className="trust-badge-item">
            <ShieldCheck />
            <span>Conformidade com a LGPD</span>
          </div>
        </div>

        {/* RODAPÉ */}
        <footer className="google-ads-footer">
          <div className="company-identity-card">
            <div className="company-identity-grid">
              <div>
                <span className="company-field-label">CNPJ</span>
                <span className="company-field-value font-mono">34.431.308/0001-03</span>
              </div>

              <div>
                <span className="company-field-label">Telefone</span>
                <a
                  href={buildWhatsAppUrl('Olá! Gostaria de informações de atendimento.')}
                  data-wa-link="true"
                  data-wa-message="Olá! Gostaria de informações de atendimento."
                  target="_blank"
                  rel="noopener noreferrer"
                  className="whatsapp-footer-link text-emerald-700 font-bold hover:underline inline-flex items-center gap-1.5 mt-0.5 text-[13px]"
                >
                  <WhatsAppIcon className="w-4 h-4 text-emerald-600 inline" />
                  {contactLabel}
                </a>
              </div>

              <div>
                <span className="company-field-label">E-mail</span>
                <a
                  href="mailto:contato@prevent-atendimento.online"
                  className="text-[#0284c7] font-semibold hover:underline inline-flex items-center gap-1.5 mt-0.5 text-[13px]"
                >
                  <Mail className="w-4 h-4 inline" />
                  contato@prevent-atendimento.online
                </a>
              </div>
            </div>
          </div>

          {/* Links das Políticas Obrigatórias */}
          <div className="footer-policy-links">
            <button
              type="button"
              className="footer-policy-btn"
              onClick={() => openPolicyModal('privacidade')}
            >
              Política de Privacidade (LGPD)
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              className="footer-policy-btn"
              onClick={() => openPolicyModal('termos')}
            >
              Termos de Uso
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              className="footer-policy-btn"
              onClick={() => openPolicyModal('cookies')}
            >
              Política de Cookies
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              className="footer-policy-btn"
              onClick={() => openPolicyModal('prazos')}
            >
              Prazos & Transparência
            </button>
          </div>

          <p className="footer-copyright">
            © {new Date().getFullYear()} • CNPJ 34.431.308/0001-03. Todos os direitos reservados.
          </p>
        </footer>
      </div>

      {/* MODAL DETALHADO DE POLÍTICAS LGPD & TRANSPARÊNCIA */}
      <dialog
        id="policy-dialog"
        ref={policyDialogRef}
        aria-labelledby="policy-modal-title"
        onClick={(e) => {
          if (e.target === policyDialogRef.current) {
            const rect = policyDialogRef.current.getBoundingClientRect();
            if (
              e.clientX < rect.left ||
              e.clientX > rect.right ||
              e.clientY < rect.top ||
              e.clientY > rect.bottom
            ) {
              policyDialogRef.current.close();
            }
          }
        }}
        className="policy-dialog"
      >
        <div className="policy-dialog-content">
          <div className="policy-dialog-header">
            <h2 id="policy-modal-title">Políticas de Privacidade & Transparência</h2>
            <button
              className="policy-dialog-close"
              onClick={closePolicyModal}
              aria-label="Fechar modal"
            >
              <X size={20} />
            </button>
          </div>

          {/* Barra de abas de políticas */}
          <div className="policy-tabs-bar">
            <button
              type="button"
              className={`policy-tab-btn ${activePolicyTab === 'privacidade' ? 'active' : ''}`}
              onClick={() => setActivePolicyTab('privacidade')}
            >
              Privacidade (LGPD)
            </button>
            <button
              type="button"
              className={`policy-tab-btn ${activePolicyTab === 'termos' ? 'active' : ''}`}
              onClick={() => setActivePolicyTab('termos')}
            >
              Termos de Uso
            </button>
            <button
              type="button"
              className={`policy-tab-btn ${activePolicyTab === 'cookies' ? 'active' : ''}`}
              onClick={() => setActivePolicyTab('cookies')}
            >
              Cookies & GTM
            </button>
            <button
              type="button"
              className={`policy-tab-btn ${activePolicyTab === 'prazos' ? 'active' : ''}`}
              onClick={() => setActivePolicyTab('prazos')}
            >
              Prazos de Atendimento
            </button>
          </div>

          <div className="policy-dialog-body">
            {activePolicyTab === 'privacidade' && (
              <>
                <p className="text-xs text-slate-500 font-semibold mb-3">
                  Documento em conformidade com a Lei Federal nº 13.709/2018 (Lei Geral de Proteção de Dados Pessoais - LGPD).
                </p>

                <h3>1. Controlador dos Dados Pessoais</h3>
                <p>
                  O tratamento dos dados pessoais relacionados a este atendimento é realizado sob o CNPJ nº 34.431.308/0001-03, com contato disponível pelo telefone de atendimento ou pelo e-mail contato@prevent-atendimento.online.
                </p>

                <h3>2. Coleta Mínima e Finalidade</h3>
                <p>
                  Adotamos o princípio da minimização de dados. Este site informativo não exige pré-cadastro, formulários invasivos ou dados bancários para navegação. Quando você opta por iniciar uma conversa no WhatsApp, os dados transmitidos (como número de telefone e nome de exibição no app) são utilizados única e exclusivamente para responder e processar a solicitação apresentada por você.
                </p>

                <h3>3. Direitos dos Titulares de Dados</h3>
                <p>
                  Nos termos da LGPD, você possui o direito de confirmar a existência de tratamento, solicitar acesso, correção de dados incompletos ou inexatos, eliminação dos dados tratados com consentimento e revogação deste a qualquer momento, bastando formalizar o pedido diretamente pelo canal de WhatsApp informado nesta página.
                </p>

                <h3>4. Segurança da Informação</h3>
                <p>
                  Empregamos protocolos de segurança modernos, conexões criptografadas HTTPS/TLS e proteção contra acessos não autorizados. As conversas via WhatsApp contam com a infraestrutura nativa de criptografia ponta a ponta daquela plataforma.
                </p>
              </>
            )}

            {activePolicyTab === 'termos' && (
              <>
                <p className="text-xs text-slate-500 font-semibold mb-3">
                  Última revisão: Outubro de 2026.
                </p>

                <h3>1. Aceite dos Termos</h3>
                <p>
                  Ao acessar esta Central de Atendimento, o usuário declara concordar com os presentes Termos e Condições de Uso, bem como com todas as legislações aplicáveis.
                </p>

                <h3>2. Finalidade da Plataforma</h3>
                <p>
                  Esta página funciona como um portal facilitador e seguro para direcionamento de atendimento ao cliente, fornecimento de informações e suporte por meio do aplicativo WhatsApp.
                </p>

                <h3>3. Uso Adequado e Responsabilidades</h3>
                <p>
                  O usuário compromete-se a não utilizar este canal para finalidades ilícitas, fraudulentas, difamatórias ou que violem os direitos de terceiros. A veracidade e autenticidade das informações fornecidas durante o diálogo de atendimento são de inteira responsabilidade do solicitante.
                </p>
              </>
            )}

            {activePolicyTab === 'cookies' && (
              <>
                <p className="text-xs text-slate-500 font-semibold mb-3">
                  Transparência sobre Cookies e Ferramentas de Métricas.
                </p>

                <h3>1. O que são Cookies</h3>
                <p>
                  Cookies são pequenos arquivos de texto armazenados no navegador do seu dispositivo para permitir o funcionamento técnico adequado da página, lembrar preferências e analisar o desempenho de navegação.
                </p>

                <h3>2. Google Tag Manager (GTM)</h3>
                <p>
                  Este website implementa o container do Google Tag Manager (ID: GTM-WS44MS4H) para o gerenciamento de tags de medição técnica e avaliação da eficácia da página. Nenhuma informação pessoal de identificação direta (PII) é vendida, cedida ou compartilhada com terceiros para fins ilegítimos.
                </p>

                <h3>3. Gestão e Desativação de Cookies</h3>
                <p>
                  O usuário pode a qualquer momento configurar seu navegador de internet para recusar ou apagar cookies. Contudo, algumas funcionalidades de navegação podem apresentar variações pontuais.
                </p>
              </>
            )}

            {activePolicyTab === 'prazos' && (
              <>
                <p className="text-xs text-slate-500 font-semibold mb-3">
                  Padrões de Qualidade e Prazos de Resposta ao Usuário.
                </p>

                <h3>1. Tempo Médio de Primeiro Contato</h3>
                <p>
                  Em horário de atendimento (Segunda a Sexta das 08h às 18h e Sábados das 08h às 13h), nossa equipe busca responder a primeira mensagem em até 2 a 5 minutos, sujeita à fila de atendimento em momentos de pico.
                </p>

                <h3>2. Resolução de Demandas</h3>
                <p>
                  Informações simples e agendamentos diretos são efetuados no mesmo atendimento. Solicitações complexas que demandem análise interna possuem prazo estimado de retorno de até 2 (dois) dias úteis.
                </p>

                <h3>3. Distribuição por Filial Mais Próxima</h3>
                <p>
                  Para maior comodidade, solicitações com especificação geográfica são encaminhadas à equipe da respectiva filial responsável pela sua localidade.
                </p>
              </>
            )}
          </div>

          <div className="policy-dialog-footer">
            <button type="button" className="policy-dialog-ok-btn" onClick={closePolicyModal}>
              Compreendi e Concordo
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

const PERIOD_OPTIONS: Array<{ id: PeriodPreset; label: string }> = [
  { id: 'today', label: 'Hoje' },
  { id: 'yesterday', label: 'Ontem' },
  { id: '7d', label: '7 dias' },
  { id: '15d', label: '15 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'custom', label: 'Personalizado' },
];

// Admin Panel View (/painel)
function AdminPanelView({ navigate }: { navigate: (path: string) => void }) {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [attendants, setAttendants] = useState<Attendant[]>([]);
  const [version, setVersion] = useState<number>(0);
  const [updatedAt, setUpdatedAt] = useState<string>('');
  const [stats, setStats] = useState<PanelStats | null>(null);
  const [period, setPeriod] = useState<PeriodPreset>('today');
  const [customFrom, setCustomFrom] = useState<string>(() => getTodayBrt());
  const [customTo, setCustomTo] = useState<string>(() => getTodayBrt());
  const [appliedCustomFrom, setAppliedCustomFrom] = useState<string>(() => getTodayBrt());
  const [appliedCustomTo, setAppliedCustomTo] = useState<string>(() => getTodayBrt());
  const [liveHomePhone, setLiveHomePhone] = useState<string>('');
  const [dbMissing, setDbMissing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [successMessage, setSuccessMessage] = useState<string>('');
  const [newName, setNewName] = useState<string>('');
  const [newPhone, setNewPhone] = useState<string>('');

  const hasUnsavedRef = useRef<boolean>(false);
  hasUnsavedRef.current = hasUnsavedChanges;

  const callApi = useCallback(async (endpoint: string, options: RequestInit = {}) => {
    let savedToken = '';
    try {
      savedToken = sessionStorage.getItem(PANEL_TOKEN_KEY) || '';
    } catch {
      savedToken = '';
    }
    const res = await fetch(`/api/${endpoint}`, {
      ...options,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(savedToken ? { Authorization: `Bearer ${savedToken}` } : {}),
        ...(options.headers || {}),
      },
    });
    const rawText = await res.text();
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = {};
    }
    if (!res.ok) {
      if (res.status === 401 && endpoint !== 'session') {
        try {
          sessionStorage.removeItem(PANEL_TOKEN_KEY);
        } catch {
          // ignore
        }
        setIsAuthenticated(false);
      }
      throw new Error(data.error || 'Não foi possível concluir.');
    }
    return data;
  }, []);

  const fetchLiveHomePhone = useCallback(async () => {
    try {
      const res = await fetch('/api/availability', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setLiveHomePhone(d.phone || '');
      } else {
        setLiveHomePhone('');
      }
    } catch {
      // Ignore temporary network errors.
    }
  }, []);

  const buildAdminEndpoint = useCallback((p: PeriodPreset, from: string, to: string) => {
    if (p === 'custom') {
      return `admin?period=custom&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    }
    return `admin?period=${p}`;
  }, []);

  function applyLoadedData(data: PanelData, updateList = true) {
    if (updateList) {
      setAttendants(data.attendants);
      setVersion(data.version);
      setUpdatedAt(data.updatedAt);
      setHasUnsavedChanges(false);
    }
    if (data.stats) {
      setStats(data.stats);
    }
    setDbMissing(Boolean(data.dbMissing));
  }

  const refreshAdmin = useCallback(
    async (
      p: PeriodPreset = period,
      from: string = appliedCustomFrom,
      to: string = appliedCustomTo,
      forceListUpdate = false
    ) => {
      setIsRefreshing(true);
      try {
        const adminData: PanelData = await callApi(buildAdminEndpoint(p, from, to));
        const shouldUpdateList = forceListUpdate || !hasUnsavedRef.current;
        applyLoadedData(adminData, shouldUpdateList);
        await fetchLiveHomePhone();
      } catch (err: any) {
        setErrorMessage(err.message);
      } finally {
        setIsRefreshing(false);
      }
    },
    [appliedCustomFrom, appliedCustomTo, buildAdminEndpoint, callApi, fetchLiveHomePhone, period]
  );

  useEffect(() => {
    document.title = 'Painel de Atendentes & Filiais | Central de Atendimento';
    callApi('session')
      .then(async (session) => {
        setIsAuthenticated(session.authenticated);
        if (session.authenticated) {
          const adminData: PanelData = await callApi(buildAdminEndpoint('today', appliedCustomFrom, appliedCustomTo));
          applyLoadedData(adminData, true);
          await fetchLiveHomePhone();
        }
      })
      .catch((err) => {
        setIsAuthenticated(false);
        setErrorMessage(err.message);
      });
  }, [appliedCustomFrom, appliedCustomTo, buildAdminEndpoint, callApi, fetchLiveHomePhone]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = setInterval(() => {
      refreshAdmin(period, appliedCustomFrom, appliedCustomTo, false);
    }, 10000);
    return () => clearInterval(timer);
  }, [appliedCustomFrom, appliedCustomTo, isAuthenticated, period, refreshAdmin]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const updateAttendantsList = (newList: Attendant[]) => {
    setAttendants(newList);
    setHasUnsavedChanges(true);
    setErrorMessage('');
    setSuccessMessage('');
  };

  const broadcastSiteSync = () => {
    try {
      localStorage.setItem(SYNC_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors.
    }
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(SYNC_CHANNEL);
        ch.postMessage({ type: 'attendants-updated', at: Date.now() });
        ch.close();
      }
    } catch {
      // Ignore BroadcastChannel errors.
    }
  };

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage('');
    try {
      const loginData = await callApi('session', {
        method: 'POST',
        body: JSON.stringify({ password: passwordInput.trim() }),
      });
      if (loginData?.token) {
        try {
          sessionStorage.setItem(PANEL_TOKEN_KEY, String(loginData.token));
        } catch {
          // ignore
        }
      }
      setPasswordInput('');
      const adminData = await callApi(buildAdminEndpoint(period, appliedCustomFrom, appliedCustomTo));
      applyLoadedData(adminData, true);
      setIsAuthenticated(true);
      await fetchLiveHomePhone();
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSave() {
    const normalized = attendants.map((a) => ({
      ...a,
      name: a.name.trim(),
      phone: normalizeBrPhone(a.phone),
    }));

    const emptyName = normalized.find((a) => !a.name);
    if (emptyName) {
      setErrorMessage('Informe a identificação de todos os atendentes antes de salvar.');
      return;
    }

    const invalidPhone = normalized.find((a) => !isValidBrPhone(a.phone));
    if (invalidPhone) {
      setErrorMessage(`Número inválido para "${invalidPhone.name}". Informe 55 + DDD + número (ex.: 5511910810467).`);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      const savedData: PanelData = await callApi('admin', {
        method: 'PUT',
        body: JSON.stringify({ attendants: normalized, version }),
      });
      setAttendants(savedData.attendants);
      setVersion(savedData.version);
      setUpdatedAt(savedData.updatedAt);
      setHasUnsavedChanges(false);
      await refreshAdmin(period, appliedCustomFrom, appliedCustomTo, true);
      broadcastSiteSync();
      setSuccessMessage('Salvo com sucesso! Os números e o rodízio já estão atualizados na página inicial do site.');
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleAddAttendant(e: React.FormEvent) {
    e.preventDefault();
    const formatted = normalizeBrPhone(newPhone);

    if (!isValidBrPhone(formatted)) {
      setErrorMessage('Informe 55 + DDD + número, por exemplo: 5511910810467.');
      return;
    }

    if (attendants.some((a) => normalizeBrPhone(a.phone) === formatted)) {
      setErrorMessage('Esse número já foi cadastrado na lista.');
      return;
    }

    if (attendants.length >= 100) {
      setErrorMessage('Limite de 100 atendentes atingido.');
      return;
    }

    updateAttendantsList([
      ...attendants,
      {
        id: crypto.randomUUID(),
        name: newName.trim(),
        phone: formatted,
        active: true,
      },
    ]);
    setNewName('');
    setNewPhone('');
  }

  function moveAttendant(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= attendants.length) return;
    const copy = [...attendants];
    const [item] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, item);
    updateAttendantsList(copy);
  }

  async function handlePeriodSelect(nextPeriod: PeriodPreset) {
    setPeriod(nextPeriod);
    if (nextPeriod !== 'custom') {
      await refreshAdmin(nextPeriod, appliedCustomFrom, appliedCustomTo, false);
    }
  }

  async function handleApplyCustomPeriod(e: React.FormEvent) {
    e.preventDefault();
    if (!customFrom || !customTo) return;
    const [from, to] = customFrom <= customTo ? [customFrom, customTo] : [customTo, customFrom];
    setCustomFrom(from);
    setCustomTo(to);
    setAppliedCustomFrom(from);
    setAppliedCustomTo(to);
    setPeriod('custom');
    await refreshAdmin('custom', from, to, false);
  }

  async function handleLogout() {
    if (!hasUnsavedChanges || window.confirm('Há alterações não salvas. Deseja sair sem salvar?')) {
      setIsSubmitting(true);
      try {
        await callApi('session', { method: 'DELETE' });
        try {
          sessionStorage.removeItem(PANEL_TOKEN_KEY);
        } catch {
          // ignore
        }
        setAttendants([]);
        setStats(null);
        setIsAuthenticated(false);
        setHasUnsavedChanges(false);
        setSuccessMessage('');
      } catch (err: any) {
        setErrorMessage(err.message);
      } finally {
        setIsSubmitting(false);
      }
    }
  }

  if (isAuthenticated === null) {
    return (
      <main className="panel-shell">
        <div className="panel-login">
          <LoaderCircle className="panel-spin w-8 h-8 text-[#0284c7] mx-auto mb-3" />
          <p className="text-center">Carregando painel…</p>
        </div>
      </main>
    );
  }

  const activeCount = attendants.filter((a) => a.active).length;
  const pausedCount = attendants.length - activeCount;
  const totalRouted = stats?.totalRouted ?? 0;
  const activePeriodLabel = PERIOD_OPTIONS.find((o) => o.id === period)?.label || 'Hoje';
  const periodRangeDisplay = stats
    ? stats.from === stats.to
      ? formatDayBr(stats.from)
      : `${formatDayBr(stats.from)} até ${formatDayBr(stats.to)}`
    : '';

  return (
    <main className="panel-shell">
      {isAuthenticated ? (
        <div className="panel-content">
          <header className="panel-header">
            <div>
              <div className="panel-brand">
                <ShieldCheck size={20} /> CENTRAL DE ATENDIMENTO
              </div>
              <h1>Painel de Atendentes & Filiais</h1>
              <p>Altere números em tempo real, acompanhe clientes enviados por período e controle o rodízio.</p>
            </div>
            <div className="panel-header-actions">
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="panel-link-btn"
              >
                <ExternalLink size={15} /> Abrir Site
              </a>
              <button
                type="button"
                className="panel-secondary"
                onClick={() => refreshAdmin(period, appliedCustomFrom, appliedCustomTo, false)}
                disabled={isSubmitting || isRefreshing}
              >
                <RefreshCw size={15} className={isRefreshing ? 'panel-spin' : ''} /> Atualizar
              </button>
              <button type="button" className="panel-secondary" onClick={handleLogout} disabled={isSubmitting}>
                <LogOut size={16} /> Sair
              </button>
            </div>
          </header>

          {dbMissing && (
            <div className="panel-warning">
              Aviso: Banco de dados D1 (<code>DB</code>) não vinculado no Cloudflare Pages. Os números estão funcionando em memória temporária — vincule um banco D1 como <code>DB</code> nas configurações do Cloudflare para manter alterações após reinicializações.
            </div>
          )}

          {/* INDICADOR EM TEMPO REAL DO NÚMERO NA HOME */}
          <div className="panel-live-strip">
            <div className="panel-live-info">
              <span className={`panel-live-dot ${liveHomePhone ? '' : 'paused'}`} />
              <span>
                <strong>Página Inicial (Home) agora:</strong>{' '}
                {liveHomePhone ? formatBrPhone(liveHomePhone) : 'Nenhum atendente ativo no momento'}
              </span>
            </div>
            <span className="panel-period-range-text">
              {hasUnsavedChanges
                ? 'Clique em "Salvar Alterações" para aplicar no site'
                : 'Sincronizado em tempo real com a Home'}
            </span>
          </div>

          {/* SELETOR DE PERÍODO PARA MÉTRICAS */}
          <section className="panel-period-bar" aria-label="Filtro de período dos atendimentos">
            <div className="panel-period-top">
              <div className="panel-period-label">
                <Calendar size={16} className="text-[#0284c7]" />
                <span>Período dos clientes direcionados: {activePeriodLabel}</span>
              </div>
              {periodRangeDisplay && (
                <span className="panel-period-range-text">Exibindo dados de {periodRangeDisplay}</span>
              )}
            </div>

            <div className="panel-period-pills">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`panel-period-btn ${period === opt.id ? 'active' : ''}`}
                  onClick={() => handlePeriodSelect(opt.id)}
                  disabled={isRefreshing}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {period === 'custom' && (
              <form className="panel-custom-range" onSubmit={handleApplyCustomPeriod}>
                <label>
                  Data inicial
                  <input
                    type="date"
                    value={customFrom}
                    max={getTodayBrt()}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Data final
                  <input
                    type="date"
                    value={customTo}
                    max={getTodayBrt()}
                    onChange={(e) => setCustomTo(e.target.value)}
                    required
                  />
                </label>
                <button type="submit" className="panel-primary" disabled={isRefreshing}>
                  Aplicar Período
                </button>
              </form>
            )}
          </section>

          {/* RESUMO SUPERIOR: TOTAL DE CLIENTES ENVIADOS + STATUS DO RODÍZIO */}
          <div className="panel-stats">
            <div className="panel-stat-highlight">
              <BarChart3 />
              <strong>{totalRouted}</strong>
              <span>
                Clientes Enviados ({activePeriodLabel})
              </span>
            </div>
            <div>
              <CircleCheck />
              <strong>{activeCount}</strong>
              <span>Ativos no Rodízio (de {attendants.length})</span>
            </div>
            <div>
              <Pause />
              <strong>{pausedCount}</strong>
              <span>Pausados / Lotados</span>
            </div>
          </div>

          <section className="panel-card">
            <div className="panel-card-heading">
              <div>
                <h2>Atendentes, Números e Clientes Direcionados</h2>
                <p>
                  Os cliques na página inicial alternam entre os atendentes ativos na ordem abaixo. Edite, pause quando estiver lotado ou salve para atualizar na hora.
                </p>
              </div>
              <div className="panel-card-heading-actions">
                <span className={`panel-status ${hasUnsavedChanges ? 'pending' : ''}`}>
                  {hasUnsavedChanges ? 'Alterações não salvas' : 'Lista em produção'}
                </span>
                {hasUnsavedChanges && (
                  <button
                    type="button"
                    className="panel-primary"
                    disabled={isSubmitting}
                    onClick={handleSave}
                  >
                    <Save size={16} />
                    {isSubmitting ? 'Salvando…' : 'Salvar Alterações'}
                  </button>
                )}
              </div>
            </div>

            <div className="panel-rows">
              {attendants.length === 0 && (
                <p className="panel-empty">Nenhum atendente cadastrado. Adicione um número abaixo.</p>
              )}

              {attendants.map((att, index) => {
                const countForPeriod = stats?.byAttendant?.[att.id] ?? 0;
                const sharePct = totalRouted > 0 ? Math.round((countForPeriod / totalRouted) * 100) : 0;
                const lastRoutedTs = stats?.lastRoutedAtByAttendant?.[att.id];
                const normalizedDisplay = normalizeBrPhone(att.phone);

                return (
                  <article className={`panel-row ${att.active ? '' : 'paused'}`} key={att.id}>
                    <div className="panel-row-order" aria-label="Ordem no rodízio">
                      <button
                        type="button"
                        className="panel-order-btn"
                        disabled={isSubmitting || index === 0}
                        onClick={() => moveAttendant(index, -1)}
                        title="Subir na ordem do rodízio"
                        aria-label={`Subir ${att.name}`}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="panel-order-btn"
                        disabled={isSubmitting || index === attendants.length - 1}
                        onClick={() => moveAttendant(index, 1)}
                        title="Descer na ordem do rodízio"
                        aria-label={`Descer ${att.name}`}
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>

                    <div className="panel-avatar">{att.name ? att.name.charAt(0).toUpperCase() : 'A'}</div>

                    <div className="panel-row-main">
                      <div className="panel-row-fields">
                        <label>
                          Identificação / Filial
                          <input
                            aria-label={`Nome de ${att.name}`}
                            maxLength={80}
                            value={att.name}
                            onChange={(e) =>
                              updateAttendantsList(
                                attendants.map((n) => (n.id === att.id ? { ...n, name: e.target.value } : n))
                              )
                            }
                            disabled={isSubmitting}
                          />
                        </label>
                        <label>
                          WhatsApp com DDD
                          <input
                            aria-label={`WhatsApp de ${att.name}`}
                            inputMode="tel"
                            maxLength={20}
                            value={att.phone}
                            onChange={(e) =>
                              updateAttendantsList(
                                attendants.map((n) =>
                                  n.id === att.id ? { ...n, phone: e.target.value.replace(/\D/g, '') } : n
                                )
                              )
                            }
                            onBlur={() => {
                              const norm = normalizeBrPhone(att.phone);
                              if (norm !== att.phone) {
                                updateAttendantsList(
                                  attendants.map((n) => (n.id === att.id ? { ...n, phone: norm } : n))
                                );
                              }
                            }}
                            disabled={isSubmitting}
                          />
                          {isValidBrPhone(normalizedDisplay) && (
                            <span className="panel-phone-preview">
                              Exibição no site: {formatBrPhone(normalizedDisplay)}
                            </span>
                          )}
                        </label>
                      </div>

                      <div className="panel-attendant-metrics">
                        <span className="panel-metric-pill">
                          <UserCheck size={14} />
                          {countForPeriod} {countForPeriod === 1 ? 'cliente enviado' : 'clientes enviados'}
                        </span>
                        {totalRouted > 0 && (
                          <span className="panel-metric-sub">{sharePct}% do período ({activePeriodLabel})</span>
                        )}
                        {lastRoutedTs && (
                          <span className="panel-metric-sub">
                            Último direcionamento:{' '}
                            {new Date(lastRoutedTs).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="panel-row-actions">
                      <span className={`panel-badge ${att.active ? 'active' : ''}`}>
                        {att.active ? 'Ativo' : 'Pausado'}
                      </span>
                      <button
                        type="button"
                        className="panel-secondary"
                        disabled={isSubmitting}
                        onClick={() =>
                          updateAttendantsList(
                            attendants.map((t) => (t.id === att.id ? { ...t, active: !t.active } : t))
                          )
                        }
                      >
                        {att.active ? <Pause size={15} /> : <Play size={15} />}
                        {att.active ? 'Pausar' : 'Ativar'}
                      </button>
                      <button
                        type="button"
                        className="panel-delete"
                        disabled={isSubmitting}
                        aria-label={`Excluir ${att.name}`}
                        onClick={() => {
                          if (window.confirm(`Excluir ${att.name}? A exclusão será aplicada ao salvar.`)) {
                            updateAttendantsList(attendants.filter((t) => t.id !== att.id));
                          }
                        }}
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {stats && stats.unlistedAttendants.length > 0 && (
              <div className="panel-unlisted-box">
                <strong>Atendentes removidos com envios no período:</strong>{' '}
                {stats.unlistedAttendants
                  .map((u) => `${u.name} (${u.count})`)
                  .join(' • ')}
              </div>
            )}
          </section>

          <section className="panel-card">
            <h2>Adicionar Novo Atendente ou Filial</h2>
            <p>Adicione quantos atendentes quiser para entrar no rodízio automático de clientes.</p>
            <form className="panel-add" onSubmit={handleAddAttendant}>
              <label htmlFor="attendant-name">
                Identificação (Ex.: Atendente 2 - Filial SP)
                <input
                  id="attendant-name"
                  placeholder="Ex.: Atendente 2 ou Filial ABC"
                  value={newName}
                  required
                  maxLength={80}
                  onChange={(e) => setNewName(e.target.value)}
                  disabled={isSubmitting}
                />
              </label>
              <label htmlFor="attendant-phone">
                WhatsApp com DDD (somente números)
                <input
                  id="attendant-phone"
                  placeholder="5511910810467"
                  inputMode="tel"
                  value={newPhone}
                  required
                  maxLength={22}
                  onChange={(e) => setNewPhone(e.target.value)}
                  disabled={isSubmitting}
                />
              </label>
              <button type="submit" className="panel-secondary" disabled={isSubmitting}>
                <Plus size={17} /> Adicionar
              </button>
            </form>
          </section>

          {!attendants.some((a) => a.active) && (
            <div className="panel-warning">
              Atenção: Sem nenhum atendente ativo, os botões de WhatsApp do site ficarão pausados para os visitantes.
            </div>
          )}

          {errorMessage && (
            <div className="panel-error" role="alert">
              {errorMessage}
            </div>
          )}

          {successMessage && (
            <div className="panel-success" role="status">
              {successMessage}
            </div>
          )}

          <footer className="panel-save">
            <div>
              <strong>{hasUnsavedChanges ? 'Pronto para aplicar no site em tempo real?' : 'Tudo atualizado no site'}</strong>
              <p>
                {updatedAt
                  ? `Último salvamento: ${new Date(updatedAt).toLocaleString('pt-BR')}`
                  : 'Salve para aplicar as modificações no site.'}
              </p>
            </div>
            <button
              type="button"
              className="panel-primary"
              disabled={isSubmitting || !hasUnsavedChanges}
              onClick={handleSave}
            >
              <Save size={17} />
              {isSubmitting ? 'Salvando…' : 'Salvar Alterações'}
            </button>
          </footer>
        </div>
      ) : (
        <section className="panel-login">
          <div className="panel-brand">
            <ShieldCheck size={22} /> CENTRAL DE ATENDIMENTO
          </div>
          <div className="panel-lock">
            <LockKeyhole size={28} />
          </div>
          <h1>Painel de Atendentes & Filiais</h1>
          <p>Informe sua senha para gerenciar os números de atendimento do site.</p>
          <form onSubmit={handleLogin}>
            <label htmlFor="panel-password">Senha de Acesso</label>
            <div className="relative">
              <input
                id="panel-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                maxLength={128}
                value={passwordInput}
                placeholder="Digite a senha de administrador"
                style={{ paddingRight: '44px' }}
                onChange={(e) => setPasswordInput(e.target.value)}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="!min-h-0 !p-2 !bg-transparent !border-0 text-slate-500 hover:text-slate-800 absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <button type="submit" className="panel-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Entrando…' : 'Entrar no Painel'}
            </button>
          </form>
          {errorMessage && (
            <p role="alert" className="panel-error">
              {errorMessage}
            </p>
          )}
          <a
            className="panel-back cursor-pointer"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            ← Voltar para a Central de Atendimento
          </a>
        </section>
      )}
    </main>
  );
}

export default function App() {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      return p;
    }
    return '/';
  });

  useEffect(() => {
    const handlePopState = () => {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      setCurrentPath(p);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (path: string) => {
    if (path !== currentPath) {
      window.history.pushState({}, '', path);
      setCurrentPath(path);
      window.scrollTo(0, 0);
    }
  };

  const isPainel = currentPath === '/painel';

  return (
    <>
      {isPainel ? (
        <AdminPanelView navigate={navigate} />
      ) : (
        <CustomerCareView navigate={navigate} />
      )}
    </>
  );
}
