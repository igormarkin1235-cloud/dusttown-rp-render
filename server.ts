import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  handleLittlepipUpdate,
  getLittlepipStats,
  generateLittlepipText,
  hasPipMention,
  rememberPeerBotMessage,
  setLittlepipAppContextProvider,
  LITTLEPIP_GEMINI_MODEL,
  ChatAdminInfo,
  resetRecentLittlepipMessages
} from './src/services/littlepipAgent';
import { LittlepipMeme } from './src/services/littlepipMemes';
import { CloudChatState, FirebaseCloudStore } from './src/services/firebaseCloud';
import { AppStateData } from './src/types';
import { deduplicateProfiles } from './src/services/storage';
import { extractSongSearchQuery, searchYouTubeTrack } from './src/services/youtubeSearch';
import { generateLittlepipVoice } from './src/services/littlepipVoice';
import {
  getLittlepipSettings,
  checkTopicPermissions,
  setTopicAnnounce,
  updateLittlepipSettings,
  setTopicConfig,
  removeTopicConfig,
  registerDiscoveredTopic
} from './src/services/littlepipConfig';
import {
  getAllReputations,
  adjustPlayerReputation,
  forgivePlayerGrudge
} from './src/services/littlepipReputation';
import {
  getLittlepipMemory,
  resetLittlepipMemory,
  deleteSingleMemoryItem,
  updateSingleMemoryItem,
  updateLittlepipDialogue,
  rememberLearnedKnowledge
} from './src/services/littlepipMemory';
import {
  handleBlackjackMessage,
  hasBlackjackMention,
  isModerationCommand,
  parseModerationIntent,
  summonBlackjackForViolation
} from './src/services/blackjackAgent';
import { cacheTelegramUser } from './src/services/blackjackTelegram';
import {
  loadModerationState,
  issueMute,
  revokeMute,
  issueBan,
  revokeBan,
  blockBotActivity,
  unblockBotActivity,
  generateBlacklistReport,
  getPlayerRestrictions
} from './src/services/blackjackModeration';
import {
  loadBlackjackConfig,
  saveBlackjackConfig,
  checkBlackjackTopicPermission,
  isAuthorizedBlackjackAdmin,
  setBlackjackTopic,
  removeBlackjackTopic
} from './src/services/blackjackConfig';
import {
  getBlackjackBotStatus,
  startBlackjackPolling,
  stopBlackjackPolling,
  testBlackjackTelegramConnection
} from './src/services/blackjackTelegram';
import {
  getBlackjackMemory,
  resetBlackjackMemory
} from './src/services/blackjackMemory';
import {
  loadBlackjackReputations,
  adjustBlackjackReputation
} from './src/services/blackjackReputation';
import {
  fetchBlackjackWikiDossier
} from './src/services/projectHorizonsWiki';
import { verifyTelegramWebAppInitData } from './src/services/telegramWebAppAuth';
import { serverLog, describeTelegramUpdate, logEnvironmentSummary } from './src/services/serverLog';
import { startBotWithRetry } from './src/services/botBoot';
import { BotStateSync } from './src/services/botStateSync';
import { COSMETIC_TABS, RARITY_INFO, cosmeticById, isCosmeticOwned } from './src/services/cosmetics';
import { findDiscordAvatar, getDiscordStatus, sendDiscordPush, startDiscordBot } from './src/services/discordBot';
import { checkOrClaim, createSession, findProfileForLogin, hasPassword, isValidPassword, isValidUsername, normalizeUsername, reloadWebAuth, resetProfilePassword, resolveSession, revokeSession } from './src/services/webAuth';
import { allowBotToBotReply, isBot, mentionsBot, setBotIdentity } from './src/services/botRegistry';
import { seedDefaultCases } from './src/services/defaultCases';
import { spinWheel, nextSpinAt as wheelNextSpinAt } from './src/services/dailyWheel';
import { startTopicArchiveSync, flushTopicArchive, archiveTopicMessage } from './src/services/topicArchive';
import { grantActivityBond, getAllBonds, adjustBond, reloadBotBond, bondTier } from './src/services/botBond';
import { classifyLoggedError, rememberOwner, reportIncident, setAlertSender } from './src/services/ownerAlerts';
import { setErrorHook } from './src/services/serverLog';
import { rememberPipGroup, getPipGroups, planNukeTargets, NukeTarget } from './src/services/pipGroups';
import { formatEventAnnouncement, formatNukeAnnouncement, moscowTime } from './src/services/announceFormat';
import { getGeminiApiKeys } from './src/services/geminiClient';
import { getConfiguredProviders } from './src/services/aiProviders';
import { reloadLittlepipSettings } from './src/services/littlepipConfig';
import { reloadLittlepipState } from './src/services/littlepipAgent';
import { reloadLittlepipMemory } from './src/services/littlepipMemory';
import { reloadLittlepipReputation } from './src/services/littlepipReputation';
import { reloadBlackjackMemory } from './src/services/blackjackMemory';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || Number(process.env.DEV_PORT) || 3000;
function getTelegramBotToken(): string {
  return process.env.TELEGRAM_BOT_TOKEN || '';
}
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

function requireTelegramAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const authorization = req.header('Authorization') || '';
  // Website login: "Session <token>" → profile; owner and in-app admins may use the panel.
  if (authorization.startsWith('Session ')) {
    const profileId = resolveSession(authorization.slice(8).trim());
    const data = profileId ? getOrInitData() : null;
    const profile = data?.profiles?.find((p: any) => p?.id === profileId);
    const uname = String(profile?.username || '').toLowerCase();
    const isAppAdmin = uname === '@mrwhitepio' || (data?.admins || []).some((a: any) => String(a?.username || '').toLowerCase() === uname) || isAuthorizedBlackjackAdmin(uname);
    if (!profile) return res.status(401).json({ error: 'Сессия истекла — войдите заново' });
    if (!isAppAdmin) return res.status(403).json({ error: 'Недостаточно прав для управления ботами' });
    return next();
  }
  const initData = authorization.startsWith('tma ') ? authorization.slice(4) : '';
  const user = verifyTelegramWebAppInitData(initData, TELEGRAM_BOT_TOKEN || '');
  if (!user) {
    return res.status(401).json({ error: 'Требуется действующая авторизация Telegram Mini App' });
  }

  const configuredIds = (process.env.BOT_CONTROL_ADMIN_IDS || '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);
  // The project owner always has access (initData is signed by Telegram, so the username is trustworthy).
  const isOwner = (user.username || '').toLowerCase() === 'mrwhitepio';
  const isAllowedById = isOwner || configuredIds.includes(String(user.id));
  const isAllowedByUsername = isAuthorizedBlackjackAdmin(user.username || user.id);
  if (!isAllowedById && !isAllowedByUsername) {
    return res.status(403).json({ error: 'Недостаточно прав для управления ботами' });
  }
  next();
}

app.use('/api/littlepip', requireTelegramAdmin);
app.use('/api/blackjack', requireTelegramAdmin);
app.use('/api/bot', requireTelegramAdmin);

function withoutTelegramBotToken<T extends { telegramBotToken?: unknown }>(config: T): Omit<T, 'telegramBotToken'> {
  const safeConfig = { ...config };
  delete safeConfig.telegramBotToken;
  return safeConfig;
}

// Persistent state cache file path
const DATA_FILE = path.join(__dirname, '.dusttown_data.json');
const BACKUP_FILE = path.join(__dirname, 'backup_seed_data.json');
const firebaseCloudStore = new FirebaseCloudStore();
let botStateSync: BotStateSync | null = null;

// Render sends SIGTERM before stopping/redeploying the container: save the last
// changes to Firebase so nothing typed in the final seconds is lost.
process.on('unhandledRejection', (reason: any) => {
  console.error('[Process] Unhandled promise rejection:', reason?.stack || reason);
  reportIncident('Littlepip', 'на сервере необработанная ошибка', String(reason?.message || reason));
});

// Live facts about the Mini App for Pipka (only added to the prompt for app questions).
setLittlepipAppContextProvider((userId, username) => {
  const data = getOrInitData();
  const link = process.env.MINI_APP_URL || process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '';
  const now = Date.now();
  const events = (data.events || [])
    .filter((e: any) => e && !e.completedAt)
    .sort((a: any, b: any) => Date.parse(a.startTime) - Date.parse(b.startTime))
    .slice(0, 6)
    .map((e: any) => {
      const kind = e.type === 'planned_rp' ? 'РП' : e.type === 'collab' ? 'коллаб' : 'ивент';
      const when = Date.parse(e.startTime) > now ? `старт ${moscowTime(e.startTime)}` : 'идёт сейчас';
      return `• ${kind} «${e.title}» — ${when}, награда ${e.rewardEquivaxes || 0} ℰQ, участников ${(e.participants || []).length}${e.isPaused ? ', на паузе' : ''}`;
    });
  const cases = (data.cases || []).slice(0, 8).map((c: any) => `«${c.name}» ${c.price} ℰQ`);
  const profile = (data.profiles || []).find((p: any) => p && (String(p.telegramId) === String(userId) || p.id === `tg_user_${userId}` || (p.username || '').toLowerCase() === String(username).toLowerCase()));
  const bond = getAllBonds().find(b => String(b.userId) === String(userId));
  const wheelReady = profile ? (Date.parse(profile.lastWheelSpinAt || '') || 0) + 24 * 3600 * 1000 : 0;
  return [
    link ? `Ссылка на приложение: ${link} (или кнопка меню в чате с Пипкой).` : 'Приложение открывается кнопкой меню в чате с Пипкой.',
    'Разделы: Ивенты, РП-сессии, Пред-релиз (VIP за 500 ℰQ или бесплатно с РЕЛИКТА на барабане), Фракции, Магазин, Анкеты, Арт-лента, Чат/ЛС (Ядерка — 100 ℰQ, сообщение всем с сиреной), Кейсы, Журнал, Профиль (цвет ника, фон, рамки, темы). 🎡 Барабан удачи в шапке — 1 бесплатное вращение в сутки.',
    events.length ? `Ближайшие ивенты/РП:\n${events.join('\n')}` : 'Сейчас нет запланированных ивентов и РП.',
    cases.length ? `Кейсы: ${cases.join(', ')}.` : '',
    profile ? `У ${username}: баланс ${profile.isInfiniteEquivaxes ? '∞' : profile.equivaxes ?? 0} ℰQ, VIP/Пред-релиз: ${profile.hasVip ? 'есть' : 'нет'}, барабан: ${wheelReady <= now ? 'можно крутить' : `через ${Math.ceil((wheelReady - now) / 3600000)} ч`}.` : '',
    bond ? `Отношение ботов к ${username}: Пипка ${Math.round(bond.pip)}/100 (${bondTier(bond.pip).title}), Блэкджек ${Math.round(bond.bj)}/100 (${bondTier(bond.bj).title}). Активность в приложении поднимает до 50, дальше — общением.` : ''
  ].filter(Boolean).join('\n');
});

// Pipka and Blackjack DM the owner when something breaks (what, when, why).
setAlertSender(async (bot, chatId, text) => {
  const token = bot === 'Blackjack' ? process.env.BLACKJACK_TELEGRAM_BOT_TOKEN : process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000)
    });
    const data: any = await res.json().catch(() => ({}));
    return Boolean(data?.ok);
  } catch {
    return false;
  }
});
setErrorHook((source, text) => {
  const incident = classifyLoggedError(source, text);
  if (incident) reportIncident(incident.bot, incident.what, text);
});
process.on('exit', code => {
  console.log(`[Process] exiting with code ${code}`);
});

let shuttingDown = false;
process.on('SIGTERM', () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[Shutdown] SIGTERM received, flushing state to Firebase…');
  const flushes = [botStateSync?.flush(), flushTopicArchive(), cloudSaveQueue].filter(Boolean) as Promise<unknown>[];
  Promise.race([
    Promise.allSettled(flushes),
    new Promise(resolve => setTimeout(resolve, 20000))
  ]).finally(() => process.exit(0));
});
const firebaseConfigured = Boolean(
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
  process.env.FIREBASE_SERVICE_ACCOUNT ||
  process.env.FIREBASE_CREDENTIALS ||
  process.env.GOOGLE_APPLICATION_CREDENTIALS ||
  fs.existsSync(path.join(process.cwd(), 'serviceAccountKey.json')) ||
  fs.existsSync(path.join(process.cwd(), 'firebase-service-account.json')) ||
  fs.existsSync(path.join(__dirname, 'firebase-service-account.json')) ||
  fs.existsSync(path.join(process.cwd(), 'firebase-key.json'))
);
let firebaseConnected = false;
let firebaseHealthy = false;
let firebaseLastError: string | null = null;
let firebaseLastSyncedAt: string | null = null;
let cloudSaveQueue: Promise<void> = Promise.resolve();

function getDefaultData() {
  return {
    profiles: [
      {
        id: 'owner_mrwhitepio',
        username: '@MrWhitePio',
        displayName: 'MrWhitePio [Создатель]',
        avatarUrl: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=300&q=80',
        bio: 'Главный Архитектор и Создатель DustTown RP. Магитех-инженер довоенных времен.',
        equivaxes: 9999999,
        isInfiniteEquivaxes: true,
        joinedAt: '2026-01-01T00:00:00Z',
        eventsAttended: 12,
        plannedRpsAttended: 8,
        activeThemeId: 'black_tree',
        activeAvatarFrame: 'frame_rad_pulse',
        inventory: []
      }
    ],
    admins: [
      {
        username: '@MrWhitePio',
        tags: ['Главный Создатель', 'Архитектор DustTown', 'Supreme GM'],
        addedAt: '2026-01-01T00:00:00Z',
        isMainCreator: true
      }
    ],
    characters: [],
    events: [],
    awards: [],
    cases: [],
    caseItems: [],
    weeklyShopItems: [
      {
        id: 'weekly_item_rad_core',
        name: 'Анимированная Тема: Реактор Радиации ☢️',
        description: 'Эпический довоенный экран с пульсирующей радиацией и частицами.',
        photoUrl: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=400&q=80',
        bgStyle: 'from-emerald-950 via-zinc-950 to-green-950 border-emerald-500/70',
        textStyle: 'text-emerald-400 font-bold drop-shadow-[0_0_8px_#34d399]',
        rarity: 'legendary',
        type: 'profile_theme',
        appliedValue: 'rad_core',
        price: 320,
        oldPrice: 450,
        badge: 'ХИТ НЕДЕЛИ 🔥',
        stock: 5,
        addedBy: '@MrWhitePio',
        addedAt: '2026-01-01T00:00:00Z'
      },
      {
        id: 'weekly_item_frame_gold',
        name: '3D Рамка: Золото Рейнджера 🏆',
        description: 'Массивная золотая 3D-окантовка с гравировкой орла НКР Эквестрии.',
        photoUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=400&q=80',
        bgStyle: 'from-amber-950 via-zinc-950 to-yellow-950 border-amber-500',
        textStyle: 'text-amber-300 font-bold',
        rarity: 'epic',
        type: 'avatar_frame',
        appliedValue: 'frame_gold_3d',
        price: 190,
        oldPrice: 250,
        badge: 'СКИДКА -24%',
        addedBy: '@MrWhitePio',
        addedAt: '2026-01-01T00:00:00Z'
      }
    ],
    auctionListings: [],
    factions: [],
    artworks: [],
    activityLogs: [
      {
        id: 'act_init_1',
        timestamp: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
        username: '@MrWhitePio',
        displayName: 'MrWhitePio (Основатель)',
        userAvatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
        category: 'event_create',
        title: 'Создан новый ивент Пустоши',
        description: 'Основатель запустил регистрацию на рейд «Битва за Чистую Воду» (+150 ℰQ)',
        details: { amount: 150, targetName: 'Битва за Чистую Воду' },
        serverVerified: true,
        handshakeId: 'hs_init_8f921a'
      },
      {
        id: 'act_init_2',
        timestamp: new Date(Date.now() - 1000 * 60 * 25).toISOString(),
        username: '@starlight_art',
        displayName: 'Starlight Glimmer',
        userAvatarUrl: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=200&q=80',
        category: 'art_publish',
        title: 'Опубликован авторский арт',
        description: 'Художник опубликовал работу «Огни Нового Эппллузы» в Арт-Галерее',
        details: { targetName: 'Огни Нового Эппллузы' },
        serverVerified: true,
        handshakeId: 'hs_init_7c413b'
      },
      {
        id: 'act_init_3',
        timestamp: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
        username: '@MrWhitePio',
        displayName: 'MrWhitePio (Основатель)',
        userAvatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
        category: 'shop_purchase',
        title: 'Покупка в Торговом Посту',
        description: 'Приобретена 3D-рамка «Золотой Ореол Пустоши 3D» (-190 ℰQ)',
        details: { amount: -190, targetName: 'Золотой Ореол Пустоши 3D', txType: 'expense_market' },
        serverVerified: true,
        handshakeId: 'hs_init_3a290d'
      },
      {
        id: 'act_init_4',
        timestamp: new Date(Date.now() - 1000 * 60 * 90).toISOString(),
        username: '@SteelPaladin',
        displayName: 'Паладин Братства',
        userAvatarUrl: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=200&q=80',
        category: 'event_join',
        title: 'Запись на РП-сессию',
        description: 'Сталкер подтвердил участие в экспедиции «Заброшенный Бункер СРЭ» (+80 ℰQ)',
        details: { amount: 80, targetName: 'Заброшенный Бункер СРЭ' },
        serverVerified: true,
        handshakeId: 'hs_init_19e48f'
      }
    ],
    chatMessages: [
      {
        id: 'msg_init_welcome',
        senderId: 'user_pio',
        senderUsername: '@MrWhitePio',
        senderDisplayName: 'MrWhitePio (Основатель)',
        senderAvatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
        senderFrameId: 'frame_gold_halo',
        senderRole: 'Основатель',
        content: 'Радиостанция Даст Таун в эфире! Пишите в общий чат, переходите в ЛС с игроками или запустите Ядерку ☢️ за 100 ℰQ!',
        timestamp: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
        type: 'text',
        style: {
          customBgEffect: 'radiation',
          bubbleBorderTheme: 'border-amber-500/50',
          textColorClass: 'text-amber-200'
        }
      },
      {
        id: 'msg_init_system',
        senderId: 'user_bot',
        senderUsername: '@DustTownBot',
        senderDisplayName: 'Штабной Терминал Даст Таун',
        senderAvatarUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=200&q=80',
        senderRole: 'Система',
        content: 'Все протоколы связи активированы. Ваши сообщения оформляются в стиле вашего профиля!',
        timestamp: new Date(Date.now() - 1000 * 60 * 10).toISOString(),
        type: 'text',
        style: {
          customBgEffect: 'cyber',
          bubbleBorderTheme: 'border-emerald-500/50',
          textColorClass: 'text-emerald-300'
        }
      }
    ],
    nukeAlert: null
  };
}

