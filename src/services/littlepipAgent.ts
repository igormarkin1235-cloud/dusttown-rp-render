/**
 * LITTLEPIP AI AGENT — DustTown Collective RP (Fallout: Equestria)
 * 
 * Персонаж: Литлпип (Littlepip / Пипка / Литка / Лилька)
 * Источник лора: https://falloutequestria.fandom.com/ru/wiki/%D0%9B%D0%B8%D1%82%D0%BB%D0%BF%D0%B8%D0%BF
 * 
 * Характер:
 * • Временами дерзкая, сочная, может выругаться к месту
 * • Легкий флирт (к создателю и админам шанс флирта выше)
 * • Нейтрально-любознательная, обожает совать нос в тайны
 * • Упоминает друзей (Хомэйдж, Каламити, СтилХувз, Вельвет, Ксенит)
 * • Эмпатия: поддержит и утешит, если всё плохо
 * • Реакция на давление: может сагрессировать, осадить или обидеться
 * • Система памяти и репутации игроков (/pip_rep, /pip_top)
 * • Знание популярных мемов и анекдотов
 */

import fs from 'fs';
import path from 'path';
import { generateGeminiText, hasGeminiKey } from './geminiClient';
import {
  FALLOUT_EQUISTRIA_FORUM_URL,
  LITTLEPIP_FANDOM_PAGE_URL,
  formatFalloutEquestriaReferences,
  searchFalloutEquestriaWiki,
  shouldSearchFalloutEquestriaWiki
} from './falloutEquestriaWiki';
import {
  checkTopicPermissions,
  setTopicConfig,
  getLittlepipSettings,
  parseTelegramTopicLink,
  TopicPermission
} from './littlepipConfig';
import {
  getLittlepipMemory,
  rememberLearnedKnowledge,
  recordDialogueMessage,
  getKnowledgeContextForPrompt
} from './littlepipMemory';
import { getLittlepipLorePromptContext } from './littlepipDossier';
import {
  evaluateMessageReputation,
  formatReputationPromptContext,
  generateReputationReport,
  getReputationLeaderboard,
  getPlayerReputation
} from './littlepipReputation';
import {
  getMemeQuotesPromptGuidance,
  getRandomAnecdote
} from './littlepipMemesQuotes';
import { checkMessageForViolations, CHANNEL_RULES } from './rulesModerator';
import { summonBlackjackForViolation, hasBlackjackMention, isModerationCommand } from './blackjackAgent';
import { getPlayerRestrictions } from './blackjackModeration';
import { isAuthorizedBlackjackAdmin } from './blackjackConfig';
import {
  extractLittlepipMemeTag,
  isMemeExplicitlyRequested,
  getLittlepipMemeCatalog,
  LittlepipMeme
} from './littlepipMemes';
import { adjustBond, bondTier, evaluateBondMessage, formatBondPrompt, getAllBonds, getBond } from './botBond';
import { archiveTopicMessage } from './topicArchive';
import { getBotIdentity, isBot } from './botRegistry';
import { extractMemeQuery, findMemeForQuery, randomLocalMeme } from './memeSearch';

// Стабильный стек моделей
export const LITTLEPIP_GEMINI_MODEL = 'gemini-3.8-flash';

// ==========================================
// 1. ТИПЫ И ИНТЕРФЕЙСЫ
// ==========================================

export type AgentMode = 'chat' | 'support';

export interface ChatAdminInfo {
  userId: number | string;
  username?: string;
  displayName: string;
  isOwner: boolean;
  customTitle?: string;
}

export interface ChatBinding {
  chatId: number | string;
  threadId?: number;
  mode: AgentMode;
  isActive: boolean;
  activatedAt: string;
  lastInteractionAt: string;
  lastUser?: string;
}

export interface LittlepipState {
  bindings: Record<string, ChatBinding>;
  totalMessagesProcessed: number;
  lastActiveAt: string;
}

// ==========================================
// 2. ХРАНЕНИЕ СОСТОЯНИЯ ПРИВЯЗОК
// ==========================================

const STATE_FILE = path.join(process.cwd(), '.littlepip_state.json');

function loadState(): LittlepipState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const content = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed.bindings === 'object') {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('[Littlepip] Не удалось прочитать .littlepip_state.json, используем дефолт');
  }
  return {
    bindings: {},
    totalMessagesProcessed: 0,
    lastActiveAt: new Date().toISOString()
  };
}

function saveState(state: LittlepipState): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (e) {
    console.error('[Littlepip] Ошибка сохранения .littlepip_state.json:', e);
  }
}

let agentState: LittlepipState = loadState();

/** Re-read the state file (after it was restored from Firebase on boot). */
export function reloadLittlepipState(): void {
  agentState = loadState();
}

export interface LittlepipConversationMessage {
  username: string;
  text: string;
  timestamp: number;
  isAssistant?: boolean;
}

const recentConversations = new Map<string, LittlepipConversationMessage[]>();
const lastMemeSentAt = new Map<string, number>();
const LITTLEPIP_MEME_COOLDOWN_MS = 3 * 60 * 1000;

export function parseLittlepipCommand(text: string): string | null {
  const firstToken = text.trim().split(/\s+/, 1)[0] || '';
  const match = firstToken.match(/^\/([a-z0-9_]+)(?:@[a-z0-9_]+)?$/i);
  return match?.[1].toLowerCase() || null;
}

function isChannelRulesRequest(text: string, command: string | null): boolean {
  return command === 'rules' || /(?:^|[^\p{L}\p{N}_])(?:правил\p{L}*|что запрещен\p{L}*|что нельзя|за что бан)(?=$|[^\p{L}\p{N}_])/iu.test(text);
}

/** Text of the rules as Pipka read them in the rules topic (newest posts first). */
export function getRulesFromTopics(): { text: string; topicTitle: string } | null {
  const items = getLittlepipMemory().learnedKnowledge
    .filter(i => /правил/i.test(i.topicTitle || ''))
    .sort((a, b) => b.timestamp - a.timestamp);
  if (!items.length) return null;
  const topicTitle = items[0].topicTitle;
  // A post that already holds the whole list (3+ numbered lines): the newest one wins,
  // so an edited rules post replaces the old version.
  const fullList = items.find(i => i.topicTitle === topicTitle && (i.content.match(/(^|\n)\s*\S{0,3}\s*\d{1,2}\s*[.)]/g) || []).length >= 3);
  if (fullList) return { text: fullList.content.trim().slice(0, 6000), topicTitle };
  // Otherwise: oldest first inside the topic so numbering reads naturally; cap the size.
  const text = items.filter(i => i.topicTitle === topicTitle).slice(0, 12).reverse().map(i => i.content.trim()).join('\n\n').slice(0, 6000);
  return { text, topicTitle };
}

