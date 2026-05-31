function cleanString(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function cleanList(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .map((item) => cleanString(item, maxLength))
        .filter(Boolean)
        .slice(0, maxItems),
    ),
  );
}

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

export function sanitizeKnowledgeCitation(value) {
  if (!value || typeof value !== "object") return null;
  const baseId = cleanString(value.baseId, 120);
  const chunkId = cleanString(value.chunkId, 120);
  const id =
    cleanString(value.id, 180) ||
    [baseId, chunkId].filter(Boolean).join(":") ||
    cleanString(value.baseTitle, 120);
  if (!id && !baseId && !chunkId) return null;
  return {
    id: id || `${baseId}:${chunkId}`,
    baseId,
    chunkId,
    baseTitle: cleanString(value.baseTitle, 180) || "未命名知识",
    chunkTitle: cleanString(value.chunkTitle, 180) || "片段",
    sourceUrl: cleanString(value.sourceUrl, 1000),
    category: cleanString(value.category, 80),
    tags: cleanList(value.tags, 12, 40),
    score: clampNumber(value.score, 0, 0, 100),
    scoreLabel: cleanString(value.scoreLabel, 40),
    matchedTerms: cleanList(value.matchedTerms, 12, 40),
    tokenCount: clampNumber(value.tokenCount, 0, 0, 1_000_000),
    contentPreview: cleanString(value.contentPreview ?? value.content, 360),
  };
}

export function sanitizeKnowledgeCitations(value) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 12)
    .map(sanitizeKnowledgeCitation)
    .filter(Boolean);
}

export function knowledgeCitationFromRecallMatch(match) {
  return sanitizeKnowledgeCitation({
    id: match?.id,
    baseId: match?.baseId,
    chunkId: match?.chunkId,
    baseTitle: match?.baseTitle,
    chunkTitle: match?.chunkTitle,
    sourceUrl: match?.sourceUrl,
    category: match?.category,
    tags: match?.tags,
    score: match?.score,
    scoreLabel: match?.scoreLabel,
    matchedTerms: match?.matchedTerms,
    tokenCount: match?.tokenCount,
    contentPreview: match?.content,
  });
}
