import { hasLegendaryEquipped } from '../services/cosmetics';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, MessageCircle, Radio, Search, Send, ShieldAlert, Users, Zap, Volume2, VolumeX } from 'lucide-react';
import { ChatMessage, NukeBroadcastAlert, UserProfile } from '../types';
import { fetchChatMessages, fetchNukeAlerts, sendChatMessage, sendNukeMessage } from '../services/chat';
import { playNukeSiren } from '../services/uiSound';
import { AvatarWithFrame } from './AvatarWithFrame';
import { extractMemeTag } from '../services/littlepipMemes';

interface ChatViewProps {
  currentUser: UserProfile;
  profiles: UserProfile[];
  selectedRecipient: UserProfile | null;
  onRecipientChange: (profile: UserProfile | null) => void;
  onOpenProfile?: (profile: UserProfile) => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  profiles,
  selectedRecipient,
  onRecipientChange,
  onOpenProfile
}) => {
  const [mode, setMode] = useState<'public' | 'private'>(selectedRecipient ? 'private' : 'public');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isNukeMode, setIsNukeMode] = useState(false);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [isVoiceChatEnabled, setIsVoiceChatEnabled] = useState(false);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const isInfinite = currentUser.isInfiniteEquivaxes || currentUser.username.toLowerCase() === '@mrwhitepio';
  const canAffordNuke = isInfinite || currentUser.equivaxes >= 100;

  const playVoice = async (messageId: string, text: string) => {
    if (playingMessageId === messageId) {
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      setPlayingMessageId(null);
      return;
    }

    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    setPlayingMessageId(messageId);

    try {
      const response = await fetch('/api/littlepip/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });
      if (!response.ok) throw new Error('Neural voice unavailable');

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPlayingMessageId(null);
        currentAudioRef.current = null;
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPlayingMessageId(null);
        currentAudioRef.current = null;
      };
      await audio.play();
    } catch {
      // Browser TTS Fallback
      if ('speechSynthesis' in window) {
        const synth = window.speechSynthesis;
        synth.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = synth.getVoices().filter(v => v.lang.toLowerCase().startsWith('ru'));
        const fem = voices.find(v => /female|жен|milena|alena|irina/i.test(v.name));
        utterance.voice = fem || voices[0] || null;
        utterance.lang = 'ru-RU';
        utterance.pitch = 1.34;
        utterance.rate = 1.05;
        utterance.onend = () => setPlayingMessageId(null);
        utterance.onerror = () => setPlayingMessageId(null);
        synth.speak(utterance);
      } else {
        setPlayingMessageId(null);
      }
    }
  };

  useEffect(() => {
    if (selectedRecipient) setMode('private');
  }, [selectedRecipient?.id]);

  const lastSpokenMsgIdRef = useRef<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const loadMessages = async () => {
      if (mode === 'private' && !selectedRecipient) {
        setMessages([]);
        return;
      }
      try {
        const fresh = await fetchChatMessages(mode === 'private' ? selectedRecipient?.id : undefined, currentUser.id);
        if (isMounted) {
          if (isVoiceChatEnabled && fresh.length > 0) {
            const lastMsg = fresh[fresh.length - 1];
            if (lastMsg && lastMsg.id !== lastSpokenMsgIdRef.current && (lastMsg.type === 'system' || /пипк|литлпип/i.test(lastMsg.senderDisplayName || ''))) {
              lastSpokenMsgIdRef.current = lastMsg.id;
              playVoice(lastMsg.id, lastMsg.content);
            }
          }
          setMessages(fresh);
          setError('');
        }
      } catch (loadError: any) {
        if (isMounted) setError(loadError.message || 'Не удалось загрузить сообщения');
      }
    };
    loadMessages();
    const timer = window.setInterval(loadMessages, 2500);
    return () => {
      isMounted = false;
      window.clearInterval(timer);
    };
  }, [mode, selectedRecipient?.id, isVoiceChatEnabled]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const visibleProfiles = profiles
    .filter(profile => profile.id !== currentUser.id)
    .filter(profile => `${profile.displayName}`.toLowerCase().includes(search.toLowerCase()))
    .sort((left, right) => left.displayName.localeCompare(right.displayName));

  const submitMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || isSending) return;

    setIsSending(true);
    setError('');
    try {
      const messageStyle = {
        customBgUrl: currentUser.customBgUrl,
        customBgEffect: currentUser.customBgEffect || 'none',
        customBgPosition: currentUser.customBgPosition || 'center',
        profileTextBg: currentUser.activeTextBg,
        profileTextColor: currentUser.activeTextColor
      };
      if (isNukeMode && mode === 'public') {
        await sendNukeMessage(content, currentUser.id, messageStyle);
        setIsNukeMode(false);
      } else {
        await sendChatMessage({
          content,
          senderId: currentUser.id,
          style: messageStyle,
          ...(mode === 'private' && selectedRecipient ? { recipientId: selectedRecipient.id } : {})
        });
      }
      setDraft('');
      setMessages(await fetchChatMessages(mode === 'private' ? selectedRecipient?.id : undefined, currentUser.id));
    } catch (sendError: any) {
      setError(sendError.message || 'Не удалось отправить сообщение');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="chat-surface relative min-h-[65dvh] flex flex-col border border-zinc-800 bg-zinc-950/80 overflow-hidden">
      <div
        className="absolute inset-0 bg-cover bg-center pointer-events-none opacity-25 filter blur-[2.5px] scale-105"
        style={{ backgroundImage: `url('/backgrounds/chat_bg.jpg')` }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/85 via-zinc-950/70 to-zinc-950/85 pointer-events-none" />

      <div className="relative z-10 flex flex-col flex-1">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <MessageCircle className="h-5 w-5 text-emerald-400" />
          <div className="min-w-0">
            <h2 className="font-heading text-lg font-bold text-zinc-100">Связь Пустоши</h2>
            <p className="truncate text-xs text-zinc-500">
              {mode === 'public' ? 'Общий канал сталкеров' : selectedRecipient ? `Личная переписка с ${selectedRecipient.displayName}` : 'Выберите собеседника'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1 rounded-lg border border-zinc-800 bg-black/40 p-1" role="tablist" aria-label="Режим чата">
          <button
            role="tab"
            aria-selected={mode === 'public'}
            onClick={() => { setMode('public'); onRecipientChange(null); setIsNukeMode(false); }}
            className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-bold ${mode === 'public' ? 'bg-emerald-500 text-black' : 'text-zinc-400 hover:text-white'}`}
          >
            <Users className="h-3.5 w-3.5" /> Общий
          </button>
          <button
            role="tab"
            aria-selected={mode === 'private'}
            onClick={() => { setMode('private'); setIsNukeMode(false); }}
            className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-bold ${mode === 'private' ? 'bg-cyan-300 text-black' : 'text-zinc-400 hover:text-white'}`}
          >
            <MessageCircle className="h-3.5 w-3.5" /> Личные
          </button>
          <button
            type="button"
            onClick={() => setIsVoiceChatEnabled(!isVoiceChatEnabled)}
            className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition border ${
              isVoiceChatEnabled
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                : 'border-zinc-800 text-zinc-500 hover:text-zinc-300'
            }`}
            title={isVoiceChatEnabled ? 'Авто-озвучка включена' : 'Включить авто-озвучку ответов Пипки'}
          >
            {isVoiceChatEnabled ? <Volume2 className="h-3.5 w-3.5 text-emerald-400" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Голос</span>
          </button>
        </div>
      </header>

        {mode === 'private' && !selectedRecipient ? (
          <div className="flex-1 p-4">
          <label className="mb-3 flex items-center gap-2 border-b border-zinc-800 pb-2 text-zinc-400">
            <Search className="h-4 w-4" />
            <input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Найти игрока"
              className="w-full bg-transparent text-sm text-white outline-none placeholder:text-zinc-600"
            />
          </label>
          <div className="divide-y divide-zinc-900">
            {visibleProfiles.map(profile => (
              <button
                key={profile.id}
                onClick={() => onRecipientChange(profile)}
                className="flex w-full items-center gap-3 py-3 text-left hover:bg-zinc-900/70"
              >
                <AvatarWithFrame avatarUrl={profile.avatarUrl} frameId={profile.activeAvatarFrame} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-zinc-100">{profile.displayName}</span>
                  <span className="block truncate text-xs text-zinc-500">{profile.loginPlatform === 'discord' ? 'Discord' : 'Telegram'}</span>
                </span>
                <MessageCircle className="h-4 w-4 text-cyan-300" />
              </button>
            ))}
            {visibleProfiles.length === 0 && <p className="py-8 text-center text-sm text-zinc-500">Игроки не найдены</p>}
          </div>
        </div>
        ) : (
          <>
          {mode === 'private' && selectedRecipient && (
            <div className="flex items-center gap-2 border-b border-zinc-900 px-4 py-2">
              <button onClick={() => onRecipientChange(null)} className="flex items-center gap-1 text-xs text-cyan-300 hover:text-white">
                <ArrowLeft className="h-3.5 w-3.5" /> Другой игрок
              </button>
                <span className="ml-auto text-[11px] text-zinc-500">Переписка видна только вам двоим</span>
              </div>
            )}

            <div className="chat-message-list min-h-64 flex-1 space-y-3 overflow-y-auto px-3 py-4 sm:px-5" aria-live="polite">
            {messages.map(message => {
              const sender = profiles.find(profile => profile.id === message.senderId);
              const isMine = message.senderId === currentUser.id;
              const isNuke = message.type === 'nuke';
              const isSystem = message.type === 'system';
              return (
                <article key={message.id} className={`flex gap-2 ${isMine ? 'flex-row-reverse' : ''}`}>
                  {sender ? (
                    <button onClick={() => onOpenProfile?.(sender)} aria-label={`Открыть профиль ${message.senderDisplayName}`} className="h-8 w-8 shrink-0 overflow-hidden rounded-full">
                      <AvatarWithFrame avatarUrl={message.senderAvatarUrl || sender.avatarUrl} frameId={message.senderFrameId} size="sm" />
                    </button>
                  ) : <div className="h-8 w-8 shrink-0 rounded-full bg-zinc-800" />}
                  <div className={`max-w-[84%] min-w-0 ${isMine ? 'text-right' : ''}`}>
                    <div className={`mb-1 flex items-baseline gap-2 text-[10px] text-zinc-500 ${isMine ? 'justify-end' : ''}`}>
                      <button onClick={() => sender && onOpenProfile?.(sender)} className="truncate font-semibold text-zinc-300 hover:text-white">
                        {message.senderDisplayName}
                        {sender && hasLegendaryEquipped(sender) && <span className="ml-1 text-amber-300 drop-shadow-[0_0_4px_#f59e0b]" title="Носит легендарный стиль">★</span>}
                      </button>
                      <time dateTime={message.timestamp}>{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                    </div>
                    <div
                      className={`chat-message-bubble inline-block max-w-full break-words rounded-xl border px-3 py-2 text-left text-sm ${!isNuke ? message.style?.profileTextBg || '' : ''} ${!isNuke ? message.style?.profileTextColor || '' : ''} ${
                        isNuke
                          ? 'chat-nuke-message border-emerald-300/70 font-bold text-emerald-50'
                          : isSystem
                          ? 'border-emerald-500/60 bg-gradient-to-br from-emerald-950/80 via-zinc-900 to-amber-950/40 text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.12)]'
                          : isMine
                          ? 'border-emerald-700/50 bg-emerald-950/40'
                          : 'border-zinc-700 bg-zinc-900'
                      }`}
                      style={!isNuke && message.style?.customBgUrl ? {
                        backgroundImage: `linear-gradient(rgba(0,0,0,.48), rgba(0,0,0,.6)), url("${message.style.customBgUrl.replaceAll('"', '')}")`,
                        backgroundPosition: message.style.customBgPosition || 'center',
                        backgroundSize: 'cover'
                      } : undefined}
                    >
                      {isNuke && <span className="mb-1 flex items-center gap-1 text-[10px] font-black uppercase tracking-wide text-emerald-200"><ShieldAlert className="h-3.5 w-3.5" /> Ядерное сообщение</span>}
                      {isSystem && <span className="mb-1 flex items-center gap-1 text-[10px] font-black uppercase text-emerald-300"><Radio className="h-3.5 w-3.5" /> Сообщение Пипки</span>}
                      {(() => {
                        const { cleanText, meme, mediaUrl } = extractMemeTag(message.content);
                        const memeUrl = mediaUrl || meme?.mediaUrl;
                        return (
                          <>
                            <div>{cleanText || message.content}</div>
                            {memeUrl && (
                              <div className="mt-2 overflow-hidden rounded-lg border border-emerald-500/30 bg-black/50 inline-block max-w-full">
                                <img
                                  src={memeUrl}
                                  alt={meme?.name || 'Мем'}
                                  className="max-h-56 max-w-full rounded object-contain"
                                  loading="lazy"
                                />
                                {meme?.name && (
                                  <div className="px-2 py-0.5 text-[10px] text-zinc-400 bg-zinc-950/80 flex items-center gap-1">
                                    <span>{meme.badgeEmoji}</span>
                                    <span>{meme.name}</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        );
                      })()}
                      {(isSystem || /пипк|литлпип/i.test(message.senderDisplayName || '')) && (
                        <div className="mt-2 pt-1.5 border-t border-emerald-500/20 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => playVoice(message.id, message.content)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-mono font-bold transition shadow-sm ${
                              playingMessageId === message.id
                                ? 'bg-emerald-400 text-black animate-pulse'
                                : 'bg-emerald-950/80 text-emerald-300 hover:bg-emerald-900 border border-emerald-500/40 active:scale-95'
                            }`}
                            title="Озвучить ответ Пипки"
                          >
                            <Volume2 className="h-3 w-3" />
                            <span>{playingMessageId === message.id ? 'Пипка говорит...' : 'Озвучить ответ'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
            {messages.length === 0 && !error && (
              <div className="flex h-full min-h-52 flex-col items-center justify-center gap-2 text-center text-zinc-600">
                <Radio className="h-7 w-7 text-zinc-700" />
                <p className="text-sm">Пока тихо. Начните разговор.</p>
              </div>
            )}
            <div ref={messageEndRef} />
          </div>

          <form onSubmit={submitMessage} className="border-t border-zinc-800 bg-black/30 p-3 sm:p-4">
            {isNukeMode && mode === 'public' && (
              <div className="mb-2 flex items-center justify-between gap-3 border-l-2 border-emerald-400 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-100">
                <span>Глобальный сигнал · 100 ℰQ{!canAffordNuke && ' · недостаточно средств'}</span>
                <button type="button" onClick={() => setIsNukeMode(false)} className="text-emerald-300 hover:text-white">Отмена</button>
              </div>
            )}
            <textarea
              value={draft}
              onChange={event => setDraft(event.target.value.slice(0, isNukeMode ? 400 : 800))}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={isNukeMode ? 400 : 800}
              placeholder={isNukeMode ? 'Текст глобального сигнала...' : 'Сообщение...'}
              rows={2}
              className="w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-700"
              disabled={isSending}
            />
            {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-zinc-600">Enter — отправить · Shift+Enter — новая строка</span>
              <div className="flex items-center gap-2">
                {mode === 'public' && (
                  <button
                    type="button"
                    onClick={() => setIsNukeMode(value => !value)}
                    aria-pressed={isNukeMode}
                    disabled={!canAffordNuke && !isNukeMode}
                    title="Глобальное сообщение за 100 ℰQ"
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-40 ${isNukeMode ? 'border-emerald-300 bg-emerald-400 text-black' : 'border-emerald-800 text-emerald-300 hover:bg-emerald-950'}`}
                  >
                    <Zap className="h-3.5 w-3.5" /> Ядерка · 100 ℰQ
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!draft.trim() || isSending || (isNukeMode && !canAffordNuke)}
                  className="flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-black hover:bg-amber-300 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" /> {isSending ? 'Отправка...' : 'Отправить'}
                </button>
              </div>
            </div>
            </form>
          </>
        )}
      </div>
    </section>
  );
};