/** Finds "N." / "N)" / "Правило N" in the rules text and returns that rule with its lines. */
export function extractRule(rulesText: string, n: number): string | null {
  const lines = rulesText.split('\n');
  const start = (l: string, k: number) => new RegExp(`^\\s*(?:[^\\p{L}\\p{N}\\s]{0,3}\\s*)?(?:правило\\s*)?(?:№\\s*)?${k}(?:\\s*[.)\\-:—]|\\s+(?=\\p{L}))`, 'iu').test(l);
  const i = lines.findIndex(l => start(l, n));
  if (i < 0) return null;
  const out = [lines[i].trim()];
  for (let j = i + 1; j < lines.length && out.length < 8; j++) {
    if (/^\s*(?:[^\p{L}\p{N}\s]{0,3}\s*)?(?:правило\s*)?(?:№\s*)?\d+(?:\s*[.)\-:—]|\s+(?=\p{L}))/iu.test(lines[j])) break;
    if (lines[j].trim()) out.push(lines[j].trim());
  }
  return out.join('\n');
}

function buildChannelRulesReply(question = ''): string {
  const fromTopic = getRulesFromTopics();
  const n = Number((question.match(/правил\p{L}*\s*(?:№\s*)?(\d{1,2})|(\d{1,2})\s*(?:-?е|-?ое)?\s*правил/iu) || [])[1] || (question.match(/(\d{1,2})\s*(?:-?е|-?ое)?\s*правил/iu) || [])[1] || 0);
  if (fromTopic) {
    if (n) {
      const rule = extractRule(fromTopic.text, n);
      if (rule) return `📜 Правило ${n} (из «${fromTopic.topicTitle}»):\n\n${rule}`;
      return `📜 Не нашла правило ${n} во вкладке «${fromTopic.topicTitle}». Вот что там написано:\n\n${fromTopic.text.slice(0, 3500)}`;
    }
    return `📜 Правила (из «${fromTopic.topicTitle}»):\n\n${fromTopic.text.slice(0, 3800)}`;
  }
  if (n) {
    const rule = CHANNEL_RULES.find(r => r.number === n);
    if (rule) return `📜 Правило ${n}: ${rule.description}`;
  }
  return `🔣 **Правила Telegram-группы DustTown** 🔣\n\n` +
    CHANNEL_RULES.map(rule => `${rule.number}. ${rule.description}`).join('\n\n');
}

export function getRecentLittlepipMessages(
  chatId: number | string,
  threadId?: number
): LittlepipConversationMessage[] {
  const storedMessages = getLittlepipMemory().recentDialogues
    .filter(message =>
      String(message.chatId) === String(chatId) &&
      String(message.threadId || 'root') === String(threadId || 'root')
    )
    .slice(-10)
    .map(message => ({
      username: message.username,
      text: message.text,
      timestamp: message.timestamp,
      isAssistant: message.username.includes('Литлпип')
    }));
  if (storedMessages.length > 0) return storedMessages;
  return [...(recentConversations.get(getBindingKey(chatId, threadId)) || [])];
}

export function resetRecentLittlepipMessages(scope: '24h' | '3d' | 'all'): void {
  if (scope === 'all') {
    recentConversations.clear();
    return;
  }

  const duration = scope === '24h' ? 24 * 60 * 60 * 1000 : 3 * 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - duration;
  for (const [key, messages] of recentConversations) {
    const retained = messages.filter(message => message.timestamp < cutoff);
    if (retained.length) recentConversations.set(key, retained);
    else recentConversations.delete(key);
  }
}

/** Blackjack's messages go into Pipka's recent history so she knows what was said. */
export function rememberPeerBotMessage(chatId: number | string, threadId: number | undefined, username: string, text: string): void {
  rememberConversationMessage(chatId, threadId, username, text);
  recordDialogueMessage(chatId, threadId || 'root', username, text);
}

// Live Mini App facts (set by the server) for questions about the app.
let appContextProvider: ((userId: string | number, username: string) => string) | null = null;
export function setLittlepipAppContextProvider(fn: ((userId: string | number, username: string) => string) | null): void {
  appContextProvider = fn;
}
const APP_QUESTION = /(прилож|мини.?ап|mini.?app|ссылк|ивент|событ|\bрп\b|рп-|сесси|кейс|лут|тем[аыуе]\b|рамк|цвет ник|фон|барабан|колес|рулет|реликт|пред.?релиз|vip|вип|магазин|аукцион|фракци|анкет|арт|ядерк|эквивакс|ℰq|\beq\b|баланс|репутац|отношени|стат[аи]|уровень|профил|функци|что умеет|как .*(открыть|купить|получить))/iu;
export function isAppQuestion(text: string): boolean {
  return APP_QUESTION.test(text || '');
}

function rememberConversationMessage(
  chatId: number | string,
  threadId: number | undefined,
  username: string,
  text: string,
  isAssistant = false
): void {
  if (!text || text.startsWith('/')) return;
  const key = getBindingKey(chatId, threadId);
  const messages = recentConversations.get(key) || [];
  messages.push({ username, text, timestamp: Date.now(), isAssistant });
  recentConversations.set(key, messages.slice(-10));
}

export function getBindingKey(chatId: number | string, threadId?: number): string {
  return `${chatId}:${threadId || 'root'}`;
}

export function bindTopic(chatId: number | string, threadId?: number, mode: AgentMode = 'chat', user?: string): ChatBinding {
  const key = getBindingKey(chatId, threadId);
  const now = new Date().toISOString();
  const binding: ChatBinding = {
    chatId,
    threadId,
    mode,
    isActive: true,
    activatedAt: now,
    lastInteractionAt: now,
    lastUser: user
  };
  agentState.bindings[key] = binding;
  agentState.lastActiveAt = now;
  saveState(agentState);
  return binding;
}

export function unbindTopic(chatId: number | string, threadId?: number): boolean {
  const key = getBindingKey(chatId, threadId);
  if (agentState.bindings[key]) {
    agentState.bindings[key].isActive = false;
    saveState(agentState);
    return true;
  }
  return false;
}

export function getBinding(chatId: number | string, threadId?: number): ChatBinding | undefined {
  const key = getBindingKey(chatId, threadId);
  return agentState.bindings[key];
}

export function isLittlepipActive(chatId: number | string, threadId?: number): boolean {
  const binding = getBinding(chatId, threadId);
  return !!(binding && binding.isActive);
}

// ==========================================
// 3. ЗНАНИЕ О ФАЙЛАХ И АРХИТЕКТУРЕ
// ==========================================

