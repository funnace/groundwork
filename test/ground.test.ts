import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGrounding, type AdDraft } from '../src/ground.ts';
import type { Hit } from '../src/retrieve.ts';

const ev: Hit[] = [
  { id: 'bh-r01', kind: 'review', content: 'Called on a Tuesday morning and Marco was here that same afternoon. You cannot tell where the patch is.', meta: { author: 'Denise P.', rating: 5 }, vectorRank: 1, keywordRank: null, score: 1 },
  { id: 'bh-p01', kind: 'post', content: 'Before and after: a hallway wall patched in one visit.', meta: {}, vectorRank: 2, keywordRank: null, score: 1 },
];
const biz = { phone: '(555) 010-0142' };
const base: AdDraft = {
  headline: 'Holes patched the same day',
  primary_text: 'Call (555) 010-0142. A neighbour said Marco was here that same afternoon.',
  cta: 'Book a visit',
  testimonial: { quote: 'You cannot tell where the patch is', review_id: 'bh-r01' },
  claims: [{ claim: 'Same-day visits', review_id: 'bh-r01', quote: 'Marco was here that same afternoon' }],
  image_prompt: 'patched wall',
};

test('verbatim quotes pass, ignoring case and punctuation', () => {
  const g = checkGrounding({ ...base, testimonial: { quote: 'you CANNOT tell where the patch is!', review_id: 'bh-r01' } }, ev, biz);
  assert.equal(g.ok, true, g.issues.join('; '));
});

test('a paraphrased quote fails', () => {
  const g = checkGrounding({ ...base, claims: [{ claim: 'fast', review_id: 'bh-r01', quote: 'Marco arrived the same afternoon' }] }, ev, biz);
  assert.equal(g.ok, false);
  assert.match(g.issues[0], /not word-for-word/);
});

test('citing a review that was not retrieved fails', () => {
  const g = checkGrounding({ ...base, claims: [{ claim: 'x', review_id: 'bh-r99', quote: 'Marco was here that same afternoon' }] }, ev, biz);
  assert.match(g.issues.join(), /not in the retrieved evidence/);
});

test('a past post cannot be cited as proof', () => {
  const g = checkGrounding({ ...base, claims: [{ claim: 'x', review_id: 'bh-p01', quote: 'patched in one visit' }] }, ev, biz);
  assert.match(g.issues.join(), /is a post, not a customer review/);
});

test('invented numbers in the copy fail; the phone number is allowed', () => {
  const g = checkGrounding({ ...base, primary_text: 'Call (555) 010-0142. Available 24/7, 500+ happy homes.' }, ev, biz);
  assert.deepEqual(g.issues.filter((i) => i.startsWith('number')).length, 2);
});

test('a bracketed id like [bh-r01] still resolves', () => {
  const g = checkGrounding({ ...base, claims: [{ claim: 'x', review_id: '[bh-r01]', quote: 'Marco was here that same afternoon' }] }, ev, biz);
  assert.equal(g.ok, true, g.issues.join('; '));
});
