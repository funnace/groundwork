import { generateAd } from './generate.ts';
import { pool } from './db.ts';

// npm run generate -- bh bh-s1 "fast response"
const [businessId = 'bh', serviceId = 'bh-s1', angle = ''] = process.argv.slice(2);
const r = await generateAd({ businessId, serviceId, angle, withImage: false });
console.log(JSON.stringify({ model: r.model, ms: r.ms, attempts: r.attempts, ad: r.ad, grounding_ok: r.grounding.ok }, null, 2));
await pool.end();
