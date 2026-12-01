import { serverLog } from './serverLog';

export type BotStartResult = { success: boolean; error?: string } | undefined | null;

/** Errors that a retry cannot fix: wrong or missing token. */
export function isFatalBotStartError(error: string): boolean {
  return /unauthorized|not found|не настроен|not configured|не задан/i.test(error);
}

export function nextBootRetryDelayMs(attempt: number): number {
  return Math.min(5000 * 2 ** Math.max(0, attempt - 1), 120000);
}

/**
 * Starts a bot and keeps retrying on temporary failures (network hiccups while
 * the Render container boots, Telegram 5xx), so one failed request no longer
 * leaves a bot switched off until the next deploy.
 */
export async function startBotWithRetry(
  name: string,
  start: () => Promise<BotStartResult>,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))
): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    let error: string;
    try {
      const result = await start();
      if (result?.success) {
        if (attempt > 1) serverLog(name, 'info', `Polling started on attempt ${attempt}`);
        return true;
      }
      error = result?.error || 'unknown error';
    } catch (err: any) {
      error = err?.message || String(err);
    }

    if (isFatalBotStartError(error)) {
      serverLog(name, 'error', `Polling not started: ${error}. Fix the token in Render → Environment and redeploy.`);
      return false;
    }
    const delay = nextBootRetryDelayMs(attempt);
    serverLog(name, 'warn', `Polling start failed (attempt ${attempt}): ${error}. Retrying in ${Math.round(delay / 1000)}s`);
    await wait(delay);
  }
}