/** Two red lights running around the message card (measured so they hug its edges). */
const NukeOrbitLights: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pad = 10;
  const w = size.w + pad * 2;
  const h = size.h + pad * 2;
  const r = 22;
  const path = `M ${r},${pad / 2} H ${w - r} A ${r - pad / 2},${r - pad / 2} 0 0 1 ${w - pad / 2},${r} V ${h - r} A ${r - pad / 2},${r - pad / 2} 0 0 1 ${w - r},${h - pad / 2} H ${r} A ${r - pad / 2},${r - pad / 2} 0 0 1 ${pad / 2},${h - r} V ${r} A ${r - pad / 2},${r - pad / 2} 0 0 1 ${r},${pad / 2} Z`;
  return (
    <div className="relative">
      <div ref={boxRef}>{children}</div>
      {size.w > 0 && (
        <svg className="pointer-events-none absolute" style={{ left: -pad, top: -pad }} width={w} height={h} aria-hidden="true">
          <defs>
            <filter id="nukeGlow" x="-200%" y="-200%" width="500%" height="500%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <path d={path} fill="none" stroke="rgba(239,68,68,.25)" strokeWidth="1.5" strokeDasharray="4 6" />
          {[0, 1].map(i => (
            <circle key={i} r="7" fill="#ff2a2a" filter="url(#nukeGlow)">
              <animateMotion dur="2.6s" repeatCount="indefinite" path={path} begin={`${-i * 1.3}s`} />
              <animate attributeName="opacity" values="1;.55;1" dur="0.5s" repeatCount="indefinite" />
            </circle>
          ))}
        </svg>
      )}
    </div>
  );
};