function appendActivityLog(data: any, log: {
  userId?: string;
  username: string;
  displayName?: string;
  userAvatarUrl?: string;
  category: string;
  title: string;
  description: string;
  details?: any;
}) {
  data.activityLogs = Array.isArray(data.activityLogs) ? data.activityLogs : [];
  const handshakeId = 'hs_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  const entry = {
    id: 'act_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    timestamp: new Date().toISOString(),
    userId: log.userId,
    username: log.username.startsWith('@') ? log.username : `@${log.username}`,
    displayName: log.displayName || log.username,
    userAvatarUrl: log.userAvatarUrl || '',
    category: log.category,
    title: log.title,
    description: log.description,
    details: log.details || {},
    serverVerified: true,
    handshakeId
  };
  data.activityLogs.unshift(entry);
  if (data.activityLogs.length > 250) {
    data.activityLogs = data.activityLogs.slice(0, 250);
  }
  return entry;
}

function appendPipAnnouncement(data: any, announcement: {
  id: string;
  type: string;
  title: string;
  message: string;
  targetTab: string;
  targetId?: string;
  iconEmoji?: string;
}) {
  data.notifications = Array.isArray(data.notifications) ? data.notifications : [];
  if (data.notifications.some((notification: any) => notification.id === announcement.id)) return false;

  const timestamp = new Date().toISOString();
  data.notifications.unshift({
    id: announcement.id,
    type: announcement.type,
    title: announcement.title,
    message: announcement.message,
    timestamp,
    isRead: false,
    targetTab: announcement.targetTab,
    targetId: announcement.targetId,
    iconEmoji: announcement.iconEmoji || '📡'
  });
  data.notifications = data.notifications.slice(0, 150);

  data.chatMessages = Array.isArray(data.chatMessages) ? data.chatMessages : [];
  data.chatMessages.push({
    id: `msg_pip_${announcement.id}`,
    senderId: 'littlepip',
    senderUsername: '@Pip',
    senderDisplayName: 'Пипка · Радио Даст Таун',
    senderAvatarUrl: 'https://images.unsplash.com/photo-1535268647677-300dbf3d78d1?auto=format&fit=crop&w=160&q=80',
    senderRole: 'Радио Даст Таун',
    content: `${announcement.title}\n${announcement.message}`,
    timestamp,
    type: 'system',
    style: {
      customBgEffect: 'radiation',
      bubbleBorderTheme: 'border-emerald-400/60 shadow-[0_0_18px_rgba(52,211,153,0.18)]',
      textColorClass: 'text-emerald-100'
    }
  });
  if (data.chatMessages.length > 250) data.chatMessages = data.chatMessages.slice(-250);
  return true;
}

function announceNewStateRecords(previous: any, next: any) {
  const announceAdded = (key: string, create: (item: any) => Parameters<typeof appendPipAnnouncement>[1] | null) => {
    const knownIds = new Set((previous[key] || []).map((item: any) => item.id));
    for (const item of next[key] || []) {
      if (item.id && !knownIds.has(item.id)) {
        const announcement = create(item);
        if (announcement) appendPipAnnouncement(next, announcement);
      }
    }
  };

  announceAdded('events', event => ({
    id: `notif_event_${event.id}`,
    type: 'event',
    title: event.type === 'planned_rp' ? 'Опубликовано новое РП' : 'Опубликовано новое событие',
    message: `Пипка передаёт: «${event.title}»${event.startTime ? ` · начало ${new Date(event.startTime).toLocaleString('ru-RU')}` : ''}. Подробности уже в списке событий.`,
    targetTab: event.type === 'planned_rp' ? 'planned_rp' : 'events',
    targetId: event.id,
    iconEmoji: '☢️'
  }));
  announceAdded('auctionListings', listing => ({
    id: `notif_auction_${listing.id}`,
    type: 'auction',
    title: 'Новый лот на аукционе',
    message: `На торги выставлено «${listing.item?.name || 'новый товар'}» за ${listing.price} ℰQ.`,
    targetTab: 'market',
    targetId: listing.id,
    iconEmoji: '🔨'
  }));
  announceAdded('weeklyShopItems', item => ({
    id: `notif_shop_${item.id}`,
    type: 'auction',
    title: 'Новинка в магазине',
    message: `Пипка заметила новый товар: «${item.name}»${typeof item.price === 'number' ? ` · ${item.price} ℰQ` : ''}.`,
    targetTab: 'market',
    targetId: item.id,
    iconEmoji: '🛒'
  }));
  announceAdded('caseItems', item => ({
    id: `notif_case_item_${item.id}`,
    type: 'case',
    title: 'Новый предмет в запасах кейсов',
    message: `В кейсы добавлен предмет «${item.name}».`,
    targetTab: 'cases',
    targetId: item.id,
    iconEmoji: '📦'
  }));
  announceAdded('cases', item => ({
    id: `notif_case_${item.id}`,
    type: 'case',
    title: 'Поступил новый кейс',
    message: `Доступен кейс «${item.name}» за ${item.price} ℰQ.`,
    targetTab: 'cases',
    targetId: item.id,
    iconEmoji: '📦'
  }));
  announceAdded('awards', award => ({
    id: `notif_award_${award.id}`,
    type: 'achievement',
    title: `${award.icon || '🏅'} Новая заслуга`,
    message: `Игроку ${award.recipientUsername} вручена заслуга «${award.title}».`,
    targetTab: 'profile',
    targetId: award.recipientUsername,
    iconEmoji: award.icon || '🏅'
  }));
  announceAdded('achievements', achievement => ({
    id: `notif_achievement_${achievement.id}`,
    type: 'achievement',
    title: 'Новая цель для сталкеров',
    message: `Добавлено достижение «${achievement.title}».`,
    targetTab: 'profile',
    iconEmoji: '🏆'
  }));
}

function announceEventsStartingSoon(data: any) {
  const now = Date.now();
  let changed = false;
  for (const event of data.events || []) {
    const start = new Date(event.startTime).getTime();
    if (event.isCompleted || event.isPaused || !Number.isFinite(start) || start < now || start > now + 15 * 60_000) continue;
    changed = appendPipAnnouncement(data, {
      id: `notif_starting_${event.id}`,
      type: 'event',
      title: 'Скоро начало!',
      message: `Через несколько минут начинается «${event.title}». Пипка уже передала координаты в чат.`,
      targetTab: event.type === 'planned_rp' ? 'planned_rp' : 'events',
      targetId: event.id,
      iconEmoji: '⏳'
    }) || changed;
  }
  return changed;
}

function getOrInitData() {
  const tryFile = (filePath: string) => {
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
          // Ensure owner exists
          if (!parsed.profiles.some((p: any) => p.username?.toLowerCase() === '@mrwhitepio')) {
            parsed.profiles.unshift(getDefaultData().profiles[0]);
          }
          if (!parsed.admins?.some((a: any) => a.username?.toLowerCase() === '@mrwhitepio')) {
            parsed.admins = parsed.admins || [];
            parsed.admins.unshift(getDefaultData().admins[0]);
          }
          if (!Array.isArray(parsed.weeklyShopItems)) {
            parsed.weeklyShopItems = getDefaultData().weeklyShopItems;
          }
          if (!Array.isArray(parsed.auctionListings)) {
            parsed.auctionListings = [];
          }
          if (!Array.isArray(parsed.artworks)) {
            parsed.artworks = [];
          }
          if (!Array.isArray(parsed.activityLogs) || parsed.activityLogs.length === 0) {
            parsed.activityLogs = getDefaultData().activityLogs;
          }
          if (Array.isArray(parsed.factions)) {
            parsed.factions = parsed.factions.filter((f: any) => f && f.id !== 'faction_guardians' && f.id !== 'faction_caravan');
          } else {
            parsed.factions = [];
          }
          return parsed;
        }
      } catch (e) {
        console.error(`Error reading ${filePath}:`, e);
      }
    }
    return null;
  };

  const fromData = tryFile(DATA_FILE);
  if (fromData) return fromData;

  const fromBackup = tryFile(BACKUP_FILE);
  if (fromBackup) {
    saveData(fromBackup);
    return fromBackup;
  }

  const initial = getDefaultData();
  saveData(initial);
  return initial;
}

function saveData(data: any): Promise<void> {
  try {
    data.lastUpdated = new Date().toISOString();
    data.syncVersion = (data.syncVersion || 0) + 1;
    const str = JSON.stringify(data, null, 2);
    fs.writeFileSync(DATA_FILE, str, 'utf-8');
    try {
      fs.writeFileSync(BACKUP_FILE, str, 'utf-8');
    } catch (bErr) {
      // backup best-effort
    }

    if (firebaseConnected) {
      const snapshot = JSON.parse(str);
      cloudSaveQueue = cloudSaveQueue.then(async () => {
        await firebaseCloudStore.saveAppState(snapshot as AppStateData);
        const chatState: CloudChatState = {
          messages: snapshot.chatMessages || [],
          nukeAlerts: snapshot.nukeAlert ? [snapshot.nukeAlert] : []
        };
        await firebaseCloudStore.saveChatState(chatState);
        firebaseHealthy = true;
        firebaseLastError = null;
        firebaseLastSyncedAt = new Date().toISOString();
      }).catch((error: any) => {
        firebaseHealthy = false;
        firebaseLastError = error?.message || 'Firebase write failed';
        console.error('[Firebase persistence] Save failed; local JSON remains available:', firebaseLastError);
        reportIncident('Littlepip', 'не сохраняются данные в Firebase', String(firebaseLastError));
      });
    }
    return firebaseConnected ? cloudSaveQueue : Promise.resolve();
  } catch (e) {
    console.error('Failed to write DATA_FILE:', e);
    return Promise.resolve();
  }
}

function mergeRestoredProfiles(cloud: any[], local: any[]): any[] {
  const fromCloud = deduplicateProfiles(cloud);
  const known = new Set(fromCloud.flatMap((p: any) => [p?.id, String(p?.username || '').toLowerCase()].filter(Boolean)));
  const extra = local.filter((p: any) => p && !known.has(p.id) && !known.has(String(p.username || '').toLowerCase()));
  return [...fromCloud, ...extra];
}

async function initializeFirebasePersistence() {
  if (!firebaseConfigured) {
    console.info('[Persistence] Firebase credentials not configured; using local JSON storage');
    return;
  }

  try {
    firebaseConnected = await firebaseCloudStore.connect();
    if (!firebaseConnected) return;

    const botFiles = firebaseCloudStore.botFilesCollection();
    if (botFiles) {
      botStateSync = new BotStateSync(botFiles as any);
      if (await botStateSync.restore()) {
        // These modules cached their files at import time; re-read the restored versions.
        reloadLittlepipSettings();
        reloadLittlepipState();
        reloadLittlepipMemory();
        reloadLittlepipReputation();
        reloadBlackjackMemory();
        reloadBotBond();
        reloadWebAuth();
      }
      botStateSync.start();
      startTopicArchiveSync((docId, meta, items) => firebaseCloudStore.appendTopicArchive(docId, meta, items));
    }

    const localState = getOrInitData();
    const [cloudState, cloudChat] = await Promise.all([
      firebaseCloudStore.loadAppState(),
      firebaseCloudStore.loadChatState()
    ]);

    if (cloudState) {
      const restored = {
        ...localState,
        ...cloudState,
        // Cloud is the source of truth after a restart. Merging it with the fresh local seed
        // used to overwrite saved nicknames, avatars and customization on every deploy, so the
        // seed only adds profiles the cloud does not have.
        profiles: mergeRestoredProfiles(
          Array.isArray(cloudState.profiles) ? cloudState.profiles : [],
          Array.isArray(localState.profiles) ? localState.profiles : []
        ),
        characters: (Array.isArray(cloudState.characters) && cloudState.characters.length > 0)
          ? cloudState.characters
          : (localState.characters || []),
        events: (Array.isArray(cloudState.events) && cloudState.events.length > 0)
          ? cloudState.events
          : (localState.events || []),
        cases: (Array.isArray(cloudState.cases) && cloudState.cases.length > 0)
          ? cloudState.cases
          : (localState.cases || []),
        weeklyShopItems: (Array.isArray(cloudState.weeklyShopItems) && cloudState.weeklyShopItems.length > 0)
          ? cloudState.weeklyShopItems
          : (localState.weeklyShopItems || []),
        auctionListings: (Array.isArray(cloudState.auctionListings) && cloudState.auctionListings.length > 0)
          ? cloudState.auctionListings
          : (localState.auctionListings || []),
        preReleasePosts: (Array.isArray(cloudState.preReleasePosts) && cloudState.preReleasePosts.length > 0)
          ? cloudState.preReleasePosts
          : (localState.preReleasePosts || []),
        achievements: (Array.isArray(cloudState.achievements) && cloudState.achievements.length > 0)
          ? cloudState.achievements
          : (localState.achievements || []),
        factions: (Array.isArray(cloudState.factions) && cloudState.factions.length > 0)
          ? cloudState.factions
          : (localState.factions || []),
        artworks: (Array.isArray(cloudState.artworks) && cloudState.artworks.length > 0)
          ? cloudState.artworks
          : (localState.artworks || []),
        chatMessages: cloudChat?.messages ?? localState.chatMessages ?? [],
        nukeAlert: cloudChat?.nukeAlerts?.[0] ?? null
      };
      fs.writeFileSync(DATA_FILE, JSON.stringify(restored, null, 2), 'utf-8');
      firebaseHealthy = true;
      firebaseLastSyncedAt = new Date().toISOString();
      console.info(`[Persistence] Restored application state from Firebase: ${restored.profiles.length} profiles, ${(restored.events || []).length} events`);
      return;
    }

    console.info('[Persistence] Firebase is empty; seeding it from the local data snapshot (in the background)');
    saveData(localState);
    cloudSaveQueue.then(() => {
      console.info(firebaseHealthy
        ? '[Persistence] Initial Firebase seed finished'
        : `[Persistence] Initial Firebase seed failed: ${firebaseLastError || 'unknown error'}`);
    });
  } catch (error: any) {
    firebaseConnected = false;
    firebaseHealthy = false;
    firebaseLastError = error?.message || 'Firebase initialization failed';
    console.error('[Persistence] Firebase unavailable; continuing with local JSON storage:', firebaseLastError);
  }
}

function registerOrUpdateUser(user: { id: number | string; first_name?: string; last_name?: string; username?: string; photo_url?: string }) {
  if (!user || !user.id) return null;
  const data = getOrInitData();
  const userIdStr = String(user.id);
  const formattedUsername = user.username ? `@${user.username}` : `@id${userIdStr}`;
  const isOwner = formattedUsername.toLowerCase() === '@mrwhitepio';
  const displayName = [user.first_name, user.last_name].filter(Boolean).join(' ') || (user.username ? `@${user.username}` : `Сталкер #${userIdStr.slice(-4)}`);

  let profile = data.profiles.find((p: any) =>
    p.id === 'tg_user_' + userIdStr ||
    p.telegramId === userIdStr ||
    (p.username && p.username.toLowerCase() === formattedUsername.toLowerCase())
  );

  if (profile) {
    if (displayName && (!profile.displayName || profile.displayName.startsWith('Сталкер #'))) {
      profile.displayName = displayName;
    }
    if (user.photo_url) profile.avatarUrl = user.photo_url;
    if (user.username) profile.username = `@${user.username}`;
    profile.telegramId = userIdStr;
    if (isOwner) {
      profile.isInfiniteEquivaxes = true;
    }
  } else {
    profile = {
      id: 'tg_user_' + userIdStr,
      telegramId: userIdStr,
      username: formattedUsername,
      displayName,
      avatarUrl: user.photo_url || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=200&q=80',
      bio: isOwner ? 'Главный Архитектор и Создатель DustTown RP.' : 'Выживший в Пустоши DustTown.',
      equivaxes: isOwner ? 9999999 : 150,
      isInfiniteEquivaxes: isOwner,
      joinedAt: new Date().toISOString(),
      eventsAttended: 0,
      plannedRpsAttended: 0,
      inventory: []
    };
    data.profiles.push(profile);
  }

  if (!data.notifications?.some((notification: any) => notification.id === `notif_user_${profile.id}`)) {
    appendPipAnnouncement(data, {
      id: `notif_user_${profile.id}`,
      type: 'new_user',
      title: 'Новый сталкер в Даст Таун',
      message: `Пипка приветствует ${profile.displayName}, нового жителя Пустоши.`,
      targetTab: 'profile',
      targetId: profile.id,
      iconEmoji: '👋'
    });
  }

  saveData(data);
  if (firebaseConnected) {
    firebaseCloudStore.saveSingleProfile(profile).catch(() => {});
  }
  if (isDefaultAvatar(profile.avatarUrl)) void assignPlatformAvatar(profile.id);
  return { profile, data };
}

