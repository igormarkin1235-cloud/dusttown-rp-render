import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { AppStateData, UserProfile } from '../types';

const SEGMENTS = ['common', 'rare', 'common', 'epic', 'common', 'legendary', 'common', 'rare', 'common', 'relic'] as const;
type Rarity = typeof SEGMENTS[number];

const RARITY: Record<Rarity, { label: string; color: string; text: string }> = {
  common: { label: 'Обычное', color: '#3f3f46', text: '#e4e4e7' },
  rare: { label: 'Редкое', color: '#0369a1', text: '#e0f2fe' },
  epic: { label: 'Эпик', color: '#7e22ce', text: '#f3e8ff' },
  legendary: { label: 'Легенда', color: '#d97706', text: '#fffbeb' },
  relic: { label: 'РЕЛИКТ', color: '#b91c1c', text: '#fff1f2' }
};
const COOLDOWN = 24 * 60 * 60 * 1000;

interface Prize { rarity: Rarity; label: string; icon: string; convertedFromDuplicate?: boolean }

function formatLeft(ms: number): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h} ч ${m.toString().padStart(2, '0')} мин`;
}

/** The wheel itself: 10 segments drawn as SVG arcs. */
const WheelSvg: React.FC<{ rotation: number; spinning: boolean }> = ({ rotation, spinning }) => {
  const size = 280;
  const r = size / 2;
  const seg = 360 / SEGMENTS.length;
  const paths = useMemo(() => SEGMENTS.map((rarity, i) => {
    const a0 = ((i * seg - 90 - seg / 2) * Math.PI) / 180;
    const a1 = (((i + 1) * seg - 90 - seg / 2) * Math.PI) / 180;
    const x0 = r + r * Math.cos(a0), y0 = r + r * Math.sin(a0);
    const x1 = r + r * Math.cos(a1), y1 = r + r * Math.sin(a1);
    const mid = ((i * seg - 90) * Math.PI) / 180;
    return { rarity, d: `M${r},${r} L${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1} Z`, tx: r + r * 0.66 * Math.cos(mid), ty: r + r * 0.66 * Math.sin(mid), rot: i * seg };
  }), []);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-full w-full drop-shadow-[0_0_25px_rgba(245,158,11,.35)]"
      style={{ transform: `rotate(${rotation}deg)`, transition: spinning ? 'transform 4.8s cubic-bezier(.12,.75,.12,1)' : 'none' }}
    >
      {paths.map((p, i) => (
        <g key={i}>
          <path d={p.d} fill={RARITY[p.rarity].color} stroke="#09090b" strokeWidth="2" />
          <text x={p.tx} y={p.ty} fill={RARITY[p.rarity].text} fontSize="11" fontWeight="800" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${p.rot} ${p.tx} ${p.ty})`}>
            {p.rarity === 'relic' ? '🏺' : p.rarity === 'legendary' ? '★' : RARITY[p.rarity].label}
          </text>
        </g>
      ))}
      <circle cx={r} cy={r} r="26" fill="#09090b" stroke="#f59e0b" strokeWidth="3" />
      <text x={r} y={r} fontSize="20" textAnchor="middle" dominantBaseline="central">🎡</text>
    </svg>
  );
};

export const DailyWheel: React.FC<{
  currentUser: UserProfile;
  onClose: () => void;
  onStateUpdate: (data: AppStateData) => void;
}> = ({ currentUser, onClose, onStateUpdate }) => {
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [prize, setPrize] = useState<Prize | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [nextAt, setNextAt] = useState(() => (Date.parse(currentUser.lastWheelSpinAt || '') || 0) + COOLDOWN);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const ready = now >= nextAt;

  const spin = async () => {
    if (spinning || !ready) return;
    setError('');
    setPrize(null);
    try {
      const res = await fetch('/api/wheel/spin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUser.id })
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.nextSpinAt) setNextAt(data.nextSpinAt);
        throw new Error(data.error || 'Барабан заело');
      }
      const seg = 360 / SEGMENTS.length;
      // Land the pointer (top) on the won segment, after several full turns.
      const target = 360 * 6 + (360 - data.segmentIndex * seg) + (Math.random() - 0.5) * seg * 0.6;
      setSpinning(true);
      setRotation(prev => prev - (prev % 360) + target);
      window.setTimeout(() => {
        setSpinning(false);
        setPrize(data.prize);
        setNextAt(data.nextSpinAt);
        if (data.fullData) onStateUpdate(data.fullData);
        try { (window as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success'); } catch {}
      }, 5000);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const meta = prize ? RARITY[prize.rarity] : null;

  return (
    <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-label="Барабан удачи">
      <div className="relative w-full max-w-sm rounded-3xl border border-amber-500/40 bg-zinc-950 p-5 text-center shadow-2xl">
        <button onClick={onClose} className="absolute right-3 top-3 p-1.5 text-zinc-500 hover:text-white" aria-label="Закрыть">
          <X className="h-5 w-5" />
        </button>
        <h3 className="font-heading text-lg font-black uppercase tracking-wide text-amber-300">Барабан удачи</h3>
        <p className="mt-1 text-[11px] text-zinc-400">1 бесплатное вращение раз в сутки · легендарки и 🏺 РЕЛИКТ — доступ к «Пред-релизу»</p>

        <div className="relative mx-auto mt-4 aspect-square w-full max-w-[280px]">
          <div className="absolute left-1/2 top-[-6px] z-10 h-0 w-0 -translate-x-1/2 border-x-[12px] border-t-[22px] border-x-transparent border-t-amber-400 drop-shadow" />
          <WheelSvg rotation={rotation} spinning={spinning} />
        </div>

        {prize && meta && (
          <div className="mt-4 rounded-2xl border p-3" style={{ borderColor: meta.color, background: `${meta.color}22` }}>
            <div className="text-[11px] font-black uppercase tracking-widest" style={{ color: meta.text }}>{meta.label}</div>
            <div className="mt-1 text-sm font-bold text-white">{prize.icon} {prize.label}</div>
            {!prize.convertedFromDuplicate && prize.rarity !== 'relic' && !/ℰQ$/.test(prize.label) && (
              <div className="mt-1 text-[11px] text-zinc-400">Уже в профиле — примени в настройках оформления.</div>
            )}
          </div>
        )}
        {error && <p className="mt-3 text-xs text-red-300">{error}</p>}

        <button
          onClick={spin}
          disabled={!ready || spinning}
          className="mt-4 w-full rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-amber-400 py-3 text-sm font-black uppercase text-black shadow-lg transition active:scale-[.98] disabled:from-zinc-700 disabled:via-zinc-700 disabled:to-zinc-700 disabled:text-zinc-400"
        >
          {spinning ? 'Крутится…' : ready ? 'Крутить!' : `Через ${formatLeft(nextAt - now)}`}
        </button>
      </div>
    </div>
  );
};

export default DailyWheel;