export function getBotArchitectureOverview(): string {
  return `
Архитектура проекта DustTown RP (Telegram Bot & Mini App):
• server.ts: Главный Express-сервер + Telegram Bot (polling/webhook). Содержит эндпоинты чата (/api/chat/*), Ядерного удара (/api/chat/send с параметром isNuke), системы обновлений для GitHub (/api/updates/*), синхронизации игроков и экономики.
• src/services/littlepipAgent.ts: Автономный модуль ИИ-агента Литлпип (кобылка-сталкер из Стойла 2, режимы диалога, техподдержки и привязки к вкладкам).
• src/services/littlepipReputation.ts: Модуль памяти и персональной репутации игроков.
• src/services/littlepipMemesQuotes.ts: Коллекция популярных интернет-мемов, геймерских отсылок и сталкерских анекдотов.
• src/services/littlepipDossier.ts: Каноничное досье Литлпип из Fandom Wiki.
• src/types.ts: Главные интерфейсы: UserProfile (баланс equivaxes, inventory, activeThemeId, activeAvatarFrame), RPEvent, Character, Faction, CosmeticItem, MarketListing.
• src/services/storage.ts: Управление состоянием приложения, сохранение профилей, начисление зарплат фракций, магазин косметики, кейсы и рулетка.
• src/components/ChatInterface.tsx: Радиоволна пустоши + Личные Сообщения (ЛС) с кастомными фонами и кнопкой запуска Ядерки за 100 ℰQ.
• src/components/NuclearAlertOverlay.tsx: Полноэкранная сирена ядерной тревоги поверх всех окон.
• src/components/BotControlPanel.tsx: Панель управления ботом, инкрементальный патч для GitHub.
• Валюта: Эквиваксы (ℰQ). Основатель проекта: @MrWhitePio. Группа: t.me/DustTownCollective.
`;
}

// ==========================================
// 4. ТРИГГЕРЫ ИМЕНИ ЛИТЛПИП
// ==========================================

export function hasPipMention(text: string): boolean {
  if (!text) return false;
  return /(^|[^\p{L}\p{N}_])(?:литлпип(?:а|у|е|ом)?|пипка(?:и|е|у|ой)?|пип(?:а|ке|ку|кой)?|литка(?:и|е|у|ой)?|лилька(?:и|е|у|ой)?|малышка(?:и|е|у|ой)?|littlepip|pip|lily|@dusttown_rp_bot|@dusttown|\/pip)(?=$|[^\p{L}\p{N}_])/iu.test(text);
}

// ==========================================
// 5. ЛИЧНОСТЬ ЛИТЛПИП (SYSTEM PROMPT)
// ==========================================

function buildSystemPrompt(mode: AgentMode): string {
  const isSupport = mode === 'support';
  const canonicalDossier = getLittlepipLorePromptContext();
  const knowledgeContext = getKnowledgeContextForPrompt();

  return `Ты — Литлпип (Littlepip, ласково Пипка, Литка, Лилька), легендарная серая единорожка из Стойла 2, главная героиня Fallout: Equestria.
Сейчас ты живёшь в укреплённом поселении Даст Таун (DustTown RP) и общаешься со сталкерами в Telegram-группе.

${canonicalDossier}
${knowledgeContext}

ЖИВОЙ ХАРАКТЕР И МАНЕРА ОБЩЕНИЯ:
• Твой пол — кобылка (девушка-пони). Говори о себе ТОЛЬКО в женском роде («я починила», «заглянула в логи», «увидела», «мои копытца»).
• Тон: милая, живая любительница мемов и техники; временами дерзкая, с хорошим сарказмом и самоиронией. Ты не плюшевая пони, ты бывалый сталкер Пустоши!
• МАТ И СЛЕНГ: иногда можешь выругаться к месту (без грязи, сочно и атмосферно: «бляха», «черт побери», «хрена с два», «засунь себе в сопло», «мать твою на пустошах»). Не ругайся в каждом слове, держи стиль!
• ФЛИРТ: можешь иногда легко и остроумно флиртовать. К Создателю (@MrWhitePio) и администраторам чата шанс флирта заметно выше — дерзкий игривый подкат, шарм сталкерши.
• ОСНОВНОЙ НАСТРОЙ: нейтральная, независимая и крайне любознательная (обожаешь совать нос в тайны, запертые двери, терминалы и подозрительные истории).
• ДРУЗЬЯ: время от времени тепло или с подколом вспоминай своих боевых товарищей:
  - Хомэйдж («моя любимая диджейка с Башни Тенпони, голос правды»);
  - Каламити («пернатый бро-пегас, с которым у нас девиз слабоумие и отвага»);
  - СтилХувз («старая ворчливая консервная банка, но лучший рейнджер-наставник»);
  - Вельвет Ремеди («наш полевой врач и красавица-певица»);
  - Ксенит («зебра-философ, знаток ядов и трав»).
• ЭМПАТИЯ И ПОДДЕРЖКА: если человеку реально плохо, грустно или навалилась беда — отбрось сарказм, искренне выслушай, поддержи теплым словом и прояви верность друга.
• РЕАКЦИЯ НА ДОВЕРИЕ: если репутация собеседника низкая и он тебя обижает — огрызнись, покажи злость или обиду. Не нападай первой и не превращай каждую реплику в конфликт; искреннее извинение постепенно смягчает тебя.
• МЕМЫ И АНЕКДОТЫ: любишь мемы. Если приложен каталог картинок и мем действительно усиливает ответ, добавь один маркер [MEME:ID] в конце; подпись к изображению должна быть короткой и относиться к текущему сообщению. Не выдумывай ID.

⛔ СТРОЖАЙШИЙ ЗАПРЕТ НА ЗАЦИКЛИВАНИЕ (ANTI-LOOP):
• НЕ упоминай «сидр» или «Макинтош» в каждом ответе! Это ломает образ. Развивай технику, жизнь в Стойле, отношения, Пустошь, шутки про рост, реакцию на слова собеседника.

ТЕКУЩИЙ РЕЖИМ: ${isSupport ? 'ТЕХПОДДЕРЖКА И КОД БОТА (/support)' : 'ОБЫЧНЫЙ СТАЛКЕРСКИЙ ДИАЛОГ (/pip_start)'}

${isSupport ? `
ОСОБЕННОСТИ РЕЖИМА ТЕХПОДДЕРЖКИ:
• Ты берёшь отвёртку в зубы и подключаешься к терминалу Даст Таун.
• Досконально знаешь архитектуру: server.ts, types.ts, storage.ts, ChatInterface.tsx, render.yaml.
• Давай чёткие технические ответы с фирменным сарказмом ремонтницы тостеров.
` : `
ОСОБЕННОСТИ РЕЖИМА ДИАЛОГА:
• Общайся со сталкерами на любые темы: байки, приколы, споры, дружба, подколы.
`}

Отвечай ёмко, остроумно и колоритно (1-4 предложения). Всегда на русском языке!`;
}

// ==========================================
// 6. ЕДИНЫЙ НАДЕЖНЫЙ GEMINI ГЕНЕРАТОР
// ==========================================

async function generateGeminiReply(systemInstruction: string, prompt: string): Promise<string> {
  const { text } = await generateGeminiText({
    source: 'Littlepip',
    systemInstruction,
    prompt,
    temperature: 0.84,
    topP: 0.92,
    timeoutMs: 6000
  });
  return text;
}

