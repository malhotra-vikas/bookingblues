import { opsRecorder } from './ops-recorder';

/** `fetch` for the OpenAI client that counts calls, failures and tokens. */
export async function meteredOpenAiFetch(
  ...args: Parameters<typeof globalThis.fetch>
): Promise<globalThis.Response> {
  let res: globalThis.Response;
  try {
    res = await globalThis.fetch(...args);
  } catch (err) {
    opsRecorder.count('ai', 'failed');
    throw err;
  }
  opsRecorder.count('ai', res.ok ? 'ok' : 'failed');
  if (res.ok) await countTokens(res.clone());
  return res;
}

async function countTokens(res: globalThis.Response): Promise<void> {
  try {
    const body = (await res.json()) as {
      model?: string;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    if (!body.usage) return;
    opsRecorder.count('ai.tokens_in', body.model ?? '', body.usage.prompt_tokens ?? 0);
    opsRecorder.count('ai.tokens_out', body.model ?? '', body.usage.completion_tokens ?? 0);
  } catch {
    // Token counts are bookkeeping; the reply itself is handled by the client.
  }
}
