const { chunkDocument, estimateTokens } = require('./chunker');

const sampleParagraph = (topic, sentences = 20) =>
  Array.from({ length: sentences }, (_, i) =>
    `This is sentence number ${i + 1} discussing ${topic} in reasonable detail so we have enough tokens to test chunking behavior.`
  ).join(' ');

const pages = [
  { pageNumber: 1, text: sampleParagraph('retrieval augmented generation', 15) },
  { pageNumber: 2, text: sampleParagraph('vector databases and embeddings', 25) },
  { pageNumber: 3, text: 'Short page with very little content.' },
];

const chunks = chunkDocument(pages, { sizeTokens: 60, overlapTokens: 15 });

console.log(`Total chunks: ${chunks.length}`);
for (const c of chunks) {
  console.log(`\n[chunk ${c.chunkIndex}] page ${c.pageNumber} (~${c.tokenCount} tokens)`);
  console.log(c.text.slice(0, 120) + (c.text.length > 120 ? '...' : ''));
}

// Assertions
console.assert(chunks.every((c) => c.tokenCount <= 90), 'FAIL: a chunk exceeds size+overlap tolerance');
console.assert(chunks.filter((c) => c.pageNumber === 3).length === 1, 'FAIL: short page should be a single chunk');
const page1Chunks = chunks.filter((c) => c.pageNumber === 1);
console.assert(page1Chunks.length >= 1, 'FAIL: page 1 produced no chunks');
console.log('\nAll assertions passed (no output above means OK).');
