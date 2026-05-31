import { describe, expect, it } from "vitest";
import {
  hasInternalKnowledgeContextLeak,
  sanitizeGainbriefPostPayload,
  sanitizePublishBody,
} from "../server/lib/publish-payload-guard.mjs";

describe("publish payload guard", () => {
  it("strips internal knowledge recall context from publish bodies", () => {
    const body = [
      "这是一篇可发布正文。",
      "",
      "## 知识库召回上下文",
      "",
      "### 1. 内部资料",
      "- 相关度：100 / 100（强相关）",
      "- 命中：知识库, RAG",
      "",
      "不应该被发布。",
    ].join("\n");

    expect(hasInternalKnowledgeContextLeak(body)).toBe(true);
    expect(sanitizePublishBody(body)).toBe("这是一篇可发布正文。");
  });

  it("sanitizes Gainbrief post payloads without mutating other fields", () => {
    const payload = sanitizeGainbriefPostPayload({
      title: "测试标题",
      body: "正文\n\n## 知识库召回上下文\nhash abcdef12",
      space_slug: "general",
      cover_url: null,
      tags: ["api-test"],
      status: "draft",
    });

    expect(payload).toEqual({
      title: "测试标题",
      body: "正文",
      space_slug: "general",
      cover_url: null,
      tags: ["api-test"],
      status: "draft",
    });
  });
});
