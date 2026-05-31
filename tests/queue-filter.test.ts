import { describe, expect, it } from "vitest";
import { filterQueueJobs } from "../src/lib/queue-filter";

const now = Date.parse("2026-05-20T10:00:00.000Z");

const baseJob = {
  title: "API 测试文章",
  body: "发布队列正文",
  spaceSlug: "general",
  tags: ["api", "test"],
  status: "draft",
  queueStatus: "ready" as const,
  autoAssign: true,
  accountGroup: "",
};

describe("queue filters", () => {
  it("searches title, body, space, tags and account fields", () => {
    const jobs = [
      { ...baseJob, title: "宏观周报", accountLabel: "账号 A" },
      {
        ...baseJob,
        title: "产品动态",
        body: "Claude 接入",
        spaceSlug: "product",
        tags: ["claude"],
        accountLabel: "账号 B",
      },
    ];

    expect(filterQueueJobs(jobs, allFilters({ search: "claude" }), now)).toHaveLength(1);
    expect(filterQueueJobs(jobs, allFilters({ search: "product" }), now)).toHaveLength(1);
    expect(filterQueueJobs(jobs, allFilters({ search: "账号 a" }), now)).toHaveLength(1);
  });

  it("searches distribution channel fields", () => {
    const jobs = [
      { ...baseJob, title: "主站任务", channelName: "Gainbrief API", channelType: "gainbrief" },
      {
        ...baseJob,
        title: "外部分发",
        channelId: "channel-webhook",
        channelName: "内容 Webhook",
        channelType: "webhook",
      },
    ];

    expect(filterQueueJobs(jobs, allFilters({ search: "webhook" }), now).map((job) => job.title)).toEqual([
      "外部分发",
    ]);
    expect(filterQueueJobs(jobs, allFilters({ search: "gainbrief" }), now).map((job) => job.title)).toEqual([
      "主站任务",
    ]);
  });

  it("searches knowledge citation sources", () => {
    const jobs = [
      { ...baseJob, title: "普通任务" },
      {
        ...baseJob,
        title: "带知识引用",
        knowledgeCitations: [
          {
            baseTitle: "内容生产工作台知识库",
            chunkTitle: "任务队列设计",
            category: "产品架构",
            tags: ["rag", "queue", "workflow"],
            matchedTerms: ["分布式发布"],
          },
        ],
      },
    ];

    expect(filterQueueJobs(jobs, allFilters({ search: "workflow" }), now)).toHaveLength(1);
    expect(filterQueueJobs(jobs, allFilters({ search: "分布式发布" }), now)).toHaveLength(1);
  });

  it("separates due ready jobs from scheduled jobs", () => {
    const jobs = [
      { ...baseJob, title: "到点", scheduledAt: "2026-05-20T09:00:00.000Z" },
      { ...baseJob, title: "未来", scheduledAt: "2026-05-20T11:00:00.000Z" },
    ];

    expect(filterQueueJobs(jobs, allFilters({ status: "due" }), now).map((job) => job.title)).toEqual([
      "到点",
    ]);
    expect(
      filterQueueJobs(jobs, allFilters({ status: "scheduled" }), now).map((job) => job.title),
    ).toEqual(["未来"]);
  });

  it("filters account assignment strategy", () => {
    const jobs = [
      { ...baseJob, title: "全局自动", autoAssign: true, accountGroup: "" },
      { ...baseJob, title: "分组自动", autoAssign: true, accountGroup: "macro" },
      { ...baseJob, title: "指定账号", autoAssign: false, accountId: "account-1" },
    ];

    expect(
      filterQueueJobs(jobs, allFilters({ assignment: "ungrouped" }), now).map((job) => job.title),
    ).toEqual(["全局自动"]);
    expect(
      filterQueueJobs(jobs, allFilters({ assignment: "grouped" }), now).map((job) => job.title),
    ).toEqual(["分组自动"]);
    expect(
      filterQueueJobs(jobs, allFilters({ assignment: "manual" }), now).map((job) => job.title),
    ).toEqual(["指定账号"]);
  });
});

function allFilters(overrides = {}) {
  return {
    search: "",
    status: "all" as const,
    assignment: "all" as const,
    ...overrides,
  };
}
