import { search, type Mode } from './retrieve.ts';
import { pool } from './db.ts';

// npm run search -- bh "showed up fast" [hybrid|vector|keyword]
const [businessId, query, mode = 'hybrid'] = process.argv.slice(2);
if (!businessId || !query) { console.error('usage: npm run search -- <businessId> "<query>" [mode]'); process.exit(1); }
const hits = await search({ businessId, query, mode: mode as Mode, k: 6 });
for (const h of hits) console.log(`${h.id.padEnd(7)} v=${String(h.vectorRank ?? '-').padStart(2)} k=${String(h.keywordRank ?? '-').padStart(2)}  ${h.content.slice(0, 90)}`);
await pool.end();
