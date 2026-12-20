import type {
  AIProviderId,
  AppSettings,
  ChatMessage,
  ModelOption,
} from '../../src/shared/types';
import { PROVIDER_META } from '../../src/shared/constants';
import { CredentialStore } from './credentials';
import { sanitizeSecretStrings } from './database';

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  return { mimeType: match[1], base64: match[2] };
}

function classifyHttpError(status: number, body: string, provider: AIProviderId): string {
  const cleanBody = sanitizeSecretStrings(body).slice(0, 260);
  if (status === 401 || status === 403) {
    return `${PROVIDER_META[provider].shortName} rejected the API key (${status}). Please verify your key in Settings.`;
  }
  if (status === 404) {
    return `Selected model was not found (404). Open Settings and click "Fetch Models" to pick an active model. ${cleanBody}`;
  }
  if (status === 429) {
    return `Rate limit or quota reached (429). Wait a few seconds and retry. ${cleanBody}`;
  }
  if (status >= 500) {
    return `${PROVIDER_META[provider].shortName} server error (${status}). Please try again shortly.`;
  }
  return `${PROVIDER_META[provider].shortName} API error (${status}): ${cleanBody}`;
}

export class AIService {
  private credentials: CredentialStore;
  private aborters = new Map<string, AbortController>();

  constructor(credentials: CredentialStore) {
    this.credentials = credentials;
  }

  abort(requestId: string): void {
    const ctrl = this.aborters.get(requestId);
    if (ctrl) {
      ctrl.abort();
      this.aborters.delete(requestId);
    }
  }

  async fetchModels(provider: AIProviderId, customBaseUrl?: string): Promise<ModelOption[]> {
    const apiKey = this.credentials.getKey(provider);

    if (provider === 'gemini') {
      if (!apiKey) throw new Error('Save your Google Gemini API key in Settings first.');
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
        { headers: { 'x-goog-api-key': apiKey } },
      );
      if (!res.ok) throw new Error(classifyHttpError(res.status, await res.text(), provider));
      const json = (await res.json()) as {
        models?: Array<{
          name: string;
          displayName?: string;
          description?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      const items = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => {
          const id = m.name.replace(/^models\//, '');
          const visionCapable =
            !id.includes('embedding') &&
            !id.includes('aqa') &&
            !id.includes('tts') &&
            !id.includes('imagen');
          return {
            id,
            displayName: m.displayName || id,
            supportsVision: visionCapable,
            description: m.description?.slice(0, 110),
          };
        })
        .filter((m) => m.supportsVision && !m.id.startsWith('text-'))
        .sort((a, b) => {
          const score = (id: string) => {
            if (id === 'gemini-flash-latest') return -10;
            if (id.includes('flash') && !id.includes('lite')) return -5;
            if (id.includes('pro')) return -2;
            return 0;
          };
          return score(a.id) - score(b.id) || a.id.localeCompare(b.id);
        });
      return items.length > 0
        ? items
        : [{ id: 'gemini-flash-latest', displayName: 'Gemini Flash (Latest)', supportsVision: true }];
    }

    if (provider === 'openai') {
      if (!apiKey) throw new Error('Save your OpenAI API key in Settings first.');
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) throw new Error(classifyHttpError(res.status, await res.text(), provider));
      const json = (await res.json()) as { data?: Array<{ id: string }> };
      return (json.data ?? [])
        .map((m) => m.id)
        .filter((id) => /^(gpt-|o[134]-)/.test(id) && !id.includes('realtime') && !id.includes('audio'))
        .sort()
        .map((id) => ({
          id,
          displayName: id,
          supportsVision: /gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|o1|o3|o4/.test(id),
        }));
    }

    if (provider === 'anthropic') {
      return [
        { id: 'claude-sonnet-4-20250514', displayName: 'Claude Sonnet 4', supportsVision: true },
        { id: 'claude-3-7-sonnet-latest', displayName: 'Claude 3.7 Sonnet', supportsVision: true },
        { id: 'claude-3-5-haiku-latest', displayName: 'Claude 3.5 Haiku', supportsVision: true },
      ];
    }

    // Custom OpenAI-compatible
    const base = (customBaseUrl || 'http://localhost:11434/v1').replace(/\/+$/, '');
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(`${base}/models`, { headers });
    if (!res.ok) throw new Error(classifyHttpError(res.status, await res.text(), provider));
    const json = (await res.json()) as { data?: Array<{ id: string }> };
    return (json.data ?? []).map((m) => ({
      id: m.id,
      displayName: m.id,
      supportsVision: true,
    }));
  }

