import React, { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../services/storage';
import { Bot, Shield, Play, Square, RefreshCw, Trash2, Database, Cpu, AlertTriangle, CheckCircle2, ArrowLeft } from 'lucide-react';

interface BotControlPanelProps {
  onOpenMiniApp: () => void;
}

type Permission = 'read_write' | 'read_only' | 'blocked';
type LogLine = { id: string; time: string; type: string; text: string };
type BotState = { online: boolean; username: string | null; tokenConfigured: boolean; lastError: string | null; logs: LogLine[] };
type Overview = {
  littlepip: BotState;
  blackjack: BotState;
  ai: { geminiKeys: number; providers: string[] };
  discord?: { online: boolean; tag?: string; error?: string; channels?: Record<string, { name?: string; kinds: string[] }> };
  storage: { provider: 'firebase' | 'local'; healthy: boolean; lastError: string | null; lastSyncedAt: string | null };
};
type Topic = { threadId: string; title: string; permission: Permission; announce?: Array<'events' | 'nuke'> };
type BondRow = { userId: string; username: string; pip: number; bj: number; pipTier: string; bjTier: string; notes: string[] };

const BondBar: React.FC<{ value: number; color: string }> = ({ value, color }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
    <div className={`h-full ${color}`} style={{ width: `${Math.max(1, Math.min(100, value))}%` }} />
  </div>
);

const PERMISSION_LABELS: Record<Permission, string> = {
  read_write: '💬 Отвечает',
  read_only: '👁 Только читает',
  blocked: '🚫 Игнор'
};

const adminFetch = (input: string, init: RequestInit = {}) =>
  fetch(input, {
    ...init,
    headers: {
      ...authHeaders(),
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...((init.headers as Record<string, string>) || {})
    }
  });

async function readJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}

const BOTS = [
  { id: 'littlepip' as const, name: 'Пипка', icon: Bot, color: 'emerald', start: '/api/bot/start', stop: '/api/bot/stop', tokenEnv: 'TELEGRAM_BOT_TOKEN' },
  { id: 'blackjack' as const, name: 'Блэкджек', icon: Shield, color: 'rose', start: '/api/blackjack/bot/start', stop: '/api/blackjack/bot/stop', tokenEnv: 'BLACKJACK_TELEGRAM_BOT_TOKEN' }
];

