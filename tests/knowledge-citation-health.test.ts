import { describe, expect, it } from "vitest";
import {
  knowledgeCitationHealth,
  summarizeKnowledgeCitationHealth,
} from "../src/lib/knowledge-citation-health";

describe("knowledge citation health", () => {
  const bases = [
    {
      id: "base-1",
      chunks: [{ id: "chunk-1" }, { id: "chunk-2" }],
    },
  ];

  it("marks citations locatable when base and chunk exist", () => {
    expect(
      knowledgeCitationHealth({ baseId: "base-1", chunkId: "chunk-2" }, bases),
    ).toEqual({
      status: "ok",
      label: "可定位",
      canLocate: true,
    });
  });

  it("detects deleted bases", () => {
    expect(
      knowledgeCitationHealth({ baseId: "missing", chunkId: "chunk-2" }, bases),
    ).toEqual({
      status: "missing-base",
      label: "资料已删除",
      canLocate: false,
    });
  });

  it("detects rebuilt or deleted chunks", () => {
    expect(
      knowledgeCitationHealth({ baseId: "base-1", chunkId: "missing" }, bases),
    ).toEqual({
      status: "missing-chunk",
      label: "切片已失效",
      canLocate: false,
    });
  });

  it("summarizes citation health for publish checks", () => {
    expect(
      summarizeKnowledgeCitationHealth(
        [
          { baseId: "base-1", chunkId: "chunk-1" },
          { baseId: "base-1", chunkId: "missing" },
          { baseId: "missing", chunkId: "chunk-1" },
        ],
        bases,
      ),
    ).toEqual({
      total: 3,
      valid: 1,
      invalid: 2,
      missingBases: 1,
      missingChunks: 1,
      uniqueBases: 1,
      repeatedBaseCitations: 0,
    });
  });

  it("counts unique valid bases and repeated citations", () => {
    expect(
      summarizeKnowledgeCitationHealth(
        [
          { baseId: "base-1", chunkId: "chunk-1" },
          { baseId: "base-1", chunkId: "chunk-2" },
        ],
        bases,
      ),
    ).toMatchObject({
      total: 2,
      valid: 2,
      invalid: 0,
      uniqueBases: 1,
      repeatedBaseCitations: 1,
    });
  });
});