// Bot state - disabled locally, hosted on Render to prevent 409 conflict
let isBotPolling = false;
let pollingAbortController: AbortController | null = null;
let lastBotError: string | null = null;
let botInfo: any = { username: 'DustTown_RP_bot', first_name: 'Dust Town RP [Render Worker]' };
let botLogs: Array<{ id: string; time: string; type: 'info' | 'message' | 'error'; text: string }> = [
  { id: '1', time: new Date().toLocaleTimeString(), type: 'info', text: 'Сервер DustTown RP запущен' },
  { id: '2', time: new Date().toLocaleTimeString(), type: 'info', text: 'Бот отключен на локальном инстансе (хостинг вынесен на Render 🚀)' }
];

function addBotLog(type: 'info' | 'message' | 'error', text: string) {
  serverLog('Littlepip', type, text);
  botLogs.unshift({
    id: Math.random().toString(36).substring(7),
    time: new Date().toLocaleTimeString(),
    type,
    text
  });
  if (botLogs.length > 50) botLogs.pop();
}

// Telegram API Helper
async function tgApi(method: string, body?: any) {
  try {
    const token = getTelegramBotToken();
    if (!token) {
      throw new Error('TELEGRAM_BOT_TOKEN is not configured');
    }
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    if (!data?.ok) {
      serverLog('Littlepip', 'error', `Telegram API ${method} failed: ${data?.error_code || res.status} ${data?.description || ''} chat=${body?.chat_id ?? '-'}`);
    }
    return data;
  } catch (err: any) {
    serverLog('Littlepip', 'error', `Telegram API ${method} request error: ${err.message}`);
    lastBotError = err.message;
    throw err;
  }
}

const chatAdminsCache = new Map<string, { admins: ChatAdminInfo[]; cachedAt: number }>();

async function getTelegramChatAdmins(chatId: number | string): Promise<ChatAdminInfo[]> {
  if (typeof chatId === 'number' && chatId > 0) return [];

  const key = String(chatId);
  const cached = chatAdminsCache.get(key);
  if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) return cached.admins;

  try {
    const response = await tgApi('getChatAdministrators', { chat_id: chatId });
    if (!response.ok || !Array.isArray(response.result)) {
      console.warn(`[Telegram Admins] Could not load administrators for chat ${key}: ${response.description || 'invalid response'}`);
      return [];
    }

    const admins: ChatAdminInfo[] = response.result.map((member: any) => ({
      userId: member.user.id,
      username: member.user.username ? `@${member.user.username}` : undefined,
      displayName: [member.user.first_name, member.user.last_name].filter(Boolean).join(' ') || 'Администратор',
      isOwner: member.status === 'creator',
      customTitle: member.custom_title
    }));
    chatAdminsCache.set(key, { admins, cachedAt: Date.now() });
    return admins;
  } catch (error) {
    console.warn(`[Telegram Admins] Failed to load administrators for chat ${key}:`, error);
    return cached?.admins || [];
  }
}

async function isTelegramGroupAdmin(
  chatId: number | string,
  userId: number | string,
  username?: string
): Promise<{ isAdmin: boolean; isOwner: boolean }> {
  const clean = (username || '').toLowerCase().replace(/^@/, '');
  if (['mrwhitepio', 'whitepio'].includes(clean)) {
    return { isAdmin: true, isOwner: true };
  }

  const admins = await getTelegramChatAdmins(chatId);
  const found = admins.find(a =>
    String(a.userId) === String(userId) ||
    (a.username && a.username.toLowerCase().replace(/^@/, '') === clean)
  );
  if (found) {
    return { isAdmin: true, isOwner: Boolean(found.isOwner) };
  }

  // Fallback getChatMember direct call
  try {
    const res = await tgApi('getChatMember', { chat_id: chatId, user_id: userId });
    if (res && res.ok && res.result) {
      const status = res.result.status;
      if (status === 'creator') return { isAdmin: true, isOwner: true };
      if (status === 'administrator') return { isAdmin: true, isOwner: false };
    }
  } catch {}

  return { isAdmin: false, isOwner: false };
}

/** Name of the forum topic a message belongs to, when Telegram includes it. */
function topicNameFromMessage(message: any): string | undefined {
  return message.forum_topic_created?.name ||
    message.forum_topic_edited?.name ||
    message.reply_to_message?.forum_topic_created?.name ||
    undefined;
}

/**
 * Telegram has no Bot API call that lists a group's topics, so both bots register every
 * topic the moment they see any message in it (with its real name when available).
 * New topics then show up in the Mini App bot panel for configuration.
 */
async function discoverTelegramTopic(message: any): Promise<void> {
  if (message.chat?.type !== 'supergroup') return;
  const threadId = message.is_topic_message || message.forum_topic_created
    ? (message.message_thread_id ?? message.message_id)
    : undefined;
  const name = topicNameFromMessage(message);
  if (threadId === undefined || !Number.isFinite(Number(threadId))) {
    // General topic / plain supergroup: make sure 'root' exists.
    checkTopicPermissions('root');
    return;
  }
  checkTopicPermissions(Number(threadId), name);
}

async function sendLittlepipReply(
  chatId: number | string,
  text: string,
  options: Record<string, any> = {}
) {
  const { meme, ...telegramOptions } = options as { meme?: LittlepipMeme; [key: string]: any };
  if (!meme) {
    let result = await tgApi('sendMessage', { chat_id: chatId, text, ...telegramOptions });
    if (!result?.ok && telegramOptions?.parse_mode) {
      // Retry without Markdown if entity parsing failed
      const { parse_mode, ...plainOpts } = telegramOptions;
      result = await tgApi('sendMessage', { chat_id: chatId, text, ...plainOpts });
    }
    if (!result?.ok) {
      throw new Error(`Telegram could not send Littlepip message: ${result?.description || 'unknown error'}`);
    }
    return result;
  }

  const token = getTelegramBotToken();
  try {
    if (!token) {
      throw new Error('TELEGRAM_BOT_TOKEN is not configured');
    }
    if (meme.url) {
      // Internet meme: Telegram fetches the picture by URL.
      const byUrl = await tgApi('sendPhoto', { chat_id: chatId, photo: meme.url, ...(text ? { caption: text.slice(0, 1024) } : {}), ...telegramOptions });
      if (!byUrl?.ok) throw new Error(byUrl?.description || 'sendPhoto by URL failed');
      addBotLog('info', `🖼 Мем отправлен (${meme.description})`);
      return byUrl;
    }
    const image = await fs.promises.readFile(meme.filePath);
    const extension = path.extname(meme.fileName).toLowerCase();
    const mimeType = extension === '.png'
      ? 'image/png'
      : extension === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('photo', new Blob([new Uint8Array(image)], { type: mimeType }), meme.fileName);
    if (text) form.append('caption', text.slice(0, 1024));
    for (const [key, value] of Object.entries(telegramOptions)) {
      if (value !== undefined && value !== null) {
        form.append(key, typeof value === 'string' ? value : String(value));
      }
    }

    const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: form
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.description || `Telegram sendPhoto failed with status ${response.status}`);
    }
    return result;
  } catch (error) {
    console.warn(`[Littlepip Memes] Could not send ${meme.fileName}; sending the text reply instead:`, error);
    let fallback = await tgApi('sendMessage', { chat_id: chatId, text, ...telegramOptions });
    if (!fallback?.ok && telegramOptions?.parse_mode) {
      const { parse_mode, ...plainOpts } = telegramOptions;
      fallback = await tgApi('sendMessage', { chat_id: chatId, text, ...plainOpts });
    }
    if (!fallback?.ok) {
      throw new Error(fallback?.description || 'Telegram could not send the Littlepip reply');
    }
    return fallback;
  }
}

// Start Telegram Polling Loop
let lastUpdateId = 0;

async function startTelegramPolling() {
  if (isBotPolling) return { success: true, message: 'Бот Littlepip уже запущен' };
  const token = getTelegramBotToken();
  if (!token) {
    console.warn('TELEGRAM_BOT_TOKEN не задан; Littlepip polling не может быть запущен.');
    addBotLog('error', 'TELEGRAM_BOT_TOKEN не задан. Бот не может запуститься.');
    return { success: false, error: 'TELEGRAM_BOT_TOKEN не настроен' };
  }

  try {
    const me = await tgApi('getMe');
    if (me && me.ok) {
      botInfo = me.result;
      setBotIdentity('pip', { id: botInfo.id, username: botInfo.username });
      lastBotError = null;
      addBotLog('info', `✅ Связь с Telegram Littlepip подтверждена: @${botInfo.username} (${botInfo.first_name})`);
    } else {
      lastBotError = me?.description || 'Не удалось получить данные бота';
      addBotLog('error', `Ошибка проверки связи Littlepip: ${lastBotError}`);
      return { success: false, error: lastBotError };
    }
  } catch (err: any) {
    lastBotError = err.message;
    addBotLog('error', `Ошибка проверки связи Littlepip: ${err.message}`);
    return { success: false, error: err.message };
  }

  isBotPolling = true;
  pollingAbortController = new AbortController();
  addBotLog('info', '🚀 Long-polling Littlepip запущен');

  (async () => {
    while (isBotPolling && pollingAbortController && !pollingAbortController.signal.aborted) {
      try {
        const currentToken = getTelegramBotToken();
        const url = `https://api.telegram.org/bot${currentToken}/getUpdates?offset=${lastUpdateId + 1}&timeout=20`;
        const res = await fetch(url, { signal: pollingAbortController.signal });
        const data = await res.json();

        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            lastUpdateId = update.update_id;
            serverLog('Littlepip', 'message', describeTelegramUpdate(update));
            try {
              await handleTelegramUpdate(update);
            } catch (handlerErr: any) {
              serverLog('Littlepip', 'error', `Handler failed for update ${update.update_id}: ${handlerErr?.stack || handlerErr?.message || handlerErr}`);
            }
          }
        } else if (!data.ok) {
          lastBotError = data.description || 'Polling error';
          addBotLog('error', `Ошибка ответа Telegram: ${lastBotError}`);
          await new Promise(r => setTimeout(r, 4000));
        }
      } catch (err: any) {
        if (err.name === 'AbortError') break;
        lastBotError = err.message;
        serverLog('Littlepip', 'error', `Polling loop error: ${err.message}`);
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  })();

  return { success: true, botInfo };
}

function stopTelegramPolling() {
  isBotPolling = false;
  if (pollingAbortController) {
    pollingAbortController.abort();
    pollingAbortController = null;
  }
}

// Handle Bot Messages
async function handleTelegramUpdate(update: any) {
  const callback = update.callback_query;
  if (callback) {
    const callbackCommand = callback.data === 'talk_littlepip'
      ? '/pip_start'
      : callback.data === 'support_littlepip'
        ? '/support'
        : null;
    if (callbackCommand) {
      await tgApi('answerCallbackQuery', { callback_query_id: callback.id });
      if (callback.message?.chat?.id) {
        await handleTelegramUpdate({
          message: {
            ...callback.message,
            from: callback.from,
            text: callbackCommand
          }
        });
      }
    }
    return;
  }

  // Edited posts (e.g. updated rules): remember the new text in read-only / rules topics, never reply.
  const edited = update.edited_message;
  if (edited && typeof (edited.text || edited.caption) === 'string' && !edited.from?.is_bot) {
    const thread = edited.is_topic_message ? edited.message_thread_id : undefined;
    const perms = checkTopicPermissions(thread ?? 'root');
    if (!perms.canWrite || /правил/i.test(perms.topicTitle || '')) {
      const author = edited.from?.username ? `@${edited.from.username}` : (edited.from?.first_name || 'Участник');
      rememberLearnedKnowledge(thread ?? 'root', perms.topicTitle, author, String(edited.text || edited.caption), edited.from?.id);
      archiveTopicMessage(thread ?? 'root', perms.topicTitle, author, `[изменено] ${edited.text || edited.caption}`, edited.from?.id);
    }
    return;
  }

  const msg = update.message;
  if (!msg) return;

  rememberPipGroup(msg.chat);
  rememberOwner(msg.from);
  await discoverTelegramTopic(msg);

  const isMedia = Boolean(
    msg.photo || msg.video || msg.animation || msg.document || msg.audio ||
    msg.voice || msg.video_note || msg.sticker
  );
  const mediaGroupId = msg.media_group_id ? String(msg.media_group_id) : undefined;
  const messageText = typeof msg.text === 'string'
    ? msg.text
    : typeof msg.caption === 'string'
      ? msg.caption
      : '';
  if (!messageText && !isMedia) return;

  const chatId = msg.chat.id;
  const user = msg.from;
  if (!user) return;
  const userTag = user.username ? `@${user.username}` : user.first_name;
  const text = messageText.trim();
  if (user.is_bot) {
    // Only Blackjack is listened to: her messages go into Pipka's history, and Pipka answers
    // her (a couple of times at most) when Blackjack addresses her directly.
    if (!isBot('bj', user) || !text) return;
    rememberPeerBotMessage(chatId, msg.message_thread_id, userTag, text);
    const addressedToPip = hasPipMention(text) || mentionsBot('pip', text) || isBot('pip', msg.reply_to_message?.from);
    if (!addressedToPip || !allowBotToBotReply(chatId, msg.message_thread_id)) return;
  }

  // Cache user IDs for moderation lookups
  cacheTelegramUser(user.username, user.id);
  if (msg.reply_to_message && msg.reply_to_message.from) {
    cacheTelegramUser(msg.reply_to_message.from.username, msg.reply_to_message.from.id);
  }

  // Automatic registration of Telegram user in the shared database
  if (user && !user.is_bot) {
    registerOrUpdateUser(user);
  }

  addBotLog('message', `[${userTag}]: ${text}`);

  const appUrl = process.env.APP_URL || 'https://t.me/DustTown_RP_bot/app';
  const isGroup = (typeof chatId === 'number' && chatId < 0) || String(chatId).startsWith('-');

  // Enforce restrictions (Mute / Bot Block)
  const userRestrictions = getPlayerRestrictions(user.username ? `@${user.username}` : user.id);
  if (userRestrictions.isBotBlocked) {
    const remaining = userRestrictions.botBlockRecord?.expiresAt
      ? Math.max(1, Math.round((new Date(userRestrictions.botBlockRecord.expiresAt).getTime() - Date.now()) / 60000))
      : 0;
    const expStr = userRestrictions.botBlockRecord?.expiresAt
      ? new Date(userRestrictions.botBlockRecord.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';
    if (msg.chat.type === 'private' || hasPipMention(text)) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: `🚫 **Доступ к боту заблокирован!**\nТаймер блокировки: ещё **${remaining} мин** (до ${expStr}).\n📋 Причина: ${userRestrictions.botBlockRecord?.reason || 'Решение службы безопасности'}.\n_Служба безопасности Стойла 99._`,
        reply_to_message_id: msg.message_id
      });
    }
    return;
  }

  // If the message is addressed to Blackjack or is a moderation command or is a reply to Blackjack: Littlepip steps aside!
  const isReplyToBlackjack = Boolean(
    msg.reply_to_message && (
      isBot('bj', msg.reply_to_message.from) ||
      msg.reply_to_message.from?.username?.toLowerCase() === 'bleckjek_bot' ||
      msg.reply_to_message.from?.username?.toLowerCase() === 'blackjack_bot' ||
      msg.reply_to_message.from?.id === 8818102467 ||
      msg.reply_to_message.from?.first_name?.toLowerCase().includes('блэкджек')
    )
  );

  if ((hasBlackjackMention(text) || isModerationCommand(text) || isReplyToBlackjack) && !hasPipMention(text)) {
    // Blackjack has her own bot and will handle this message directly.
    return;
  }

  const chatAdmins = isGroup ? await getTelegramChatAdmins(chatId) : [];
  const adminCheck = isGroup ? await isTelegramGroupAdmin(chatId, user.id, user.username) : { isAdmin: false, isOwner: false };

  // 1. Littlepip AI Agent processing (commands /pip_start, /support, /pip_bind, /stop, /pip_status, and dialogue)
  // Telegram shows "typing…" for ~5s only; keep it alive while Littlepip is thinking
  // when she is actually addressed, so a slower answer does not look like silence.
  let typingTimer: ReturnType<typeof setInterval> | undefined;
  try {
    const sendTyping = () => tgApi('sendChatAction', {
      chat_id: chatId,
      action: 'typing',
      ...(msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {})
    }).catch(() => {});
    if (!isMedia) {
      sendTyping();
      const addressed = !isGroup || hasPipMention(text) || Boolean(msg.reply_to_message?.from?.is_bot);
      if (addressed) typingTimer = setInterval(sendTyping, 4500);
    }

    const littlepipResult = await handleLittlepipUpdate(
      {
        chatId,
        chatType: msg.chat.type,
        threadId: msg.message_thread_id,
        messageId: msg.message_id,
        userId: user?.id || 0,
        username: user?.username ? `@${user.username}` : (user?.first_name || 'сталкер'),
        text,
        replyToMessage: msg.reply_to_message,
        botUsername: botInfo?.username || 'DustTown_RP_bot',
        botId: botInfo?.id,
        isMedia,
        mediaGroupId,
        chatAdmins,
        isSenderAdmin: adminCheck.isAdmin,
        isSenderOwner: adminCheck.isOwner,
        isSenderBot: Boolean(user.is_bot)
      },
      async (targetChatId, replyText, options) => {
        return sendLittlepipReply(targetChatId, replyText, options);
      }
    );

    if (typingTimer) clearInterval(typingTimer);
    typingTimer = undefined;
    if (littlepipResult.handled) {
      addBotLog('info', `[Литлпип ИИ]: ответ в чат ${chatId} (${littlepipResult.mode || 'диалог'})`);
      return;
    }
    if (isMedia) return;
  } catch (pipErr: any) {
    if (typingTimer) clearInterval(typingTimer);
    typingTimer = undefined;
    console.error('[Littlepip Error]:', pipErr);
    if (hasPipMention(text) || msg.reply_to_message?.from?.is_bot) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: '📡 Бот не отвечает, связь потеряна.',
        reply_to_message_id: msg.message_id,
        ...(msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {})
      });
      return;
    }
  }

  // 2. Standard Bot Commands
  if (text.startsWith('/start')) {
    const welcomeText = `👋 Добро пожаловать в **Даст Таун Колектив** (DustTown Collective RP)!
    
🏛️ **DustTown** — это укреплённый город на перепутье выжженных пустошей Эквестрии. Здесь сталкеры, единороги-магитехи, пегасы-разведчики и стальные рейнджеры находят убежище, делятся довоенными тайнами и выходят на опасные вылазки.

🎮 **Возможности нашего Mini App:**
• Создание и просмотр анкет персонажей
• События и ивенты с отсчётом времени и наградами
• Запланированные РП-сессии и пред-релизы
• Профиль сталкера, заслуги и награды
• Торговый пост и свободный аукцион
• Кейсы с косметикой и лотерея Пустошей

🦄 **ИИ-Агент Литлпип (Стойло 2):**
• \`/pip_start\` — запустить живой диалог с Литлпип
• \`/pip_rep\` — проверить своё досье и репутацию у Пипки
• \`/pip_top\` — доска почёта любимчиков и розыска обидчиков
• \`/pip_joke\` — сталкерские анекдоты и мемы
• \`/support\` — режим техподдержки и подсказок по коду/файлам
• \`/pip_bind\` — привязать Литлпип к текущей вкладке/топику группы
• \`/stop\` — остановить бота (радиомолчание)`;

    const replyMarkup = {
      inline_keyboard: [
        [
          {
            text: '🎮 Открыть Mini App',
            web_app: { url: appUrl }
          }
        ],
        [
          {
            text: '🦄 Поговорить с Литлпип',
            callback_data: 'talk_littlepip'
          },
          {
            text: '🛠️ Техподдержка',
            callback_data: 'support_littlepip'
          }
        ],
        [
          {
            text: '⚠️ Сообщить о проблеме',
            url: 'https://t.me/MrWhitePio'
          },
          {
            text: '👥 Комьюнити проекта',
            url: 'https://t.me/DustTownCollective'
          }
        ]
      ]
    };

    try {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: welcomeText,
        parse_mode: 'Markdown',
        reply_markup: replyMarkup
      });
      addBotLog('info', `Отправлено стартовое меню пользователю ${userTag}`);
    } catch (e: any) {
      addBotLog('error', `Ошибка отправки /start: ${e.message}`);
    }
  } else if (text.startsWith('/help')) {
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: `Команды бота группы Даст Таун Колектив:
/start — Главное меню и запуск Mini App
/pip_start — Запустить ИИ-агента Литлпип (живой диалог и юмор)
/support — Режим техподдержки Литлпип (код, файлы, ошибки, экономика)
/pip_bind — Привязать Литлпип к текущей вкладке/топику группы
/stop — Остановить Литлпип (режим радиомолчания)
/pip_status — Проверить статус ИИ-агента

Имена для обращения в чате: Литлпип, Пипка, Литка, Лилька!
По всем вопросам обращайтесь к основателю: @MrWhitePio
Группа проекта: https://t.me/DustTownCollective`
    });
  }
}

