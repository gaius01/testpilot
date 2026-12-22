// Client side of AI generation. The DeepSeek key is kept by the "deepseek" Edge Function;
// the browser only sends the prompt and reads the reply as it streams back.
import type { RemoteBackend } from '../store/remote';
import { functionUrl, publicKey } from './supabase';

export interface KeyStatus {
  hasKey: boolean;
  /** e.g. "sk-…a1b2". */
  hint: string;
  updatedAt?: string;
}

export interface GenerateResult {
  content: string;
  /** "stop" when DeepSeek finished, "length" when it ran out of room, "" when the stream ended early. */
  finishReason: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface GenerateProgress {
  /** Everything DeepSeek has written so far. */
  text: string;
}

export interface AiClient {
  status(): Promise<KeyStatus>;
  saveKey(key: string): Promise<KeyStatus>;
  removeKey(): Promise<KeyStatus>;
  /** One generation request: nothing else is sent to DeepSeek. onProgress fires as text arrives. */
  generate(prompt: string, opts?: { onProgress?: (p: GenerateProgress) => void; signal?: AbortSignal }): Promise<GenerateResult>;
}

interface SseChunk {
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

/**
 * Reads complete server-sent event lines from a buffer. Returns the parsed chunks, whether
 * [DONE] was seen, and whatever partial line is left over for next time.
 */
export function parseSse(buffer: string): { chunks: SseChunk[]; done: boolean; rest: string } {
  const lines = buffer.split(/\r?\n/);
  const rest = lines.pop() ?? '';
  const chunks: SseChunk[] = [];
  let done = false;
  for (const line of lines) {
    if (!line.startsWith('data:')) continue; // blank lines and ": keep-alive" comments
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') {
      done = true;
      continue;
    }
    try {
      chunks.push(JSON.parse(payload) as SseChunk);
    } catch {
      /* ignore a malformed line */
    }
  }
  return { chunks, done, rest };
}

/** Streams one generation from the Edge Function, reporting the text as it grows. */
export async function streamGeneration(
  response: Response,
  onProgress?: (p: GenerateProgress) => void,
): Promise<GenerateResult> {
  const result: GenerateResult = { content: '', finishReason: '', usage: { promptTokens: 0, completionTokens: 0 } };
  if (!response.body) return result;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ? decoder.decode(value, { stream: !done }) : '';
    const parsed = parseSse(done ? `${buffer}\n` : buffer);
    buffer = parsed.rest;
    let grew = false;
    for (const c of parsed.chunks) {
      const choice = c.choices?.[0];
      if (choice?.delta?.content) {
        result.content += choice.delta.content;
        grew = true;
      }
      if (choice?.finish_reason) result.finishReason = choice.finish_reason;
      if (c.usage) result.usage = { promptTokens: c.usage.prompt_tokens ?? 0, completionTokens: c.usage.completion_tokens ?? 0 };
    }
    if (grew) onProgress?.({ text: result.content });
    if (done || parsed.done) break;
  }
  return result;
}

export const aiClient = (backend: RemoteBackend): AiClient => ({
  status: () => backend.ai<KeyStatus>({ action: 'status' }),
  saveKey: (key) => backend.ai<KeyStatus>({ action: 'save-key', key }),
  removeKey: () => backend.ai<KeyStatus>({ action: 'remove-key' }),
  async generate(prompt, opts) {
    const token = await backend.accessToken();
    let res: Response;
    try {
      res = await fetch(functionUrl('deepseek'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, apikey: publicKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate', prompt }),
        signal: opts?.signal,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    if (!res.ok) {
      let message = '';
      try {
        message = String(((await res.json()) as { error?: string }).error ?? '');
      } catch {
        /* not JSON */
      }
      throw new Error(message || `Generation failed (${res.status})`);
    }
    return streamGeneration(res, opts?.onProgress);
  },
});
