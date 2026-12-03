"""Generates src/services/cosmetics.ts and src/cosmetics.css for the DustTown customization studio.

5 tabs x 20 items: 8 common, 6 rare, 4 epic, 2 legendary.
  common    — flat colour, no animation
  rare      — gradients / metallic / illustrated
  epic      — animated (shimmer, pulse, rotating glow)
  legendary — animated + unique font / particles, only from the Reliquary case and the wheel
"""
import json, sys, os

ROOT = sys.argv[1]

items = []  # dicts: id, tab, name, rarity, value, icon
css = []

def add(tab, n, name, rarity, icon, value=None):
    iid = f"cos_{tab}_{n:02d}"
    items.append({"id": iid, "tab": tab, "name": name, "rarity": rarity, "icon": icon,
                  "value": value or f"cos-{tab}-{n:02d}"})
    return iid

# ---------------- TEXT (nickname colour) ----------------
text_common = [("Пыльный белый", "#e7e5e4", "⚪"), ("Янтарь Пип-Боя", "#fbbf24", "🟡"), ("Рад-зелёный", "#4ade80", "☢️"),
               ("Небо Эквестрии", "#7dd3fc", "🩵"), ("Ржавчина", "#fb923c", "🟠"), ("Сирень", "#c4b5fd", "🪻"),
               ("Розовый кварц", "#f9a8d4", "🌸"), ("Оружейная сталь", "#94a3b8", "🔩")]
for i, (nm, col, ic) in enumerate(text_common, 1):
    add("text", i, nm, "common", ic)
    css.append(f".cos-text-{i:02d}{{color:{col};font-weight:800}}")
text_rare = [("Закат Пустоши", "#fbbf24,#fb7185", "🌅"), ("Глубина океана", "#22d3ee,#6366f1", "🌊"),
             ("Токсин", "#a3e635,#10b981", "🧪"), ("Аметист", "#a78bfa,#e879f9", "💜"),
             ("Медная гильза", "#fdba74,#facc15", "🥉"), ("Северный лёд", "#e0f2fe,#38bdf8", "🧊")]
for j, (nm, cols, ic) in enumerate(text_rare, 9):
    add("text", j, nm, "rare", ic)
    css.append(f".cos-text-{j:02d}{{background:linear-gradient(90deg,{cols});-webkit-background-clip:text;background-clip:text;color:transparent;font-weight:900}}")
text_epic = [
    ("Неоновая вывеска", "🎰", "color:#fff;text-shadow:0 0 4px #fff,0 0 10px #f0abfc,0 0 18px #22d3ee;animation:cos-flicker 4s infinite;font-weight:900"),
    ("Радиоактивный пульс", "☢️", "color:#bef264;animation:cos-glow-green 1.8s ease-in-out infinite;font-weight:900"),
    ("Плазма", "🔮", "background:linear-gradient(90deg,#818cf8,#c084fc,#22d3ee,#818cf8);background-size:300% auto;-webkit-background-clip:text;background-clip:text;color:transparent;animation:cos-shift 3s linear infinite;font-weight:900"),
    ("Живое пламя", "🔥", "background:linear-gradient(0deg,#ef4444,#f97316,#fde047,#f97316);background-size:auto 300%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:cos-rise 1.6s linear infinite;font-weight:900"),
]
for k, (nm, ic, rule) in enumerate(text_epic, 15):
    add("text", k, nm, "epic", ic)
    css.append(f".cos-text-{k:02d}{{{rule}}}")