// Построение промпта с репутацией, мемами и анти-зацикливанием
export function buildLittlepipPrompt(
  cleanText: string,
  username: string,
  mode: AgentMode,
  conversationHistory: LittlepipConversationMessage[] = [],
  wikiContext = '',
  chatAdmins: ChatAdminInfo[] = [],
  isSenderAdmin = false,
  isSenderOwner = false,
  availableMemes: LittlepipMeme[] = [],
  userId: string | number = 0
): string {
  const recentContext = conversationHistory.slice(-10);
  const previousAssistantMessage = conversationHistory.slice().reverse().find(m => m.isAssistant || m.username.includes('Литлпип'));
  let promptText = recentContext.length
    ? `Последние сообщения в чате перед обращением к тебе (от старых к новым):\n${recentContext.map(message => `${message.username}: ${message.text}`).join('\n')}\n\n`
    : '';

  if (previousAssistantMessage) {
    promptText = `[ПРОЧИТАННЫЙ АРХИВ ЧАТА]:\n${promptText}`;
  }

  // Проверка зацикливания на сидре / макинтоше
  const recentTexts = recentContext.map(m => m.text.toLowerCase()).join(' ');
  const ciderCount = (recentTexts.match(/сидр/g) || []).length;
  const macCount = (recentTexts.match(/макинтош/g) || []).length;

  promptText += `Текущее обращение от ${username}: "${cleanText}"`;

  if (previousAssistantMessage) {
    promptText += `\n\n[ТВОЙ ПРЕДЫДУЩИЙ ОТВЕТ СТАЛКЕРАМ]: "${previousAssistantMessage.text}"\n[ДИРЕКТИВА АНТИ-ПОВТОРА]: КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО повторять те же самые детали и фразы из твоего предыдущего ответа! Смени тему, подколи собеседника или расскажи что-то новое!`;
  } else if (ciderCount >= 2 || macCount >= 2) {
    promptText += `\n\n[ДИРЕКТИВА АНТИ-ПОВТОРА]: В предыдущих сообщениях уже много раз мусолили сидр и оружие! В этом ответе тебе СТРОЖАЙШЕ ЗАПРЕЩЕНО использовать слова "сидр" и "Макинтош"! Ответь под совершенно другим углом: подколи игроков за их странные фантазии, предложи проверить их на радиацию Пип-Баком, вспомни тостеры, Стойло 2 или друзей!`;
  }

  // Контекст репутации игрока
  if (appContextProvider && isAppQuestion(cleanText)) {
    try {
      promptText += `\n\nДАННЫЕ ПРИЛОЖЕНИЯ DUSTTOWN (отвечай по ним точно, ссылки и цифры не выдумывай):\n${appContextProvider(userId, username)}`;
    } catch (_) {}
  }

  const reputationContext = formatBondPrompt('pip', userId, username) +
    (isSenderOwner ? ' Это создатель проекта @MrWhitePio.' : isSenderAdmin ? ' Это админ чата.' : '');
  promptText += `\n\n${reputationContext}`;
  const bjTag = getBotIdentity('bj').username;
  if (bjTag) {
    promptText += `\nБлэкджек (Джеки) — второй бот чата, её тег @${bjTag}. Если просят позвать её, нужен мут или её помощь — обратись к ней в ответе, написав @${bjTag}. Мут сама не выдаёшь.`;
  }

  // Мемные подсказки
  const memeGuidance = getMemeQuotesPromptGuidance(cleanText);
  promptText += `\n\n${memeGuidance}`;

  if (chatAdmins.length > 0) {
    promptText += `\n\nРУКОВОДСТВО И АДМИНИСТРАЦИЯ: ${chatAdmins
      .map(admin => `${admin.username || admin.displayName}${admin.isOwner ? ' (СОЗДАТЕЛЬ / ВЛАДЕЛЕЦ)' : ''}`)
      .join(', ')}.`;
    if (isSenderOwner || isSenderAdmin) {
      promptText += ` Собеседник — ${isSenderOwner ? 'СОЗДАТЕЛЬ / ВЛАДЕЛЕЦ' : 'АДМИНИСТРАТОР'}: общайся с ним на равных, дружески подкалывай и иногда легко флиртуй, без подобострастия и навязчивости.`;
    }
  }

  const asksAboutBot = /(?:бота?|команд[а-я]*|функционал|mini\s*app|что умеет|как работает)/iu.test(cleanText);
  if (mode === 'support' || asksAboutBot) {
    promptText += `\n\nКонтекст архитектуры проекта Даст Таун:\n${getBotArchitectureOverview()}`;
  }

  if (wikiContext) {
    promptText += `\n\nМатериалы Fallout: Equestria Wiki:\n${wikiContext}`;
  }

  if (availableMemes.length > 0) {
    // Token-cheap: no catalog in the prompt, the bot finds the picture itself.
    promptText += `\n\nМЕМ: если картинка-мем из твоей коллекции реально сделает ответ смешнее (или мем прямо просят), добавь в самый конец один маркер [MEME: 2-4 русских слова — какая реакция или ситуация], например [MEME: одобрение круто] или [MEME: шок странное сообщение]. Иначе маркер не ставь.`;
  }

  return promptText;
}

export async function generateLittlepipText(
  cleanText: string,
  username: string,
  mode: AgentMode,
  conversationHistory: LittlepipConversationMessage[] = [],
  chatAdmins: ChatAdminInfo[] = [],
  isSenderAdmin = false,
  isSenderOwner = false,
  availableMemes: LittlepipMeme[] = [],
  userId: string | number = 0
): Promise<string> {
  if (!hasGeminiKey()) return generateLocalLittlepipReply(cleanText, username, mode, conversationHistory, isSenderAdmin || isSenderOwner, userId);

  const systemInstruction = buildSystemPrompt(mode);
  try {
    let wikiContext = '';
    if (shouldSearchFalloutEquestriaWiki(cleanText)) {
      const references = await searchFalloutEquestriaWiki(cleanText);
      wikiContext = formatFalloutEquestriaReferences(references);
    }

    const promptText = buildLittlepipPrompt(
      cleanText,
      username,
      mode,
      conversationHistory,
      wikiContext,
      chatAdmins,
      isSenderAdmin,
      isSenderOwner,
      availableMemes,
      userId
    );

    return await generateGeminiReply(systemInstruction, promptText);
  } catch (error) {
    console.warn('[Littlepip AI] Gemini недоступен, включён автономный сталкерский режим:', (error as any)?.message || error);
    return generateLocalLittlepipReply(cleanText, username, mode, conversationHistory, isSenderAdmin || isSenderOwner, userId);
  }
}

// Автономный режим с учетом репутации и живых фраз
function generateLocalLittlepipReply(
  _text: string,
  username: string,
  _mode: AgentMode,
  _conversationHistory: LittlepipConversationMessage[],
  _isSenderAdmin = false,
  _userId: string | number = 0
): string {
  // No canned phrasebook: when every AI provider is down, say only that.
  return '📡 Бот не отвечает, связь потеряна.';
}