  async testConnection(
    settings: AppSettings,
    modelOverride?: string,
  ): Promise<{ ok: boolean; message: string; model: string }> {
    const provider = settings.provider;
    const apiKey = this.credentials.getKey(provider);
    if (provider !== 'custom' && !apiKey) {
      return {
        ok: false,
        message: `No API key saved for ${PROVIDER_META[provider].name}. Enter your key and click Save first.`,
        model: modelOverride || settings.chatModel,
      };
    }
    const model = modelOverride || settings.chatModel || PROVIDER_META[provider].defaultModel;
    try {
      let full = '';
      await this.streamChat({
        requestId: `test-${Date.now()}`,
        settings,
        model,
        systemPrompt: 'Reply in 4 words or fewer.',
        history: [],
        userText: 'Say hi as a cute axolotl.',
        onDelta: (chunk) => {
          full += chunk;
        },
      });
      return { ok: true, message: `Connected! Reply: "${full.trim()}"`, model };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        model,
      };
    }
  }

  async streamChat(params: {
    requestId: string;
    settings: AppSettings;
    model: string;
    systemPrompt: string;
    history: ChatMessage[];
    userText: string;
    imageDataUrl?: string;
    onDelta: (text: string) => void;
  }): Promise<{ fullText: string; inputTokens: number; outputTokens: number }> {
    const { settings, requestId } = params;
    const apiKey = this.credentials.getKey(settings.provider);
    if (settings.provider !== 'custom' && !apiKey) {
      throw new Error(
        `${PROVIDER_META[settings.provider].name} API key is not configured yet. Open Settings → AI Provider to add your key securely.`,
      );
    }

    const controller = new AbortController();
    this.aborters.set(requestId, controller);

    try {
      if (settings.provider === 'gemini') {
        return await this.streamGemini(params, apiKey!, controller.signal);
      }
      if (settings.provider === 'anthropic') {
        return await this.streamAnthropic(params, apiKey!, controller.signal);
      }
      // OpenAI & Custom OpenAI-compatible
      const base =
        settings.provider === 'openai'
          ? 'https://api.openai.com/v1'
          : (settings.customBaseUrl || 'http://localhost:11434/v1').replace(/\/+$/, '');
      return await this.streamOpenAICompat(params, base, apiKey, controller.signal);
    } finally {
      this.aborters.delete(requestId);
    }
  }

  private async streamGemini(
    params: {
      model: string;
      systemPrompt: string;
      history: ChatMessage[];
      userText: string;
      imageDataUrl?: string;
      onDelta: (text: string) => void;
    },
    apiKey: string,
    signal: AbortSignal,
  ): Promise<{ fullText: string; inputTokens: number; outputTokens: number }> {
    const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];

    for (const msg of params.history.slice(-16)) {
      if (msg.role === 'system') continue;
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      });
    }

    const userParts: Array<Record<string, unknown>> = [];
    if (params.imageDataUrl) {
      const { mimeType, base64 } = parseDataUrl(params.imageDataUrl);
      userParts.push({ inlineData: { mimeType, data: base64 } });
    }
    userParts.push({ text: params.userText || 'Describe what you see on my screen.' });
    contents.push({ role: 'user', parts: userParts });

    const modelId = params.model.replace(/^models\//, '');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelId,
    )}:streamGenerateContent?alt=sse`;

    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.7 },
      }),
    });

    if (!res.ok) {
      throw new Error(classifyHttpError(res.status, await res.text(), 'gemini'));
    }

    let fullText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    await consumeSse(res, (dataLine) => {
      if (!dataLine || dataLine === '[DONE]') return;
      try {
        const chunk = JSON.parse(dataLine) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        };
        const parts = chunk.candidates?.[0]?.content?.parts ?? [];
        for (const p of parts) {
          if (typeof p.text === 'string' && p.text.length > 0) {
            fullText += p.text;
            params.onDelta(p.text);
          }
        }
        if (chunk.usageMetadata) {
          inputTokens = chunk.usageMetadata.promptTokenCount ?? inputTokens;
          outputTokens = chunk.usageMetadata.candidatesTokenCount ?? outputTokens;
        }
      } catch {
        // Ignore non-JSON keepalive
      }
    });

    if (!fullText.trim()) {
      throw new Error('Empty response received from Gemini. The request may have been filtered or interrupted.');
    }

    return { fullText, inputTokens, outputTokens };
  }

  private async streamOpenAICompat(
    params: {
      settings: AppSettings;
      model: string;
      systemPrompt: string;
      history: ChatMessage[];
      userText: string;
      imageDataUrl?: string;
      onDelta: (text: string) => void;
    },
    baseUrl: string,
    apiKey: string | null,
    signal: AbortSignal,
  ): Promise<{ fullText: string; inputTokens: number; outputTokens: number }> {
    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: params.systemPrompt },
    ];
    for (const msg of params.history.slice(-16)) {
      if (msg.role === 'system') continue;
      messages.push({ role: msg.role, content: msg.content });
    }

    if (params.imageDataUrl) {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: params.userText || 'Describe what you see on my screen.' },
          { type: 'image_url', image_url: { url: params.imageDataUrl } },
        ],
      });
    } else {
      messages.push({ role: 'user', content: params.userText });
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify({
        model: params.model,
        messages,
        stream: true,
      }),
    });

    if (!res.ok) {
      throw new Error(classifyHttpError(res.status, await res.text(), params.settings.provider));
    }

    let fullText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    await consumeSse(res, (dataLine) => {
      if (!dataLine || dataLine === '[DONE]') return;
      try {
        const chunk = JSON.parse(dataLine) as {
          choices?: Array<{ delta?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        const delta = chunk.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          fullText += delta;
          params.onDelta(delta);
        }
        if (chunk.usage) {
          inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
          outputTokens = chunk.usage.completion_tokens ?? outputTokens;
        }
      } catch {
        // ignore keepalive
      }
    });

    if (!fullText.trim()) {
      throw new Error('Empty response received from provider.');
    }

    return { fullText, inputTokens, outputTokens };
  }

  private async streamAnthropic(
    params: {
      model: string;
      systemPrompt: string;
      history: ChatMessage[];
      userText: string;
      imageDataUrl?: string;
      onDelta: (text: string) => void;
    },
    apiKey: string,
    signal: AbortSignal,
  ): Promise<{ fullText: string; inputTokens: number; outputTokens: number }> {
    const messages: Array<Record<string, unknown>> = [];
    for (const msg of params.history.slice(-16)) {
      if (msg.role === 'system') continue;
      messages.push({ role: msg.role, content: msg.content });
    }
    if (params.imageDataUrl) {
      const { mimeType, base64 } = parseDataUrl(params.imageDataUrl);
      messages.push({
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: mimeType, data: base64 },
          },
          { type: 'text', text: params.userText || 'Describe what you see on my screen.' },
        ],
      });
    } else {
      messages.push({ role: 'user', content: params.userText });
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: params.model,
        max_tokens: 2048,
        system: params.systemPrompt,
        messages,
        stream: true,
      }),
    });

    if (!res.ok) {
      throw new Error(classifyHttpError(res.status, await res.text(), 'anthropic'));
    }

    let fullText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    await consumeSse(res, (dataLine) => {
      if (!dataLine) return;
      try {
        const evt = JSON.parse(dataLine) as {
          type?: string;
          delta?: { text?: string };
          message?: { usage?: { input_tokens?: number } };
          usage?: { output_tokens?: number };
        };
        if (evt.type === 'content_block_delta' && evt.delta?.text) {
          fullText += evt.delta.text;
          params.onDelta(evt.delta.text);
        } else if (evt.type === 'message_start' && evt.message?.usage?.input_tokens) {
          inputTokens = evt.message.usage.input_tokens;
        } else if (evt.type === 'message_delta' && evt.usage?.output_tokens) {
          outputTokens = evt.usage.output_tokens;
        }
      } catch {
        // ignore
      }
    });

    if (!fullText.trim()) {
      throw new Error('Empty response received from Claude.');
    }

    return { fullText, inputTokens, outputTokens };
  }
}

async function consumeSse(res: Response, onData: (data: string) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.startsWith('data:')) {
        onData(line.slice(5).trim());
      }
    }
  }
  const tail = buffer.trim();
  if (tail.startsWith('data:')) {
    onData(tail.slice(5).trim());
  }
}
