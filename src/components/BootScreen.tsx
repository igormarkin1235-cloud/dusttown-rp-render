import React, { useEffect, useState } from 'react';
import { AppStateData, UserProfile } from '../types';

type Role = 'owner' | 'admin' | 'user';

const ROLE_LABEL: Record<Role, string> = {
  owner: 'СОЗДАТЕЛЬ',
  admin: 'АДМИН',
  user: 'ПОЛЬЗОВАТЕЛЬСКИЙ ДОСТУП'
};

/**
 * Terminal boot sequence shown while the app renders underneath: login confirmations,
 * the player's key stats, a big "ЗАГРУЗКА" with the access role, then a falling dash
 * line wipes the screen and the app appears. About 3 seconds in total.
 */
export const BootScreen: React.FC<{
  profile: UserProfile;
  appState: AppStateData;
  role: Role;
  onDone: () => void;
}> = ({ profile, appState, role, onDone }) => {
  const [step, setStep] = useState(0);
  const [wipe, setWipe] = useState(false);
  const [version, setVersion] = useState<string>('');

  useEffect(() => {
    fetch('/api/version').then(r => r.json()).then(d => setVersion(d?.version ? `v${d.version}` : '')).catch(() => {});
    const timers = [250, 600, 850, 1100, 1350, 1650].map((ms, i) => setTimeout(() => setStep(i + 1), ms));
    timers.push(setTimeout(() => setWipe(true), 2250));
    timers.push(setTimeout(onDone, 3150));
    return () => timers.forEach(clearTimeout);
  }, []);

  const uname = profile.loginPlatform === 'discord' ? (profile.discordUsername || profile.username) : profile.username;
  const awards = (appState.awards || []).filter((a: any) => String(a?.recipientUsername || '').toLowerCase() === String(profile.username || '').toLowerCase()).length;
  const balance = profile.isInfiniteEquivaxes ? '∞' : (profile.equivaxes ?? 0).toLocaleString('ru-RU');
  const line = 'text-[13px] leading-relaxed';

  return (
    <div className="fixed inset-0 z-[99990] overflow-hidden bg-black font-mono text-lime-400" aria-hidden="true">
      <div className="absolute right-3 top-3 text-[10px] text-lime-800">{version}</div>
      <div className="mx-auto flex h-full max-w-md flex-col justify-center px-6">
        <h1 className="text-xl font-black tracking-[0.25em] text-lime-300 drop-shadow-[0_0_10px_#84cc16]">DUSTTOWN COLLECTIVE</h1>
        <p className="mb-5 text-[10px] tracking-[0.3em] text-lime-800">RP-HUB TERMINAL</p>

        {step >= 1 && <p className={line}>● ВХОД В СИСТЕМУ<span className="boot-dots" /></p>}
        {step >= 2 && <p className={line}>✓ Юзернейм подтверждён: <span className="text-lime-200">{uname}</span></p>}
        {step >= 3 && <p className={line}>✓ Никнейм подтверждён: <span className="text-lime-200">{profile.displayName}</span></p>}
        {step >= 4 && <p className={line}>✓ Пароль подтверждён</p>}
        {step >= 5 && (
          <p className={`${line} text-lime-500`}>
            ℰQ: {balance} · Заслуги: {awards} · Ивентов: {profile.eventsAttended || 0} · РП: {profile.plannedRpsAttended || 0}
          </p>
        )}
        {step >= 6 && (
          <div className="mt-6">
            <p className="text-4xl font-black tracking-[0.2em] text-lime-300 drop-shadow-[0_0_14px_#84cc16]">ЗАГРУЗКА</p>
            <p className={`mt-1 text-xs font-bold tracking-[0.25em] ${role === 'owner' ? 'text-amber-300' : role === 'admin' ? 'text-sky-300' : 'text-lime-600'}`}>
              {ROLE_LABEL[role]}
            </p>
          </div>
        )}
      </div>

      {wipe && (
        <div className="boot-wipe absolute inset-x-0 top-0">
          <div className="h-full w-full bg-black" />
          <div className="boot-wipe-edge overflow-hidden whitespace-nowrap text-lime-400 drop-shadow-[0_0_6px_#84cc16]">
            {'— '.repeat(80)}
          </div>
        </div>
      )}
    </div>
  );
};

export default BootScreen;