text_leg = [
    ("Пип-Бой 8-бит", "👾", "font-family:'Press Start 2P',monospace;font-size:.78em;line-height:1.7;color:#a3e635;text-shadow:0 0 6px #65a30d,2px 2px 0 #1a2e05;animation:cos-scan 2.4s steps(2) infinite"),
    ("Корона Аликорна", "👑", "font-family:'Ruslan Display',serif;letter-spacing:.04em;background:linear-gradient(90deg,#fef3c7,#f59e0b,#fff,#f59e0b,#fef3c7);background-size:250% auto;-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 6px rgba(245,158,11,.7));animation:cos-shift 3.5s linear infinite"),
]
for k, (nm, ic, rule) in enumerate(text_leg, 19):
    add("text", k, nm, "legendary", ic)
    css.append(f".cos-text-{k:02d}{{{rule}}}")

# ---------------- BG (card / profile block background) ----------------
bg_common = [("Бункер", "#09090b", "#27272a", "🏚"), ("Карбон", "#0c0a09", "#292524", "⬛"), ("Хаки", "#141a0f", "#3f4a2a", "🪖"),
             ("Полночь", "#0b1020", "#1e293b", "🌃"), ("Ржавый металл", "#1a0f08", "#57351c", "🔧"), ("Слива", "#170b1a", "#3b1d40", "🍇"),
             ("Мох", "#08140e", "#1f3d2b", "🌿"), ("Пепел", "#151515", "#3a3a3a", "🌫")]
for i, (nm, bgc, br, ic) in enumerate(bg_common, 1):
    add("bg", i, nm, "common", ic)
    css.append(f".cos-bg-{i:02d}{{background:{bgc};border-color:{br}!important}}")
bg_rare = [("Надежда", "emblem_hope", "#16a34a", "⛓"), ("Министерство Морали", "emblem_morale", "#f9a8d4", "🎈"),
           ("Стальные Рейнджеры", "emblem_mwt", "#ef4444", "⚔️"), ("Министерство Имиджа", "emblem_image", "#a855f7", "💎"),
           ("Министерство Мира", "emblem_peace", "#facc15", "🦋"), ("Министерство Крутости", "emblem_awesome", "#22c55e", "⚡")]
for j, (nm, img, br, ic) in enumerate(bg_rare, 9):
    add("bg", j, nm, "rare", ic)
    css.append(f".cos-bg-{j:02d}{{background:linear-gradient(90deg,rgba(9,9,11,.82),rgba(9,9,11,.35) 55%,rgba(9,9,11,.75)),url('/backgrounds/studio/{img}.jpg') center/cover;border-color:{br}!important}}")
bg_epic = [
    ("Аврора", "🌌", "background:linear-gradient(120deg,#022c22,#064e3b,#1e1b4b,#4c1d95,#022c22);background-size:300% 300%;animation:cos-shift-bg 10s ease infinite;border-color:#10b981!important"),
    ("Радиационный шторм", "⚡", "background:radial-gradient(circle at 30% 20%,rgba(163,230,53,.25),transparent 45%),#0a0f05;animation:cos-storm 2.6s ease-in-out infinite;border-color:#65a30d!important"),
    ("Глитч", "📺", "background:repeating-linear-gradient(0deg,rgba(255,255,255,.04) 0 2px,transparent 2px 4px),linear-gradient(90deg,#0f0717,#07131a);animation:cos-glitch 3s steps(1) infinite;border-color:#c026d3!important"),
    ("Плазменный вихрь", "🌀", "background:conic-gradient(from 0deg at 50% 50%,#1e1b4b,#581c87,#0c4a6e,#1e1b4b);background-size:200% 200%;animation:cos-shift-bg 8s linear infinite;border-color:#8b5cf6!important"),
]
for k, (nm, ic, rule) in enumerate(bg_epic, 15):
    add("bg", k, nm, "epic", ic)
    css.append(f".cos-bg-{k:02d}{{{rule}}}")
