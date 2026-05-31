import { describe, expect, it } from "vitest";
import { stableKnowledgeChunks } from "../server/lib/knowledge-chunks.mjs";

describe("knowledge chunks", () => {
  it("keeps chunk ids stable when content hashes are unchanged", () => {
    const chunks = stableKnowledgeChunks(
      [
        { id: "fresh-1", index: 0, contentHash: "hash-a", content: "A" },
        { id: "fresh-2", index: 1, contentHash: "hash-b", content: "B" },
      ],
      [
        { id: "saved-a", index: 0, contentHash: "hash-a" },
        { id: "saved-b", index: 1, contentHash: "hash-b" },
      ],
    );

    expect(chunks.map((chunk) => chunk.id)).toEqual(["saved-a", "saved-b"]);
  });

  it("does not reuse a saved id for duplicate chunk hashes", () => {
    const chunks = stableKnowledgeChunks(
      [
        { id: "fresh-1", index: 0, contentHash: "same", content: "A" },
        { id: "fresh-2", index: 1, contentHash: "same", content: "A" },
      ],
      [{ id: "saved-a", index: 0, contentHash: "same" }],
    );

    expect(chunks.map((chunk) => chunk.id)).toEqual(["saved-a", "fresh-2"]);
  });
});
