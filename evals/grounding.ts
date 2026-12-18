import { generateAd } from '../src/generate.ts';
import { loadBusinesses } from '../src/data.ts';
import { pool } from '../src/db.ts';

// One ad per service (16 briefs). Reports how often the first draft passes every check,
// how often a retry fixes it, and which checks fail most. Deterministic checks only.
// npm run eval:grounding [-- <max briefs>]
const max = Number(process.argv[2] ?? Infinity);
const briefs = loadBusinesses().flatMap((b) => b.services.map((s) => ({ businessId: b.id, serviceId: s.id })) ).slice(0, max);

let firstPass = 0, finalPass = 0, totalMs = 0, model = '';
const failures: Record<string, number> = {};
for (const [i, br] of briefs.entries()) {
  const r = await generateAd({ ...br, withImage: false });
  model = r.model; totalMs += r.ms;
  if (r.attempts[0]?.ok) firstPass++;
  if (r.grounding.ok) finalPass++;
  for (const issue of r.attempts[0]?.issues ?? []) {
    const kind = issue.replace(/".*?"/g, '…').replace(/\b[a-z]{2}-[rps]\d+\b/g, '<id>').replace(/\d+/g, 'N');
    failures[kind] = (failures[kind] ?? 0) + 1;
  }
  console.log(`${String(i + 1).padStart(2)}/${briefs.length} ${br.serviceId.padEnd(6)} first=${r.attempts[0]?.ok ? 'pass' : 'FAIL'} final=${r.grounding.ok ? 'pass' : 'FAIL'} drafts=${r.attempts.length} ${(r.ms / 1000).toFixed(1)}s`);
}
const pct = (n: number) => `${Math.round((100 * n) / briefs.length)}%`;
console.log(`\nmodel: ${model}\nfirst draft fully grounded: ${pct(firstPass)}\nafter self-correction:      ${pct(finalPass)}\navg time per ad:            ${(totalMs / briefs.length / 1000).toFixed(1)}s`);
console.log('\nmost common first-draft failures:');
Object.entries(failures).sort((a, b) => b[1] - a[1]).slice(0, 6).forEach(([k, n]) => console.log(`  ${n}× ${k}`));
await pool.end();