bg_leg = [
    ("Звездопад Селестии", "⭐", "background-color:#0b0a1a;background-image:radial-gradient(1.5px 1.5px at 15% 25%,#fff,transparent),radial-gradient(1px 1px at 65% 55%,#fde68a,transparent),radial-gradient(1.5px 1.5px at 40% 80%,#fff,transparent),radial-gradient(1px 1px at 85% 15%,#c4b5fd,transparent),radial-gradient(1px 1px at 25% 65%,#fff,transparent),linear-gradient(180deg,#0b0a1a,#1e1b4b);background-size:100% 100%;animation:cos-twinkle 3s ease-in-out infinite;border-color:#fcd34d!important;box-shadow:0 0 22px rgba(252,211,77,.25)"),
    ("Ядро реактора", "☢️", "background:radial-gradient(circle at 50% 115%,rgba(190,242,100,.55),rgba(132,204,22,.15) 40%,transparent 65%),repeating-conic-gradient(from 0deg at 50% 115%,rgba(163,230,53,.10) 0 8deg,transparent 8deg 20deg),#070b03;animation:cos-reactor 2.2s ease-in-out infinite;border-color:#a3e635!important;box-shadow:0 0 24px rgba(163,230,53,.3)"),
]
for k, (nm, ic, rule) in enumerate(bg_leg, 19):
    add("bg", k, nm, "legendary", ic)
    css.append(f".cos-bg-{k:02d}{{{rule}}}")

# ---------------- FRAME (avatar ring) ----------------
fr_common = [("Стальное кольцо", "#a1a1aa", "⚙️"), ("Латунь", "#d97706", "🟤"), ("Изумруд", "#10b981", "💚"), ("Сапфир", "#3b82f6", "💙"),
             ("Рубин", "#e11d48", "❤️"), ("Аметист", "#8b5cf6", "💜"), ("Кость", "#e7e5e4", "🦴"), ("Графит", "#3f3f46", "⚫")]
for i, (nm, col, ic) in enumerate(fr_common, 1):
    add("frame", i, nm, "common", ic)
    css.append(f".cos-frame-{i:02d}::before{{background:{col}}}")
fr_rare = [("Довоенное золото", "#fde68a,#b45309,#fde68a", "🏆"), ("Ртуть", "#e5e7eb,#6b7280,#f9fafb", "🪩"),
           ("Морская волна", "#67e8f9,#0e7490,#a5f3fc", "🌊"), ("Тлеющие угли", "#fdba74,#9a3412,#fed7aa", "🔥"),
           ("Ядовитый плющ", "#bef264,#166534,#d9f99d", "🌿"), ("Сумерки", "#f0abfc,#6d28d9,#c4b5fd", "🌆")]
for j, (nm, cols, ic) in enumerate(fr_rare, 9):
    add("frame", j, nm, "rare", ic)
    css.append(f".cos-frame-{j:02d}::before{{background:linear-gradient(135deg,{cols})}}")
fr_epic = [("Радиоактивное сияние", "conic-gradient(#a3e635,#14532d,#a3e635,#14532d,#a3e635)", "3s", "#84cc16", "☢️"),
           ("Неоновый контур", "conic-gradient(#f0abfc,#22d3ee,#f0abfc,#22d3ee,#f0abfc)", "2.4s", "#e879f9", "💡"),
           ("Квантовая орбита", "conic-gradient(#818cf8,transparent 30%,#38bdf8,transparent 70%,#818cf8)", "1.8s", "#6366f1", "🌀"),
           ("Пламя Тартара", "conic-gradient(#fde047,#f97316,#dc2626,#7f1d1d,#f97316,#fde047)", "2s", "#f97316", "🔥")]
for k, (nm, grad, dur, glow, ic) in enumerate(fr_epic, 15):
    add("frame", k, nm, "epic", ic)
    css.append(f".cos-frame-{k:02d}::before{{background:{grad};animation:cos-spin {dur} linear infinite}}.cos-frame-{k:02d}{{filter:drop-shadow(0 0 6px {glow})}}")
