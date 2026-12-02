/**
 * Pipka in Discord.
 *
 * Connects with the bot token from Render (DISCORD_BOT_TOKEN, also accepts DISCORD_TOKEN /
 * PIPKA_DISCORD_TOKEN). Answers when she is mentioned, called by name, replied to or
 * messaged in DM, using the same AI and character as in Telegram.
 *
 * Push messages (nuke, events/RP announcements) go to channels bound with:
 *   !пипка пуш ядерка   — this channel gets the Ядерка
 *   !пипка пуш ивенты   — this channel gets event/RP announcements
 *   !пипка пуш стоп     — unbind this channel
 *   !пипка пуш          — show what this channel receives
 * Binding needs the "Manage Server" or "Manage Channels" permission.
 *
 * In the Discord Developer Portal the bot needs "MESSAGE CONTENT INTENT" switched on.
 */
import fs from 'fs';
import path from 'path';
import { Client, GatewayIntentBits, Partials, PermissionFlagsBits, Message, ChannelType } from 'discord.js';
import { generateLittlepipText, hasPipMention } from './littlepipAgent';
import { evaluateBondMessage } from './botBond';
import { extractMemeQuery, findLocalMeme } from './memeSearch';
import { serverLog } from './serverLog';

export type PushKind = 'events' | 'nuke';
interface BoundChannel { guildId?: string; name?: string; kinds: PushKind[] }

const CHANNELS_FILE = '.discord_channels.json';
const HISTORY = new Map<string, Array<{ username: string; text: string; isAssistant?: boolean; timestamp: number }>>();
let client: Client | null = null;
let status: { online: boolean; tag?: string; error?: string } = { online: false };

const channelsPath = () => path.join(process.cwd(), CHANNELS_FILE);
function loadChannels(): Record<string, BoundChannel> {
  try { return fs.existsSync(channelsPath()) ? JSON.parse(fs.readFileSync(channelsPath(), 'utf-8')) : {}; } catch { return {}; }
}
function saveChannels(c: Record<string, BoundChannel>): void {
  try { fs.writeFileSync(channelsPath(), JSON.stringify(c, null, 2), 'utf-8'); } catch (_) {}
}

export function getDiscordToken(env: NodeJS.ProcessEnv = process.env): string {
  return (env.DISCORD_BOT_TOKEN || env.DISCORD_TOKEN || env.PIPKA_DISCORD_TOKEN || env.DISCORD_PIPKA_TOKEN || '').trim();
}

export function getDiscordStatus() {
  return { ...status, channels: loadChannels() };
}

/** Parses "!пипка пуш ..." (also "!pip push ..."). Returns null when it is not a push command. */
export function parsePushCommand(text: string): { action: 'bind' | 'unbind' | 'show'; kind?: PushKind } | null {
  const m = text.trim().match(/^[!/](?:пипка|pip|pipka)\s+(?:пуш|push)(?=\s|$)\s*(.*)$/iu);
  if (!m) return null;
  const arg = m[1].trim().toLowerCase();
  if (!arg) return { action: 'show' };
  if (/^(стоп|stop|off|убрать|отвязать)/u.test(arg)) return { action: 'unbind' };
  if (/^(ядерк|nuke)/u.test(arg)) return { action: 'bind', kind: 'nuke' };
  if (/^(ивент|событ|рп|event|анонс)/u.test(arg)) return { action: 'bind', kind: 'events' };
  return { action: 'show' };
}

function remember(key: string, username: string, text: string, isAssistant = false) {
  const list = HISTORY.get(key) || [];
  list.push({ username, text: text.slice(0, 1000), isAssistant, timestamp: Date.now() });
  HISTORY.set(key, list.slice(-10));
}

function chunks(text: string, size = 1900): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out.length ? out : [''];
}

