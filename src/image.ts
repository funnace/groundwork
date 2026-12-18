import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { config } from './config.ts';
import type { Business } from './data.ts';

const OUT = new URL('../out/', import.meta.url).pathname;

/**
 * The picture carries no words. Image models still misspell text, so the headline,
 * the review quote and the button are laid over the picture in HTML, where they are exact.
 * Returns a served path, or null when no OpenRouter key is set (the card falls back to brand colours).
 */
export async function generateImage(scene: string, b: Business): Promise<{ url: string | null; prompt: string; model: string | null; error?: string }> {
  const prompt =
    `Realistic photograph for a ${b.trade} business's social media ad. ${scene}. ` +
    `Natural daylight, warm and honest, like a real job site photo, not stock. ` +
    `Absolutely no text, letters, logos, signage or watermarks. Square 1:1 composition, ` +
    `with a calm, uncluttered lower third where a caption will be placed.`;
  if (!config.openrouterKey) return { url: null, prompt, model: null };

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.openrouterKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.openrouterImageModel,
        modalities: ['image', 'text'],
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`OpenRouter image ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j: any = await res.json();
    const dataUrl: string | undefined = j.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    const m = dataUrl?.match(/^data:image\/(\w+);base64,(.+)$/);
    if (!m) throw new Error('image model returned no image');
    mkdirSync(OUT, { recursive: true });
    const file = `${randomUUID()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
    writeFileSync(OUT + file, Buffer.from(m[2], 'base64'));
    return { url: `/out/${file}`, prompt, model: config.openrouterImageModel };
  } catch (e) {
    return { url: null, prompt, model: config.openrouterImageModel, error: (e as Error).message };
  }
}
