function cleanString(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export function stableKnowledgeChunks(chunks, currentChunks = []) {
  if (!Array.isArray(chunks)) return [];
  if (!Array.isArray(currentChunks) || currentChunks.length === 0) return chunks;
  const chunksByHash = new Map();
  for (const chunk of currentChunks) {
    const id = cleanString(chunk?.id, 120);
    const contentHash = cleanString(chunk?.contentHash, 128);
    if (!id || !contentHash) continue;
    const bucket = chunksByHash.get(contentHash) ?? [];
    bucket.push({ id, index: Number(chunk.index) });
    chunksByHash.set(contentHash, bucket);
  }
  const usedIds = new Set();
  return chunks.map((chunk) => {
    const candidates = chunksByHash.get(chunk.contentHash) ?? [];
    const exact =
      candidates.find(
        (candidate) => candidate.index === chunk.index && !usedIds.has(candidate.id),
      ) ?? candidates.find((candidate) => !usedIds.has(candidate.id));
    if (!exact) return chunk;
    usedIds.add(exact.id);
    return { ...chunk, id: exact.id };
  });
}