async function handleMessage(msg: Message): Promise<void> {
  if (!client?.user || msg.author.bot) return;
  const text = (msg.content || '').trim();
  const key = msg.channelId;
  const name = msg.member?.displayName || msg.author.globalName || msg.author.username;

  const push = parsePushCommand(text);
  if (push && msg.guild) {
    const allowed = msg.member?.permissions.has(PermissionFlagsBits.ManageGuild) || msg.member?.permissions.has(PermissionFlagsBits.ManageChannels);
    if (!allowed) { await msg.reply('⛔ Привязывать каналы могут только те, у кого есть право «Управлять сервером» или «Управлять каналами».'); return; }
    const channels = loadChannels();
    const cur = channels[key] || { guildId: msg.guildId || undefined, name: (msg.channel as any).name, kinds: [] };
    if (push.action === 'bind' && push.kind) {
      cur.kinds = Array.from(new Set([...cur.kinds, push.kind]));
      channels[key] = cur;
      saveChannels(channels);
      await msg.reply(push.kind === 'nuke' ? '☢️ Теперь сюда будет прилетать Ядерка.' : '📣 Теперь сюда будут приходить анонсы ивентов и РП.');
    } else if (push.action === 'unbind') {
      delete channels[key];
      saveChannels(channels);
      await msg.reply('🔕 Канал отвязан: пуш-сообщения сюда больше не придут.');
    } else {
      await msg.reply(cur.kinds.length
        ? `Этот канал получает: ${cur.kinds.map(k => (k === 'nuke' ? '☢️ Ядерку' : '📣 анонсы')).join(', ')}.\nКоманды: \`!пипка пуш ядерка\`, \`!пипка пуш ивенты\`, \`!пипка пуш стоп\``
        : 'Этот канал пока ничего не получает.\nКоманды: `!пипка пуш ядерка`, `!пипка пуш ивенты`, `!пипка пуш стоп`');
    }
    return;
  }

  if (!text) return;
  const isDM = msg.channel.type === ChannelType.DM;
  const mentioned = msg.mentions.users.has(client.user.id);
  let repliedToMe = false;
  if (msg.reference?.messageId) {
    try {
      const ref = await msg.fetchReference();
      repliedToMe = ref.author.id === client.user.id;
    } catch (_) {}
  }
  const addressed = isDM || mentioned || repliedToMe || hasPipMention(text);
  remember(key, name, text);
  if (!addressed) return;

  const userId = `ds_${msg.author.id}`;
  evaluateBondMessage('pip', userId, name, text, true);
  const clean = text.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '').trim() || 'привет';

  try { await (msg.channel as any).sendTyping?.(); } catch (_) {}
  const history = (HISTORY.get(key) || []).slice(0, -1);
  const reply = await generateLittlepipText(clean, name, 'chat', history as any, [], false, false, [{ id: 'web', fileName: '', filePath: '', fileHash: '', ocrText: '', description: '' }], userId);
  const { cleanText, query } = extractMemeQuery(reply);
  const meme = query ? findLocalMeme(query) : null;

  const parts = chunks(cleanText);
  for (let i = 0; i < parts.length; i++) {
    const withFile = i === parts.length - 1 && meme?.filePath && fs.existsSync(meme.filePath);
    if (i === 0) await msg.reply({ content: parts[i], ...(withFile ? { files: [meme!.filePath!] } : {}), allowedMentions: { repliedUser: false } });
    else await (msg.channel as any).send({ content: parts[i], ...(withFile ? { files: [meme!.filePath!] } : {}) });
  }
  remember(key, 'Литлпип', cleanText, true);
}

export async function startDiscordBot(): Promise<void> {
  const token = getDiscordToken();
  if (!token) {
    console.log('ℹ️ Discord: токен не задан (DISCORD_BOT_TOKEN), Пипка в Discord выключена.');
    return;
  }
  if (client) return;
  client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel]
  });
  client.once('ready', c => {
    status = { online: true, tag: c.user.tag };
    serverLog('Discord', 'info', `✅ Пипка в Discord подключена как ${c.user.tag} (серверов: ${c.guilds.cache.size})`);
  });
  client.on('messageCreate', msg => {
    handleMessage(msg).catch(err => serverLog('Discord', 'error', `Handler failed: ${err?.message || err}`));
  });
  client.on('error', err => serverLog('Discord', 'error', `Client error: ${err?.message || err}`));
  try {
    await client.login(token);
  } catch (err: any) {
    const msg = String(err?.message || err);
    status = { online: false, error: msg };
    client = null;
    const hint = /disallowed intents/i.test(msg)
      ? 'включите «MESSAGE CONTENT INTENT» в Discord Developer Portal → Bot'
      : /invalid token|token/i.test(msg) ? 'неверный токен — проверьте DISCORD_BOT_TOKEN в Render' : 'см. логи';
    serverLog('Discord', 'error', `Не удалось подключиться к Discord: ${msg} (${hint})`);
  }
}

/** Avatar URL of a Discord user found by username on the servers Pipka is in. */
export async function findDiscordAvatar(username: string): Promise<string | null> {
  if (!client?.isReady()) return null;
  const name = username.trim().replace(/^@/, '').toLowerCase();
  for (const guild of client.guilds.cache.values()) {
    try {
      const found = await guild.members.search({ query: name, limit: 5 });
      const member = found.find(m => m.user.username.toLowerCase() === name);
      if (member) return member.user.displayAvatarURL({ extension: 'png', size: 256 });
    } catch (_) {}
  }
  return null;
}

/** Sends a push message to every Discord channel bound to this kind. Returns how many got it. */
export async function sendDiscordPush(kind: PushKind, text: string): Promise<number> {
  if (!client?.isReady()) return 0;
  let sent = 0;
  for (const [channelId, info] of Object.entries(loadChannels())) {
    if (!info.kinds.includes(kind)) continue;
    try {
      const channel: any = await client.channels.fetch(channelId);
      if (channel?.isTextBased?.()) {
        for (const part of chunks(text)) await channel.send({ content: part });
        sent++;
      }
    } catch (err: any) {
      serverLog('Discord', 'warn', `Push to channel ${channelId} failed: ${err?.message || err}`);
    }
  }
  return sent;
}
