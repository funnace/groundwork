import { pipeline, env, type FeatureExtractionPipeline } from '@huggingface/transformers';

// Runs on CPU, no API key. all-MiniLM-L6-v2: 384 dims, ~23 MB, fine for short review text.
env.cacheDir = new URL('../.cache/models', import.meta.url).pathname;
export const EMBED_MODEL = 'Xenova/all-MiniLM-L6-v2';
export const EMBED_DIM = 384;

let extractor: Promise<FeatureExtractionPipeline> | null = null;

export async function embed(texts: string[]): Promise<number[][]> {
  extractor ??= pipeline('feature-extraction', EMBED_MODEL) as Promise<FeatureExtractionPipeline>;
  const out = await (await extractor)(texts, { pooling: 'mean', normalize: true });
  return out.tolist() as number[][];
}
