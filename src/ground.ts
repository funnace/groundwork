import type { Hit } from './retrieve.ts';

export interface Claim { claim: string; review_id: string; quote: string }
export interface AdDraft {
  headline: string;
  primary_text: string;
  cta: string;
  testimonial: { quote: string; review_id: string };
  claims: Claim[];
  image_prompt: string;
}
export interface ClaimCheck extends Claim { ok: boolean; reason?: string; author?: string; rating?: number }
export interface Grounding {
  ok: boolean;
  issues: string[];
  claims: ClaimCheck[];
  testimonial: ClaimCheck;
}

const norm = (s: string) =>
  s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Deterministic checks; no model grades another model here.
 * 1. Every claim and the testimonial cite a review that was actually retrieved.
 * 2. The quote is a verbatim (normalised) substring of that review.
 * 3. Every number in the ad copy appears in some retrieved evidence, so the model
 *    cannot invent "24/7", "$99" or "500+ jobs".
 */
export function checkGrounding(ad: AdDraft, evidence: Hit[], business: { phone: string }): Grounding {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const issues: string[] = [];

  const checkQuote = (raw: Claim): ClaimCheck => {
    // Small models echo the prompt's "[bh-r01]" label format; the id itself is what counts.
    const c = { ...raw, review_id: String(raw.review_id ?? '').replace(/[\[\]\s]/g, '') };
    const src = byId.get(c.review_id);
    if (!src) return { ...c, ok: false, reason: `cites ${c.review_id}, which was not in the retrieved evidence` };
    if (src.kind !== 'review') return { ...c, ok: false, reason: `${c.review_id} is a ${src.kind}, not a customer review` };
    const q = norm(c.quote ?? '');
    if (q.split(' ').length < 3) return { ...c, ok: false, reason: 'quote is shorter than 3 words' };
    if (!norm(src.content).includes(q)) return { ...c, ok: false, reason: `quote is not word-for-word in ${c.review_id}` };
    return { ...c, ok: true, author: src.meta.author, rating: src.meta.rating };
  };

  const claims = (ad.claims ?? []).map(checkQuote);
  claims.filter((c) => !c.ok).forEach((c) => issues.push(`claim "${c.claim}": ${c.reason}`));
  if (claims.length === 0) issues.push('ad makes no cited claims');

  const t = ad.testimonial ?? { quote: '', review_id: '' };
  const testimonial = checkQuote({ claim: 'testimonial', ...t });
  if (!testimonial.ok) issues.push(`testimonial: ${testimonial.reason}`);

  const allEvidence = norm(evidence.map((e) => e.content).join(' ')) + ' ' + business.phone.replace(/\D/g, '');
  const numbers = `${ad.headline} ${ad.primary_text} ${ad.cta}`.match(/\d[\d,.:/%]*/g) ?? [];
  for (const n of numbers) {
    const bare = n.replace(/[^\d]/g, '');
    if (bare && !allEvidence.includes(bare)) issues.push(`number "${n}" in the copy does not appear in any evidence`);
  }

  if ((ad.headline ?? '').length > 40) issues.push(`headline is ${ad.headline.length} chars; limit is 40`);
  if ((ad.primary_text ?? '').length > 280) issues.push(`primary text is ${ad.primary_text.length} chars; limit is 280`);

  return { ok: issues.length === 0, issues, claims, testimonial };
}