export const BotControlPanel: React.FC<BotControlPanelProps> = ({ onOpenMiniApp }) => {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [logBot, setLogBot] = useState<'littlepip' | 'blackjack'>('littlepip');
  const [pipTopics, setPipTopics] = useState<Topic[]>([]);
  const [bjTopics, setBjTopics] = useState<Topic[]>([]);
  const [topicBot, setTopicBot] = useState<'littlepip' | 'blackjack'>('littlepip');
  const [newTopic, setNewTopic] = useState('');
  const [newPermission, setNewPermission] = useState<Permission>('read_write');
  const [bonds, setBonds] = useState<BondRow[]>([]);
  const [bondFilter, setBondFilter] = useState('');

  const load = useCallback(async () => {
    try {
      const [ov, pip, bj, rep] = await Promise.all([
        adminFetch('/api/bot/overview').then(readJson),
        adminFetch('/api/littlepip/config').then(readJson),
        adminFetch('/api/blackjack/topics').then(readJson),
        adminFetch('/api/bot/reputation').then(readJson)
      ]);
      setBonds(rep.players || []);
      setOverview(ov);
      setPipTopics(Object.values(pip.settings?.topics || {}) as Topic[]);
      setBjTopics(Object.values(bj.topics || {}) as Topic[]);
      setError(null);
    } catch (e: any) {
      setError(e.message === 'Требуется действующая авторизация Telegram Mini App'
        ? 'Войдите в приложение заново — сессия не найдена.'
        : e.message);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const toggleBot = async (bot: typeof BOTS[number], online: boolean) => {
    setBusy(bot.id);
    try {
      await adminFetch(online ? bot.stop : bot.start, { method: 'POST' }).then(readJson);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
      load();
    }
  };

  const setTopic = async (bot: 'littlepip' | 'blackjack', threadId: string, permission: Permission, title?: string) => {
    try {
      if (bot === 'littlepip') {
        await adminFetch('/api/littlepip/topics/set', { method: 'POST', body: JSON.stringify({ threadId, permission, title }) }).then(readJson);
      } else {
        await adminFetch('/api/blackjack/topics/set', { method: 'POST', body: JSON.stringify({ inputLinkOrId: threadId, permission, title }) }).then(readJson);
      }
      load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const toggleAnnounce = async (t: Topic, kind: 'events' | 'nuke') => {
    try {
      const on = !(t.announce || []).includes(kind);
      await adminFetch('/api/littlepip/topics/announce', { method: 'POST', body: JSON.stringify({ threadId: t.threadId, kind, enabled: on }) }).then(readJson);
      load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const removeTopic = async (bot: 'littlepip' | 'blackjack', threadId: string) => {
    try {
      await adminFetch(`/api/${bot}/topics/${encodeURIComponent(threadId)}`, { method: 'DELETE' }).then(readJson);
      load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const adjustBond = async (row: BondRow, bot: 'pip' | 'bj', delta: number) => {
    try {
      await adminFetch('/api/bot/reputation/adjust', { method: 'POST', body: JSON.stringify({ userId: row.userId, username: row.username, bot, delta }) }).then(readJson);
      load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const topics = topicBot === 'littlepip' ? pipTopics : bjTopics;
  const logs = overview?.[logBot]?.logs || [];

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-24 text-zinc-200">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold font-heading text-amber-300">Управление ботами</h2>
        <div className="flex gap-2">
          <button onClick={load} className="rounded-lg border border-zinc-700 p-2 hover:bg-zinc-800" aria-label="Обновить">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button onClick={onOpenMiniApp} className="flex items-center gap-1 rounded-lg border border-zinc-700 px-3 py-2 text-xs hover:bg-zinc-800">
            <ArrowLeft className="h-4 w-4" /> В приложение
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/40 p-3 text-sm text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {/* Bots */}
      <div className="grid gap-3 sm:grid-cols-2">
        {BOTS.map(bot => {
          const st = overview?.[bot.id];
          const Icon = bot.icon;
          return (
            <div key={bot.id} className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Icon className={`h-5 w-5 ${bot.id === 'littlepip' ? 'text-emerald-400' : 'text-rose-400'}`} />
                  <span className="font-bold">{bot.name}</span>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${st?.online ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
                  {st?.online ? 'онлайн' : 'офлайн'}
                </span>
              </div>
              <p className="mt-2 text-xs text-zinc-400">
                {!st ? 'Нет данных' : st.online ? `@${st.username}` : !st.tokenConfigured ? `Нет токена: добавьте ${bot.tokenEnv} в Render → Environment` : st.lastError || 'Остановлен'}
              </p>
              <button
                disabled={busy === bot.id || !st?.tokenConfigured}
                onClick={() => toggleBot(bot, Boolean(st?.online))}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-700 py-2 text-sm hover:bg-zinc-800 disabled:opacity-40"
              >
                {st?.online ? <><Square className="h-4 w-4" /> Остановить</> : <><Play className="h-4 w-4" /> Запустить</>}
              </button>
            </div>
          );
        })}
      </div>

      {/* Discord */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 text-sm">
        <div className="flex items-center justify-between">
          <span className="font-bold">🎮 Пипка в Discord</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${overview?.discord?.online ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
            {overview?.discord?.online ? 'онлайн' : 'офлайн'}
          </span>
        </div>
        <p className="mt-2 text-xs text-zinc-400">
          {overview?.discord?.online
            ? `${overview.discord.tag} · каналов для пушей: ${Object.keys(overview.discord.channels || {}).length}`
            : overview?.discord?.error || 'Нет токена: добавьте DISCORD_BOT_TOKEN в Render → Environment'}
        </p>
        <p className="mt-1 text-[11px] text-zinc-500">Привязать канал в Discord: <code>!пипка пуш ядерка</code> · <code>!пипка пуш ивенты</code> · <code>!пипка пуш стоп</code></p>
      </div>

      {/* AI + storage */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 text-sm">
          <div className="mb-2 flex items-center gap-2 font-bold"><Cpu className="h-4 w-4 text-cyan-400" /> ИИ</div>
          <p className="text-xs text-zinc-400">Ключей Gemini: <b className="text-zinc-200">{overview?.ai.geminiKeys ?? '—'}</b></p>
          <p className="mt-1 text-xs text-zinc-400">
            Запасные: {overview?.ai.providers.length ? overview.ai.providers.join(', ') : 'нет (можно добавить GROQ_API_KEY, OPENROUTER_API_KEY и др.)'}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 text-sm">
          <div className="mb-2 flex items-center gap-2 font-bold"><Database className="h-4 w-4 text-amber-400" /> Сохранение данных</div>
          {overview?.storage.provider === 'firebase' && overview.storage.healthy ? (
            <p className="flex items-center gap-1 text-xs text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> Firebase подключён, данные сохраняются</p>
          ) : (
            <p className="text-xs text-red-300">
              {overview?.storage.provider === 'firebase'
                ? `Firebase: ошибка — ${overview.storage.lastError || 'см. логи'}`
                : 'Firebase не подключён: профили и настройки сбросятся при перезапуске. Добавьте FIREBASE_SERVICE_ACCOUNT_JSON в Render.'}
            </p>
          )}
        </div>
      </div>

      {/* Topics */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Топики группы</h3>
          <div className="flex rounded-lg border border-zinc-700 text-xs">
            {BOTS.map(b => (
              <button key={b.id} onClick={() => setTopicBot(b.id)} className={`px-3 py-1 ${topicBot === b.id ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}>{b.name}</button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          {topics.length === 0 && <p className="text-xs text-zinc-500">Топики появятся сами, когда бот увидит в них сообщения.</p>}
          {topicBot === 'littlepip' && topics.length > 0 && (
            <p className="text-[11px] text-zinc-500">📣 — сюда анонсы ивентов, событий и РП · ☢️ — сюда Ядерка. Без меток: анонсы в общий чат, ядерка во все вкладки, где Пипка пишет.</p>
          )}
          {topics.map(t => (
            <div key={t.threadId} className="flex items-center gap-2 rounded-lg bg-zinc-950/60 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-xs">{t.title} <span className="text-zinc-500">#{t.threadId}</span></span>
              <select
                value={t.permission}
                onChange={e => setTopic(topicBot, t.threadId, e.target.value as Permission, t.title)}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-1 py-1 text-xs"
              >
                {(Object.keys(PERMISSION_LABELS) as Permission[]).map(p => <option key={p} value={p}>{PERMISSION_LABELS[p]}</option>)}
              </select>
              {topicBot === 'littlepip' && (['events', 'nuke'] as const).map(kind => {
                const on = (t.announce || []).includes(kind);
                return (
                  <button
                    key={kind}
                    onClick={() => toggleAnnounce(t, kind)}
                    title={kind === 'events' ? 'Сюда идут анонсы ивентов, событий и РП' : 'Сюда идёт Ядерка'}
                    className={`rounded-md border px-1.5 py-1 text-xs ${on ? (kind === 'nuke' ? 'border-red-500 bg-red-500/20' : 'border-amber-400 bg-amber-400/20') : 'border-zinc-700 opacity-50'}`}
                  >
                    {kind === 'events' ? '📣' : '☢️'}
                  </button>
                );
              })}
              <button onClick={() => removeTopic(topicBot, t.threadId)} className="p-1 text-zinc-500 hover:text-red-400" aria-label="Удалить">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <input
            value={newTopic}
            onChange={e => setNewTopic(e.target.value)}
            placeholder="Ссылка на топик или ID"
            className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
          />
          <select value={newPermission} onChange={e => setNewPermission(e.target.value as Permission)} className="rounded-lg border border-zinc-700 bg-zinc-950 px-1 text-xs">
            {(Object.keys(PERMISSION_LABELS) as Permission[]).map(p => <option key={p} value={p}>{PERMISSION_LABELS[p]}</option>)}
          </select>
          <button
            onClick={() => {
              const raw = newTopic.trim();
              if (!raw) return;
              const id = topicBot === 'littlepip' ? (raw.match(/\/(\d+)\/?$/)?.[1] || raw) : raw;
              setTopic(topicBot, id, newPermission);
              setNewTopic('');
            }}
            className="rounded-lg border border-zinc-700 px-3 text-xs hover:bg-zinc-800"
          >
            Добавить
          </button>
        </div>
      </div>

      {/* Reputation */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Отношение ботов к игрокам</h3>
          <span className="text-[11px] text-zinc-500">{bonds.length} игроков</span>
        </div>
        <p className="mb-3 text-[11px] text-zinc-500">1–100: чем выше, тем добрее, смешнее и игривее бот. Активность в приложении даёт до 50, выше — только общением.</p>
        <input
          value={bondFilter}
          onChange={e => setBondFilter(e.target.value)}
          placeholder="Поиск по нику"
          className="mb-3 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
        />
        <div className="max-h-96 space-y-2 overflow-y-auto">
          {bonds.length === 0 && <p className="text-xs text-zinc-500">Пока никого: статистика появится, когда игроки начнут общаться с ботами.</p>}
          {bonds.filter(b => !bondFilter || b.username.toLowerCase().includes(bondFilter.toLowerCase())).map(b => (
            <div key={b.userId} className="rounded-lg bg-zinc-950/60 p-3">
              <div className="mb-2 truncate text-xs font-bold">{b.username}</div>
              {([['pip', '📻 Пипка', 'bg-emerald-500', b.pip, b.pipTier], ['bj', '🛡 Блэкджек', 'bg-rose-500', b.bj, b.bjTier]] as const).map(([bot, label, color, value, tier]) => (
                <div key={bot} className="mb-1.5 flex items-center gap-2">
                  <span className="w-20 shrink-0 text-[11px] text-zinc-400">{label}</span>
                  <div className="flex-1"><BondBar value={value} color={color} /></div>
                  <span className="w-24 shrink-0 text-right text-[11px] text-zinc-300">{value} · {tier}</span>
                  <button onClick={() => adjustBond(b, bot, -5)} className="rounded border border-zinc-700 px-1.5 text-xs hover:bg-zinc-800" aria-label="Минус 5">−</button>
                  <button onClick={() => adjustBond(b, bot, 5)} className="rounded border border-zinc-700 px-1.5 text-xs hover:bg-zinc-800" aria-label="Плюс 5">+</button>
                </div>
              ))}
              {b.notes?.length > 0 && <p className="mt-1 text-[10px] text-zinc-500">📝 {b.notes.slice(-2).join(' · ')}</p>}
            </div>
          ))}
        </div>
      </div>

      {/* Logs */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Журнал</h3>
          <div className="flex rounded-lg border border-zinc-700 text-xs">
            {BOTS.map(b => (
              <button key={b.id} onClick={() => setLogBot(b.id)} className={`px-3 py-1 ${logBot === b.id ? 'bg-zinc-700 text-white' : 'text-zinc-400'}`}>{b.name}</button>
            ))}
          </div>
        </div>
        <div className="max-h-80 space-y-1 overflow-y-auto font-mono text-[11px]">
          {logs.length === 0 && <p className="text-zinc-500">Пусто.</p>}
          {logs.map(l => (
            <div key={l.id} className={l.type === 'error' ? 'text-red-300' : l.type === 'action' ? 'text-amber-300' : 'text-zinc-400'}>
              <span className="text-zinc-600">{l.time}</span> {l.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default BotControlPanel;
