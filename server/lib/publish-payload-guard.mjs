const INTERNAL_KNOWLEDGE_CONTEXT_PATTERN =
  /\n*##\s*知识库召回上下文[\s\S]*$/u;

const INTERNAL_KNOWLEDGE_LEAK_PATTERN =
  /##\s*知识库召回上下文|相关度：\d+\s*\/\s*100|命中：.+知识|structured_rule|hash\s+[a-f0-9]{8}/iu;

export function stripInternalKnowledgeContext(value) {
  return String(value ?? "").replace(INTERNAL_KNOWLEDGE_CONTEXT_PATTERN, "").trim();
}

export function hasInternalKnowledgeContextLeak(value) {
  return INTERNAL_KNOWLEDGE_LEAK_PATTERN.test(String(value ?? ""));
}

export function sanitizePublishBody(value) {
  return stripInternalKnowledgeContext(value);
}

export function sanitizeGainbriefPostPayload(payload) {
  if (!payload || typeof payload !== "object") return payload;
  if (typeof payload.body !== "string") return { ...payload };
  return {
    ...payload,
    body: sanitizePublishBody(payload.body),
  };
}