// API Routes
app.get('/api/littlepip/status', (req, res) => {
  res.json({
    success: true,
    stats: getLittlepipStats(),
    character: {
      name: 'Литлпип (Littlepip)',
      aliases: ['Пипка', 'Литка', 'Лилька'],
      origin: 'Стойло 2 (Fallout: Equestria)',
      modes: ['chat (/pip_start)', 'support (/support)', 'bind (/pip_bind)', 'stop (/stop)']
    }
  });
});

app.post('/api/littlepip/chat', async (req, res) => {
  try {
    const text = req.body?.text || '';
    const username = req.body?.username || 'сталкер';
    const mode = req.body?.mode || (text.toLowerCase().includes('support') ? 'support' : 'chat');
    const conversationHistory = Array.isArray(req.body?.history)
      ? req.body.history.slice(-10).filter((message: any) =>
        ['user', 'assistant'].includes(message?.role) && typeof message?.text === 'string'
      ).map((message: any) => ({
        username: message.role === 'assistant' ? 'Литлпип' : username,
        text: message.text.slice(0, 1000),
        timestamp: Date.now()
      }))
      : [];

    const songQuery = mode === 'chat' ? extractSongSearchQuery(text) : null;
    if (songQuery) {
      const track = await searchYouTubeTrack(songQuery, process.env.YOUTUBE_API_KEY);
      if (!track) {
        return res.status(404).json({ error: `Не нашла подходящую песню по запросу «${songQuery}». Попробуй назвать исполнителя или точнее описать трек.` });
      }
      return res.json({
        success: true,
        mode,
        track,
        reply: `Нашла «${track.title}» у ${track.author}. Добавляю в радио и включаю. 🎵`
      });
    }

    const reply = await generateLittlepipText(text, username, mode, conversationHistory);
    res.json({
      success: true,
      reply,
      mode
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error generating Littlepip reply' });
  }
});

app.post('/api/littlepip/voice', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: 'Нечего озвучивать.' });
  if (text.length > 1000) return res.status(413).json({ error: 'Сообщение слишком длинное для озвучивания.' });

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'Озвучивание не настроено.' });

  try {
    const audio = await generateLittlepipVoice(text, apiKey);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    res.send(audio);
  } catch (error: any) {
    console.error('[Littlepip TTS] Generation failed:', error?.message || error);
    res.status(502).json({ error: 'Голосовое сообщение временно недоступно.' });
  }
});

// ==========================================
// НАСТРОЙКИ ПИПКИ, ТОПИКИ И РЕПУТАЦИЯ
// ==========================================

// Получить текущие настройки Пипки и список топиков
app.get('/api/littlepip/config', (req, res) => {
  res.json({
    success: true,
    settings: withoutTelegramBotToken(getLittlepipSettings())
  });
});

