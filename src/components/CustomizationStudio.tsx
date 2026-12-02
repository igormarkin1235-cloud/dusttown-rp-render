import React, { useMemo, useState } from 'react';
import { AppStateData, UserProfile } from '../types';
import { AvatarWithFrame } from './AvatarWithFrame';
import { PlayerCardFrame } from './PlayerCardFrame';
import { ProfileAnimatedTheme } from './ProfileAnimatedTheme';
import {
  COSMETIC_TABS,
  CosmeticItem,
  CosmeticRarity,
  CosmeticTab,
  RARITY_INFO,
  cosmeticById,
  cosmeticsByTab,
  hasLegendaryEquipped,
  isCosmeticOwned
} from '../services/cosmetics';

const RARITY_ORDER: CosmeticRarity[] = ['common', 'rare', 'epic', 'legendary'];

/** Small sample of an item inside its tile. */
const Swatch: React.FC<{ item: CosmeticItem; profile: UserProfile }> = ({ item, profile }) => {
  switch (item.tab) {
    case 'text':
      return <div className="flex h-14 items-center justify-center rounded-lg bg-zinc-950"><span className={`text-sm ${item.value}`}>{profile.displayName?.slice(0, 12) || 'Ник'}</span></div>;
    case 'bg':
      return <div className={`h-14 rounded-lg border-2 ${item.value}`} />;
    case 'frame':
      return <div className="flex h-14 items-center justify-center"><AvatarWithFrame avatarUrl={profile.avatarUrl} frameId={item.id} size="md" /></div>;
    case 'card':
      return (
        <div className="flex h-14 items-center justify-center">
          <PlayerCardFrame frameId={item.id} className="w-24"><div className="h-9 text-[9px] text-zinc-400 flex items-center justify-center">топ</div></PlayerCardFrame>
        </div>
      );
    case 'theme':
      return <div className="relative h-14 overflow-hidden rounded-lg"><ProfileAnimatedTheme themeId={item.id} /></div>;
  }
};

