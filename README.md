# Groundwork

**Ad creatives for local businesses where every claim is a real customer's words, checked word for word.**

Local service businesses (handymen, cleaners, roofers) have their best marketing in their reviews: "came the same afternoon", "the bill matched the quote". Generic AI ad tools ignore that and write "Fast, reliable, affordable service!", or worse, invent "24/7" and "500+ happy customers".

Groundwork is a retrieval-augmented generation (RAG) pipeline that:

1. **retrieves** the reviews that best support the service and angle you want to advertise (hybrid vector + keyword search in Postgres),
2. **generates** ad copy, a testimonial and a photo prompt from only that evidence,
3. **verifies** every quote against its source review in code, sends failures back to the model to fix, and never displays a quote it couldn't verify,
4. **renders** the ad: a generated photo with the real review quote laid over it in HTML (image models misspell text; HTML doesn't).

All businesses, people and reviews in `data/` are fictional.

```
brief (business, service, angle)
   │
   ▼
query = angle + service description
   │
   ├─► vector search  (all-MiniLM-L6-v2, pgvector HNSW, cosine)  ─┐
   └─► keyword search (Postgres tsvector, OR of query lexemes)    ─┤ weighted RRF
                                                                   ▼
                  top 6 reviews (≥4★) + 2 past posts (voice only)
                                                                   │
                                                                   ▼
                    LLM → JSON {headline, text, cta, testimonial, claims[], image_prompt}
                                                                   │
                          checkGrounding() ── fail ──► issues back to the LLM (≤3 drafts)
                                                                   │ pass / best draft
                                                                   ▼
                     repair (drop unverified claims) → image model → HTML ad card
```

## Run it

Needs Node 20+, Docker, and either an [OpenRouter](https://openrouter.ai) key or a local [Ollama](https://ollama.com).

```bash
cp .env.example .env        # add OPENROUTER_API_KEY for real copy + images
npm install
npm run db:up               # Postgres 16 + pgvector on :5433, schema auto-applied
npm run ingest              # embeds 80 reviews/services/posts locally (no API key)
npm run dev                 # http://localhost:8787
```

Without a key, text comes from local Ollama (`llama3.2`) and the ad card uses the business's brand colours instead of a photo.

| Command | What it does |
|---|---|
| `npm run search -- bh "came out the same day"` | Inspect hybrid retrieval from the terminal |
| `npm run generate -- bh bh-s1 "fast response"` | One ad, as JSON |
| `npm run eval:retrieval` | Retrieval quality on 25 hand-labelled queries |
| `npm run eval:grounding` | Grounding pass rate across all 16 services |
| `npm test` | Unit tests for the grounding checker |

The UI has two tabs: **Make an ad** (the ad, each claim traced to its highlighted source sentence, and the retrieval table with each result's vector rank, keyword rank and fused score) and **Search lab** (one query through all three retrievers side by side).

## Design decisions

**One review = one chunk.** Reviews are one to three sentences. Splitting them would separate the claim from its context; merging them would make citations vague. A corpus of long documents would need sentence-window or semantic chunking instead.

**Hybrid retrieval with weighted Reciprocal Rank Fusion.** Vector search finds paraphrases ("they came out the same day I called" → "Marco was here that same afternoon"). Keyword search finds rare exact terms an embedding can blur ("orange peel texture", "flapper"). RRF merges the two *rankings* rather than their raw scores, which live on different scales. Keyword search ORs the query's words, because `websearch_to_tsquery` ANDs them and a natural-language brief almost never matches a two-sentence review that way.

**Filters before ranking.** Reviews under 4★ can't be cited in an ad, and past posts are retrieved for tone but rejected as proof. pgvector's `hnsw.iterative_scan` keeps the HNSW scan going until enough rows pass the filter.

**Grounding is checked by code, not by another model.** `src/ground.ts` checks that each quote:
- cites a review that was actually retrieved, and not a post,
- appears word for word in that review (case and punctuation normalised),

and that every number in the copy appears somewhere in the evidence. That last check is what stops "24/7" and "$99". Failures go back to the model with the exact reason, up to three drafts. If the best draft still fails, unverified claims are dropped and the testimonial falls back to a real sentence from the top review. A wrong quote never reaches the screen.

**No text inside the image.** The image prompt forbids text and leaves space in the lower third. The quote, stars and call-to-action button are HTML on top, so they're always spelled exactly.

**Embeddings run locally.** `@huggingface/transformers` runs MiniLM on the CPU: no key, no per-call cost, and ingest is reproducible.

## Evals

### Retrieval: `npm run eval:retrieval`

25 hand-labelled queries across 3 businesses: 17 paraphrases (no words shared with the answer) and 8 exact-term queries. Reviews only, top 5.

| Retriever | recall@5 | MRR | recall@5 paraphrase | recall@5 exact term |
|---|---|---|---|---|
| Vector only | 0.93 | 0.87 | 0.89 | 1.00 |
| Keyword only | 0.74 | 0.73 | 0.62 | 1.00 |
| Hybrid, equal weights | 0.89 | 0.87 | 0.83 | 1.00 |
| **Hybrid, keyword weight 0.1** (default) | **0.94** | **0.89** | **0.91** | 1.00 |

What this says:
- **Equal-weight hybrid was worse than vector alone.** Common words ("house", "job", "came") matched many reviews, and the fused ranking pushed those keyword hits above good paraphrase matches. Down-weighting the keyword ranking to 0.1 kept its tie-breaking value and removed most of the noise.
- **Keyword search added little here** because reviews are short and MiniLM handled single rare words ("grout", "huskies") on its own. Its value should grow with longer documents and domain jargon.
- **The 0.1 weight was tuned on the same 25 queries it's scored on,** so the gain over vector-only (+0.01 recall, +0.02 MRR) is within noise. A held-out query set is the next step.

### Grounding: `npm run eval:grounding`

One ad per service (16 briefs), text only. "Grounded" means every check in `src/ground.ts` passed.

| Text model | First draft grounded | After self-correction (≤3 drafts) | Avg time per ad |
|---|---|---|---|
| Claude Sonnet 5.5 | 100% | 100% | 11.1s |
| Claude Haiku 5.5 | 100% | 100% | 9.3s |
| Llama 3.2 3B | 81% | 88% | 20.7s |

What this says:
- **Strong models pass these checks easily,** so the checker's value is as a guardrail, not a score. It earns its keep on cheaper models and on the day a prompt change quietly breaks something.
- **Llama 3.2 3B misquotes.** Its failures were quotes that weren't word for word (4) and a number not found in the evidence (1). Retrying with the exact failure reason fixed some. The rest were repaired before display (unverified claims dropped, testimonial swapped for a verified sentence), so no misquote reached the ad.
- **The first 3B run scored 56%,** mostly because it copied the prompt's `[bh-r01]` label format into the id field. The checker now strips brackets from ids. That's a formatting fix, not a loosened quote check, and it has its own unit test.
- **16 briefs is small,** and runs vary: the same model's numbers move by a few points between runs.

## Limits and next steps

- **Only declared claims are checked.** The model lists its claims and quotes; a statement in the body copy that it didn't declare isn't verified. Next: split the copy into sentences and check each against the evidence with an entailment model (NLI) or an LLM judge, and measure that judge against human labels.
- **The image isn't grounded.** It shows a plausible finished job, not this business's actual work. Using the business's own job photos as reference images would fix that.
- **Synthetic data.** 54 fictional reviews. Real review exports (Google Business Profile, Yelp) would test messier text, duplicates and spam.
- **Single tenant per query.** Every query filters by `business_id`; a production version would enforce that with Postgres row-level security rather than trusting the application.

## Stack

TypeScript · Node 22 · Postgres 16 + pgvector (HNSW) · Postgres full-text search · transformers.js (all-MiniLM-L6-v2) · OpenRouter (text + `gemini-3.1-flash-image`) or Ollama · plain HTML/CSS/JS UI, no framework.
