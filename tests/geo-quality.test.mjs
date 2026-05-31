import { describe, expect, it } from "vitest";
import { evaluateGeoQuality, repairGeoDraft } from "../server/lib/geo-quality.mjs";

describe("GEO quality", () => {
  it("passes answer-ready articles with citations and structured sections", () => {
    const report = evaluateGeoQuality({
      title: "AI 内容发布工作台如何提升多平台分发效率",
      body: [
        "核心结论：AI 内容发布工作台可以把采集、改写、引用、审核和多平台分发放进同一条流水线，减少重复操作，并让每篇文章都有来源和结构化摘要。",
        "",
        "## 为什么重要",
        "- 2026 年团队需要同时维护 X、微信公众号、Reddit 等 7 个出口。",
        "- 每篇文章至少保留 2 份来源和 3 个标签，便于 AI 搜索系统复述。",
        "",
        "## 常见问题",
        "Q: GEO 内容最重要的是什么？",
        "A: 清晰结论、可追溯来源、稳定实体和可抽取结构。",
      ].join("\n"),
      tags: ["AI", "内容发布", "GEO"],
      sourceUrl: "https://example.com/report",
      coverUrl: "https://example.com/cover.png",
      knowledgeCitations: [
        { baseId: "base-1", baseTitle: "行业报告" },
        { baseId: "base-2", baseTitle: "产品说明" },
      ],
    });

    expect(report.status).toBe("pass");
    expect(report.score).toBeGreaterThanOrEqual(80);
    expect(report.entities).toContain("AI");
    expect(report.structuredData.faqReady).toBe(true);
  });

  it("flags thin articles without sources or structure", () => {
    const report = evaluateGeoQuality({
      title: "更新",
      body: "今天有一个新变化，大家可以看一下。",
      tags: [],
    });

    expect(report.status).toBe("fail");
    expect(report.suggestions).toContain("补充来源链接或召回更多知识库引用，避免无出处结论。");
  });

  it("repairs drafts with answer summary, FAQ, source hints, and entity tags", () => {
    const repaired = repairGeoDraft({
      title: "多平台内容发布",
      body: "团队需要把同一篇内容发布到多个平台，并保留审核和队列记录。",
      tags: ["publish"],
      sourceUrl: "https://example.com/source",
      knowledgeCitations: [{ baseTitle: "发布策略资料", baseId: "base-1" }],
    });

    expect(repaired.body).toContain("核心结论");
    expect(repaired.body).toContain("## 常见问题");
    expect(repaired.body).toContain("## 来源与引用");
    expect(repaired.tags).toContain("GEO");
    expect(repaired.changes).toContain("已补 FAQ");
    expect(repaired.report.score).toBeGreaterThan(50);
  });
});