export const CustomizationStudio: React.FC<{
  currentUser: UserProfile;
  onStateUpdate: (data: AppStateData) => void;
}> = ({ currentUser, onStateUpdate }) => {
  const [tab, setTab] = useState<CosmeticTab>('text');
  const [selected, setSelected] = useState<CosmeticItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const tabInfo = COSMETIC_TABS.find(t => t.id === tab)!;
  const items = useMemo(() => cosmeticsByTab(tab), [tab]);
  const equippedRaw = (currentUser as any)[tabInfo.field] as string | undefined;
  const equipped = cosmeticById(equippedRaw);

  // Live preview: the selected item over what is equipped now.
  const preview = (field: string, t: CosmeticTab) => {
    if (selected && selected.tab === t) return t === 'text' || t === 'bg' ? selected.value : selected.id;
    return (currentUser as any)[field];
  };
  const pvText = preview('activeTextColor', 'text') || 'text-white';
  const pvBg = preview('activeTextBg', 'bg') || 'bg-zinc-950 border-zinc-800';
  const pvFrame = preview('activeAvatarFrame', 'frame');
  const pvCard = preview('activeCardFrame', 'card');
  const pvTheme = preview('activeThemeId', 'theme') || 'default';
  const previewHasLegend = hasLegendaryEquipped({
    activeTextColor: pvText, activeTextBg: pvBg, activeAvatarFrame: pvFrame, activeCardFrame: pvCard, activeThemeId: pvTheme
  });

  const call = async (url: string, body: any, okText: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Не получилось');
      if (data.fullData) onStateUpdate(data.fullData);
      setNotice({ ok: true, text: okText });
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const ownedCount = items.filter(i => isCosmeticOwned(currentUser, i)).length;
  const sel = selected && selected.tab === tab ? selected : null;
  const selOwned = sel ? isCosmeticOwned(currentUser, sel) : false;
  const selEquipped = sel ? equipped?.id === sel.id : false;
  const selPrice = sel ? RARITY_INFO[sel.rarity].price : null;

  return (
    <div className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-950 p-4 sm:p-6">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-heading text-base font-black uppercase tracking-wide text-amber-400">Студия стиля</h3>
        <span className="text-[11px] text-zinc-500">ℰQ: {currentUser.isInfiniteEquivaxes ? '∞' : currentUser.equivaxes}</span>
      </div>

      {/* Live preview */}
      <div className="relative overflow-hidden rounded-2xl border border-zinc-800 p-4">
        <ProfileAnimatedTheme themeId={pvTheme} customBgUrl={pvTheme === 'bg_custom_photo' ? currentUser.customBgUrl : undefined} />
        <div className="relative z-10 flex items-center gap-4">
          <AvatarWithFrame avatarUrl={currentUser.avatarUrl} frameId={pvFrame} size="lg" />
          <PlayerCardFrame frameId={pvCard} className="min-w-0 flex-1">
            <div className={`rounded-[14px] border px-3 py-2.5 ${pvBg}`}>
              <div className={`truncate text-base ${pvText}`}>{currentUser.displayName}{previewHasLegend && <span className="ml-1 text-amber-300">★</span>}</div>
              <div className="text-[10px] text-zinc-400">так тебя видят в топе и чате</div>
            </div>
          </PlayerCardFrame>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-5 gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
        {COSMETIC_TABS.map(t => {
          const owned = cosmeticsByTab(t.id).filter(i => isCosmeticOwned(currentUser, i)).length;
          return (
            <button key={t.id} onClick={() => { setTab(t.id); setSelected(null); setNotice(null); }}
              className={`rounded-lg px-1 py-2 text-[10px] font-bold leading-tight sm:text-xs ${tab === t.id ? 'bg-amber-500 text-black' : 'text-zinc-400 hover:text-zinc-200'}`}>
              {t.label}
              <span className="block text-[9px] font-normal opacity-70">{owned}/20</span>
            </button>
          );
        })}
      </div>

      {/* Items by rarity */}
      {RARITY_ORDER.map(rarity => {
        const group = items.filter(i => i.rarity === rarity);
        const info = RARITY_INFO[rarity];
        return (
          <section key={rarity}>
            <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
              <span className="text-xs font-black uppercase tracking-wider" style={{ color: info.color }}>{info.label}</span>
              <span className="text-[10px] text-zinc-500">{info.how}{info.price ? ` · ${info.price} ℰQ` : ''}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {group.map(item => {
                const owned = isCosmeticOwned(currentUser, item);
                const isOn = equipped?.id === item.id;
                const isSel = sel?.id === item.id;
                return (
                  <button key={item.id} onClick={() => { setSelected(item); setNotice(null); }}
                    className={`group relative rounded-xl border-2 bg-zinc-900/70 p-2 text-left transition ${isSel ? 'scale-[1.02]' : ''} ${rarity === 'legendary' ? 'cos-tile-legendary' : ''}`}
                    style={{ borderColor: isSel ? info.color : `${info.color}55` }}>
                    <Swatch item={item} profile={currentUser} />
                    <div className="mt-1.5 truncate text-[11px] font-bold text-zinc-200">{item.icon} {item.name}</div>
                    <div className="text-[10px]" style={{ color: isOn ? '#4ade80' : owned ? '#a1a1aa' : info.color }}>
                      {isOn ? '✓ Надето' : owned ? 'Есть' : info.price ? `${info.price} ℰQ` : '🔒 Реликварий / барабан'}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      {/* Action bar */}
      <div className="sticky bottom-2 z-20 rounded-2xl border border-zinc-700 bg-zinc-900/95 p-3 backdrop-blur">
        {sel ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold text-white">{sel.icon} {sel.name}</div>
              <div className="text-[10px]" style={{ color: RARITY_INFO[sel.rarity].color }}>{RARITY_INFO[sel.rarity].label}</div>
            </div>
            {selEquipped ? (
              <button disabled={busy} onClick={() => call('/api/cosmetics/equip', { userId: currentUser.id, tab, itemId: null }, 'Снято')}
                className="rounded-lg border border-zinc-600 px-3 py-2 text-xs font-bold text-zinc-200">Снять</button>
            ) : selOwned ? (
              <button disabled={busy} onClick={() => call('/api/cosmetics/equip', { userId: currentUser.id, tab, itemId: sel.id }, 'Надето!')}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-black text-black">Надеть</button>
            ) : selPrice ? (
              <button disabled={busy} onClick={() => call('/api/cosmetics/buy', { userId: currentUser.id, itemId: sel.id }, 'Куплено — теперь можно надеть')}
                className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-black text-black">Купить за {selPrice} ℰQ</button>
            ) : (
              <span className="text-[11px] text-amber-300">Только Реликварий Аликорна или 🎡 барабан</span>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span>Нажми на стиль — он появится в превью. Собрано: {ownedCount}/20.</span>
            {equipped && (
              <button disabled={busy} onClick={() => call('/api/cosmetics/equip', { userId: currentUser.id, tab, itemId: null }, 'Снято')}
                className="shrink-0 rounded-lg border border-zinc-700 px-2 py-1 text-zinc-300">Снять «{equipped.name}»</button>
            )}
          </div>
        )}
        {notice && <p className={`mt-2 text-[11px] ${notice.ok ? 'text-emerald-300' : 'text-red-300'}`}>{notice.text}</p>}
      </div>
    </div>
  );
};

export default CustomizationStudio;