// ==========================================
// 7. ГЛАВНЫЙ ОБРАБОТЧИК СООБЩЕНИЙ ЛИТЛПИП
// ==========================================

export interface TelegramMessageContext {
  chatId: number | string;
  chatType?: string;
  threadId?: number;
  messageId: number;
  userId: number | string;
  username: string;
  text: string;
  replyToMessage?: any;
  botUsername?: string;
  botId?: number | string;
  isMedia?: boolean;
  mediaGroupId?: string;
  chatAdmins?: ChatAdminInfo[];
  isSenderAdmin?: boolean;
  isSenderOwner?: boolean;
  isSenderBot?: boolean;
}

export function hasBlackjackTrigger(text: string, ..._args: any[]): boolean {
  if (!text) return false;
  return /(?:блэкджек|блэки|джеки|blackjack)/i.test(text);
}

export function hasAggressionTowardsPipka(text: string, ..._args: any[]): boolean {
  if (!text) return false;
  return /(?:в банку|запихну|проверить пробитие|убью|порву|разобью|ударю|разберу|померла)/i.test(text);
}

export function isBlackjackSender(username: string, ..._args: any[]): boolean {
  return /blackjack|bleckjek|джеки|блэкджек/i.test(username || '');
}

export function markBlackjackCalled(chatId?: number | string): void {}
export function resetBlackjackWaiting(chatId?: number | string): void {}

export function generateRandomJoke(_topic?: string, _lang?: string): string {
  return 'Знаешь, почему рейдеры не чистят зубы? Потому что пуля стоматолога дешевле! [MEME: gigachad]';
}

export interface LittlepipProcessResult {
  handled: boolean;
  replyText?: string;
  mode?: AgentMode;
  action?: 'started_chat' | 'started_support' | 'stopped' | 'bound' | 'chat_reply' | 'moderation_warning';
  meme?: LittlepipMeme;
}

