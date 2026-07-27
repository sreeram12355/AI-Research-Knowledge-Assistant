# AI Research & Knowledge Assistant — RAG Q&A Service

A production-oriented Node.js/Express backend implementing Retrieval-Augmented
Generation (RAG) over uploaded PDF documents: upload → extract → chunk → embed
→ index → retrieve → generate a grounded, cited answer.

> **Scope of this build**: this repository currently implements the
> **Document Management**, **Processing Pipeline**, **Semantic Search**, **AI
> Question Answering (with citations + conversation memory)**, and basic
> **Analytics** features from the assignment spec. Comparison, summarization,
> and the TensorFlow classifier are not yet implemented — see
> [Limitations](#limitations--not-yet-implemented) and
> [Future Improvements](#future-improvements).

---

## 1. Project Overview

Given one or more uploaded PDFs, the service:

1. Extracts text per page (`pdf-parse`)
2. Cleans it (de-hyphenation, whitespace normalization)
3. Splits it into overlapping, page-bounded, sentence-aware chunks
4. Embeds each chunk locally (Transformers.js, `all-MiniLM-L6-v2`, 384-dim, no API key/cost)
5. Indexes the vectors in a local cosine-similarity store
6. On a question: condenses the question using conversation history (so
   "what are its limitations?" resolves to the right document), embeds it,
   retrieves the top-K most similar chunks, and asks Claude to answer
   **using only that retrieved context**, with inline citations back to
   document + page number.

## 2. Architecture

```
┌─────────────┐      ┌──────────────────┐      ┌────────────────────┐
│   Client     │──────▶│   Express API    │──────▶│  documentProcessor │
│ (Postman/UI) │      │  routes/         │      │  (ingest pipeline)  │
└─────────────┘      │  controllers/    │      └─────────┬───────────┘
                      └──────────────────┘                │
                                                            ▼
                                                 ┌─────────────────────┐
                                                 │   textCleaner +     │
                                                 │   chunker (utils)   │
                                                 └─────────┬───────────┘
                                                            ▼
                                                 ┌─────────────────────┐
                                                 │  embeddingService    │
                                                 │  (Transformers.js)   │
                                                 └─────────┬───────────┘
                                                            ▼
                      ┌──────────────────┐      ┌─────────────────────┐
                      │  documentStore    │◀────▶│    vectorStore       │
                      │  (metadata, JSON) │      │ (cosine sim, JSON)   │
                      └──────────────────┘      └─────────┬───────────┘
                                                            ▼
┌─────────────┐      ┌──────────────────┐      ┌─────────────────────┐
│   Client     │◀─────│   ragService      │◀─────│    llmService        │
│ (gets answer)│      │ (orchestration)  │      │ (Gemini API)         │
└─────────────┘      └──────────────────┘      └─────────────────────┘
```

**Layers**
- `routes/` → `controllers/` → `services/` → `store/` — standard layered
  architecture; controllers only translate HTTP ↔ service calls, all logic
  lives in services.
- `config/config.js` centralizes all environment variables — no
  `process.env` reads scattered through the codebase.
- `utils/logger.js` — structured logging (Winston) with log levels.

## 3. Technology Stack

| Concern | Choice | Why |
|---|---|---|
| HTTP framework | Express | Simple, well-understood, matches the "REST API" requirement directly |
| PDF parsing | `pdf-parse` v2 | Returns per-page text natively (`result.pages`), needed for page-level citations |
| Embeddings | `@xenova/transformers` (`all-MiniLM-L6-v2`) | Runs fully locally via ONNX, no API key/cost, 384-dim, good quality/speed tradeoff |
| Vector store | Custom flat cosine-similarity index (JSON-persisted) | See [Design Decision: Vector Store](#design-decision-vector-store) below |
| Generation / reasoning | Google Gemini API (`@google/genai`) | Used for question-condensing and grounded answer generation |
| Metadata store | Custom lowdb-style JSON store | Lightweight, zero external DB dependency, easy to inspect/debug for a project of this scope |
| File upload | `multer` (memory storage) | Simple, standard for Express |
| Logging | `winston` | Structured, leveled logging |

### Design Decision: Vector Store

The spec suggests FAISS or Chroma — both are Python-native. The natural Node
equivalent, `hnswlib-node`, requires compiling a native addon via
`node-gyp`, which adds fragile setup requirements (build tools, Python,
internet access to Node.js header downloads) for a project whose knowledge
base is realistically a few hundred to a few thousand chunks — not the
millions of vectors ANN indexes exist to serve.

Instead, `src/services/vectorStore.js` implements a flat, brute-force
cosine-similarity index, held in memory and persisted to disk as JSON.
For this data scale it answers a query in single-digit milliseconds with
zero native dependencies. Its interface (`upsert`, `search`,
`deleteByDocumentId`) intentionally mirrors what an HNSW-backed store would
expose, so swapping in a real ANN index later is a drop-in change — see
[Future Improvements](#future-improvements).

### Design Decision: Chunking Strategy

`src/utils/chunker.js` is:

1. **Page-bounded** — chunks never merge text across two PDF pages, because
   citations must point to one exact page; merging would make citations
   ambiguous.
2. **Sentence-aware, recursive** — text is split into sentences first, then
   greedily packed into a chunk until the token budget (`CHUNK_SIZE_TOKENS`,
   default 350) is reached, instead of cutting at a raw character offset
   (which can slice a sentence in half and hurt embedding quality).
3. **Overlapping** — consecutive chunks within the same page share a
   trailing window of sentences (`CHUNK_OVERLAP_TOKENS`, default 60), so an
   answer-relevant sentence sitting near a chunk boundary isn't lost from
   both chunks' embedding context.
4. Token count is *estimated* (words × 1.3) rather than computed with a full
   tokenizer dependency — precise enough to stay inside the embedding
   model's 256-token context window without adding a dependency.

## 4. Setup Instructions

### Prerequisites
- Node.js 18+
- A [Google Gemini API key](https://aistudio.google.com/apikey) (for answer generation)
- Internet access on first run (to download the embedding model from Hugging Face)

### Install & Run

```bash
git clone <your-repo-url>
cd rag-assistant
npm install
cp .env.example .env
# edit .env and set GEMINI_API_KEY
npm start
```

The server starts on `http://localhost:4000` (configurable via `PORT`).

> **Note**: the first request that triggers embedding generation (i.e. the
> first document upload) will download the `all-MiniLM-L6-v2` model
> (~90MB) from Hugging Face. This is a one-time download, cached locally.

### Environment Variables

See `.env.example` for the full list with defaults. Key ones:

| Variable | Description |
|---|---|
| `GEMINI_API_KEY` | Required for `/api/qa/ask` to work |
| `GEMINI_MODEL` | Defaults to `gemini-2.5-flash` |
| `EMBEDDING_MODEL` | Defaults to `Xenova/all-MiniLM-L6-v2` |
| `CHUNK_SIZE_TOKENS` / `CHUNK_OVERLAP_TOKENS` | Chunking tuning |
| `TOP_K_RESULTS` | How many chunks to retrieve per question |
| `MIN_SIMILARITY_SCORE` | Below this cosine similarity, a chunk is treated as irrelevant |

## 5. API Documentation

### Documents

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/documents` | Upload one or more PDFs (multipart field: `files`, up to 10). Runs the full ingestion pipeline synchronously and returns per-file status. |
| `GET` | `/api/documents` | List all uploaded documents + metadata |
| `GET` | `/api/documents/:id` | Get one document's metadata |
| `DELETE` | `/api/documents/:id` | Delete a document and its vectors |
| `POST` | `/api/documents/:id/reprocess` | Re-run the pipeline for an existing document (re-upload the file under `files`); keeps the same document ID |

**Example: upload**
```bash
curl -X POST http://localhost:4000/api/documents \
  -F "files=@paper1.pdf" \
  -F "files=@paper2.pdf"
```

**Example response**
```json
{
  "results": [
    {
      "status": "ok",
      "document": {
        "id": "b7e63ed3-...",
        "name": "paper1.pdf",
        "uploadTimestamp": "2026-07-26T07:35:43.180Z",
        "totalPages": 12,
        "totalChunks": 47,
        "status": "processed",
        "category": null,
        "categoryConfidence": null
      }
    }
  ]
}
```

### Question Answering

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/qa/ask` | Ask a question; retrieves relevant chunks and generates a grounded, cited answer |

**Request body**
```json
{
  "sessionId": "user-123-session-1",
  "question": "What are the main limitations of the proposed method?",
  "documentIds": ["b7e63ed3-..."]
}
```
- `sessionId` (required) — identifies the conversation for memory purposes.
- `documentIds` (optional) — scope the search to specific documents. If
  omitted, searches across all uploaded documents (falling back to the
  documents referenced in the previous turn, if any, so follow-ups stay
  scoped naturally).

**Response**
```json
{
  "answer": "...grounded answer with [Source 1] style inline references...",
  "sufficientEvidence": true,
  "standaloneQuestion": "What are the main limitations of <Paper Name>?",
  "confidence": 0.71,
  "sources": [
    {
      "documentId": "b7e63ed3-...",
      "documentName": "paper1.pdf",
      "pageNumber": 8,
      "relevanceScore": 0.78,
      "excerpt": "..."
    }
  ]
}
```
If no retrieved chunk clears `MIN_SIMILARITY_SCORE`, or the model determines
the retrieved context is genuinely insufficient, `sufficientEvidence` is
`false` and `answer` explains that clearly instead of guessing.

**Conversation memory example**
```
POST /api/qa/ask {"sessionId":"s1","question":"Summarize the vector database section."}
POST /api/qa/ask {"sessionId":"s1","question":"What are its limitations?"}
```
The second call's "its" is resolved against the first call's topic before
retrieval runs (see `condenseQuestion` in `llmService.js`).

### Analytics

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/analytics` | Total documents, chunks, embeddings, questions answered, and most-queried documents |

### Health

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness check |

## 6. Assumptions

- One PDF = one logical document; multi-file "documents" (e.g. a paper split
  across files) are treated as separate documents.
- Scanned/image-only PDFs are out of scope (no text layer to extract) — see
  Limitations.
- A single-node deployment is assumed; the JSON-file stores are not safe for
  concurrent multi-process writes (see Limitations).
- `sessionId` is caller-supplied (e.g. a UUID generated client-side per
  browser tab or logged-in user) rather than managed via cookies/auth,
  since authentication is out of scope for this build.

## 7. Limitations / Not Yet Implemented

- **Document Comparison, Summarization, TensorFlow classification,
  hybrid/keyword search modes** are not implemented in this pass — this
  build focused on the Q&A feature end-to-end first, per the chosen scope.
- **Scanned PDFs**: no OCR step; image-only PDFs will fail ingestion with a
  clear error rather than silently producing empty chunks.
- **Concurrency**: the JSON-file metadata/vector stores use simple
  read-modify-write; concurrent writes from multiple processes could race.
  Fine for a single-instance deployment; would need a real database
  (Postgres + pgvector, or Mongo) for horizontal scaling.
- **Running header/footer de-duplication**: not implemented; repeated
  headers/footers across pages are not detected and stripped.
- **Chunk-boundary answer accuracy**: mitigated by overlap, but not
  eliminated — a fact split awkwardly across a page boundary (chunks never
  cross pages) could still be harder to retrieve than one fully contained
  in a single chunk.

## 8. Future Improvements

- Swap `vectorStore.js`'s flat search for a real ANN index (`hnswlib-node`,
  or a hosted vector DB) once the corpus grows large enough for O(n) search
  to matter — the interface was designed for this to be a drop-in change.
- Add authentication/multi-user support and per-user document scoping.
- Add streaming responses for `/api/qa/ask` (Gemini API supports
  streaming; would need SSE or chunked HTTP on the Express side).
- Add hybrid search (BM25 + vector) and expose `searchMode` as a request
  parameter.
- Add the Document Comparison, Summarization, and TensorFlow Classification
  features from the full spec, following the same service-layer pattern
  established here.
- Dockerize and add CI (lint + the existing chunker/vectorStore tests).

## 9. Project Structure

```
rag-assistant/
├── src/
│   ├── config/config.js          # env-driven configuration
│   ├── utils/
│   │   ├── logger.js
│   │   ├── chunker.js            # chunking strategy (+ chunker.test.js)
│   │   └── textCleaner.js
│   ├── services/
│   │   ├── documentProcessor.js  # ingestion pipeline orchestration
│   │   ├── embeddingService.js   # local embeddings (Transformers.js)
│   │   ├── vectorStore.js        # cosine-similarity index
│   │   ├── llmService.js         # Google Gemini API calls
│   │   └── ragService.js         # retrieval + generation orchestration
│   ├── store/documentStore.js    # metadata / conversation / analytics
│   ├── middleware/upload.js      # multer config
│   ├── controllers/
│   ├── routes/
│   ├── app.js
│   └── server.js
├── data/                         # uploads, vector index, metadata db (gitignored except .gitkeep)
├── .env.example
└── package.json
```

## 10. Testing

A lightweight sanity test for the chunking strategy is included:
```bash
npm run test:chunker
```
This verifies: chunks stay within the token+overlap tolerance, short pages
produce a single chunk, and page boundaries are respected.

(Broader integration tests covering the embedding/retrieval/generation
pipeline are a natural next addition — see Future Improvements.)