export const NukeBroadcastOverlay: React.FC = () => {
  const [alerts, setAlerts] = useState<NukeBroadcastAlert[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const seenAlertIdsRef = useRef(new Set<string>());

  useEffect(() => {
    let isMounted = true;
    const pollAlerts = async () => {
      try {
        const fresh = await fetchNukeAlerts();
        if (isMounted) setAlerts(fresh);
      } catch {
        if (isMounted) setAlerts([]);
      }
    };
    pollAlerts();
    const timer = window.setInterval(pollAlerts, 1500);
    return () => {
      isMounted = false;
      window.clearInterval(timer);
    };
  }, []);

  const visible = alerts.filter(a => !dismissed.has(a.id));

  // Siren: start on a new alert and repeat while it is on screen.
  useEffect(() => {
    if (!visible.length) return;
    for (const alert of visible) {
      if (!seenAlertIdsRef.current.has(alert.id)) {
        seenAlertIdsRef.current.add(alert.id);
        try { (window as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('warning'); } catch {}
      }
    }
    playNukeSiren();
    const t = window.setInterval(playNukeSiren, 3300);
    return () => window.clearInterval(t);
  }, [visible.map(a => a.id).join(',')]);

  if (!visible.length) return null;
  const alert = visible[0];
  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/80 p-5 backdrop-blur-sm" role="alertdialog" aria-live="assertive">
      <div className="pointer-events-none absolute inset-0 animate-pulse bg-red-900/20" />
      <div className="relative w-full max-w-lg">
        <p className="mb-4 text-center text-sm font-black uppercase tracking-[0.25em] text-red-400">☢️ Ядерная тревога ☢️</p>
        <NukeOrbitLights>
          <div className="rounded-3xl border-2 border-red-500/70 bg-zinc-950 px-6 py-7 text-center shadow-[0_0_60px_rgba(239,68,68,.45)]">
            <p className="break-words text-xl font-black leading-snug text-white sm:text-3xl">{alert.message}</p>
            <p className="mt-4 text-sm font-bold text-red-300">— {alert.senderUsername || alert.senderDisplayName}</p>
          </div>
        </NukeOrbitLights>
        <button
          onClick={() => setDismissed(prev => new Set(prev).add(alert.id))}
          className="mx-auto mt-6 block rounded-xl border border-red-500/60 px-5 py-2.5 text-xs font-bold uppercase text-red-200 hover:bg-red-500/10"
        >
          В бункер (закрыть)
        </button>
      </div>
    </div>
  );
};
