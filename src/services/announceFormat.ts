/**
 * Plain-text announcement layouts for Telegram. No Markdown (nothing to break on odd
 * characters) and no right-hand borders, so they look right on narrow phone screens.
 */
const LINE = '━━━━━━━━━━━━━━';

export function moscowTime(value: string | number | Date): string {
  const d = new Date(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' МСК';
}

function quoteBlock(text: string, max = 900): string {
  const clean = String(text || '').trim().slice(0, max);
  if (!clean) return '';
  return clean.split('\n').map(l => `┊ ${l}`).join('\n');
}

function spaced(word: string): string {
  return word.toUpperCase().split('').join(' ');
}

export interface AnnounceEvent {
  type?: string;
  title: string;
  location?: string;
  faction?: string;
  rewardEquivaxes?: number;
  startTime?: string | number;
  description?: string;
  collabClanName?: string;
  hasGM?: boolean;
}

export function formatEventAnnouncement(event: AnnounceEvent): string {
  const kind = event.type === 'collab'
    ? { icon: '🤝', word: 'Коллаб' }
    : event.type === 'planned_rp'
      ? { icon: '🎭', word: 'РП' }
      : { icon: '🔥', word: 'Ивент' };
  const rows = [
    event.collabClanName ? `▸ 👥 Клан: ${event.collabClanName}` : '',
    event.location ? `▸ 📍 Где: ${event.location}` : '',
    event.faction && event.type !== 'collab' && event.type !== 'planned_rp' ? `▸ ⚔️ Фракция: ${event.faction}` : '',
    event.type === 'planned_rp' ? `▸ 🎲 Ведущий: ${event.hasGM ? 'есть GM' : 'свободная игра'}` : '',
    event.rewardEquivaxes ? `▸ 💰 Награда: +${event.rewardEquivaxes} ℰQ` : '',
    event.startTime ? `▸ ⏰ Старт: ${moscowTime(event.startTime)}` : ''
  ].filter(Boolean);
  const body = quoteBlock(event.description || '');
  return [
    `${kind.icon} ━━ ${spaced(kind.word)} ━━ ${kind.icon}`,
    '',
    `『 ${event.title} 』`,
    '',
    ...rows,
    ...(body ? ['', body] : []),
    '',
    LINE,
    '☢ DustTown RP'
  ].join('\n');
}

export function formatNukeAnnouncement(message: string, sender: string, at: string | number | Date = Date.now()): string {
  return [
    '☢️☢️☢️ ━━━━━━━━ ☢️☢️☢️',
    `   ${spaced('Ядерная')}`,
    `   ${spaced('тревога')}`,
    '☢️☢️☢️ ━━━━━━━━ ☢️☢️☢️',
    '',
    `『 ${String(message).trim().slice(0, 1500)} 』`,
    '',
    LINE,
    `📡 Передал: ${sender}`,
    `🕐 ${moscowTime(at)}`
  ].join('\n');
}
