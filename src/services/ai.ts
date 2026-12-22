// Client side of AI generation. The DeepSeek key is kept by the "deepseek" Edge Function;
// the browser only sends the prompt and gets the reply back.
import type { RemoteBackend } from '../store/remote';

export interface KeyStatus {
  hasKey: boolean;
  /** e.g. "sk-…a1b2". */
  hint: string;
  updatedAt?: string;
}

export interface GenerateResult {
  content: string;
  /** "length" when the reply was cut off. */
  finishReason: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface AiClient {
  status(): Promise<KeyStatus>;
  saveKey(key: string): Promise<KeyStatus>;
  removeKey(): Promise<KeyStatus>;
  /** One generation request: nothing else is sent to DeepSeek. */
  generate(prompt: string): Promise<GenerateResult>;
}

export const aiClient = (backend: RemoteBackend): AiClient => ({
  status: () => backend.ai<KeyStatus>({ action: 'status' }),
  saveKey: (key) => backend.ai<KeyStatus>({ action: 'save-key', key }),
  removeKey: () => backend.ai<KeyStatus>({ action: 'remove-key' }),
  generate: (prompt) => backend.ai<GenerateResult>({ action: 'generate', prompt }),
});
