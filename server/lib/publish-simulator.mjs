import {
  chooseAccountForPublish,
  clampNumber,
  usageForAccounts,
} from "./publish-selection.mjs";

const DEFAULT_SIMULATION = {
  accountCount: 6,
  jobCount: 48,
  dailyLimit: 12,
  accountCooldownMinutes: 15,
  publishSpacingMinutes: 10,
  publishBatchSize: 2,
  failureRate: 12,
  maxAttempts: 3,
};

function chance(seed, index, attempt) {
  let hash = 2166136261;
  const input = `${seed}:${index}:${attempt}`;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100;
}

function minutesBetween(fromMs, toMs) {
  return Math.max(0, Math.round((toMs - fromMs) / 60_000));
}

function fakeAccounts(count, options, startMs) {
  return Array.from({ length: count }, (_, index) => ({
    id: `sim-account-${index + 1}`,
    label: `压测账号 ${index + 1}`,
    tokenPrefix: `sim${index + 1}`,
    createdAt: new Date(startMs + index * 1000).toISOString(),
    dailyLimit: options.dailyLimit,
    cooldownMinutes: options.accountCooldownMinutes,
    enabled: true,
    group: index % 2 === 0 ? "A" : "B",
  }));
}

function fakeJobs(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `sim-job-${index + 1}`,
    title: `压测文章 ${index + 1}`,
    attempts: 0,
    status: "draft",
  }));
}

function accountStatsFromLogs(accounts, logs) {
  return accounts.map((account) => {
    const accountLogs = logs.filter((entry) => entry.accountId === account.id);
    return {
      accountId: account.id,
      label: account.label,
      attempts: accountLogs.length,
      published: accountLogs.filter((entry) => entry.type === "publish_success").length,
      failed: accountLogs.filter((entry) => entry.type === "publish_failed").length,
    };
  });
}