fr_leg = [("Кольцо Сияния", "conic-gradient(#34d399,#22d3ee,#a78bfa,#f472b6,#fbbf24,#34d399)", "#a78bfa", "🌌"),
          ("Корона Аликорна", "conic-gradient(#fef3c7,#f59e0b,#fff7ed,#a855f7,#fef3c7,#f59e0b,#fef3c7)", "#f59e0b", "👑")]
for k, (nm, grad, glow, ic) in enumerate(fr_leg, 19):
    add("frame", k, nm, "legendary", ic)
    css.append(f".cos-frame-{k:02d}::before{{background:{grad};animation:cos-spin 3.5s linear infinite}}"
               f".cos-frame-{k:02d}{{filter:drop-shadow(0 0 9px {glow})}}"
               f".cos-frame-{k:02d}::after{{content:'✦';position:absolute;top:-7px;left:50%;color:{glow};font-size:12px;text-shadow:0 0 6px {glow};animation:cos-orbit 3.5s linear infinite;transform-origin:0 calc(50% + 7px);z-index:3}}")

# ---------------- CARD (top-bar card border) ----------------
card_common = [("Сталь", "#52525b", "⚙️"), ("Латунь", "#a16207", "🟤"), ("Изумруд", "#047857", "💚"), ("Сапфир", "#1d4ed8", "💙"),
               ("Рубин", "#be123c", "❤️"), ("Аметист", "#6d28d9", "💜"), ("Кость", "#d6d3d1", "🦴"), ("Ржавчина", "#9a3412", "🔧")]
for i, (nm, col, ic) in enumerate(card_common, 1):
    add("card", i, nm, "common", ic)
    css.append(f".cos-card-{i:02d}{{background:{col}}}")
card_rare = [("Чемпионское золото", "#fde68a,#b45309,#fde68a", "🏆"), ("Серебро", "#f4f4f5,#71717a,#e4e4e7", "🥈"),
             ("Бронза", "#fdba74,#7c2d12,#fdba74", "🥉"), ("Морская волна", "#67e8f9,#155e75,#a5f3fc", "🌊"),
             ("Ядовитый неон", "#d9f99d,#3f6212,#bef264", "🧪"), ("Сумерки", "#f5d0fe,#5b21b6,#c4b5fd", "🌆")]
for j, (nm, cols, ic) in enumerate(card_rare, 9):
    add("card", j, nm, "rare", ic)
    css.append(f".cos-card-{j:02d}{{background:linear-gradient(135deg,{cols})}}")
card_epic = [("Радиационная тревога", "linear-gradient(90deg,#a3e635,#14532d,#a3e635)", "#84cc16", "☢️"),
             ("Неоновая вывеска", "linear-gradient(90deg,#f0abfc,#22d3ee,#f0abfc)", "#e879f9", "💡"),
             ("Квантовый поток", "linear-gradient(90deg,#818cf8,#0ea5e9,#c084fc,#818cf8)", "#6366f1", "🌀"),
             ("Огненная полоса", "linear-gradient(90deg,#fde047,#f97316,#dc2626,#f97316,#fde047)", "#f97316", "🔥")]
for k, (nm, grad, glow, ic) in enumerate(card_epic, 15):
    add("card", k, nm, "epic", ic)
    css.append(f".cos-card-{k:02d}{{background:{grad};background-size:300% 100%;animation:cos-shift-bg 3s linear infinite;box-shadow:0 0 14px {glow}}}")
card_leg = [("Сияние Эквестрии", "conic-gradient(from var(--cos-angle),#34d399,#22d3ee,#a78bfa,#f472b6,#fbbf24,#34d399)", "#a78bfa", "🌌"),
            ("Трон Аликорна", "conic-gradient(from var(--cos-angle),#fef3c7,#f59e0b,#fff7ed,#a855f7,#fef3c7)", "#f59e0b", "👑")]
