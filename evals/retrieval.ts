import { readFileSync } from 'node:fs';
import { search, type Mode } from '../src/retrieve.ts';
import { pool } from '../src/db.ts';

// Measures whether the right reviews come back, for each retriever, split by query type.
// recall@5: share of the relevant reviews found in the top 5.  MRR: 1 / rank of the first relevant hit.
const set = JSON.parse(readFileSync(new URL('./retrieval-set.json', import.meta.url), 'utf8')).queries as
  { business: string; type: string; q: string; relevant: string[] }[];
const modes: Mode[] = ['vector', 'keyword', 'hybrid'];
const K = 5;

type Row = { recall: number; mrr: number };
const results: Record<string, Record<string, Row[]>> = {};
const misses: string[] = [];

for (const mode of modes) {
  for (const item of set) {
    const hits = await search({ businessId: item.business, query: item.q, kinds: ['review'], k: 10, mode });
    const ids = hits.map((h) => h.id);
    const found = item.relevant.filter((id) => ids.slice(0, K).includes(id)).length;
    const first = ids.findIndex((id) => item.relevant.includes(id));
    const row = { recall: found / item.relevant.length, mrr: first < 0 ? 0 : 1 / (first + 1) };
    for (const bucket of [item.type, 'all']) ((results[mode] ??= {})[bucket] ??= []).push(row);
    if (mode === 'hybrid' && row.recall < 1) misses.push(`  ${item.q}  →  missed ${item.relevant.filter((id) => !ids.slice(0, K).includes(id)).join(', ')}`);
  }
}

const avg = (rows: Row[], f: keyof Row) => rows.reduce((s, r) => s + r[f], 0) / rows.length;
const fmt = (n: number) => n.toFixed(2);
console.log(`\n${set.length} labelled queries, reviews only, k=${K}\n`);
console.log('retriever | recall@5 all | MRR all | recall@5 paraphrase | recall@5 exact-term');
console.log('----------|--------------|---------|---------------------|--------------------');
for (const m of modes) {
  const r = results[m];
  console.log(`${m.padEnd(9)} | ${fmt(avg(r.all, 'recall')).padEnd(12)} | ${fmt(avg(r.all, 'mrr')).padEnd(7)} | ${fmt(avg(r.paraphrase, 'recall')).padEnd(19)} | ${fmt(avg(r.exact, 'recall'))}`);
}
if (misses.length) console.log(`\nHybrid misses (recall@5 < 1):\n${misses.join('\n')}`);
await pool.end();
