import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramWebAppUser {
  id: number;
  username?: string;
}

export function verifyTelegramWebAppInitData(
  initData: string,
  botToken: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): TelegramWebAppUser | null {
  if (!initData || !botToken) return null;

  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get('hash') || '';
    const authDate = Number(params.get('auth_date'));
    if (!/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate)) return null;
    if (authDate > nowSeconds + 60 || nowSeconds - authDate > 86400) return null;

    const dataCheckString = [...params.entries()]
      .filter(([key]) => key !== 'hash')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');
    const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expectedHash = createHmac('sha256', secretKey).update(dataCheckString).digest();
    const actualHash = Buffer.from(receivedHash, 'hex');
    if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) return null;

    const userValue = params.get('user');
    if (!userValue) return null;
    const user = JSON.parse(userValue) as TelegramWebAppUser;
    return Number.isSafeInteger(user.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
}