for k, (nm, grad, glow, ic) in enumerate(card_leg, 19):
    add("card", k, nm, "legendary", ic)
    css.append(f".cos-card-{k:02d}{{background:{grad};animation:cos-angle 4s linear infinite;box-shadow:0 0 22px {glow}}}"
               f".cos-card-{k:02d}::after{{content:'★';position:absolute;top:-9px;right:-6px;font-size:14px;color:{glow};text-shadow:0 0 8px {glow};z-index:40}}")

# ---------------- THEME (profile header background) ----------------
th_common = [("Чистый бункер", "#18181b,#09090b", "🏚"), ("Песчаная буря", "#292524,#1c1917", "🏜"), ("Ночная смена", "#0f172a,#020617", "🌙"),
             ("Хвойный лес", "#052e16,#022c22", "🌲"), ("Кирпич Мэйнхэттена", "#3f1d1d,#1c0a0a", "🧱"), ("Лиловый вечер", "#2e1065,#0b0718", "🌆")]
for i, (nm, cols, ic) in enumerate(th_common, 1):
    add("theme", i, nm, "common", ic)
    css.append(f".cos-theme-{i:02d}{{background:linear-gradient(160deg,{cols})}}")
ART = "linear-gradient(180deg,rgba(9,9,11,.15),rgba(9,9,11,.8)),url('/backgrounds/studio/{img}.jpg') {pos}/cover"
# common sketches: simple drawings, no effects
for i, (nm, img, pos, ic) in enumerate([("Скетч: Литлпип", "littlepip_sketch", "center 30%", "✏️"), ("Скетч: Стойло 29", "stable29", "center 55%", "🚪")], 7):
    add("theme", i, nm, "common", ic)
    css.append(f".cos-theme-{i:02d}{{background:{ART.format(img=img, pos=pos)};filter:grayscale(.15)}}")
th_rare = [("Дёрпи и Нюка-Кола", "derpy_nuka", "center 25%", "🥤"), ("Пегаска под дождём", "rain_pegasus", "center 30%", "🌧"),
           ("Танкистка", "tank_crew", "center", "🪖"), ("Литлпип и Вельвет", "littlepip_velvet", "center", "📟"),
           ("Гавань Твайлайт", "harbor_twilight", "center", "⚓"), ("Опять Старлайт", "starlight_comic", "center", "📜")]
for j, (nm, img, pos, ic) in enumerate(th_rare, 9):
    add("theme", j, nm, "rare", ic)
    css.append(f".cos-theme-{j:02d}{{background:{ART.format(img=img, pos=pos)}}}")
# epic: art + animation
th_epic = [
    ("Нью-Пегас на закате", "🌇", f"background:{ART.format(img='new_pegasus', pos='center')};animation:cos-heat 3s ease-in-out infinite"),
    ("Щит под обстрелом", "🛡", f"background:{ART.format(img='shield_barrage', pos='center')};animation:cos-flicker 2.2s infinite"),
    ("Ракеты над фермой", "🚀", f"background:{ART.format(img='farm_missiles', pos='center 40%')};background-size:cover;animation:cos-pan-up 14s ease-in-out infinite alternate"),
    ("Ярость", "💚", f"background:radial-gradient(circle at 30% 20%,rgba(74,222,128,.35),transparent 45%),{ART.format(img='rage_unicorn', pos='center 35%')};animation:cos-storm 1.8s ease-in-out infinite"),
]
for k, (nm, ic, rule) in enumerate(th_epic, 15):
    add("theme", k, nm, "epic", ic)
    css.append(f".cos-theme-{k:02d}{{{rule}}}")
# legendary: art + living effects (glow, drifting sparks)
add("theme", 19, "Феникс над руинами", "legendary", "🔥")
css.append(f".cos-theme-19{{background:{ART.format(img='heroes_phoenix', pos='center 20%')};animation:cos-slow-zoom 18s ease-in-out infinite alternate}}"
           ".cos-theme-19::after{content:'';position:absolute;inset:0;background-image:radial-gradient(2px 2px at 20% 80%,#86efac,transparent),radial-gradient(2px 2px at 60% 70%,#4ade80,transparent),radial-gradient(1.5px 1.5px at 80% 85%,#bbf7d0,transparent),radial-gradient(2px 2px at 40% 90%,#22c55e,transparent);animation:cos-sparks 3.5s linear infinite;mix-blend-mode:screen}")