function nextReadyMs(usage, nowMs) {
  const candidates = usage
    .map((item) => (item.cooldownUntil ? new Date(item.cooldownUntil).getTime() : NaN))
    .filter((value) => Number.isFinite(value) && value > nowMs);
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

function publishPolicyRecommendations(options, summary, settings = {}) {
  const recommendations = [];
  const terminalFailureRate =
    options.jobCount > 0 ? summary.terminalFailed / options.jobCount : 0;
  const failedAttemptRate =
    summary.attempts > 0 ? summary.failedAttempts / summary.attempts : 0;
  const nextBatchSize = Math.max(1, options.publishBatchSize - 1);
  const nextAccountCount = Math.min(50, options.accountCount + 2);
  const nextDailyLimit = Math.min(500, Math.ceil(options.dailyLimit * 1.25));
  const nextBackoffMinutes = Math.max(
    Number(settings.accountFailureBackoffMinutes) || 0,
    30,
  );
  const nextPauseMinutes = Math.max(Number(settings.accountFailurePauseMinutes) || 0, 60);
  if (summary.pending > 0) {
    recommendations.push({
      id: "pending-work",
      severity: "error",
      title: "本轮没有跑完",
      detail: `还有 ${summary.pending} 条任务没完成，通常是账号冷却、日上限或暂停策略卡住了。`,
      action: "先增加账号数或日上限，再把每轮发布数降到更稳的水平。",
      settingsPatch: { publishBatchSize: nextBatchSize },
      simulationPatch: { accountCount: nextAccountCount, dailyLimit: nextDailyLimit },
    });
  }
  if (terminalFailureRate >= 0.12 || failedAttemptRate >= 0.25) {
    recommendations.push({
      id: "failure-rate",
      severity: "warn",
      title: "失败率偏高",
      detail: `失败尝试占比约 ${Math.round(failedAttemptRate * 100)}%，终态失败 ${summary.terminalFailed} 条。`,
      action: `建议把每轮发布数从 ${options.publishBatchSize} 调到 ${Math.max(
        1,
        options.publishBatchSize - 1,
      )}，并先排查 token、space 和渠道凭据。`,
      settingsPatch: { publishBatchSize: nextBatchSize },
    });
  }
  if (
    summary.rateLimitedMinutes > 0 &&
    summary.rateLimitedMinutes >= Math.max(30, summary.totalMinutes * 0.25)
  ) {
    recommendations.push({
      id: "rate-limited",
      severity: "warn",
      title: "限速等待过长",
      detail: `模拟里有 ${summary.rateLimitedMinutes} 分钟在等待账号恢复可用。`,
      action: "优先增加账号、提高单账号日上限，或把账号冷却时间降到业务能接受的范围。",
      simulationPatch: { accountCount: nextAccountCount, dailyLimit: nextDailyLimit },
    });
  }
  if (summary.pausedAccounts > 0 || summary.slowedAccounts > 0) {
    recommendations.push({
      id: "account-protection",
      severity: "warn",
      title: "账号保护被触发",
      detail: `${summary.pausedAccounts} 个账号暂停，${summary.slowedAccounts} 个账号降速。`,
      action: "保留保护策略，但把失败源头前移到预检：先测 token、space、封面和渠道连通性。",
      settingsPatch: {
        publishBatchSize: nextBatchSize,
        accountFailureBackoffMinutes: nextBackoffMinutes,
        accountFailurePauseMinutes: nextPauseMinutes,
      },
    });
  }
  if (
    summary.pending === 0 &&
    summary.terminalFailed === 0 &&
    summary.rateLimitedMinutes === 0 &&
    summary.pausedAccounts === 0
  ) {
    recommendations.push({
      id: "stable",
      severity: "info",
      title: "当前策略可跑",
      detail: `假数据全部完成，吞吐约 ${summary.throughputPerHour} 条/小时。`,
      action: "可以用更高失败率或更多任务数再压一轮，确认极端情况下是否仍可控。",
    });
  }
  return recommendations.slice(0, 5);
}

export function simulatePublishPolicy(rawOptions = {}, rawSettings = {}) {
  const startMs = Date.now();
  const options = {
    accountCount: clampNumber(rawOptions.accountCount, DEFAULT_SIMULATION.accountCount, 1, 50),
    jobCount: clampNumber(rawOptions.jobCount, DEFAULT_SIMULATION.jobCount, 1, 500),
    dailyLimit: clampNumber(rawOptions.dailyLimit, DEFAULT_SIMULATION.dailyLimit, 1, 500),
    accountCooldownMinutes: clampNumber(
      rawOptions.accountCooldownMinutes,
      DEFAULT_SIMULATION.accountCooldownMinutes,
      0,
      1440,
    ),
    publishSpacingMinutes: clampNumber(
      rawOptions.publishSpacingMinutes,
      rawSettings.publishSpacingMinutes ?? DEFAULT_SIMULATION.publishSpacingMinutes,
      0,
      1440,
    ),
    publishBatchSize: clampNumber(
      rawOptions.publishBatchSize,
      rawSettings.publishBatchSize ?? DEFAULT_SIMULATION.publishBatchSize,
      1,
      20,
    ),
    failureRate: clampNumber(rawOptions.failureRate, DEFAULT_SIMULATION.failureRate, 0, 100),
    maxAttempts: clampNumber(
      rawOptions.maxAttempts,
      rawSettings.maxAttempts ?? DEFAULT_SIMULATION.maxAttempts,
      1,
      10,
    ),
    seed: String(rawOptions.seed ?? "gainbrief-sim").slice(0, 80),
  };
  const settings = {
    ...rawSettings,
    publishSpacingMinutes: options.publishSpacingMinutes,
    publishBatchSize: options.publishBatchSize,
    maxAttempts: options.maxAttempts,
  };
  const spacingMs = options.publishSpacingMinutes * 60_000;
  const accounts = fakeAccounts(options.accountCount, options, startMs);
  const pending = fakeJobs(options.jobCount);
  const logs = [];
  const events = [];
  const blockedReasons = [];
  let nowMs = startMs;
  let cursor = 0;
  let blockedTicks = 0;
  let iterations = 0;
  let rateLimitedMinutes = 0;

  while (pending.length > 0 && iterations < options.jobCount * options.maxAttempts + 500) {
    iterations += 1;
    const batch = pending.slice(0, options.publishBatchSize);
    let batchProgress = false;

    for (const job of batch) {
      const selection = chooseAccountForPublish(
        { autoAssign: true, accountId: "", accountGroup: "" },
        accounts,
        logs,
        { ...settings, now: nowMs },
      );
      if (!selection.account) {
        blockedTicks += 1;
        blockedReasons.push({
          at: new Date(nowMs).toISOString(),
          reason: selection.error ?? "没有可用账号",
        });
        break;
      }

      job.attempts += 1;
      const failed = chance(options.seed, cursor, job.attempts) < options.failureRate;
      const eventTime = new Date(nowMs).toISOString();
      const log = {
        id: `sim-log-${cursor + 1}`,
        type: failed ? "publish_failed" : "publish_success",
        createdAt: eventTime,
        jobId: job.id,
        accountId: selection.account.id,
        accountLabel: selection.account.label,
        title: job.title,
        status: job.status,
        message: failed ? "模拟发布失败" : "模拟发布成功",
      };
      logs.unshift(log);
      events.push({
        id: log.id,
        at: eventTime,
        status: failed ? (job.attempts >= options.maxAttempts ? "failed" : "retry") : "published",
        accountLabel: selection.account.label,
        title: job.title,
        attempt: job.attempts,
        message: log.message,
      });
      cursor += 1;
      batchProgress = true;

      if (!failed || job.attempts >= options.maxAttempts) {
        pending.splice(pending.indexOf(job), 1);
      }
      nowMs += spacingMs;
    }

    if (!batchProgress) {
      const usage = usageForAccounts(accounts, logs, undefined, { ...settings, now: nowMs });
      const readyAt = nextReadyMs(usage, nowMs);
      if (!readyAt) break;
      rateLimitedMinutes += minutesBetween(nowMs, readyAt);
      nowMs = readyAt;
    }
  }

  const usage = usageForAccounts(accounts, logs, undefined, { ...settings, now: nowMs });
  const published = logs.filter((entry) => entry.type === "publish_success").length;
  const failedAttempts = logs.filter((entry) => entry.type === "publish_failed").length;
  const terminalFailed = events.filter((event) => event.status === "failed").length;
  const pausedAccounts = usage.filter((item) => item.health?.autoPaused).length;
  const slowedAccounts = usage.filter((item) => item.health?.slowedDown).length;
  const totalMinutes = minutesBetween(startMs, nowMs);
  const summary = {
    published,
    terminalFailed,
    failedAttempts,
    pending: pending.length,
    attempts: logs.length,
    totalMinutes,
    rateLimitedMinutes,
    blockedTicks,
    pausedAccounts,
    slowedAccounts,
    throughputPerHour:
      totalMinutes > 0 ? Number(((published / totalMinutes) * 60).toFixed(2)) : published,
    finishedAt: new Date(nowMs).toISOString(),
  };

  return {
    generatedAt: new Date().toISOString(),
    options,
    summary,
    recommendations: publishPolicyRecommendations(options, summary, settings),
    accountStats: accountStatsFromLogs(accounts, logs),
    usage,
    events: events.slice(0, 80),
    blockedReasons: blockedReasons.slice(0, 12),
  };
}
