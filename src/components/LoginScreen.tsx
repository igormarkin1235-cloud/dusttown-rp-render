import React, { useEffect, useState } from 'react';
import { AppStateData } from '../types';

type Platform = 'telegram' | 'discord';

export interface LoginResult {
  token: string;
  profileId: string;
  fullData: AppStateData;
}

/** Website login: Telegram/Discord username + nickname + 8-digit recovery password. */
export const LoginScreen: React.FC<{ onLoggedIn: (result: LoginResult) => void }> = ({ onLoggedIn }) => {
  const tgUser = typeof window !== 'undefined' ? (window as any).Telegram?.WebApp?.initDataUnsafe?.user : undefined;
  const [platform, setPlatform] = useState<Platform>('telegram');
  const [username, setUsername] = useState<string>(tgUser?.username ? `@${tgUser.username}` : '');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ exists: boolean; protected: boolean; nickname: string | null } | null>(null);

  // Tell the player whether this username already has a profile (and if it is protected).
  useEffect(() => {
    setFound(null);
    const name = username.trim();
    if (name.replace('@', '').length < 2) return;
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/auth/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platform, username: name }) });
        const data = await res.json();
        setFound(data);
        if (data.exists && data.nickname && !nickname) setNickname(data.nickname);
      } catch { /* offline: the login itself will report it */ }
    }, 400);
    return () => clearTimeout(t);
  }, [platform, username]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{8}$/.test(password)) return setError('Пароль восстановления — ровно 8 цифр');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform, username: username.trim(), nickname: nickname.trim(), password, device: navigator.userAgent })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Не удалось войти');
      onLoggedIn({ token: data.token, profileId: data.profileId, fullData: data.fullData });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full rounded-lg border border-lime-500/30 bg-black px-3 py-2.5 font-mono text-sm text-lime-200 placeholder:text-lime-900 outline-none focus:border-lime-400';

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-black p-4 font-mono text-lime-300">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-lime-500/40 bg-zinc-950 p-5 shadow-[0_0_40px_rgba(132,204,22,.15)]">
        <div>
          <h1 className="text-lg font-black tracking-[0.2em] text-lime-400">DUSTTOWN COLLECTIVE</h1>
          <p className="mt-1 text-[11px] text-lime-700">терминал доступа · RP-хаб</p>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          {(['telegram', 'discord'] as const).map(p => (
            <button key={p} type="button" onClick={() => setPlatform(p)}
              className={`rounded-lg border py-2 font-bold ${platform === p ? 'border-lime-400 bg-lime-400/15 text-lime-200' : 'border-lime-900 text-lime-700'}`}>
              {p === 'telegram' ? 'Telegram' : 'Discord'}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] text-lime-600">Юзернейм {platform === 'telegram' ? 'Telegram' : 'Discord'} (виден только тебе)</span>
          <input className={input} value={username} onChange={e => setUsername(e.target.value)} placeholder={platform === 'telegram' ? '@username' : 'username'} autoComplete="username" required />
        </label>
        {found?.exists && (
          <p className="text-[11px] text-lime-500">
            ✓ Профиль найден{found.nickname ? ` («${found.nickname}»)` : ''}. {found.protected ? 'Он защищён — введи свой пароль восстановления.' : 'Придумай пароль — он защитит профиль.'}
          </p>
        )}

        <label className="block space-y-1">
          <span className="text-[11px] text-lime-600">Никнейм в приложении (его видят все)</span>
          <input className={input} value={nickname} onChange={e => setNickname(e.target.value)} placeholder="Как тебя звать в Пустоши" maxLength={24} />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] text-lime-600">Пароль восстановления — 8 цифр</span>
          <input className={`${input} tracking-[0.4em]`} value={password} onChange={e => setPassword(e.target.value.replace(/\D/g, '').slice(0, 8))}
            inputMode="numeric" type="password" placeholder="••••••••" autoComplete="current-password" required />
          <span className="block text-[10px] text-lime-800">Запомни его: по нему профиль восстанавливается на любом устройстве.</span>
        </label>

        {error && <p className="rounded-lg border border-red-500/40 bg-red-950/40 p-2 text-xs text-red-300">{error}</p>}

        <button type="submit" disabled={busy}
          className="w-full rounded-lg bg-lime-500 py-3 text-sm font-black uppercase tracking-widest text-black hover:bg-lime-400 disabled:opacity-50">
          {busy ? 'Подключение…' : 'Войти в систему'}
        </button>
      </form>
    </div>
  );
};

export default LoginScreen;