add("theme", 20, "Голос Вельвет", "legendary", "🎶")
css.append(f".cos-theme-20{{background:{ART.format(img='velvet_glow', pos='center 35%')};animation:cos-twinkle 3s ease-in-out infinite}}"
           ".cos-theme-20::after{content:'';position:absolute;inset:-40%;background:conic-gradient(from var(--cos-angle),transparent 0 70%,rgba(251,191,36,.35) 80%,transparent 90%);animation:cos-angle 6s linear infinite;mix-blend-mode:screen}")

assert len(items) == 100, len(items)

# shared structure + keyframes
base = r"""
/* Generated by gen_cosmetics.py — DustTown customization studio (5 tabs x 20 items). */
@property --cos-angle { syntax: '<angle>'; initial-value: 0deg; inherits: false; }
@keyframes cos-angle { to { --cos-angle: 360deg; } }
@keyframes cos-spin { to { transform: rotate(360deg); } }
@keyframes cos-orbit { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes cos-shift { to { background-position: 300% center; } }
@keyframes cos-shift-bg { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }
@keyframes cos-rise { to { background-position: center -300%; } }
@keyframes cos-flicker { 0%,18%,22%,60%,64%,100% { opacity: 1; } 20%,62% { opacity: .55; } }
@keyframes cos-glow-green { 0%,100% { text-shadow: 0 0 2px #65a30d; } 50% { text-shadow: 0 0 10px #a3e635, 0 0 20px #65a30d; } }
@keyframes cos-scan { 0%,100% { opacity: 1; } 50% { opacity: .85; } }
@keyframes cos-storm { 0%,100% { filter: brightness(1); } 50% { filter: brightness(1.35); } }
@keyframes cos-glitch { 0%,100% { background-position: 0 0; } 33% { background-position: 2px 0; } 66% { background-position: -2px 1px; } }
@keyframes cos-twinkle { 0%,100% { filter: brightness(1); } 50% { filter: brightness(1.5); } }
@keyframes cos-heat { 0%,100% { filter: saturate(1) brightness(1); } 50% { filter: saturate(1.35) brightness(1.15) hue-rotate(-8deg); } }
@keyframes cos-pan-up { from { background-position: center 60%; } to { background-position: center 20%; } }
@keyframes cos-slow-zoom { from { background-size: 100% auto; } to { background-size: 115% auto; } }
@keyframes cos-sparks { from { transform: translateY(0); opacity: 1; } to { transform: translateY(-60%); opacity: 0; } }
@keyframes cos-reactor { 0%,100% { filter: brightness(1) saturate(1); } 50% { filter: brightness(1.3) saturate(1.3); } }

/* Avatar frame: ring painted by ::before behind the photo */
.cos-frame { position: relative; isolation: isolate; }
.cos-frame::before { content: ''; position: absolute; inset: -3px; border-radius: inherit; z-index: -1; }
/* Card frame: 2.5px border made by the wrapper background */
.cos-card { position: relative; padding: 2.5px; }

/* Rarity colours used by the studio */
.cos-rarity-common { --cos-rar: #a1a1aa; }
.cos-rarity-rare { --cos-rar: #38bdf8; }
.cos-rarity-epic { --cos-rar: #c084fc; }
.cos-rarity-legendary { --cos-rar: #fbbf24; }
"""
with open(os.path.join(ROOT, "src", "cosmetics.css"), "w") as f:
    f.write(base + "\n".join(css) + "\n")

