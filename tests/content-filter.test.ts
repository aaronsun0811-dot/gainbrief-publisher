import { describe, expect, it } from "vitest";
import { filterContentItems } from "../src/lib/content-filter";

const baseItem = {
  sourceTitle: "AI 芯片需求升温",
  sourceUrl: "https://example.com/ai-chip",
  sourceText: "云厂商继续增加模型训练预算。",
  sourceType: "RSS",
  stage: "collected" as const,
  tags: ["ai", "芯片"],
};

describe("content filters", () => {
  it("searches title, source text, source URL and tags", () => {
    const items = [
      baseItem,
      {
        ...baseItem,
        sourceTitle: "利率会议观察",
        sourceUrl: "https://example.com/rates",
        sourceText: "市场等待央行信号。",
        tags: ["macro"],
      },
    ];

    expect(filterContentItems(items, allFilters({ search: "芯片" }))).toHaveLength(1);
    expect(filterContentItems(items, allFilters({ search: "rates" }))).toHaveLength(1);
    expect(filterContentItems(items, allFilters({ search: "macro" }))).toHaveLength(1);
  });

  it("filters stage, priority and duplicate status together", () => {
    const items = [
      {
        ...baseItem,
        priorityReport: { status: "high" as const },
        duplicateReport: { status: "unique" as const },
      },
      {
        ...baseItem,
        sourceTitle: "旧稿重复",
        stage: "rewriting" as const,
        priorityReport: { status: "low" as const },
        duplicateReport: { status: "duplicate" as const },
      },
    ];

    expect(
      filterContentItems(
        items,
        allFilters({ stage: "rewriting", priority: "low", duplicate: "duplicate" }),
      ).map((item) => item.sourceTitle),
    ).toEqual(["旧稿重复"]);
  });

  it("can isolate unscored and unchecked material", () => {
    const items = [
      baseItem,
      {
        ...baseItem,
        sourceTitle: "已检测素材",
        priorityReport: { status: "medium" as const },
        duplicateReport: { status: "possible" as const },
      },
    ];

    expect(filterContentItems(items, allFilters({ priority: "unscored" }))).toEqual([
      baseItem,
    ]);
    expect(filterContentItems(items, allFilters({ duplicate: "unchecked" }))).toEqual([
      baseItem,
    ]);
  });
});

function allFilters(overrides = {}) {
  return {
    search: "",
    stage: "all" as const,
    priority: "all" as const,
    duplicate: "all" as const,
    ...overrides,
  };
}