// Обновить настройки Пипки
app.post('/api/littlepip/config', (req, res) => {
  try {
    const updated = updateLittlepipSettings(req.body);
    res.json({ success: true, settings: withoutTelegramBotToken(updated) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Добавить или обновить права для топика группы
app.post('/api/littlepip/topics/set', (req, res) => {
  try {
    const { threadId, title, permission, enabled, notes } = req.body;
    if (!threadId) return res.status(400).json({ error: 'Missing threadId' });
    const settings = setTopicConfig(threadId, title || `Топик #${threadId}`, permission || 'read_write', enabled ?? true, notes);
    res.json({ success: true, settings: withoutTelegramBotToken(settings) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Удалить топик из конфига
app.delete('/api/littlepip/topics/:threadId', (req, res) => {
  try {
    const settings = removeTopicConfig(req.params.threadId);
    res.json({ success: true, settings: withoutTelegramBotToken(settings) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Получить всю базу репутации игроков
app.get('/api/littlepip/reputation', (req, res) => {
  try {
    res.json({
      success: true,
      players: getAllReputations()
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Изменить репутацию игрока (админ)
app.post('/api/littlepip/reputation/adjust', (req, res) => {
  try {
    const { userId, deltaScore, reason, clearGrudge } = req.body;
    if (!userId) return res.status(400).json({ error: 'Missing userId' });
    const updated = adjustPlayerReputation(userId, Number(deltaScore) || 0, reason || 'Админ-решение', Boolean(clearGrudge));
    res.json({ success: true, player: updated });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Помиловать игрока (снять обиду Пипки)
app.post('/api/littlepip/reputation/forgive', (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'Missing userId' });
    const updated = forgivePlayerGrudge(userId);
    res.json({ success: true, player: updated });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ==========================================
// 13. LITTLEPIP KNOWLEDGE & MEMORY ENDPOINTS (.littlepip_memory.json)
// ==========================================

// Получить память и базу знаний Литлпип
app.get('/api/littlepip/memory', (req, res) => {
  try {
    res.json({ success: true, memory: getLittlepipMemory() });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Сброс памяти (24h, 3d, all)
app.post('/api/littlepip/memory/reset', (req, res) => {
  try {
    const { scope } = req.body;
    if (!scope || !['24h', '3d', 'all'].includes(scope)) {
      return res.status(400).json({ error: 'Invalid scope. Must be 24h, 3d, or all' });
    }
    const result = resetLittlepipMemory(scope);
    resetRecentLittlepipMessages(scope);
    res.json({ success: true, result, memory: getLittlepipMemory() });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.patch('/api/littlepip/memory/:id', (req, res) => {
  try {
    if (typeof req.body?.content !== 'string') {
      return res.status(400).json({ error: 'Текст записи обязателен' });
    }
    const item = updateSingleMemoryItem(req.params.id, req.body.content);
    if (!item) return res.status(404).json({ error: 'Запись памяти не найдена' });
    res.json({ success: true, item });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.patch('/api/littlepip/dialogue/:id', (req, res) => {
  try {
    if (typeof req.body?.text !== 'string') {
      return res.status(400).json({ error: 'Текст сообщения обязателен' });
    }
    const message = updateLittlepipDialogue(req.params.id, req.body.text);
    if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
    res.json({ success: true, message });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// Удалить конкретную запись из памяти
app.delete('/api/littlepip/memory/:id', (req, res) => {
  try {
    const deleted = deleteSingleMemoryItem(req.params.id);
    res.json({ success: true, deleted, memory: getLittlepipMemory() });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/bot/status', (req, res) => {
  res.json({
    isPolling: isBotPolling,
    botInfo,
    logs: botLogs,
    lastError: lastBotError,
    telegramBotConfigured: Boolean(TELEGRAM_BOT_TOKEN),
    appUrl: process.env.APP_URL || '',
    hostedOnRender: true,
    renderStatus: 'Active on Render Cloud 🚀'
  });
});

app.post('/api/bot/start', async (req, res) => {
  try {
    const result = await startTelegramPolling();
    res.json({
      message: 'Telegram-бот Littlepip запущен',
      isPolling: isBotPolling,
      botInfo,
      ...result
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Player ↔ bot stats (1–100) for the bot panel.
app.get('/api/bot/reputation', (req, res) => {
  res.json({
    players: getAllBonds().map(r => ({
      ...r,
      pip: Math.round(r.pip),
      bj: Math.round(r.bj),
      pipTier: bondTier(r.pip).title,
      bjTier: bondTier(r.bj).title
    }))
  });
});
app.post('/api/bot/reputation/adjust', (req, res) => {
  const { userId, username, bot, delta } = req.body || {};
  if (!userId || !['pip', 'bj', 'both'].includes(bot)) return res.status(400).json({ error: 'userId и bot обязательны' });
  const rec = adjustBond(bot, userId, username || String(userId), Number(delta) || 0, 'решение админа');
  res.json({ success: true, player: rec });
});

// One call for the simplified bot panel in the Mini App.
app.get('/api/bot/overview', (req, res) => {
  const bj = getBlackjackBotStatus();
  res.json({
    littlepip: {
      online: isBotPolling,
      username: isBotPolling ? botInfo?.username : null,
      tokenConfigured: Boolean(getTelegramBotToken()),
      lastError: lastBotError,
      logs: botLogs.slice(0, 40)
    },
    blackjack: {
      online: bj.isPolling,
      username: bj.isPolling ? bj.botInfo?.username : null,
      tokenConfigured: bj.tokenConfigured,
      lastError: bj.lastError,
      logs: (bj.logs || []).slice(0, 40)
    },
    discord: getDiscordStatus(),
    ai: {
      geminiKeys: getGeminiApiKeys().length,
      providers: getConfiguredProviders().map(p => `${p.name} (${p.model})`)
    },
    storage: {
      provider: firebaseConnected ? 'firebase' : 'local',
      healthy: firebaseConnected ? firebaseHealthy : false,
      lastError: firebaseLastError,
      lastSyncedAt: firebaseLastSyncedAt
    }
  });
});

app.post('/api/bot/stop', (req, res) => {
  stopTelegramPolling();
  addBotLog('info', 'Telegram-бот Littlepip остановлен');
  res.json({ success: true, isPolling: false, message: 'Бот остановлен' });
});

// ==========================================
// CHAT & NUCLEAR STRIKE ENDPOINTS
// ==========================================

// Get chat messages (both general broadcast and personal DMs)
app.get('/api/chat/messages', (req, res) => {
  try {
    const data = getOrInitData();
    const userId = req.query.userId as string | undefined;
    const recipientId = req.query.recipientId as string | undefined;

    if (!Array.isArray(data.chatMessages) || data.chatMessages.length === 0) {
      data.chatMessages = [
        {
          id: 'msg_init_welcome',
          senderId: 'owner_mrwhitepio',
          senderUsername: '@MrWhitePio',
          senderDisplayName: 'MrWhitePio (Основатель)',
          senderAvatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
          senderFrameId: 'frame_gold_3d',
          senderRole: 'Основатель',
          content: 'Радиостанция Даст Таун в эфире! Пишите в общий чат, переходите в ЛС с игроками или запустите Ядерку ☢️ за 100 ℰQ!',
          timestamp: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
          type: 'text',
          style: {
            customBgEffect: 'radiation',
            bubbleBorderTheme: 'border-amber-500/50',
            textColorClass: 'text-amber-200'
          }
        },
        {
          id: 'msg_init_system',
          senderId: 'user_bot',
          senderUsername: '@DustTownBot',
          senderDisplayName: 'Штабной Терминал Даст Таун',
          senderAvatarUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=200&q=80',
          senderRole: 'Система',
          content: 'Все протоколы связи активированы. Ваши сообщения оформляются в стиле вашего профиля!',
          timestamp: new Date(Date.now() - 1000 * 60 * 10).toISOString(),
          type: 'text',
          style: {
            customBgEffect: 'cyber',
            bubbleBorderTheme: 'border-emerald-500/50',
            textColorClass: 'text-emerald-300'
          }
        }
      ];
      saveData(data);
    }

    // Filter: public messages (no recipientId) OR DMs where user is sender or recipient
    let relevantMessages = data.chatMessages;
    if (userId && recipientId) {
      relevantMessages = data.chatMessages.filter(
        (message: any) => message.recipientId && (
          (message.senderId === userId && message.recipientId === recipientId) ||
          (message.senderId === recipientId && message.recipientId === userId)
        )
      );
    } else if (userId) {
      relevantMessages = data.chatMessages.filter(
        (m: any) => !m.recipientId || m.recipientId === userId || m.senderId === userId
      );
    } else {
      relevantMessages = data.chatMessages.filter((m: any) => !m.recipientId);
    }

    // Clean up expired nuke alert
    let currentNuke = null;
    if (data.nukeAlert && data.nukeAlert.expiresAt > Date.now()) {
      currentNuke = data.nukeAlert;
    } else if (data.nukeAlert) {
      data.nukeAlert = null;
      saveData(data);
    }

    res.json({
      success: true,
      messages: relevantMessages,
      nukeAlert: currentNuke
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Check active nuclear strike
app.get('/api/chat/nuke-status', (req, res) => {
  try {
    const data = getOrInitData();
    if (data.nukeAlert && data.nukeAlert.expiresAt > Date.now()) {
      return res.json({ active: true, nukeAlert: data.nukeAlert });
    }
    return res.json({ active: false, nukeAlert: null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/chat/nuke-alerts', (req, res) => {
  try {
    const data = getOrInitData();
    if (data.nukeAlert && data.nukeAlert.expiresAt > Date.now()) {
      return res.json({ alerts: [data.nukeAlert] });
    }
    if (data.nukeAlert) {
      data.nukeAlert = null;
      saveData(data);
    }
    return res.json({ alerts: [] });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ===== Avatars from Telegram / Discord =====
const DEFAULT_AVATAR_MARK = 'photo-1535713875002';
const isDefaultAvatar = (url?: string) => !url || url.includes(DEFAULT_AVATAR_MARK);
const AVATAR_DIR = path.join(process.cwd(), 'data', 'avatars');
const avatarFetches = new Map<string, Promise<boolean>>();
const noTelegramPhotoUntil = new Map<string, number>();

/** Downloads a Telegram user's current profile photo to data/avatars (cached for a day). */
async function fetchTelegramAvatar(tgId: string): Promise<boolean> {
  const file = path.join(AVATAR_DIR, `tg_${tgId}.jpg`);
  try {
    if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 24 * 3600 * 1000) return true;
  } catch (_) {}
  const token = getTelegramBotToken();
  if (!token) return false;
  if ((noTelegramPhotoUntil.get(tgId) || 0) > Date.now()) return false;
  const photos = await tgApi('getUserProfilePhotos', { user_id: Number(tgId), limit: 1 }).catch(() => null);
  const sizes = photos?.result?.photos?.[0];
  if (!Array.isArray(sizes) || !sizes.length) {
    noTelegramPhotoUntil.set(tgId, Date.now() + 6 * 3600 * 1000); // hidden or no photo: ask again later
    return false;
  }
  const pick = sizes.find((sz: any) => sz.width >= 300) || sizes[sizes.length - 1];
  const meta = await tgApi('getFile', { file_id: pick.file_id }).catch(() => null);
  const filePath = meta?.result?.file_path;
  if (!filePath) return false;
  const resp = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, { signal: AbortSignal.timeout(10000) });
  if (!resp.ok) return false;
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
  fs.writeFileSync(file, Buffer.from(await resp.arrayBuffer()));
  return true;
}

app.get('/api/avatar/tg/:tgId', async (req, res) => {
  const tgId = String(req.params.tgId);
  if (!/^\d{3,15}$/.test(tgId)) return res.status(400).end();
  try {
    if (!avatarFetches.has(tgId)) avatarFetches.set(tgId, fetchTelegramAvatar(tgId).finally(() => setTimeout(() => avatarFetches.delete(tgId), 60000)));
    const ok = await avatarFetches.get(tgId);
    if (!ok) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(path.join(AVATAR_DIR, `tg_${tgId}.jpg`));
  } catch {
    res.status(404).end();
  }
});

/** Gives a profile that still has the default picture its Telegram or Discord avatar. */
async function assignPlatformAvatar(profileId: string): Promise<void> {
  const data = getOrInitData();
  const profile = (data.profiles || []).find((p: any) => p?.id === profileId);
  if (!profile || !isDefaultAvatar(profile.avatarUrl)) return;
  let url: string | null = null;
  if (profile.loginPlatform === 'discord' || profile.discordUsername) {
    url = await findDiscordAvatar(profile.discordUsername || String(profile.username || '').replace(/^ds:/, '')).catch(() => null);
  }
  if (!url) {
    const tgId = profile.telegramId || resolveTelegramUserId(profile.username || '');
    if (tgId && await fetchTelegramAvatar(String(tgId)).catch(() => false)) url = `/api/avatar/tg/${tgId}`;
  }
  if (!url) return;
  const fresh = getOrInitData();
  const target = (fresh.profiles || []).find((p: any) => p?.id === profileId);
  if (!target || !isDefaultAvatar(target.avatarUrl)) return;
  target.avatarUrl = url;
  saveData(fresh);
}

// ===== Website login (Telegram / Discord username + nickname + 8-digit recovery password) =====
app.post('/api/auth/login', (req, res) => {
  try {
    const { platform, username, nickname, password, device } = req.body || {};
    if (platform !== 'telegram' && platform !== 'discord') return res.status(400).json({ error: 'Выберите Telegram или Discord' });
    const name = normalizeUsername(username);
    if (!isValidUsername(platform, name)) return res.status(400).json({ error: platform === 'telegram' ? 'Юзернейм Telegram: 4–32 символа, латиница, цифры и _' : 'Юзернейм Discord: 2–32 символа, латиница, цифры, _ и .' });
    if (!isValidPassword(password)) return res.status(400).json({ error: 'Пароль восстановления — ровно 8 цифр' });
    const nick = String(nickname || '').trim().replace(/\s+/g, ' ');
    const data = getOrInitData();
    data.profiles = Array.isArray(data.profiles) ? data.profiles : [];
    let profile = findProfileForLogin(data.profiles, platform, name);
    const isNew = !profile;

    if (profile) {
      const check = checkOrClaim(profile.id, String(password));
      if (check === 'wrong_password') {
        return res.status(403).json({ error: 'У этого профиля уже есть пароль. Введите правильный пароль восстановления.', code: 'wrong_password' });
      }
    } else {
      if (nick.length < 2 || nick.length > 24) return res.status(400).json({ error: 'Никнейм — от 2 до 24 символов' });
      const isOwnerName = platform === 'telegram' && name === 'mrwhitepio';
      profile = {
        id: `web_${platform === 'telegram' ? 'tg' : 'ds'}_${name}`,
        username: platform === 'telegram' ? `@${name}` : `ds:${name}`,
        ...(platform === 'discord' ? { discordUsername: name } : {}),
        displayName: nick,
        avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=200&q=80',
        bio: 'Выживший в Пустоши DustTown.',
        equivaxes: isOwnerName ? 9999999 : 150,
        isInfiniteEquivaxes: isOwnerName,
        joinedAt: new Date().toISOString(),
        eventsAttended: 0,
        plannedRpsAttended: 0,
        inventory: []
      };
      data.profiles.push(profile);
      checkOrClaim(profile.id, String(password));
    }

    if (nick && nick.length >= 2 && nick.length <= 24) {
      const taken = data.profiles.some((p: any) => p && p.id !== profile.id && String(p.displayName || '').toLowerCase() === nick.toLowerCase());
      if (taken && isNew) return res.status(409).json({ error: 'Такой никнейм уже занят' });
      if (!taken) profile.displayName = nick;
    }
    profile.loginPlatform = platform;
    profile.lastLoginAt = new Date().toISOString();
    saveData(data);

    const token = createSession(profile.id, typeof device === 'string' ? device : undefined);
    void assignPlatformAvatar(profile.id);
    res.json({ success: true, token, profileId: profile.id, isNew, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/session', (req, res) => {
  const profileId = resolveSession(req.body?.token);
  const data = getOrInitData();
  const profile = profileId ? (data.profiles || []).find((p: any) => p?.id === profileId) : null;
  if (!profile) return res.status(401).json({ error: 'Сессия не найдена — войдите заново' });
  res.json({ success: true, profileId: profile.id, fullData: data });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.body?.token) revokeSession(String(req.body.token));
  res.json({ success: true });
});

app.post('/api/auth/check', (req, res) => {
  const { platform, username } = req.body || {};
  if (platform !== 'telegram' && platform !== 'discord') return res.json({ exists: false, protected: false });
  const profile = findProfileForLogin(getOrInitData().profiles || [], platform, normalizeUsername(username));
  res.json({ exists: Boolean(profile), protected: Boolean(profile && hasPassword(profile.id)), nickname: profile?.displayName || null });
});

// Owner/admin: drop a profile's password so the rightful player can claim it again.
app.post('/api/bot/auth-reset', (req, res) => {
  const { profileId } = req.body || {};
  if (!profileId) return res.status(400).json({ error: 'profileId обязателен' });
  resetProfilePassword(String(profileId));
  res.json({ success: true });
});

// Mini App activity slowly warms both bots up to the player (max 50, max 6 points a day).
const ACTIVITY_POINTS: Record<string, number> = {
  '/api/user/sync': 2,
  '/api/chat/send': 1,
  '/api/chat/messages': 1,
  '/api/handshake/join-event': 1,
  '/api/handshake/buy-item': 1,
  '/api/handshake/open-case': 1,
  '/api/events/join': 1,
  '/api/artworks/add': 2,
  '/api/artworks/like': 1,
  '/api/artworks/tip': 1,
  '/api/wheel/spin': 1
};
function telegramIdOfProfile(profile: any): string | null {
  if (!profile) return null;
  if (profile.telegramId) return String(profile.telegramId);
  const m = String(profile.id || profile.userId || '').match(/tg_user_(\d+)/);
  return m ? m[1] : null;
}
app.use(Object.keys(ACTIVITY_POINTS), (req, res, next) => {
  if (req.method !== 'POST') return next();
  res.on('finish', () => {
    if (res.statusCode >= 300) return;
    try {
      const body = req.body || {};
      let tgId: string | null = body.tgUser?.id ? String(body.tgUser.id) : null;
      let username = body.tgUser?.username ? `@${body.tgUser.username}` : '';
      if (!tgId) {
        const pid = body.senderId || body.userId || body.profileId;
        const profile = (getOrInitData().profiles || []).find((p: any) => p && (p.id === pid || p.userId === pid));
        tgId = telegramIdOfProfile(profile);
        username = profile?.username || username;
      }
      if (tgId) grantActivityBond(tgId, username || tgId, ACTIVITY_POINTS[req.baseUrl || req.path] ?? 1);
    } catch (_) {}
  });
  next();
});

// ===== Customization studio: buy and equip with server-side checks =====
app.post('/api/cosmetics/buy', (req, res) => {
  try {
    const { userId, itemId } = req.body || {};
    const item = cosmeticById(itemId);
    if (!item) return res.status(404).json({ error: 'Предмет не найден' });
    const price = RARITY_INFO[item.rarity].price;
    if (price === null) return res.status(400).json({ error: 'Легендарки не продаются — только Реликварий и барабан удачи' });
    const data = getOrInitData();
    const profile = (data.profiles || []).find((p: any) => p && (p.id === userId || p.userId === userId));
    if (!profile) return res.status(404).json({ error: 'Профиль не найден' });
    if (isCosmeticOwned(profile, item)) return res.json({ success: true, fullData: data });
    const infinite = profile.isInfiniteEquivaxes || String(profile.username || '').toLowerCase() === '@mrwhitepio';
    if (!infinite && (profile.equivaxes || 0) < price) return res.status(400).json({ error: `Не хватает ℰQ: нужно ${price}` });
    if (!infinite) profile.equivaxes -= price;
    const field = COSMETIC_TABS.find(t => t.id === item.tab)!.unlockField;
    profile[field] = Array.from(new Set([...(profile[field] || []), item.id]));
    profile.transactions = [{ id: 'tx_cos_' + Date.now(), userId: profile.userId || profile.id, amount: -price, type: 'expense_other', title: `Стиль: ${item.name}`, description: `${RARITY_INFO[item.rarity].label} · ${COSMETIC_TABS.find(t => t.id === item.tab)!.label}`, timestamp: new Date().toISOString() }, ...(profile.transactions || [])];
    data.lastUpdated = new Date().toISOString();
    saveData(data);
    res.json({ success: true, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cosmetics/equip', (req, res) => {
  try {
    const { userId, tab, itemId } = req.body || {};
    const tabInfo = COSMETIC_TABS.find(t => t.id === tab);
    if (!tabInfo) return res.status(400).json({ error: 'Неизвестная вкладка' });
    const data = getOrInitData();
    const profile = (data.profiles || []).find((p: any) => p && (p.id === userId || p.userId === userId));
    if (!profile) return res.status(404).json({ error: 'Профиль не найден' });
    if (!itemId) {
      const reset: Record<string, any> = { activeTextColor: undefined, activeTextBg: undefined, activeAvatarFrame: 'frame_none', activeCardFrame: 'card_frame_none', activeThemeId: 'default' };
      profile[tabInfo.field] = reset[tabInfo.field];
    } else {
      const item = cosmeticById(itemId);
      if (!item || item.tab !== tab) return res.status(404).json({ error: 'Предмет не найден' });
      if (!isCosmeticOwned(profile, item)) return res.status(403).json({ error: 'Сначала получи этот стиль' });
      profile[tabInfo.field] = item.tab === 'text' || item.tab === 'bg' ? item.value : item.id;
    }
    data.lastUpdated = new Date().toISOString();
    saveData(data);
    if (firebaseConnected) firebaseCloudStore.saveSingleProfile(profile).catch(() => {});
    res.json({ success: true, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Daily wheel: one free spin every 24 hours.
app.post('/api/wheel/spin', (req, res) => {
  try {
    const { userId } = req.body || {};
    const data = getOrInitData();
    const profile = (data.profiles || []).find((p: any) => p && (p.id === userId || p.userId === userId));
    if (!profile) return res.status(404).json({ error: 'Профиль не найден' });
    const next = wheelNextSpinAt(profile);
    if (next > Date.now()) return res.status(429).json({ error: 'Барабан ещё перезаряжается', nextSpinAt: next });
    const { prize, segmentIndex } = spinWheel(profile);
    appendActivityLog(data, {
      userId: profile.userId || profile.id,
      username: profile.username,
      displayName: profile.displayName,
      userAvatarUrl: profile.avatarUrl,
      category: 'financial_tx',
      title: prize.rarity === 'relic' ? '🏺 РЕЛИКТ на барабане!' : prize.rarity === 'legendary' ? '★ Легендарка на барабане!' : '🎡 Барабан удачи',
      description: `${profile.displayName}: ${prize.label}`,
      details: { amount: prize.amount || 0, targetName: 'Барабан удачи' }
    });
    data.lastUpdated = new Date().toISOString();
    saveData(data);
    res.json({ success: true, prize, segmentIndex, nextSpinAt: wheelNextSpinAt(profile), fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Send Chat Message or Nuclear Strike.
// The Mini App posts to /api/chat/messages and /api/chat/nuke; /api/chat/send stays for old clients.
async function handleChatSend(req: express.Request, res: express.Response) {
  try {
    const data = getOrInitData();
    const {
      senderId,
      content,
      recipientId,
      recipientUsername,
      recipientDisplayName,
      style,
      isNuke
    } = req.body;

    if (!senderId || !content || !content.trim()) {
      return res.status(400).json({ error: 'Текст сообщения не может быть пустым' });
    }

    data.chatMessages = Array.isArray(data.chatMessages) ? data.chatMessages : [];
    data.profiles = Array.isArray(data.profiles) ? data.profiles : [];

    const sender = data.profiles.find((profile: any) => profile.id === senderId);
    if (!sender) {
      return res.status(404).json({ error: 'Профиль отправителя не найден' });
    }

    const trimmedContent = content.trim();

    // NUCLEAR STRIKE LOGIC (Cost: 100 Equivaxes)
    if (isNuke) {
      const NUKE_PRICE = 100;
      if ((sender.equivaxes || 0) < NUKE_PRICE) {
        return res.status(400).json({
          error: `Недостаточно Эквиваксов! Для запуска Ядерки требуется ${NUKE_PRICE} ℰQ (у вас ${sender.equivaxes || 0} ℰQ).`
        });
      }

      // Deduct 100 Equivaxes
      sender.equivaxes -= NUKE_PRICE;
      sender.transactions = Array.isArray(sender.transactions) ? sender.transactions : [];
      sender.transactions.unshift({
        id: 'tx_nuke_' + Date.now(),
        userId: sender.userId || sender.id,
        amount: -NUKE_PRICE,
        type: 'expense_other',
        title: '☢️ Сброс Ядерки (Ядерный Удар)',
        description: `Глобальная трансляция сообщения: "${trimmedContent.slice(0, 40)}..."`,
        timestamp: new Date().toISOString()
      });

      // Set global broadcast alert (visible to EVERYONE on ANY tab for 22 seconds)
      const nukeAlertObj = {
        id: 'nuke_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        senderId: sender.id,
        senderUsername: sender.username || '@Wanderer',
        senderDisplayName: sender.displayName || 'Житель Пустоши',
        senderAvatarUrl: sender.avatarUrl || '',
        senderFrameId: sender.activeAvatarFrame || '',
        message: trimmedContent,
        timestamp: new Date().toISOString(),
        expiresAt: Date.now() + 22000 // 22 seconds display
      };
      data.nukeAlert = nukeAlertObj;

      // Log server activity
      appendActivityLog(data, {
        userId: sender.userId || sender.id,
        username: sender.username,
        displayName: sender.displayName,
        userAvatarUrl: sender.avatarUrl,
        category: 'financial_tx',
        title: '☢️ Глобальный Ядерный Удар!',
        description: `${sender.displayName} сбросил ядерку на Пустошь (-100 ℰQ)! Сообщение: "${trimmedContent.slice(0, 60)}"`,
        details: { amount: -NUKE_PRICE, targetName: 'Ядерка Даст Таун' }
      });

      // Create glowing radioactive chat message in general feed
      const newNukeMessage = {
        id: 'msg_nuke_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        senderId: sender.id,
        senderUsername: sender.username,
        senderDisplayName: sender.displayName,
        senderAvatarUrl: sender.avatarUrl,
        senderFrameId: sender.activeFrameId,
        senderRole: sender.role,
        content: trimmedContent,
        timestamp: new Date().toISOString(),
        type: 'nuke',
        isNuke: true,
        nukePricePaid: NUKE_PRICE,
        style: {
          ...(style || {}),
          customBgEffect: 'radiation',
          bubbleBorderTheme: 'border-lime-500 shadow-[0_0_25px_rgba(34,197,94,0.6)]',
          textColorClass: 'text-lime-300 font-bold'
        }
      };

      data.chatMessages.push(newNukeMessage);
      if (data.chatMessages.length > 250) data.chatMessages.shift();

      appendPipAnnouncement(data, {
        id: `notif_nuke_${nukeAlertObj.id}`,
        type: 'event',
        title: 'Ядерный сигнал в эфире',
        message: `${sender.displayName} запустил Ядерку. Послание: «${trimmedContent.slice(0, 140)}»`,
        targetTab: 'chat',
        iconEmoji: '☢️'
      });

      data.lastUpdated = new Date().toISOString();
      saveData(data);

      // Broadcast to the topic(s) marked "☢️ Ядерка" (or every writable topic), signed by the sender.
      const nukeResult = await postAnnouncement('nuke', formatNukeAnnouncement(trimmedContent, sender.username || sender.displayName || '@Wanderer'), { button: 'Открыть DustTown RP' });
      const delivered = nukeResult.delivered;
      const groupDelivered = delivered > 0;

      return res.json({
        success: true,
        message: newNukeMessage,
        nukeAlert: nukeAlertObj,
        senderProfile: sender,
        groupDelivered
      });
    }

    // NORMAL MESSAGE OR DIRECT MESSAGE (DM)
    const newMsg = {
      id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      senderId: sender.id,
      senderUsername: sender.username || '@Wanderer',
      senderDisplayName: sender.displayName || 'Житель Пустоши',
      senderAvatarUrl: sender.avatarUrl || '',
      senderFrameId: sender.activeAvatarFrame || '',
      senderRole: sender.role || 'user',
      content: trimmedContent,
      timestamp: new Date().toISOString(),
      type: 'text',
      style: style || {
        customBgUrl: sender.customBgUrl,
        customBgEffect: sender.customBgEffect || 'none',
        customBgPosition: sender.customBgPosition || 'center'
      },
      isNuke: false,
      recipientId: recipientId || undefined,
      recipientUsername: recipientUsername || undefined,
      recipientDisplayName: recipientDisplayName || undefined
    };

    data.chatMessages.push(newMsg);
    if (data.chatMessages.length > 250) data.chatMessages.shift();

    data.lastUpdated = new Date().toISOString();
    saveData(data);

    res.json({
      success: true,
      message: newMsg,
      senderProfile: sender
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
}
app.post('/api/chat/send', handleChatSend);
app.post('/api/chat/messages', handleChatSend);
app.post('/api/chat/nuke', (req, res) => {
  req.body = { ...(req.body || {}), isNuke: true };
  return handleChatSend(req, res);
});

// Automatic announcement to community group when an event/collab/RP is published
/**
 * Where announcements go: topics marked in the bot panel ("📣 Ивенты" / "☢️ Ядерка") in every
 * group Pipka has seen. Without a marked topic: events go to the group's main chat, the nuke
 * to every topic Pipka may write in.
 */
function getAnnounceTargets(kind: 'events' | 'nuke'): NukeTarget[] {
  const topics = getLittlepipSettings().topics as Record<string, any>;
  const marked = Object.values(topics).filter(t => Array.isArray(t.announce) && t.announce.includes(kind));
  const groups = getPipGroups();
  const extra = process.env.TELEGRAM_GROUP_ID;
  const allGroups = [...groups];
  if (extra && !allGroups.some(g => String(g.chatId) === String(extra))) allGroups.push({ chatId: extra, title: extra, isForum: false, lastSeenAt: '' });
  if (marked.length) {
    const out: NukeTarget[] = [];
    for (const g of allGroups) {
      for (const t of marked) {
        if (String(t.threadId) === 'root' || !g.isForum) out.push({ chatId: g.chatId });
        else if (/^\d+$/.test(String(t.threadId))) out.push({ chatId: g.chatId, threadId: Number(t.threadId) });
      }
    }
    return out.filter((t, i, a) => a.findIndex(x => x.chatId === t.chatId && x.threadId === t.threadId) === i).slice(0, 10);
  }
  return kind === 'nuke' ? planNukeTargets(groups, topics, extra) : allGroups.map(g => ({ chatId: g.chatId }));
}

function announceButtons(label: string) {
  const url = process.env.MINI_APP_URL || process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  return url ? { reply_markup: { inline_keyboard: [[{ text: label, url }]] } } : {};
}

/** Sends a plain-text announcement (optionally with a picture) to the announce targets. */
async function postAnnouncement(kind: 'events' | 'nuke', text: string, options: { photoUrl?: string; button?: string } = {}): Promise<{ delivered: number; total: number }> {
  const targets = getAnnounceTargets(kind);
  let delivered = 0;
  for (const target of targets) {
    const base = { chat_id: target.chatId, ...(target.threadId ? { message_thread_id: target.threadId } : {}) };
    try {
      let result: any = null;
      if (options.photoUrl && text.length <= 1024) {
        result = await tgApi('sendPhoto', { ...base, photo: options.photoUrl, caption: text, ...announceButtons(options.button || 'Открыть DustTown RP') });
      }
      if (!result?.ok) {
        result = await tgApi('sendMessage', { ...base, text, disable_web_page_preview: true, ...announceButtons(options.button || 'Открыть DustTown RP') });
      }
      if (result?.ok) delivered++;
    } catch (_) {}
  }
  const discordSent = await sendDiscordPush(kind, text).catch(() => 0);
  if (discordSent) addBotLog('info', `${kind === 'nuke' ? '☢️ Ядерка' : '📣 Анонс'}: Discord-каналов ${discordSent}`);
  delivered += discordSent;
  addBotLog(delivered ? 'info' : 'error', targets.length
    ? `${kind === 'nuke' ? '☢️ Ядерка' : '📣 Анонс'}: доставлено ${delivered}/${targets.length + discordSent}`
    : `${kind === 'nuke' ? '☢️ Ядерка' : '📣 Анонс'}: Пипка ещё не видела ни одной группы — напишите что-нибудь в группе`);
  return { delivered, total: targets.length };
}

app.post('/api/littlepip/topics/announce', (req, res) => {
  const { threadId, kind, enabled } = req.body || {};
  if (!threadId || !['events', 'nuke'].includes(kind)) return res.status(400).json({ error: 'threadId и kind обязательны' });
  const settings = setTopicAnnounce(threadId, kind, Boolean(enabled));
  res.json({ success: true, settings: withoutTelegramBotToken(settings) });
});

app.post('/api/notify-group', async (req, res) => {
  try {
    const event = req.body?.event;
    if (!event) {
      return res.status(400).json({ error: 'Event object required' });
    }

    const text = formatEventAnnouncement(event);
    const label = event.type === 'planned_rp' ? 'Записаться на РП' : event.type === 'collab' ? 'Открыть событие' : 'Участвовать';
    const photoUrl = typeof event.bannerUrl === 'string' && event.bannerUrl.startsWith('http') ? event.bannerUrl : undefined;
    const { delivered, total } = await postAnnouncement('events', text, { photoUrl, button: label });
    if (!delivered) return res.status(502).json({ error: total ? 'Telegram не принял анонс' : 'Пипка ещё не видела группу' });
    res.json({ success: true });
  } catch (err: any) {
    addBotLog('error', `Ошибка отправки оповещения в группу: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

// Automatic announcement of attendance review & penalties to community group
app.post('/api/notify-completion', async (req, res) => {
  try {
    const { eventTitle, eventType, attendedUsernames, absentUsernames, rewardAmount, penaltyAmount } = req.body;
    const targetChat = process.env.TELEGRAM_GROUP_ID || '@DustTownCollective';
    const appUrl = process.env.APP_URL || 'https://t.me/DustTown_RP_bot/app';

    const typeLabel = eventType === 'collab'
      ? 'СОБЫТИЯ-КОЛЛАБОРАЦИИ'
      : eventType === 'planned_rp'
      ? 'РП-СЕССИИ'
      : 'ИВЕНТА';

    let text = `🏁 **ИТОГИ ${typeLabel}**\n\n` +
      `🏷 **Название:** ${eventTitle}\n\n`;

    if (attendedUsernames && attendedUsernames.length > 0) {
      text += `🎖 **Присутствовали (награда +${rewardAmount} ℰQ):**\n` +
        attendedUsernames.map((u: string) => `• ${u}`).join('\n') + '\n\n';
    } else {
      text += `🎖 **Присутствовали:** Никто не явился\n\n`;
    }

    if (absentUsernames && absentUsernames.length > 0) {
      text += `⚠️ **Не явились (ШТРАФ -${penaltyAmount} ℰQ):**\n` +
        absentUsernames.map((u: string) => `• ${u} (задолженность записана)`).join('\n') + '\n\n';
      text += `💡 *Напоминание: долг автоматически списывается/погашается при поступлении новых Эквиваксов на счёт.*`;
    }

    await postAnnouncement('events', text.replace(/\*\*/g, ''), { button: 'Открыть DustTown RP' });

    addBotLog('info', `Итоги и штрафы по «${eventTitle}» отправлены в группу ${targetChat}`);
    res.json({ success: true });
  } catch (err: any) {
    addBotLog('error', `Ошибка отправки итогов в группу: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

// Version & build info endpoint
app.get('/api/version', (req, res) => {
  const buildInfoPath = path.join(__dirname, 'build-version.json');
  let buildInfo = {
    version: '1.2.5',
    builtAt: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'production',
    appName: 'DustTown RP — Telegram Bot & Mini App'
  };
  if (fs.existsSync(buildInfoPath)) {
    try {
      buildInfo = JSON.parse(fs.readFileSync(buildInfoPath, 'utf-8'));
    } catch (e) {
      // ignore
    }
  }
  res.json({
    ...buildInfo,
    currentTime: new Date().toISOString(),
    telegramBot: isBotPolling ? 'active' : 'inactive',
    telegramBotConfigured: Boolean(TELEGRAM_BOT_TOKEN),
    port: PORT,
    persistence: {
      provider: firebaseConnected ? 'firebase' : 'local-json',
      configured: firebaseConfigured,
      healthy: firebaseHealthy,
      lastSyncedAt: firebaseLastSyncedAt,
      error: firebaseLastError ? 'Firebase sync failed; see server logs' : null
    }
  });
});


// ==========================================
// BLACKJACK ADMIN AI AGENT ENDPOINTS
// ==========================================

// Get Blackjack status & configuration
app.get('/api/blackjack/status', async (req, res) => {
  try {
    const config = loadBlackjackConfig();
    const moderation = loadModerationState();
    const wiki = await fetchBlackjackWikiDossier();

    const activeMutes = moderation.mutes.filter(m => m.status === 'active');
    const activeBans = moderation.bans.filter(b => b.status === 'active');
    const activeBotBlocks = moderation.botBlocks.filter(b => b.status === 'active');

    res.json({
      success: true,
      botName: 'Блэкджек (Project Horizons)',
      role: 'Офицер безопасности Стойла 99 / Шериф чата',
      config: withoutTelegramBotToken(config),
      stats: {
        activeMutesCount: activeMutes.length,
        activeBansCount: activeBans.length,
        activeBotBlocksCount: activeBotBlocks.length,
        auditLogsCount: moderation.auditLogs.length
      },
      wikiArticle: wiki
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get current Blacklist (mutes, bans, bot blocks)
app.get('/api/blackjack/blacklist', (req, res) => {
  try {
    const moderation = loadModerationState();
    const activeMutes = moderation.mutes.filter(m => m.status === 'active');
    const activeBans = moderation.bans.filter(b => b.status === 'active');
    const activeBotBlocks = moderation.botBlocks.filter(b => b.status === 'active');
    const formattedReport = generateBlacklistReport();

    res.json({
      success: true,
      activeMutes,
      activeBans,
      activeBotBlocks,
      auditLogs: moderation.auditLogs.slice(0, 50),
      formattedReport
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Execute natural language command or message to Blackjack
app.post('/api/blackjack/command', async (req, res) => {
  try {
    const { text, username, displayName, chatId, topicId } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Text prompt is required' });
    }

    const senderUser = username || '@MrWhitePio';
    const result = await handleBlackjackMessage({
      text,
      senderUsername: senderUser,
      senderDisplayName: displayName || senderUser,
      chatId,
      topicId
    });

    const moderation = loadModerationState();
    res.json({
      success: true,
      ...result,
      updatedModerationState: {
        activeMutes: moderation.mutes.filter(m => m.status === 'active'),
        activeBans: moderation.bans.filter(b => b.status === 'active'),
        activeBotBlocks: moderation.botBlocks.filter(b => b.status === 'active')
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Direct action: Mute
app.post('/api/blackjack/mute', (req, res) => {
  try {
    const { targetUser, adminUser, reason, durationMinutes } = req.body;
    if (!targetUser || !adminUser) {
      return res.status(400).json({ error: 'targetUser and adminUser are required' });
    }
    const record = issueMute(targetUser, adminUser, reason || 'Нарушение дисциплины', durationMinutes || 10);
    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Direct action: Unmute
app.post('/api/blackjack/unmute', (req, res) => {
  try {
    const { targetUser, adminUser, reason } = req.body;
    if (!targetUser || !reason) {
      return res.status(400).json({ error: 'targetUser and reason are required' });
    }
    const result = revokeMute(targetUser, adminUser || '@Admin', reason);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Direct action: Ban
app.post('/api/blackjack/ban', (req, res) => {
  try {
    const { targetUser, adminUser, reason } = req.body;
    if (!targetUser || !adminUser) {
      return res.status(400).json({ error: 'targetUser and adminUser are required' });
    }
    const record = issueBan(targetUser, adminUser, reason || 'Грубое нарушение правил');
    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Direct action: Unban
app.post('/api/blackjack/unban', (req, res) => {
  try {
    const { targetUser, adminUser, reason } = req.body;
    if (!targetUser || !reason) {
      return res.status(400).json({ error: 'targetUser and reason are required' });
    }
    const result = revokeBan(targetUser, adminUser || '@Admin', reason);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Direct action: Bot Block
app.post('/api/blackjack/bot-block', (req, res) => {
  try {
    const { targetUser, adminUser, reason } = req.body;
    if (!targetUser || !adminUser) {
      return res.status(400).json({ error: 'targetUser and adminUser are required' });
    }
    const record = blockBotActivity(targetUser, adminUser, reason || 'Нарушение правил использования бота');
    res.json({ success: true, record });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Direct action: Bot Unblock
app.post('/api/blackjack/bot-unblock', (req, res) => {
  try {
    const { targetUser, adminUser, reason } = req.body;
    if (!targetUser || !reason) {
      return res.status(400).json({ error: 'targetUser and reason are required' });
    }
    const result = unblockBotActivity(targetUser, adminUser || '@Admin', reason);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update config / topics
app.post('/api/blackjack/config', (req, res) => {
  try {
    const current = loadBlackjackConfig();
    const updated = {
      ...current,
      ...req.body,
      telegramBotToken: process.env.BLACKJACK_TELEGRAM_BOT_TOKEN || ''
    };
    saveBlackjackConfig(updated);
    res.json({ success: true, config: withoutTelegramBotToken(updated) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get reputations
app.get('/api/blackjack/reputation', (req, res) => {
  try {
    const reps = loadBlackjackReputations();
    res.json({ success: true, reputations: Object.values(reps) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to resolve numeric Telegram user ID from username
function resolveTelegramUserId(usernameOrTag: string): string | number | null {
  if (!usernameOrTag) return null;
  const raw = usernameOrTag.trim();
  const clean = raw.toLowerCase().replace(/^@/, '');
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  try {
    const data = getOrInitData();
    const profile = data.profiles.find((p: any) => {
      const u = (p.username || '').toLowerCase().replace(/^@/, '');
      const tId = String(p.telegramId || '').replace(/^tg_user_/, '');
      return u === clean || p.id === 'tg_user_' + clean || tId === clean;
    });
    if (profile) {
      if (profile.telegramId && /^\d+$/.test(String(profile.telegramId))) {
        return parseInt(String(profile.telegramId), 10);
      }
      if (profile.id && profile.id.startsWith('tg_user_')) {
        const idPart = profile.id.replace('tg_user_', '');
        if (/^\d+$/.test(idPart)) return parseInt(idPart, 10);
      }
    }
  } catch {
    // fallback
  }
  return null;
}

// Blackjack Bot Lifecycle Endpoints
app.get('/api/blackjack/bot/status', (req, res) => {
  try {
    const status = getBlackjackBotStatus();
    res.json({ success: true, ...status });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/blackjack/bot/start', async (req, res) => {
  try {
    const result = await startBlackjackPolling({ resolveUserId: resolveTelegramUserId });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/blackjack/bot/stop', (req, res) => {
  try {
    const result = stopBlackjackPolling();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/blackjack/bot/test', async (req, res) => {
  try {
    const result = await testBlackjackTelegramConnection();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Blackjack Topics Management (Read-Only / Active / Blocked by link or ID)
app.get('/api/blackjack/topics', (req, res) => {
  try {
    const cfg = loadBlackjackConfig();
    res.json({
      success: true,
      topics: cfg.topics || {},
      allowedTopicIds: cfg.allowedTopicIds,
      readOnlyTopicIds: cfg.readOnlyTopicIds,
      forbiddenTopicIds: cfg.forbiddenTopicIds
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/blackjack/topics/set', (req, res) => {
  try {
    const { inputLinkOrId, permission, title, notes } = req.body;
    if (!inputLinkOrId) return res.status(400).json({ error: 'Missing inputLinkOrId' });
    const result = setBlackjackTopic(inputLinkOrId, permission || 'read_write', title, notes);
    res.json({
      ...result,
      config: result.config ? withoutTelegramBotToken(result.config) : undefined
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/blackjack/topics/:threadId', (req, res) => {
  try {
    const updated = removeBlackjackTopic(req.params.threadId);
    res.json({ success: true, config: withoutTelegramBotToken(updated) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Blackjack Memory / Surveillance Logs
app.get('/api/blackjack/memory', (req, res) => {
  try {
    const memory = getBlackjackMemory();
    res.json({ success: true, memory });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/blackjack/memory/reset', (req, res) => {
  try {
    const { scope } = req.body;
    const result = resetBlackjackMemory(scope || '24h');
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/data', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const data = getOrInitData();
  if (announceEventsStartingSoon(data)) saveData(data);
  res.json(data);
});

// Sync or auto-register Mini App user from Telegram WebApp initData
app.post('/api/user/sync', (req, res) => {
  const tgUser = req.body?.tgUser;
  if (!tgUser || !tgUser.id) {
    const data = getOrInitData();
    return res.json({ success: true, profile: null, fullData: data });
  }

  const result = registerOrUpdateUser(tgUser);
  res.json({
    success: true,
    profile: result?.profile,
    fullData: result?.data || getOrInitData()
  });
});

// Owner only: Toggle or assign Admin rights
app.post('/api/admin/toggle', (req, res) => {
  const { requesterUsername, targetUsername, action, tags } = req.body;
  if (!requesterUsername || requesterUsername.toLowerCase() !== '@mrwhitepio') {
    return res.status(403).json({ error: 'Только Создатель (@MrWhitePio) может назначать администраторов' });
  }

  const data = getOrInitData();
  data.admins = data.admins || [];
  const formattedTarget = targetUsername.startsWith('@') ? targetUsername : `@${targetUsername}`;

  if (action === 'remove') {
    if (formattedTarget.toLowerCase() === '@mrwhitepio') {
      return res.status(400).json({ error: 'Нельзя снять права у Главного Создателя' });
    }
    data.admins = data.admins.filter((a: any) => a.username.toLowerCase() !== formattedTarget.toLowerCase());
  } else {
    const existing = data.admins.find((a: any) => a.username.toLowerCase() === formattedTarget.toLowerCase());
    if (existing) {
      existing.tags = tags || existing.tags || ['Администратор'];
    } else {
      data.admins.push({
        username: formattedTarget,
        tags: tags || ['Администратор'],
        addedAt: new Date().toISOString(),
        isMainCreator: formattedTarget.toLowerCase() === '@mrwhitepio'
      });
    }
  }

  if (action !== 'remove') {
    const grantedProfile = data.profiles.find((profile: any) => profile.username?.toLowerCase() === formattedTarget.toLowerCase());
    appendPipAnnouncement(data, {
      id: `notif_admin_${formattedTarget.toLowerCase()}`,
      type: 'new_admin',
      title: 'Назначен администратор',
      message: `Пипка сообщает: ${formattedTarget} получил права администратора Даст Таун.`,
      targetTab: 'profile',
      targetId: grantedProfile?.id || formattedTarget,
      iconEmoji: '🛡️'
    });
  }
  saveData(data);
  res.json({ success: true, admins: data.admins });
});

// Dedicated Profile Update Endpoint
app.post('/api/profile/update', async (req, res) => {
  try {
    const { userId, updates } = req.body;
    if (!userId || !updates) {
      return res.status(400).json({ error: 'Missing userId or updates' });
    }

    const data = getOrInitData();
    const profileIndex = data.profiles.findIndex(
      (p: any) => p.id === userId || (p.username && p.username.toLowerCase() === userId.toLowerCase())
    );

    if (profileIndex === -1) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    const current = data.profiles[profileIndex];
    data.profiles[profileIndex] = {
      ...current,
      ...updates,
      id: current.id,
      username: current.username
    };

    appendActivityLog(data, {
      userId: current.id,
      username: current.username,
      displayName: current.displayName,
      userAvatarUrl: updates.avatarUrl || current.avatarUrl,
      category: 'profile_update',
      title: 'Обновление профиля сталкера',
      description: `Сталкер ${current.username} обновил параметры профиля, гардероб или аватарку`,
      details: { targetName: current.displayName }
    });

    data.lastUpdated = new Date().toISOString();
    await saveData(data);
    if (firebaseConnected) {
      firebaseCloudStore.saveSingleProfile(data.profiles[profileIndex]).catch(() => {});
    }
    res.json({ success: true, profile: data.profiles[profileIndex], fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Real-Time Activity Log Feed
app.get('/api/activity-log', (req, res) => {
  try {
    const data = getOrInitData();
    res.json({ success: true, logs: data.activityLogs || [] });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Handshake: Join or Leave Event (Atomic server-verified transaction)
app.post('/api/handshake/join-event', (req, res) => {
  try {
    const { eventId, userId, username, action = 'join' } = req.body;
    if (!eventId || (!userId && !username)) {
      return res.status(400).json({ error: 'Missing eventId, userId, or username' });
    }

    const data = getOrInitData();
    data.events = data.events || [];
    const event = data.events.find((e: any) => e.id === eventId);
    if (!event) {
      return res.status(404).json({ error: 'Ивент не найден на сервере' });
    }

    event.participants = event.participants || [];
    const targetUsername = username || userId;
    const isJoined = event.participants.some(
      (p: string) => p.toLowerCase() === targetUsername.toLowerCase() || p === userId
    );

    const profile = data.profiles.find(
      (p: any) => p.id === userId || (p.username && p.username.toLowerCase() === targetUsername.toLowerCase())
    );

    let activityEntry = null;

    if (action === 'leave') {
      if (!isJoined) {
        return res.status(400).json({ error: 'Вы не зарегистрированы на этот ивент' });
      }
      event.participants = event.participants.filter(
        (p: string) => p.toLowerCase() !== targetUsername.toLowerCase() && p !== userId
      );

      activityEntry = appendActivityLog(data, {
        userId: profile?.id || userId,
        username: targetUsername,
        displayName: profile?.displayName || targetUsername,
        userAvatarUrl: profile?.avatarUrl,
        category: 'event_leave',
        title: 'Отказ от участия в вылазке',
        description: `Сталкер ${targetUsername} отозвал заявку на «${event.title}»`,
        details: { targetId: event.id, targetName: event.title }
      });
    } else {
      if (event.isCompleted) {
        return res.status(400).json({ error: 'Событие уже завершено' });
      }
      if (event.isPaused) {
        return res.status(400).json({ error: 'Регистрация на событие временно приостановлена' });
      }
      if (isJoined) {
        return res.status(400).json({ error: 'Вы уже зарегистрированы на этот ивент' });
      }

      event.participants.push(targetUsername);
      const reward = Number(event.rewardEquivaxes) || 0;

      if (profile && reward > 0) {
        if (!profile.isInfiniteEquivaxes && profile.username.toLowerCase() !== '@mrwhitepio') {
          profile.equivaxes = (profile.equivaxes || 0) + reward;
        }
        profile.transactions = profile.transactions || [];
        profile.transactions.unshift({
          id: 'tx_hs_join_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          userId: profile.id,
          amount: reward,
          type: event.type === 'planned_rp' ? 'income_rp' : 'income_event',
          title: `Регистрация (Handshake): ${event.title}`,
          description: 'Серверное подтверждение довольствия за запись',
          timestamp: new Date().toISOString(),
          balanceAfter: profile.equivaxes
        });
        if (event.type === 'planned_rp') {
          profile.plannedRpsAttended = (profile.plannedRpsAttended || 0) + 1;
        } else {
          profile.eventsAttended = (profile.eventsAttended || 0) + 1;
        }
      }

      activityEntry = appendActivityLog(data, {
        userId: profile?.id || userId,
        username: targetUsername,
        displayName: profile?.displayName || targetUsername,
        userAvatarUrl: profile?.avatarUrl,
        category: 'event_join',
        title: event.type === 'planned_rp' ? 'Запись на РП-сессию ⚔️' : 'Регистрация на Ивент 🎖️',
        description: `Сталкер ${targetUsername} подтвердил участие в «${event.title}» (+${reward} ℰQ)`,
        details: { amount: reward, targetId: event.id, targetName: event.title }
      });
    }

    data.lastUpdated = new Date().toISOString();
    saveData(data);

    res.json({
      success: true,
      handshakeId: activityEntry?.handshakeId || 'hs_' + Date.now(),
      event,
      updatedProfile: profile,
      fullData: data
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Handshake: Buy Item from Weekly Shop (Server verification and atomic funds deduction)
app.post('/api/handshake/buy-item', (req, res) => {
  try {
    const { itemId, userId, username } = req.body;
    if (!itemId || (!userId && !username)) {
      return res.status(400).json({ error: 'Missing itemId, userId, or username' });
    }

    const data = getOrInitData();
    data.weeklyShopItems = data.weeklyShopItems || [];
    const shopItem = data.weeklyShopItems.find((i: any) => i.id === itemId || i.itemId === itemId);
    if (!shopItem) {
      return res.status(404).json({ error: 'Товар не найден в торговом посту' });
    }

    const profile = data.profiles.find(
      (p: any) => p.id === userId || (p.username && p.username.toLowerCase() === username.toLowerCase())
    );
    if (!profile) {
      return res.status(404).json({ error: 'Профиль покупателя не найден' });
    }

    const isInfinite = profile.isInfiniteEquivaxes || profile.username.toLowerCase() === '@mrwhitepio';
    const price = Number(shopItem.price) || 0;

    if (!isInfinite && (profile.equivaxes || 0) < price) {
      return res.status(400).json({
        error: `Недостаточно Эквиваксов для покупки товара «${shopItem.name}». Требуется: ${price} ℰQ, у вас: ${profile.equivaxes || 0} ℰQ.`
      });
    }

    // Deduct price atomically
    if (!isInfinite) {
      profile.equivaxes = Math.max(0, (profile.equivaxes || 0) - price);
    }

    const invItem = {
      id: 'inv_hs_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      itemId: shopItem.itemId || shopItem.id,
      name: shopItem.name,
      photoUrl: shopItem.photoUrl,
      bgStyle: shopItem.bgStyle || '',
      textStyle: shopItem.textStyle || '',
      rarity: shopItem.rarity || 'common',
      type: shopItem.type || 'item',
      appliedValue: shopItem.appliedValue,
      acquiredAt: new Date().toISOString()
    };

    profile.inventory = [invItem, ...(profile.inventory || [])];
    // New customization catalog: a won/bought cosmetic is unlocked in the studio right away.
    const wonCosmetic = cosmeticById((invItem as any).appliedValue || (invItem as any).itemId);
    if (wonCosmetic) {
      const unlockField = COSMETIC_TABS.find(t => t.id === wonCosmetic.tab)!.unlockField;
      profile[unlockField] = Array.from(new Set([...(profile[unlockField] || []), wonCosmetic.id]));
    }
    profile.transactions = profile.transactions || [];
    profile.transactions.unshift({
      id: 'tx_hs_buy_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      userId: profile.id,
      amount: -price,
      type: 'expense_market',
      title: `Покупка: ${shopItem.name}`,
      description: 'Торговый пост Даст Таун (Handshake Verified)',
      timestamp: new Date().toISOString(),
      balanceAfter: profile.equivaxes
    });

    // Auto-unlock cosmetics for convenience
    if (shopItem.type === 'profile_theme' && shopItem.appliedValue) {
      profile.unlockedThemes = Array.from(new Set([...(profile.unlockedThemes || []), shopItem.appliedValue]));
    } else if (shopItem.type === 'avatar_frame' && shopItem.appliedValue) {
      profile.unlockedFrames = Array.from(new Set([...(profile.unlockedFrames || []), shopItem.appliedValue]));
    } else if (shopItem.type === 'profile_text_color' && shopItem.appliedValue) {
      profile.unlockedTextColors = Array.from(new Set([...(profile.unlockedTextColors || []), shopItem.appliedValue]));
    } else if (shopItem.type === 'profile_text_bg' && shopItem.appliedValue) {
      profile.unlockedTextBgs = Array.from(new Set([...(profile.unlockedTextBgs || []), shopItem.appliedValue]));
    }

    const logEntry = appendActivityLog(data, {
      userId: profile.id,
      username: profile.username,
      displayName: profile.displayName,
      userAvatarUrl: profile.avatarUrl,
      category: 'shop_purchase',
      title: 'Покупка в Торговом Посту 🛍️',
      description: `Сталкер ${profile.username} приобрёл «${shopItem.name}» за -${price} ℰQ`,
      details: { amount: -price, targetName: shopItem.name, targetId: shopItem.id, txType: 'expense_market' }
    });

    data.lastUpdated = new Date().toISOString();
    saveData(data);

    res.json({
      success: true,
      handshakeId: logEntry.handshakeId,
      updatedProfile: profile,
      item: invItem,
      fullData: data
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Handshake: Open Lootbox / Case (Server verification and atomic drop assignment)
app.post('/api/handshake/open-case', (req, res) => {
  try {
    const { caseId, userId, wonDef } = req.body;
    if (!caseId || !userId || !wonDef) {
      return res.status(400).json({ error: 'Missing caseId, userId, or wonDef' });
    }

    const data = getOrInitData();
    data.cases = data.cases || [];
    const caseBox = data.cases.find((c: any) => c.id === caseId);
    if (!caseBox) {
      return res.status(404).json({ error: 'Кейс не найден' });
    }

    const profile = data.profiles.find((p: any) => p.id === userId);
    if (!profile) {
      return res.status(404).json({ error: 'Профиль не найден' });
    }

    const isInfinite = profile.isInfiniteEquivaxes || profile.username.toLowerCase() === '@mrwhitepio';
    const price = Number(caseBox.price) || 0;

    if (!isInfinite && (profile.equivaxes || 0) < price) {
      return res.status(400).json({
        error: `Недостаточно Эквиваксов для открытия кейса «${caseBox.name}». Цена: ${price} ℰQ.`
      });
    }

    if (!isInfinite) {
      profile.equivaxes = Math.max(0, (profile.equivaxes || 0) - price);
    }

    const invItem = {
      id: 'inv_case_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      itemId: wonDef.id,
      name: wonDef.name,
      photoUrl: wonDef.photoUrl,
      bgStyle: wonDef.bgStyle,
      textStyle: wonDef.textStyle,
      rarity: wonDef.rarity,
      type: wonDef.type,
      appliedValue: wonDef.appliedValue,
      acquiredAt: new Date().toISOString()
    };

    profile.inventory = [invItem, ...(profile.inventory || [])];
    // New customization catalog: a won/bought cosmetic is unlocked in the studio right away.
    const wonCosmetic = cosmeticById((invItem as any).appliedValue || (invItem as any).itemId);
    if (wonCosmetic) {
      const unlockField = COSMETIC_TABS.find(t => t.id === wonCosmetic.tab)!.unlockField;
      profile[unlockField] = Array.from(new Set([...(profile[unlockField] || []), wonCosmetic.id]));
    }
    profile.transactions = profile.transactions || [];
    profile.transactions.unshift({
      id: 'tx_case_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      userId: profile.id,
      amount: -price,
      type: 'expense_case',
      title: `Открытие кейса: ${caseBox.name}`,
      description: `Получен предмет: ${wonDef.name} (${wonDef.rarity})`,
      timestamp: new Date().toISOString(),
      balanceAfter: profile.equivaxes
    });

    const logEntry = appendActivityLog(data, {
      userId: profile.id,
      username: profile.username,
      displayName: profile.displayName,
      userAvatarUrl: profile.avatarUrl,
      category: 'case_open',
      title: 'Открытие контейнера с лутом 📦',
      description: `Сталкер ${profile.username} открыл «${caseBox.name}» и получил «${wonDef.name}» (${wonDef.rarity.toUpperCase()})`,
      details: { amount: -price, targetName: wonDef.name, badge: wonDef.rarity }
    });

    data.lastUpdated = new Date().toISOString();
    saveData(data);

    res.json({
      success: true,
      handshakeId: logEntry.handshakeId,
      updatedProfile: profile,
      item: invItem,
      fullData: data
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Dedicated Event Join / Leave Endpoint
app.post('/api/events/join', (req, res) => {
  try {
    const { eventId, userId, username, action } = req.body;
    if (!eventId || (!userId && !username)) {
      return res.status(400).json({ error: 'Missing eventId, userId, or username' });
    }

    const data = getOrInitData();
    data.events = data.events || [];
    const eventIndex = data.events.findIndex((e: any) => e.id === eventId);
    if (eventIndex === -1) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const targetEvent = data.events[eventIndex];
    targetEvent.participants = targetEvent.participants || [];

    const targetUsername = username || userId;
    const isJoined = targetEvent.participants.some(
      (p: string) => p.toLowerCase() === targetUsername.toLowerCase() || p === userId
    );

    if (action === 'leave') {
      targetEvent.participants = targetEvent.participants.filter(
        (p: string) => p.toLowerCase() !== targetUsername.toLowerCase() && p !== userId
      );
    } else {
      if (!isJoined && !targetEvent.isCompleted && !targetEvent.isPaused) {
        targetEvent.participants.push(targetUsername);

        const reward = targetEvent.rewardEquivaxes || 0;
        const profile = data.profiles.find(
          (p: any) => p.id === userId || (p.username && p.username.toLowerCase() === targetUsername.toLowerCase())
        );
        if (profile && reward > 0) {
          if (!profile.isInfiniteEquivaxes && profile.username.toLowerCase() !== '@mrwhitepio') {
            profile.equivaxes += reward;
          }
          profile.transactions = profile.transactions || [];
          profile.transactions.unshift({
            id: 'tx_join_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            userId: profile.id,
            amount: reward,
            type: targetEvent.type === 'planned_rp' ? 'income_rp' : 'income_event',
            title: `Регистрация: ${targetEvent.title}`,
            description: 'Стартовое довольствие за запись на вылазку',
            timestamp: new Date().toISOString(),
            balanceAfter: profile.equivaxes
          });
          if (targetEvent.type === 'planned_rp') {
            profile.plannedRpsAttended = (profile.plannedRpsAttended || 0) + 1;
          } else {
            profile.eventsAttended = (profile.eventsAttended || 0) + 1;
          }
        }
      }
    }

    data.lastUpdated = new Date().toISOString();
    saveData(data);
    res.json({ success: true, event: targetEvent, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Dedicated Event Completion & Multi-player Reward Distribution Endpoint
app.post('/api/events/complete', (req, res) => {
  try {
    const { outcome } = req.body;
    if (!outcome || !outcome.eventId) {
      return res.status(400).json({ error: 'Missing outcome or eventId' });
    }

    const data = getOrInitData();
    data.events = data.events || [];
    const event = data.events.find((e: any) => e.id === outcome.eventId);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    event.isCompleted = true;
    event.completedAt = new Date().toISOString();

    const attendedSet = new Set((outcome.attendedUserIds || []).map((x: string) => x.toLowerCase()));
    const absentSet = new Set((outcome.absentUserIds || []).map((x: string) => x.toLowerCase()));
    const rewardAmount = Number(outcome.rewardAmount) || 0;
    const penaltyAmount = Number(outcome.penaltyAmount) || 0;
    const isPlannedRp = event.type === 'planned_rp';

    data.profiles.forEach((p: any) => {
      const idMatch = p.id && (attendedSet.has(p.id.toLowerCase()) || absentSet.has(p.id.toLowerCase()));
      const usernameMatch = p.username && (attendedSet.has(p.username.toLowerCase()) || absentSet.has(p.username.toLowerCase()));
      
      const isAttended = (p.id && attendedSet.has(p.id.toLowerCase())) || (p.username && attendedSet.has(p.username.toLowerCase()));
      const isAbsent = (p.id && absentSet.has(p.id.toLowerCase())) || (p.username && absentSet.has(p.username.toLowerCase()));

      if (!isAttended && !isAbsent) return;

      p.transactions = p.transactions || [];
      const isInfinite = p.isInfiniteEquivaxes || p.username?.toLowerCase() === '@mrwhitepio';

      if (isAttended) {
        if (!isInfinite && rewardAmount > 0) {
          p.equivaxes = (p.equivaxes || 0) + rewardAmount;
        }
        if (rewardAmount > 0) {
          p.transactions.unshift({
            id: 'tx_comp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            userId: p.id,
            amount: rewardAmount,
            type: isPlannedRp ? 'income_rp' : 'income_event',
            title: `Завершение: ${event.title}`,
            description: 'Успешное участие в миссии Даст Таун',
            timestamp: new Date().toISOString(),
            balanceAfter: p.equivaxes
          });
        }
        if (isPlannedRp) {
          p.plannedRpsAttended = (p.plannedRpsAttended || 0) + 1;
        } else {
          p.eventsAttended = (p.eventsAttended || 0) + 1;
        }
      } else if (isAbsent) {
        if (!isInfinite && penaltyAmount > 0) {
          p.equivaxes = (p.equivaxes || 0) - penaltyAmount;
        }
        if (penaltyAmount > 0) {
          p.transactions.unshift({
            id: 'tx_pen_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            userId: p.id,
            amount: -penaltyAmount,
            type: 'expense_penalty',
            title: `Штраф за неявку: ${event.title}`,
            description: 'Неявка на зарегистрированное мероприятие',
            timestamp: new Date().toISOString(),
            balanceAfter: p.equivaxes
          });
        }
      }
    });

    data.lastUpdated = new Date().toISOString();
    appendActivityLog(data, {
      username: '@DustTownBot',
      displayName: 'Штаб Даст Таун',
      category: 'event_complete',
      title: 'Ивент успешно завершён 🏆',
      description: `Подведены итоги «${event.title}»: ${attendedSet.size} участников получили награду (+${rewardAmount} ℰQ)`,
      details: { amount: rewardAmount, targetId: event.id, targetName: event.title }
    });
    saveData(data);
    res.json({ success: true, event, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Dedicated Artworks Endpoints for atomic sync & tip redistribution
app.post('/api/artworks/add', (req, res) => {
  try {
    const { artwork } = req.body;
    if (!artwork || !artwork.id || !artwork.imageUrl) {
      return res.status(400).json({ error: 'Missing artwork data' });
    }
    const data = getOrInitData();
    data.artworks = data.artworks || [];
    const existingIndex = data.artworks.findIndex((a: any) => a.id === artwork.id);
    if (existingIndex >= 0) {
      data.artworks[existingIndex] = { ...data.artworks[existingIndex], ...artwork };
    } else {
      data.artworks.unshift(artwork);
    }
    appendActivityLog(data, {
      userId: artwork.artistUsername,
      username: artwork.artistUsername,
      displayName: artwork.artistName,
      userAvatarUrl: artwork.artistAvatarUrl,
      category: 'art_publish',
      title: 'Новый авторский арт в Галерее 🎨',
      description: `Художник ${artwork.artistUsername} опубликовал арт «${artwork.title}»`,
      details: { targetId: artwork.id, targetName: artwork.title }
    });
    data.lastUpdated = new Date().toISOString();
    saveData(data);
    res.json({ success: true, artwork, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/artworks/like', (req, res) => {
  try {
    const { artId, userId } = req.body;
    if (!artId || !userId) {
      return res.status(400).json({ error: 'Missing artId or userId' });
    }
    const data = getOrInitData();
    data.artworks = data.artworks || [];
    const art = data.artworks.find((a: any) => a.id === artId);
    if (!art) {
      return res.status(404).json({ error: 'Artwork not found' });
    }
    art.likedByUserIds = art.likedByUserIds || [];
    const isLiked = art.likedByUserIds.includes(userId);
    if (isLiked) {
      art.likedByUserIds = art.likedByUserIds.filter((id: string) => id !== userId);
      art.likesCount = Math.max(0, (art.likesCount || 1) - 1);
    } else {
      art.likedByUserIds.push(userId);
      art.likesCount = (art.likesCount || 0) + 1;
    }
    data.lastUpdated = new Date().toISOString();
    saveData(data);
    res.json({ success: true, art, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/artworks/tip', (req, res) => {
  try {
    const { artId, senderId, senderUsername, amount } = req.body;
    if (!artId || !senderId || !amount || amount <= 0) {
      return res.status(400).json({ error: 'Invalid tip parameters' });
    }
    const data = getOrInitData();
    data.artworks = data.artworks || [];
    const art = data.artworks.find((a: any) => a.id === artId);
    if (!art) {
      return res.status(404).json({ error: 'Artwork not found' });
    }

    const sender = data.profiles.find((p: any) => p.id === senderId || (p.username && p.username.toLowerCase() === senderUsername?.toLowerCase()));
    if (!sender) {
      return res.status(404).json({ error: 'Sender not found' });
    }

    if (!sender.isInfiniteEquivaxes && sender.username?.toLowerCase() !== '@mrwhitepio') {
      if ((sender.equivaxes || 0) < amount) {
        return res.status(400).json({ error: 'Insufficient funds' });
      }
      sender.equivaxes -= amount;
    }

    sender.transactions = sender.transactions || [];
    sender.transactions.unshift({
      id: 'tx_tip_out_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      userId: sender.id,
      amount: -amount,
      type: 'expense_art_tip',
      title: 'Чаевые художнику',
      description: `Поддержка автора ${art.artistUsername} за работу «${art.title}»`,
      timestamp: new Date().toISOString(),
      balanceAfter: sender.equivaxes
    });

    // Credit author / artist if found in profiles
    const artist = data.profiles.find((p: any) =>
      p.username?.toLowerCase() === art.artistUsername?.toLowerCase() ||
      p.displayName?.toLowerCase() === art.artistName?.toLowerCase()
    );
    if (artist) {
      if (!artist.isInfiniteEquivaxes && artist.username?.toLowerCase() !== '@mrwhitepio') {
        artist.equivaxes = (artist.equivaxes || 0) + amount;
      }
      artist.transactions = artist.transactions || [];
      artist.transactions.unshift({
        id: 'tx_tip_in_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        userId: artist.id,
        amount: +amount,
        type: 'income_art_tip',
        title: 'Чаевые за авторский арт',
        description: `От сталкера ${senderUsername || sender.username} за арт «${art.title}»`,
        timestamp: new Date().toISOString(),
        balanceAfter: artist.equivaxes
      });
    }

    art.tipsReceived = (art.tipsReceived || 0) + amount;
    appendActivityLog(data, {
      userId: sender.id,
      username: sender.username,
      displayName: sender.displayName,
      userAvatarUrl: sender.avatarUrl,
      category: 'art_tip',
      title: 'Чаевые художнику 💸',
      description: `Сталкер ${sender.username} отправил +${amount} ℰQ автору ${art.artistUsername} за арт «${art.title}»`,
      details: { amount, targetId: art.id, targetName: art.title }
    });
    data.lastUpdated = new Date().toISOString();
    saveData(data);
    res.json({ success: true, art, fullData: data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Self-Healing Restore Endpoint (revives players/events if server had a cold start)
app.post('/api/data/restore', (req, res) => {
  try {
    const current = getOrInitData();
    const incoming = req.body;

    if (incoming && typeof incoming === 'object') {
      const mergedData = { ...current } as Record<string, any>;
      const collectionKeys = [
        'profiles', 'admins', 'characters', 'events', 'awards', 'cases', 'caseItems',
        'weeklyShopItems', 'auctionListings', 'preReleasePosts', 'achievements',
        'factions', 'artworks', 'activityLogs', 'notifications', 'botVersions', 'chatMessages'
      ];

      for (const key of collectionKeys) {
        const currentItems = Array.isArray(current[key]) ? current[key] : [];
        const incomingItems = Array.isArray(incoming[key]) ? incoming[key] : [];
        const mergedItems = [...currentItems];
        const identities = new Set(currentItems.map((item: any) =>
          item?.id ?? item?.username ?? item?.version ?? JSON.stringify(item)
        ));

        for (const item of incomingItems) {
          const identity = item?.id ?? item?.username ?? item?.version ?? JSON.stringify(item);
          if (!identities.has(identity)) {
            identities.add(identity);
            mergedItems.push(item);
          }
        }
        mergedData[key] = mergedItems;
      }

      if (!mergedData.nukeAlert && incoming.nukeAlert?.expiresAt > Date.now()) {
        mergedData.nukeAlert = incoming.nukeAlert;
      }
      mergedData.lastUpdated = new Date().toISOString();

      saveData(mergedData);
      return res.json({ success: true, restored: true, count: mergedData.profiles.length });
    }
    res.status(400).json({ error: 'Invalid body' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

const PROFILE_SERVER_OWNED_FIELDS = [
  'displayName', 'avatarUrl', 'bio', 'activeThemeId', 'activeTextColor', 'activeTextBg', 'activeAvatarFrame',
  'activeFrameId', 'activeCardFrame', 'customBgUrl', 'customBgEffect', 'customBgPosition', 'avatarFitMode',
  'avatarZoom', 'avatarOffsetX', 'avatarOffsetY', 'unlockedThemes', 'unlockedFrames', 'unlockedCardFrames',
  'unlockedTextColors', 'unlockedTextBgs', 'hasVip', 'preReleaseFromRelic', 'loginPlatform', 'discordUsername',
  'telegramId', 'lastWheelSpinAt', 'wheelHistory', 'lastLoginAt'
];

app.post('/api/data', (req, res) => {
  try {
    const current = getOrInitData();
    const incoming = req.body;

    if (incoming && typeof incoming === 'object') {
      // 1. Merge profiles: never drop any existing profile, update fields from incoming
      const profileMap = new Map();
      (current.profiles || []).forEach((p: any) => profileMap.set(p.id, p));

      (incoming.profiles || []).forEach((inc: any) => {
        const existing = profileMap.get(inc.id);
        if (!existing) {
          profileMap.set(inc.id, inc);
        } else {
          // Identity and cosmetics change only through server endpoints (profile update, cases,
          // wheel, shop). A stale copy of someone's profile in another player's browser must not
          // overwrite them — that is how saved customization kept disappearing.
          const guarded: Record<string, unknown> = {};
          for (const key of PROFILE_SERVER_OWNED_FIELDS) {
            if (existing[key] !== undefined) guarded[key] = existing[key];
          }
          profileMap.set(inc.id, {
            ...existing,
            ...inc,
            ...guarded,
            pinnedArts: inc.pinnedArts || existing.pinnedArts,
            equivaxes: typeof inc.equivaxes === 'number' ? inc.equivaxes : existing.equivaxes,
            transactions: (inc.transactions && inc.transactions.length >= (existing.transactions?.length || 0))
              ? inc.transactions
              : existing.transactions
          });
        }
      });

      // 2. Merge events: union participants for each event
      const eventMap = new Map();
      (current.events || []).forEach((e: any) => eventMap.set(e.id, e));

      (incoming.events || []).forEach((incEv: any) => {
        const existingEv = eventMap.get(incEv.id);
        if (!existingEv) {
          eventMap.set(incEv.id, incEv);
        } else {
          const mergedParticipants = Array.from(
            new Set([...(existingEv.participants || []), ...(incEv.participants || [])])
          );
          eventMap.set(incEv.id, {
            ...existingEv,
            ...incEv,
            participants: mergedParticipants,
            isCompleted: existingEv.isCompleted || incEv.isCompleted
          });
        }
      });

      // 3. Merge other collections
      const charMap = new Map();
      (current.characters || []).forEach((c: any) => charMap.set(c.id, c));
      (incoming.characters || []).forEach((c: any) => charMap.set(c.id, c));

      const artMap = new Map();
      (current.artworks || []).forEach((a: any) => artMap.set(a.id, a));
      (incoming.artworks || []).forEach((a: any) => artMap.set(a.id, a));

      const factionMap = new Map();
      (current.factions || []).forEach((f: any) => factionMap.set(f.id, f));
      (incoming.factions || []).forEach((f: any) => factionMap.set(f.id, f));

      const auctionMap = new Map();
      (current.auctionListings || []).forEach((a: any) => auctionMap.set(a.id, a));
      (incoming.auctionListings || []).forEach((a: any) => auctionMap.set(a.id, a));

      const mergedData = {
        ...current,
        ...incoming,
        profiles: Array.from(profileMap.values()),
        events: Array.from(eventMap.values()),
        characters: Array.from(charMap.values()),
        artworks: Array.from(artMap.values()),
        factions: Array.from(factionMap.values()),
        auctionListings: Array.from(auctionMap.values()),
        notifications: Array.from(new Map([
          ...(current.notifications || []),
          ...(incoming.notifications || [])
        ].map((notification: any) => [notification.id, notification])).values())
          .sort((left: any, right: any) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime())
          .slice(0, 150),
        lastUpdated: new Date().toISOString()
      };

      announceNewStateRecords(current, mergedData);
      saveData(mergedData);
      return res.json({ success: true, count: mergedData.profiles.length, lastUpdated: mergedData.lastUpdated });
    }
    res.status(400).json({ error: 'Invalid state body' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Production polling is started from startServer; local development stays disconnected by default.

// Mount Vite or serve static
async function startServer() {
  // Keep the event loop alive while Firebase starts up: a Firestore call that waits on
  // unref'd timers otherwise lets Node exit silently ("Application exited early" on Render).
  const startupHold = setInterval(() => undefined, 1000);
  try {
    await Promise.race([
      initializeFirebasePersistence(),
      new Promise(resolve => setTimeout(() => {
        console.warn('[Persistence] Firebase startup is taking longer than 45s; continuing, sync keeps running in the background');
        resolve(undefined);
      }, 45000))
    ]);
  } finally {
    clearInterval(startupHold);
  }

  try {
    const seeded = getOrInitData();
    if (seedDefaultCases(seeded)) {
      saveData(seeded);
      console.info('[Cases] Default cases added');
    }
  } catch (err: any) {
    console.warn('[Cases] Could not add default cases:', err?.message || err);
  }

  const distDir = path.join(__dirname, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  const hasBuiltDist = fs.existsSync(indexHtmlPath);

  // On Render or in production: if built static assets exist, serve from dist/ directly
  const isExplicitDev = process.env.NODE_ENV === 'development';
  if (hasBuiltDist && !isExplicitDev) {
    // Cache immutable hashed assets
    app.use('/assets', express.static(path.join(distDir, 'assets'), {
      maxAge: '1y',
      immutable: true
    }));

    // Static files with no-cache for HTML files
    app.use(express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html') || filePath.endsWith('.json')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      }
    }));

    // SPA fallback: always serve index.html with NO-CACHE headers so updates appear immediately
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(indexHtmlPath, (err) => {
        if (err) {
          next(err);
        }
      });
    });
  } else {
    // Development or missing dist: mount Vite dev server in middleware mode
    try {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa'
      });
      app.use(vite.middlewares);
    } catch (err) {
      console.error('Failed to create Vite server, checking for dist fallback:', err);
      if (hasBuiltDist) {
        app.use(express.static(distDir));
        app.get('*', (req, res, next) => {
          if (req.path.startsWith('/api')) return next();
          res.sendFile(indexHtmlPath, (sendErr) => {
            if (sendErr) next(sendErr);
          });
        });
      } else {
        // Fallback root HTML response if neither is available
        app.get('*', (req, res, next) => {
          if (req.path.startsWith('/api')) return next();
          const devIndex = path.join(__dirname, 'index.html');
          if (fs.existsSync(devIndex)) {
            res.sendFile(devIndex);
          } else {
            res.status(500).send('Building application, please refresh in a few seconds...');
          }
        });
      }
    }
  }

  app.listen(PORT, () => {
    console.log(`DustTown RP Server running on http://localhost:${PORT}`);
    logEnvironmentSummary();
    startRenderKeepAlive();
    const isRenderOrProd = process.env.RENDER === 'true' || process.env.NODE_ENV === 'production' || process.env.AUTOSTART_BOTS === 'true';
    if (isRenderOrProd) {
      console.log('🚀 Running in production/Render environment: starting Telegram Polling workers for BOTH bots...');
      const pipToken = getTelegramBotToken();
      if (pipToken) {
        void startBotWithRetry('Littlepip', () => startTelegramPolling());
      } else {
        console.warn('⚠️ TELEGRAM_BOT_TOKEN not provided, Littlepip bot will wait for token.');
      }
      void startBotWithRetry('Blackjack', () => startBlackjackPolling({ resolveUserId: resolveTelegramUserId }));
      void startDiscordBot();
      // Once the bots are up: give every profile still on the default picture its platform avatar.
      setTimeout(() => {
        for (const p of (getOrInitData().profiles || [])) {
          if (p?.id && isDefaultAvatar(p.avatarUrl)) void assignPlatformAvatar(p.id).catch(() => {});
        }
      }, 20000);
    } else {
      console.log('ℹ️ Running in preview: Telegram Bot Polling idle (Can be toggled via Admin Panel)');
    }
  });
}

/**
 * Render free web services sleep after ~15 minutes without inbound HTTP traffic, and a
 * sleeping container also stops Telegram long-polling, so the bots go silent until
 * someone opens the Mini App. Pinging our own public URL counts as inbound traffic.
 */
function startRenderKeepAlive() {
  const baseUrl = (process.env.KEEPALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  if (!baseUrl || process.env.DISABLE_KEEPALIVE === 'true') {
    console.log('ℹ️ Keep-alive disabled (no RENDER_EXTERNAL_URL / KEEPALIVE_URL).');
    return;
  }
  const intervalMs = 10 * 60 * 1000;
  const ping = async () => {
    try {
      const res = await fetch(`${baseUrl}/api/version`, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) serverLog('KeepAlive', 'warn', `Ping ${baseUrl} returned ${res.status}`);
    } catch (err: any) {
      serverLog('KeepAlive', 'warn', `Ping ${baseUrl} failed: ${err.message}`);
    }
  };
  setInterval(ping, intervalMs).unref?.();
  serverLog('KeepAlive', 'info', `Pinging ${baseUrl}/api/version every 10 min so Render does not put the bots to sleep`);
}

startServer();