ts = '''/**
 * Customization catalog — generated by gen_cosmetics.py together with src/cosmetics.css.
 * 5 tabs x 20 items. What rarity means:
 *   common    (8) flat colours, no animation; 2 per tab are free, the rest can be bought
 *   rare      (6) gradients / metal / illustrated backgrounds; buy or win
 *   epic      (4) animated (shimmer, pulse, rotating glow); buy or win
 *   legendary (2) animated + unique font/particles; ONLY from the Reliquary case or the wheel,
 *                 and an equipped legendary item gives the ★ next to the nickname
 */
export type CosmeticTab = 'text' | 'bg' | 'frame' | 'card' | 'theme';
export type CosmeticRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface CosmeticItem {
  id: string;
  tab: CosmeticTab;
  name: string;
  rarity: CosmeticRarity;
  icon: string;
  /** For text/bg: CSS class stored in the profile. For frame/card/theme: the id itself. */
  value: string;
}

export const COSMETICS: CosmeticItem[] = %s;

export const COSMETIC_TABS: Array<{ id: CosmeticTab; label: string; field: string; unlockField: string }> = [
  { id: 'text', label: 'Цвет ника', field: 'activeTextColor', unlockField: 'unlockedTextColors' },
  { id: 'bg', label: 'Фон карточки', field: 'activeTextBg', unlockField: 'unlockedTextBgs' },
  { id: 'frame', label: 'Рамка аватара', field: 'activeAvatarFrame', unlockField: 'unlockedFrames' },
  { id: 'card', label: 'Рамка в топе', field: 'activeCardFrame', unlockField: 'unlockedCardFrames' },
  { id: 'theme', label: 'Фон профиля', field: 'activeThemeId', unlockField: 'unlockedThemes' }
];

export const RARITY_INFO: Record<CosmeticRarity, { label: string; color: string; price: number | null; how: string }> = {
  common: { label: 'Обычная', color: '#a1a1aa', price: 80, how: 'Магазин стилей, Армейский ящик, барабан' },
  rare: { label: 'Редкая', color: '#38bdf8', price: 250, how: 'Магазин стилей, кейсы, барабан' },
  epic: { label: 'Эпическая', color: '#c084fc', price: 700, how: 'Магазин стилей, Квантовый кристалл и Реликварий, барабан' },
  legendary: { label: 'Легендарная', color: '#fbbf24', price: null, how: 'Только Реликварий Аликорна и барабан удачи. Даёт ★ у ника' }
};

/** The first two common items of every tab are free for everyone. */
export const FREE_COSMETIC_IDS = new Set(COSMETICS.filter(i => i.rarity === 'common' && /_0[12]$/.test(i.id)).map(i => i.id));

export const cosmeticsByTab = (tab: CosmeticTab) => COSMETICS.filter(i => i.tab === tab);
export const cosmeticById = (id?: string) => COSMETICS.find(i => i.id === id || i.value === id);

export function isCosmeticOwned(profile: any, item: CosmeticItem): boolean {
  if (!profile) return false;
  if (FREE_COSMETIC_IDS.has(item.id)) return true;
  if (profile.isInfiniteEquivaxes || String(profile.username || '').toLowerCase() === '@mrwhitepio') return true;
  const field = COSMETIC_TABS.find(t => t.id === item.tab)!.unlockField;
  return Array.isArray(profile[field]) && profile[field].includes(item.id);
}

/** True when the profile has a legendary item equipped (shows the ★ next to the nickname). */
export function hasLegendaryEquipped(profile: any): boolean {
  if (!profile) return false;
  return COSMETIC_TABS.some(t => {
    const item = cosmeticById(profile[t.field]);
    return item?.rarity === 'legendary';
  });
}
''' % json.dumps(items, ensure_ascii=False, indent=2)
with open(os.path.join(ROOT, "src", "services", "cosmetics.ts"), "w") as f:
    f.write(ts)
print("ok", len(items), "items,", len(css), "css rules")
