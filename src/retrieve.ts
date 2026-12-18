import { pool, toVector } from './db.ts';
import { embed } from './embed.ts';

export type Mode = 'vector' | 'keyword' | 'hybrid';
export type Kind = 'review' | 'service' | 'post';

export interface Hit {
  id: string;
  kind: Kind;
  content: string;
  meta: Record<string, any>;
  vectorRank: number | null;
  keywordRank: number | null;
  score: number;
}

export interface SearchOpts {
  businessId: string;
  query: string;
  kinds?: Kind[];
  minRating?: number; // applies to reviews only
  k?: number;
  mode?: Mode;
  keywordWeight?: number; // weight of the keyword ranking inside RRF; vector is 1
}

const CANDIDATES = 30;
const RRF_K = 60; // standard constant from Cormack et al. (2009)
// Tuned on evals/retrieval-set.json: an equal-weight fusion let common words ("house", "job")
// drag keyword noise above good paraphrase matches. See README "Evals".
export const DEFAULT_KEYWORD_WEIGHT = Number(process.env.KEYWORD_WEIGHT ?? 0.1);

/**
 * Hybrid retrieval: vector (meaning) + full-text (exact words), fused with Reciprocal Rank Fusion.
 * Vector search catches paraphrases ("came the same day" ~ "showed up fast");
 * keyword search catches exact terms an embedding blurs ("orange peel", "flapper").
 */
export async function search(o: SearchOpts): Promise<Hit[]> {
  const kinds = o.kinds ?? ['review', 'service', 'post'];
  const minRating = o.minRating ?? 0;
  const mode = o.mode ?? 'hybrid';
  const k = o.k ?? 8;
  const filter = `business_id = $1 AND kind = ANY($2) AND (kind <> 'review' OR (meta->>'rating')::int >= $3)`;

  const client = await pool.connect();
  try {
    // pgvector >= 0.8: keep scanning the HNSW graph until enough rows pass the WHERE filter.
    await client.query(`SET hnsw.iterative_scan = relaxed_order`).catch(() => {});

    const vectorRows = mode === 'keyword' ? [] : (await client.query(
      `SELECT id, kind, content, meta FROM chunks WHERE ${filter}
       ORDER BY embedding <=> $4 LIMIT ${CANDIDATES}`,
      [o.businessId, kinds, minRating, toVector((await embed([o.query]))[0])],
    )).rows;

    // OR the query's lexemes together: websearch_to_tsquery ANDs every word, which
    // almost never matches a natural-language brief against a two-sentence review.
    const keywordRows = mode === 'vector' ? [] : (await client.query(
      `WITH q AS (
         SELECT to_tsquery('english', array_to_string(tsvector_to_array(to_tsvector('english', $4)), ' | ')) AS q
       )
       SELECT id, kind, content, meta FROM chunks, q
       WHERE ${filter} AND q.q IS NOT NULL AND numnode(q.q) > 0 AND tsv @@ q.q
       ORDER BY ts_rank_cd(tsv, q.q) DESC LIMIT ${CANDIDATES}`,
      [o.businessId, kinds, minRating, o.query],
    )).rows;

    const hits = new Map<string, Hit>();
    const kw = o.keywordWeight ?? DEFAULT_KEYWORD_WEIGHT;
    const add = (rows: any[], field: 'vectorRank' | 'keywordRank', weight: number) =>
      rows.forEach((r, i) => {
        const h = hits.get(r.id) ?? { ...r, vectorRank: null, keywordRank: null, score: 0 };
        h[field] = i + 1;
        h.score += weight / (RRF_K + i + 1);
        hits.set(r.id, h);
      });
    add(vectorRows, 'vectorRank', 1);
    add(keywordRows, 'keywordRank', mode === 'keyword' ? 1 : kw);

    return [...hits.values()].sort((a, b) => b.score - a.score).slice(0, k);
  } finally {
    client.release();
  }
}
