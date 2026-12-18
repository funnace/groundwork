import { config } from './config.ts';

export interface Msg { role: 'system' | 'user' | 'assistant'; content: string }

/** Ask for a JSON object. OpenRouter when a key is set, otherwise local Ollama. */
export async function chatJSON<T>(messages: Msg[], temperature = 0.4): Promise<{ data: T; model: string }> {
  if (config.llmProvider === 'openrouter') {
    if (!config.openrouterKey) throw new Error('LLM_PROVIDER=openrouter but OPENROUTER_API_KEY is empty');
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.openrouterKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.openrouterTextModel, messages, temperature, response_format: { type: 'json_object' } }),
    });
    if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const j: any = await res.json();
    return { data: parseJSON<T>(j.choices?.[0]?.message?.content ?? ''), model: config.openrouterTextModel };
  }
  // Stream, so response headers arrive immediately. On a slow CPU a non-streamed reply can take
  // longer than Node fetch's 5-minute headers timeout, which surfaces as a bare "fetch failed".
  const res = await fetch(`${config.ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.ollamaModel, messages, stream: true, format: 'json', options: { temperature } }),
  });
  if (!res.ok || !res.body) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 300)} (is "ollama serve" running?)`);
  let content = '';
  let buf = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const j = JSON.parse(line);
      if (j.error) throw new Error(`Ollama: ${j.error}`);
      content += j.message?.content ?? '';
    }
  }
  return { data: parseJSON<T>(content), model: `ollama/${config.ollamaModel}` };
}

/** Models sometimes wrap JSON in prose or code fences: take the outermost object. */
function parseJSON<T>(s: string): T {
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error(`model returned no JSON object: ${s.slice(0, 200)}`);
  const body = s.slice(start, end + 1);
  try {
    return JSON.parse(body) as T;
  } catch {
    // Small local models add // comments and trailing commas. Strip those and try once more.
    return JSON.parse(body.replace(/^\s*\/\/.*$/gm, '').replace(/,\s*([}\]])/g, '$1')) as T;
  }
}
