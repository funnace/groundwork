import { loadBusinesses, type Business } from './data.ts';
import { search, type Hit } from './retrieve.ts';
import { chatJSON, type Msg } from './llm.ts';
import { checkGrounding, type AdDraft, type Grounding } from './ground.ts';
import { generateImage } from './image.ts';

export interface Brief {
  businessId: string;
  serviceId: string;
  angle?: string;               // e.g. "fast response", "honest pricing"; empty = let the reviews decide
  platform?: 'facebook' | 'instagram' | 'google';
  withImage?: boolean;
}

export interface Attempt { draft: AdDraft; grounding: Grounding; ms: number }

const MAX_ATTEMPTS = 3;

export async function generateAd(brief: Brief) {
  const t0 = Date.now();
  const b = loadBusinesses().find((x) => x.id === brief.businessId);
  if (!b) throw new Error(`unknown business ${brief.businessId}`);
  const service = b.services.find((s) => s.id === brief.serviceId) ?? b.services[0];

  // Retrieval: the reviews that best back this service + angle, plus past posts for voice.
  const query = [brief.angle, service.name, service.text].filter(Boolean).join('. ');
  const [reviews, posts] = await Promise.all([
    search({ businessId: b.id, query, kinds: ['review'], minRating: 4, k: 6 }),
    search({ businessId: b.id, query, kinds: ['post'], k: 2 }),
  ]);
  const evidence: Hit[] = [...reviews, ...posts];

  const messages: Msg[] = [
    { role: 'system', content: systemPrompt(b, brief) },
    { role: 'user', content: userPrompt(b, service.text, brief, reviews, posts) },
  ];

  const attempts: Attempt[] = [];
  let lastError = '';
  let model = '';
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const ts = Date.now();
    let draft: AdDraft;
    try {
      const r = await chatJSON<AdDraft>(messages, i === 0 ? 0.5 : 0.2);
      draft = r.data;
      model = r.model;
    } catch (e) {
      lastError = (e as Error).message;
      if (!/JSON|Unexpected token|Expected/.test(lastError)) throw e; // network/provider errors: fail fast
      messages.push({ role: 'user', content: `That was not valid JSON (${(e as Error).message}). Reply with only the JSON object.` });
      continue;
    }
    const grounding = checkGrounding(draft, evidence, b);
    attempts.push({ draft, grounding, ms: Date.now() - ts });
    if (grounding.ok) break;
    // Self-correction: show the model exactly which checks failed and ask again.
    messages.push(
      { role: 'assistant', content: JSON.stringify(draft) },
      { role: 'user', content: `These checks failed:\n- ${grounding.issues.join('\n- ')}\n\nFix them. Copy every quote character for character from the cited review. Return the full JSON again.` },
    );
  }
  if (!attempts.length) throw new Error(`model never returned valid JSON: ${lastError}`);

  const best = attempts.reduce((a, c) => (c.grounding.issues.length < a.grounding.issues.length ? c : a));
  const final = repair(best.draft, best.grounding, reviews);

  const image = brief.withImage === false
    ? { url: null, prompt: '', model: null }
    : await generateImage(final.image_prompt || `${service.name} for a home in ${b.city}`, b);

  return {
    business: { id: b.id, name: b.name, city: b.city, phone: b.phone, brand: b.brand, trade: b.trade },
    service,
    brief,
    query,
    evidence,
    ad: final,
    grounding: best.grounding,
    attempts: attempts.map((a) => ({ ok: a.grounding.ok, issues: a.grounding.issues, ms: a.ms })),
    image,
    model,
    ms: Date.now() - t0,
  };
}

/** Never ship an unverified quote: drop failed claims, and fall back to a real review for the testimonial. */
function repair(draft: AdDraft, g: Grounding, reviews: Hit[]): AdDraft & { repaired: string[] } {
  const repaired: string[] = [];
  const claims = g.claims.filter((c) => c.ok);
  if (claims.length < g.claims.length) repaired.push(`dropped ${g.claims.length - claims.length} unverified claim(s)`);
  let testimonial = draft.testimonial;
  if (!g.testimonial.ok && reviews[0]) {
    const first = reviews[0].content.split(/(?<=[.!?])\s+/)[0];
    testimonial = { quote: first, review_id: reviews[0].id };
    repaired.push(`testimonial replaced with a verified sentence from ${reviews[0].id}`);
  }
  return { ...draft, claims, testimonial, repaired };
}

function systemPrompt(b: Business, brief: Brief) {
  return `You write short, honest ads for local service businesses. Brand voice: ${b.brand.tone}.

Hard rules:
- Every factual claim about the business must come from a customer review in the evidence, and you must cite it.
- A quote must be copied word for word from the cited review: a continuous run of 4 to 15 words, no edits, no ellipses.
- Do not invent numbers, prices, discounts, guarantees, years in business, or "24/7". Only use numbers that appear in the evidence.
- Past posts show the business's voice only. Never cite them as proof.
- headline: at most 40 characters. primary_text: at most 280 characters, written for ${brief.platform ?? 'facebook'}.

- cta: 2 to 4 words, e.g. "Book a visit".
- claims: 2 to 4 of them, each one used in primary_text.
- image_prompt: one sentence describing a realistic photo of the finished job, with no people's faces and no text.

Reply with only a JSON object with exactly these keys, no comments, no markdown:
{"headline": "...", "primary_text": "...", "cta": "...", "testimonial": {"quote": "...", "review_id": "..."}, "claims": [{"claim": "...", "review_id": "...", "quote": "..."}], "image_prompt": "..."}`;
}

function userPrompt(b: Business, serviceText: string, brief: Brief, reviews: Hit[], posts: Hit[]) {
  const rv = reviews.map((r) => `[${r.id}] ${r.meta.rating}★ ${r.meta.author}: "${r.content}"`).join('\n');
  const ps = posts.map((p) => `[${p.id}] ${p.content}`).join('\n');
  return `Business: ${b.name}, ${b.trade} in ${b.city}. Phone ${b.phone}.
Service to advertise: ${serviceText}
Angle: ${brief.angle?.trim() || 'whatever the reviews praise most'}

Customer reviews (the only allowed proof):
${rv}

Past posts (voice only, not proof):
${ps || '(none)'}`;
}