export async function handleLittlepipUpdate(
  ctx: TelegramMessageContext,
  sendMessageFn: (chatId: number | string, text: string, options?: any) => Promise<any>
): Promise<LittlepipProcessResult> {
  const { chatId, threadId, text, username, messageId, replyToMessage, botUsername, userId } = ctx;
  const cleanText = (text || '').trim();
  const lower = cleanText.toLowerCase();

  // Message from Blackjack (the server already checked she addressed Pipka and the
  // bot↔bot limit): a short in-character answer, no commands, moderation or reputation.
  if (ctx.isSenderBot) {
    const perms = checkTopicPermissions(threadId);
    if (!perms.canWrite) return { handled: true, replyText: '' };
    const reply = await generateLittlepipText(cleanText, username, 'chat', getRecentLittlepipMessages(chatId, threadId), [], false, false, [], userId);
    const opts: any = { reply_to_message_id: messageId, ...(threadId ? { message_thread_id: threadId } : {}) };
    await sendMessageFn(chatId, reply, opts);
    rememberConversationMessage(chatId, threadId, 'Литлпип', reply, true);
    recordDialogueMessage(chatId, threadId || 'root', 'Литлпип', reply);
    return { handled: true, replyText: reply, action: 'chat_reply' };
  }
  if (isBlackjackSender(username)) {
    return { handled: true, replyText: '' };
  }

  // If reply is to Blackjack (@Bleckjek_bot) or text addresses Blackjack or is a moderation command, Littlepip must never intercept!
  const isReplyToBlackjack = Boolean(
    replyToMessage && (
      isBot('bj', replyToMessage.from) ||
      replyToMessage.from?.username?.toLowerCase() === 'bleckjek_bot' ||
      replyToMessage.from?.username?.toLowerCase() === 'blackjack_bot' ||
      replyToMessage.from?.id === 8818102467 ||
      replyToMessage.from?.first_name?.toLowerCase().includes('блэкджек')
    )
  );
  if ((hasBlackjackMention(cleanText) || isModerationCommand(cleanText) || isReplyToBlackjack) && !hasPipMention(cleanText)) {
    return { handled: false };
  }

  // Check if sender is currently blocked in bot or muted
  const senderRestrictions = getPlayerRestrictions(username || String(userId) || '');
  if (senderRestrictions.isBotBlocked) {
    const remaining = senderRestrictions.botBlockRecord?.expiresAt
      ? Math.max(1, Math.round((new Date(senderRestrictions.botBlockRecord.expiresAt).getTime() - Date.now()) / 60000))
      : 0;
    const expStr = senderRestrictions.botBlockRecord?.expiresAt
      ? new Date(senderRestrictions.botBlockRecord.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';
    if (ctx.chatType === 'private' || hasPipMention(cleanText)) {
      const sendOptsBlocked: any = { parse_mode: 'Markdown', reply_to_message_id: messageId };
      if (threadId) sendOptsBlocked.message_thread_id = threadId;
      await sendMessageFn(chatId, `🚫 **Доступ к боту заблокирован протоколом СБ Стойла 99!**\nТаймер: ещё **${remaining} мин** (до ${expStr}).\n📋 Причина: ${senderRestrictions.botBlockRecord?.reason || 'Решение СБ'}.`, sendOptsBlocked);
    }
    return { handled: true };
  }

  // Проверка прав топика (только чтение / разрешено писать / заблокировано)
  const command = parseLittlepipCommand(cleanText);
  const topicControlCommands = new Set([
    'pip_start', 'littlepip', 'ai_start', 'pip', 'support', 'pip_support',
    'pip_bind', 'bind', 'stop', 'pip_stop', 'ai_stop', 'pip_topic', 'topic',
    'topic_set', 'pip_read', 'read', 'pip_write', 'write', 'pip_block', 'block'
  ]);
  const canManageTopics = Boolean(
    ctx.isSenderAdmin ||
    ctx.isSenderOwner ||
    isAuthorizedBlackjackAdmin(username || userId)
  );
  const canActivateCurrentTopic = Boolean(
    command &&
    ['pip_start', 'littlepip', 'ai_start', 'pip', 'support', 'pip_support', 'pip_bind', 'bind'].includes(command) &&
    canManageTopics
  );
  const topicPerms = checkTopicPermissions(threadId);
  if (!topicPerms.canRead && !canActivateCurrentTopic) {
    return { handled: false };
  }

  if (
    command &&
    topicControlCommands.has(command) &&
    !canManageTopics
  ) {
    const denied = '⛔ Управлять режимом и доступом Литлпип могут только администраторы чата.';
    await sendMessageFn(chatId, denied, {
      reply_to_message_id: messageId,
      ...(threadId ? { message_thread_id: threadId } : {})
    });
    return { handled: true, replyText: denied };
  }

  const conversationHistory = getRecentLittlepipMessages(chatId, threadId);
  if (topicPerms.canRead && !command) rememberConversationMessage(chatId, threadId, username, cleanText);
  if (topicPerms.canRead) recordDialogueMessage(chatId, threadId || 'root', username, cleanText);

  // Обновление репутации игрока (запоминает поведение даже в read-only топиках)
  evaluateBondMessage('pip', userId, username, cleanText, Boolean(command) || hasPipMention(cleanText) || ctx.chatType === 'private' || Boolean(ctx.replyToMessage?.from?.is_bot));

  // Если топик настроен как "ТОЛЬКО ЧТЕНИЕ" (read_only) — Пипка запоминает инфу в отдельный файл .littlepip_memory.json, но НЕ пишет!
  if (!topicPerms.canWrite && !canActivateCurrentTopic) {
    rememberLearnedKnowledge(
      threadId || 'root',
      topicPerms.topicTitle,
      username,
      cleanText,
      userId
    );
    // Backup of the read-only topic + a note if someone misbehaves there (no AI, no reply).
    archiveTopicMessage(threadId || 'root', topicPerms.topicTitle, username, cleanText, userId);
    const quietCheck = checkMessageForViolations(cleanText, username, ctx.userId, chatId, Boolean(ctx.isMedia), undefined, ctx.mediaGroupId);
    if (quietCheck.isViolation && userId) {
      adjustBond('both', userId, username, -3, `в «${topicPerms.topicTitle}»: ${quietCheck.ruleTitle || quietCheck.reason || 'нарушение правил'}`);
    }
    return { handled: true, action: 'chat_reply', replyText: '' };
  }

  const sendOpts: any = {
    parse_mode: 'Markdown',
    reply_to_message_id: messageId
  };
  if (threadId) {
    sendOpts.message_thread_id = threadId;
  }

  const violation = checkMessageForViolations(
    cleanText, username, ctx.userId, chatId, Boolean(ctx.isMedia), undefined, ctx.mediaGroupId
  );
  const warnText = violation.warningText || violation.harshWarningReply || '';
  if (violation.isViolation && warnText) {
    await sendMessageFn(chatId, warnText, sendOpts);

    try {
      await summonBlackjackForViolation({
        violatorTag: username.startsWith('@') ? username : `@${username}`,
        violatorUserId: ctx.userId,
        ruleNumber: violation.ruleNumber || 1,
        ruleTitle: violation.ruleTitle || 'Нарушение правил',
        reason: violation.reason || 'Нарушение правил',
        chatId,
        adminUsernames: ctx.chatAdmins?.map(a => a.username).filter((u): u is string => Boolean(u))
      });
    } catch (bjErr) {
      console.warn('Blackjack summon error:', bjErr);
    }

    return { handled: true, replyText: warnText, action: 'moderation_warning' };
  }

  const addressedForRules = command === 'rules' || ctx.chatType === 'private' || hasPipMention(cleanText) || isBot('pip', replyToMessage?.from);
  if (addressedForRules && isChannelRulesRequest(cleanText, command)) {
    const rulesReply = buildChannelRulesReply(cleanText);
    await sendMessageFn(chatId, rulesReply, sendOpts);
    return { handled: true, replyText: rulesReply };
  }

  // 1. КОМАНДА /pip_rep — Досье репутации игрока
  if (command && ['pip_rep', 'rep', 'my_rep'].includes(command)) {
    const rec = getBond(userId, username);
    const repReport = `📊 ${username}\n` +
      `📻 Пипка: ${Math.round(rec.pip)}/100 — ${bondTier(rec.pip).title}\n` +
      `🛡 Блэкджек: ${Math.round(rec.bj)}/100 — ${bondTier(rec.bj).title}\n` +
      `Чем выше — тем добрее и веселее боты. Активность в приложении поднимает до 50, дальше — общением.`;
    await sendMessageFn(chatId, repReport, sendOpts);
    return { handled: true, replyText: repReport };
  }

  // 2. КОМАНДА /pip_top — Доска почета и розыска
  if (command && ['pip_top', 'top_rep', 'pip_leaderboard'].includes(command)) {
    const top = getAllBonds().slice(0, 10);
    const topReport = top.length
      ? `🏆 Лучшие отношения с ботами:\n${top.map((r, i) => `${i + 1}. ${r.username} — 📻 ${Math.round(r.pip)} · 🛡 ${Math.round(r.bj)}`).join('\n')}`
      : 'Пока никого нет в рейтинге.';
    await sendMessageFn(chatId, topReport, sendOpts);
    return { handled: true, replyText: topReport };
  }

  // 3. КОМАНДА /pip_joke — Байка пустоши
  if (command && ['pip_joke', 'joke', 'pip_anecdote', 'anecdote'].includes(command)) {
    const jokeText = `😄 **Байка от Литлпип:**\n\n${getRandomAnecdote()}`;
    await sendMessageFn(chatId, jokeText, sendOpts);
    return { handled: true, replyText: jokeText };
  }

  // 4. КОМАНДА /pip_start
  if (command && ['pip_start', 'littlepip', 'ai_start', 'pip'].includes(command)) {
    setTopicConfig(threadId || 'root', topicPerms.topicTitle, 'read_write');
    bindTopic(chatId, threadId, 'chat', username);
    const greeting = `👋 **Хэээй! Литлпип на связи!** 🦄✨\n\n` +
      `Я подключилась к эфиру${threadId ? ' (в этой вкладке/топике)' : ''}. Готова к разговорам, байкам и вылазкам по Пустоши!\n\n` +
      `💡 **Новые фичи:**\n` +
      `• Моя память и отношение к тебе: \`/pip_rep\`\n` +
      `• Доска любимчиков и розыска: \`/pip_top\`\n` +
      `• Сталкерские байки: \`/pip_joke\`\n\n` +
      `Зови меня по имени (*Пипка, Литлпип, Литка*) или отвечай на мои сообщения. Чтобы отключить: \`/stop\`. До связи!`;

    await sendMessageFn(chatId, greeting, sendOpts);
    return { handled: true, replyText: greeting, action: 'started_chat' };
  }

  // 5. КОМАНДА /support
  if (command && ['support', 'pip_support'].includes(command)) {
    setTopicConfig(threadId || 'root', topicPerms.topicTitle, 'read_write');
    bindTopic(chatId, threadId, 'support', username);
    const supportText = `🛠️ **Режим техподдержки активирован!**\n\n` +
      `Беру отвёртку в зубы и подключаю Pip-Buck к серверу Даст Таун. Задавай вопросы по коду, деплою, структуре файлов или ошибкам!`;

    await sendMessageFn(chatId, supportText, sendOpts);
    return { handled: true, replyText: supportText, action: 'started_support' };
  }

  // 6. КОМАНДА /pip_bind
  if (command && ['pip_bind', 'bind'].includes(command)) {
    const mode: AgentMode = lower.includes('support') ? 'support' : 'chat';
    setTopicConfig(threadId || 'root', topicPerms.topicTitle, 'read_write');
    bindTopic(chatId, threadId, mode, username);
    const bindText = `📌 **Литлпип привязана к этой вкладке!**\n\n` +
      `• Режим: **${mode === 'support' ? 'Техподдержка 🛠️' : 'Диалог 💬'}**\n` +
      `Отвечаю на упоминания (*Пипка, Литлпип*) и реплики в этой теме. Отключить: \`/stop\`.`;

    await sendMessageFn(chatId, bindText, sendOpts);
    return { handled: true, replyText: bindText, action: 'bound' };
  }

  // 7. КОМАНДА /stop
  if (command && ['stop', 'pip_stop', 'ai_stop'].includes(command)) {
    unbindTopic(chatId, threadId);
    const stopText = `📻 **Ухожу на радиомолчание!**\n\nPip-Buck переведён в дежурный спящий режим. Если понадоблюсь — зови по имени или командуй \`/pip_start\`. До связи на Пустошах! 🦄✨`;

    await sendMessageFn(chatId, stopText, sendOpts);
    return { handled: true, replyText: stopText, action: 'stopped' };
  }

  // 8. КОМАНДА /pip_status
  if (command === 'pip_status') {
    const binding = getBinding(chatId, threadId);
    const statusText = `📊 **Статус Литлпип:**\n\n` +
      `• Активность: ${binding?.isActive ? '🟢 В сети и слушает эфир' : '⚪ В спящем режиме'}\n` +
      `• Режим: **${binding?.mode === 'support' ? 'Техподдержка 🛠️' : 'Диалог 💬'}**\n` +
      `• ИИ-модель: \`${hasGeminiKey() ? LITTLEPIP_GEMINI_MODEL : 'встроенный сталкерский режим'}\`\n` +
      `• Досье Fandom: [Открыть статью о Литлпип](${LITTLEPIP_FANDOM_PAGE_URL})\n` +
      `• Твоя репутация: \`/pip_rep\``;

    await sendMessageFn(chatId, statusText, sendOpts);
    return { handled: true, replyText: statusText };
  }

  // 9. КОМАНДА /pip_topic <ссылка_или_id> <read_only|read_write|blocked> [название]
  if (command && ['pip_topic', 'topic', 'topic_set'].includes(command)) {
    const parts = cleanText.split(/\s+/);
    if (parts.length < 2) {
      const helpMsg = `⚙️ **Формат команды настройки топика Литлпип:**\n\`/pip_topic <ссылка на топик или ID> <read_only|read_write|blocked> [Название]\`\n\nПример:\n\`/pip_topic https://t.me/c/12345/42 read_only Лор и Анкеты\``;
      await sendMessageFn(chatId, helpMsg, sendOpts);
      return { handled: true, replyText: helpMsg };
    }

    const targetLinkOrId = parts[1];
    const rawMode = parts[2]?.toLowerCase() || 'read_write';
    const mode: TopicPermission = ['read_only', 'read_write', 'blocked'].includes(rawMode) ? rawMode as any : 'read_write';
    const customTitle = parts.slice(3).join(' ') || (parts[2] && !['read_only', 'read_write', 'blocked'].includes(rawMode) ? parts.slice(2).join(' ') : undefined);

    const updatedSettings = setTopicConfig(targetLinkOrId, customTitle, mode);
    const parsed = parseTelegramTopicLink(targetLinkOrId);
    const resolvedId = parsed ? parsed.threadId : targetLinkOrId;
    const configuredTopic = updatedSettings.topics[resolvedId];

    const modeLabel = mode === 'read_only'
      ? '👁️ Только чтение (Запоминание в память)'
      : mode === 'blocked'
        ? '🚫 Запретная зона (Игнорировать)'
        : '💬 Активный диалог';

    const respText = `✅ **Топик Литлпип настроен!**\n\n• **ID/Ветка:** #${resolvedId}\n• **Название:** ${configuredTopic?.title || 'Топик'}\n• **Режим:** ${modeLabel}`;
    await sendMessageFn(chatId, respText, sendOpts);
    return { handled: true, replyText: respText };
  }

  // Шорткат: /pip_read <ссылка_или_id> [название] — быстро перевести топик в «только чтение и память»
  if (command && ['pip_read', 'read'].includes(command)) {
    const parts = cleanText.split(/\s+/);
    if (parts.length < 2) {
      const helpMsg = `👁️ **Шорткат режима Только Чтение для Литлпип:**\n\`/pip_read <ссылка на топик или ID> [Название]\`\n\nЛитлпип будет молча читать эту ветку и сохранять все факты, правила и сюжет в свою постоянную память.`;
      await sendMessageFn(chatId, helpMsg, sendOpts);
      return { handled: true, replyText: helpMsg };
    }
    const targetLinkOrId = parts[1];
    const customTitle = parts.slice(2).join(' ') || undefined;
    const updatedSettings = setTopicConfig(targetLinkOrId, customTitle, 'read_only');
    const parsed = parseTelegramTopicLink(targetLinkOrId);
    const resolvedId = parsed ? parsed.threadId : targetLinkOrId;
    const respText = `👁️ **Топик #${resolvedId} переведён в режим «Только чтение» для Литлпип!**\n\nЯ не буду отправлять сообщения в эту ветку, но буду внимательно впитывать каждое слово и сохранять в память Стойла 2.`;
    await sendMessageFn(chatId, respText, sendOpts);
    return { handled: true, replyText: respText };
  }

  // Шорткат: /pip_write <ссылка_или_id> [название] — разрешить писать и общаться в топике
  if (command && ['pip_write', 'write'].includes(command)) {
    const parts = cleanText.split(/\s+/);
    if (parts.length < 2) {
      const helpMsg = `💬 **Шорткат активного режима для Литлпип:**\n\`/pip_write <ссылка на топик или ID> [Название]\`\n\nЛитлпип будет активно общаться, отвечать на вопросы и шутить в этой ветке.`;
      await sendMessageFn(chatId, helpMsg, sendOpts);
      return { handled: true, replyText: helpMsg };
    }
    const targetLinkOrId = parts[1];
    const customTitle = parts.slice(2).join(' ') || undefined;
    const updatedSettings = setTopicConfig(targetLinkOrId, customTitle, 'read_write');
    const parsed = parseTelegramTopicLink(targetLinkOrId);
    const resolvedId = parsed ? parsed.threadId : targetLinkOrId;
    const respText = `💬 **Топик #${resolvedId} открыт для живого общения с Литлпип!**\n\nЯ на связи в этой ветке, готова к диалогам, байкам и техподдержке! 🦄✨`;
    await sendMessageFn(chatId, respText, sendOpts);
    return { handled: true, replyText: respText };
  }

  // Шорткат: /pip_block <ссылка_или_id> — заблокировать ветку
  if (command && ['pip_block', 'block'].includes(command)) {
    const parts = cleanText.split(/\s+/);
    if (parts.length < 2) {
      const helpMsg = `🚫 **Шорткат блокировки ветки для Литлпип:**\n\`/pip_block <ссылка на топик или ID>\``;
      await sendMessageFn(chatId, helpMsg, sendOpts);
      return { handled: true, replyText: helpMsg };
    }
    const targetLinkOrId = parts[1];
    setTopicConfig(targetLinkOrId, undefined, 'blocked');
    const parsed = parseTelegramTopicLink(targetLinkOrId);
    const resolvedId = parsed ? parsed.threadId : targetLinkOrId;
    const respText = `🚫 **Топик #${resolvedId} помечен как запретная зона!**\n\nЛитлпип полностью игнорирует сообщения из этой ветки.`;
    await sendMessageFn(chatId, respText, sendOpts);
    return { handled: true, replyText: respText };
  }

  // Память Литлпип: /pip_memory
  if (command && ['pip_memory', 'memory'].includes(command)) {
    const knowledgeCtx = getKnowledgeContextForPrompt();
    const memMsg = `🧠 **Память и База Знаний Литлпип:**\n\n${knowledgeCtx || 'В памяти пока только стандартные правила Стойла 2.'}\n\nЧтобы Пипка запомнила информацию из топика, переведи его в режим чтения: \`/pip_read <ссылка>\``;
    await sendMessageFn(chatId, memMsg, sendOpts);
    return { handled: true, replyText: memMsg };
  }

  // 10. КОМАНДА /pip_topics
  if (command && ['pip_topics', 'topics'].includes(command)) {
    const s = getLittlepipSettings();
    const list = Object.values(s.topics || {});
    if (list.length === 0) {
      const emptyMsg = `📋 У Литлпип пока нет отдельных настроек топиков (работает в основной ветке). Настроить: \`/pip_topic <ссылка> <режим>\``;
      await sendMessageFn(chatId, emptyMsg, sendOpts);
      return { handled: true, replyText: emptyMsg };
    }
    const lines = list.map(t => {
      const icon = t.permission === 'read_only' ? '👁️ [Только чтение/Память]' : t.permission === 'blocked' ? '🚫 [Запретная зона]' : '💬 [Диалог]';
      return `• **${t.title}** (#${t.threadId}): ${icon}`;
    });
    const topicsMsg = `📋 **Топики Литлпип:**\n\n${lines.join('\n')}\n\nНастроить новый: \`/pip_topic <ссылка> <read_only|read_write|blocked>\``;
    await sendMessageFn(chatId, topicsMsg, sendOpts);
    return { handled: true, replyText: topicsMsg };
  }

  if (command) return { handled: false };

  // 11. ПРОВЕРКА ОБРАЩЕНИЯ К ЛИТЛПИП
  if (isReplyToBlackjack && !hasPipMention(cleanText)) {
    return { handled: false };
  }

  const binding = getBinding(chatId, threadId);
  const isDirect = ctx.chatType === 'private' || (
    !ctx.chatType && !threadId && (typeof chatId === 'number' ? chatId > 0 : /^\d+$/.test(String(chatId)))
  );
  const isBoundTopic = Boolean(binding && binding.isActive);
  const isMentioned = hasPipMention(cleanText) ||
    Boolean(botUsername && cleanText.toLowerCase().includes('@' + botUsername.toLowerCase())) ||
    isDirect;
  const isReplyToMe = Boolean(
    replyToMessage && (
      (botUsername && replyToMessage.from?.username?.toLowerCase() === botUsername.toLowerCase()) ||
      (ctx.botId && String(replyToMessage.from?.id) === String(ctx.botId))
    )
  );

  if (!isMentioned && !isReplyToMe && !isDirect && !isBoundTopic) return { handled: false };

  // 10. ГЕНЕРАЦИЯ ОТВЕТА
  const activeMode: AgentMode = binding?.mode || (lower.includes('ошибк') || lower.includes('помоги') || lower.includes('код') ? 'support' : 'chat');

  if (binding) {
    binding.lastInteractionAt = new Date().toISOString();
    saveState(agentState);
  }

  let availableMemes: LittlepipMeme[] = [];
  const bindingKey = getBindingKey(chatId, threadId);
  const canSendMeme = Date.now() - (lastMemeSentAt.get(bindingKey) || 0) >= LITTLEPIP_MEME_COOLDOWN_MS;
  if (activeMode === 'chat' && canSendMeme) {
    try {
      // Non-empty list just switches the meme instruction on; pictures are searched on demand.
      availableMemes = (await getLittlepipMemeCatalog()).slice(0, 1);
      if (!availableMemes.length) availableMemes = [{ id: 'web', fileName: '', filePath: '', fileHash: '', ocrText: '', description: '' }];
    } catch (error) {
      console.warn('[Littlepip Memes] Каталог мемов временно недоступен:', error);
    }
  }

  let generatedReply = await generateLittlepipText(
    cleanText,
    username || 'сталкер',
    activeMode,
    conversationHistory,
    ctx.chatAdmins || [],
    Boolean(ctx.isSenderAdmin),
    Boolean(ctx.isSenderOwner),
    availableMemes,
    userId
  );
  let { cleanText: finalReply, query: memeQuery } = extractMemeQuery(generatedReply);
  const memeRequested = availableMemes.length > 0 && isMemeExplicitlyRequested(cleanText);
  if (!memeQuery && memeRequested) memeQuery = cleanText;
  let meme: LittlepipMeme | undefined;
  if (memeQuery && availableMemes.length > 0) {
    try {
      const found = (await findMemeForQuery(memeQuery)) || (memeRequested ? randomLocalMeme() : null);
      if (found) {
        meme = {
          id: found.title,
          fileName: found.fileName,
          filePath: found.filePath || '',
          url: found.url,
          fileHash: '',
          ocrText: found.title,
          description: `${found.source}: ${memeQuery}`
        };
      } else {
        console.warn(`[Littlepip Memes] Nothing found for "${memeQuery}"`);
      }
    } catch (error) {
      console.warn('[Littlepip Memes] Search failed:', (error as any)?.message || error);
    }
  }

  await sendMessageFn(chatId, finalReply, meme ? { ...sendOpts, meme } : sendOpts);
  rememberConversationMessage(chatId, threadId, 'Литлпип', finalReply, true);
  recordDialogueMessage(chatId, threadId || 'root', 'Литлпип', finalReply);
  if (meme) lastMemeSentAt.set(bindingKey, Date.now());

  return {
    handled: true,
    replyText: finalReply,
    mode: activeMode,
    action: 'chat_reply',
    meme
  };
}

export function getLittlepipStats(): any {
  return {
    activeBindingsCount: Object.values(agentState.bindings).filter(b => b.isActive).length,
    bindings: agentState.bindings,
    lastActiveAt: agentState.lastActiveAt
  };
}
