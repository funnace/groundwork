import { chatJSON } from './llm.ts';
import { config } from './config.ts';

// npm run check:llm: confirms the configured text model answers with JSON, and how long it takes.
const t = Date.now();
const r = await chatJSON<{ ok: boolean }>([{ role: 'user', content: 'Reply with the JSON object {"ok": true} and nothing else.' }]);
console.log(`${config.llmProvider}: ${JSON.stringify(r.data)} from ${r.model} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
