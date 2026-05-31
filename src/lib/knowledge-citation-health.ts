export type KnowledgeCitationHealthStatus = "ok" | "missing-base" | "missing-chunk";

export type KnowledgeCitationHealth = {
  status: KnowledgeCitationHealthStatus;
  label: string;
  canLocate: boolean;
};

type CitationLike = {
  baseId: string;
  chunkId: string;
};

type KnowledgeBaseLike = {
  id: string;
  chunks: { id: string }[];
};

export function knowledgeCitationHealth(
  citation: CitationLike,
  bases: KnowledgeBaseLike[],
): KnowledgeCitationHealth {
  const base = bases.find((item) => item.id === citation.baseId);
  if (!base) {
    return {
      status: "missing-base",
      label: "资料已删除",
      canLocate: false,
    };
  }
  if (!base.chunks.some((chunk) => chunk.id === citation.chunkId)) {
    return {
      status: "missing-chunk",
      label: "切片已失效",
      canLocate: false,
    };
  }
  return {
    status: "ok",
    label: "可定位",
    canLocate: true,
  };
}

export function summarizeKnowledgeCitationHealth(
  citations: CitationLike[],
  bases: KnowledgeBaseLike[],
) {
  const results = citations.map((citation) => ({
    citation,
    health: knowledgeCitationHealth(citation, bases),
  }));
  const missingBases = results.filter((item) => item.health.status === "missing-base").length;
  const missingChunks = results.filter((item) => item.health.status === "missing-chunk").length;
  const invalid = missingBases + missingChunks;
  const validBaseIds = new Set(
    results
      .filter((item) => item.health.canLocate)
      .map((item) => item.citation.baseId)
      .filter(Boolean),
  );
  const valid = results.filter((item) => item.health.canLocate).length;
  return {
    total: results.length,
    valid,
    invalid,
    missingBases,
    missingChunks,
    uniqueBases: validBaseIds.size,
    repeatedBaseCitations: Math.max(0, valid - validBaseIds.size),
  };
}
