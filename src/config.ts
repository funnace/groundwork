import 'dotenv/config';

const env = (k: string, d = '') => (process.env[k] ?? d).trim();

export const config = {
  databaseUrl: env('DATABASE_URL', 'postgres://groundwork:groundwork@localhost:5433/groundwork'),
  llmProvider: (env('LLM_PROVIDER') || (env('OPENROUTER_API_KEY') ? 'openrouter' : 'ollama')) as 'openrouter' | 'ollama',
  ollamaUrl: env('OLLAMA_URL', 'http://localhost:11434'),
  ollamaModel: env('OLLAMA_MODEL', 'llama3.2'),
  openrouterKey: env('OPENROUTER_API_KEY'),
  openrouterTextModel: env('OPENROUTER_TEXT_MODEL', 'anthropic/claude-sonnet-5.5'),
  openrouterImageModel: env('OPENROUTER_IMAGE_MODEL', 'google/gemini-3.1-flash-image'),
  port: Number(env('PORT', '8787')),
};
