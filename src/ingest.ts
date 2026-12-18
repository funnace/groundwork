import { pool, toVector } from './db.ts';
import { embed } from './embed.ts';
import { loadBusinesses } from './data.ts';

// Each review, service and post is short (one or two sentences), so one record = one chunk.
// Longer sources would need splitting; see README "Chunking".
async function main() {
  const businesses = loadBusinesses();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('TRUNCATE chunks, businesses');
    for (const b of businesses) {
      await client.query(
        'INSERT INTO businesses (id, name, trade, city, phone, brand) VALUES ($1,$2,$3,$4,$5,$6)',
        [b.id, b.name, b.trade, b.city, b.phone, b.brand],
      );
      const rows = [
        ...b.reviews.map((r) => ({ id: r.id, kind: 'review', content: r.text, meta: { author: r.author, rating: r.rating, date: r.date } })),
        ...b.services.map((s) => ({ id: s.id, kind: 'service', content: s.text, meta: { name: s.name } })),
        ...b.posts.map((p) => ({ id: p.id, kind: 'post', content: p.text, meta: { date: p.date } })),
      ];
      const vectors = await embed(rows.map((r) => r.content));
      for (const [i, r] of rows.entries()) {
        await client.query(
          'INSERT INTO chunks (id, business_id, kind, content, meta, embedding) VALUES ($1,$2,$3,$4,$5,$6)',
          [r.id, b.id, r.kind, r.content, r.meta, toVector(vectors[i])],
        );
      }
      console.log(`${b.name}: ${rows.length} chunks`);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
