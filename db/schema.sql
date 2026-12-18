CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS businesses (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  trade       text NOT NULL,
  city        text NOT NULL,
  phone       text,
  brand       jsonb NOT NULL DEFAULT '{}'
);

-- One row per retrievable piece of evidence: a review, a service, or a past post.
CREATE TABLE IF NOT EXISTS chunks (
  id          text PRIMARY KEY,
  business_id text NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('review','service','post')),
  content     text NOT NULL,
  meta        jsonb NOT NULL DEFAULT '{}',
  embedding   vector(384) NOT NULL,
  tsv         tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED
);

CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS chunks_tsv_gin ON chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS chunks_business_kind ON chunks (business_id, kind);
