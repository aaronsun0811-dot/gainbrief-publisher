import { describe, expect, it } from "vitest";
import {
  knowledgeCitationFromRecallMatch,
  sanitizeKnowledgeCitations,
} from "../server/lib/knowledge-citations.mjs";

describe("knowledge citations", () => {
  it("sanitizes citation metadata for queue and publish logs", () => {
    const citations = sanitizeKnowledgeCitations([
      {
        id: "base-1:chunk-1",
        baseId: "base-1",
        chunkId: "chunk-1",
        baseTitle: " 内容生产工作台知识库 ",
        chunkTitle: "任务队列设计",
        sourceUrl: "https://example.com/source",
        category: "产品架构",
        tags: ["rag", "rag", "queue"],
        score: 130,
        scoreLabel: "强相关",
        matchedTerms: ["分布式发布", "分布式发布", "队列"],
        tokenCount: "42",
        contentPreview: "引用摘要",
        ignored: "不会保存",
      },
      null,
    ]);

    expect(citations).toEqual([
      {
        id: "base-1:chunk-1",
        baseId: "base-1",
        chunkId: "chunk-1",
        baseTitle: "内容生产工作台知识库",
        chunkTitle: "任务队列设计",
        sourceUrl: "https://example.com/source",
        category: "产品架构",
        tags: ["rag", "queue"],
        score: 100,
        scoreLabel: "强相关",
        matchedTerms: ["分布式发布", "队列"],
        tokenCount: 42,
        contentPreview: "引用摘要",
      },
    ]);
  });

  it("derives citations from recall matches", () => {
    const citation = knowledgeCitationFromRecallMatch({
      id: "base:chunk",
      baseId: "base",
      chunkId: "chunk",
      baseTitle: "素材知识",
      chunkTitle: "片段 1",
      sourceUrl: "",
      category: "验证",
      tags: ["api"],
      score: 88,
      scoreLabel: "强相关",
      matchedTerms: ["知识库"],
      tokenCount: 20,
      content: "这是一段很长的召回正文。",
    });

    expect(citation?.baseTitle).toBe("素材知识");
    expect(citation?.contentPreview).toBe("这是一段很长的召回正文。");
  });
});
