const DEFAULT_FAILURE_TRIP_COUNT = 3;
const DEFAULT_FAILURE_BACKOFF_MINUTES = 0;
const DEFAULT_FAILURE_PAUSE_MINUTES = 0;

export function cleanString(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(Math.round(number), min), max);
}

export function publicAccount(account) {
  return {
    id: account.id,
    label: account.label,
    group: account.group ?? "",
    dailyLimit: account.dailyLimit ?? 20,
    cooldownMinutes: account.cooldownMinutes ?? 0,
    enabled: account.enabled !== false,
    tokenPrefix: account.tokenPrefix,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastTestAt: account.lastTestAt,
    lastTestStatus: account.lastTestStatus,
    lastTestMessage: account.lastTestMessage,
    lastTestSpacesCount: account.lastTestSpacesCount,
    spaces: Array.isArray(account.spaces) ? account.spaces : [],
    spacesSyncedAt: account.spacesSyncedAt,
  };
}

export function localDayKey(iso = new Date().toISOString()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function maxIso(...values) {
  const times = values
    .map((value) => (value ? new Date(value).getTime() : NaN))
    .filter(Number.isFinite);
  const max = times.length > 0 ? Math.max(...times) : NaN;
  return Number.isFinite(max) ? new Date(max).toISOString() : null;
}

export function accountPublishHealth(account, logs, failureTripCount, options = {}) {
  const resetAtMs = new Date(account.healthResetAt ?? 0).getTime();
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const failureBackoffMinutes = clampNumber(
    options.failureBackoffMinutes ?? options.accountFailureBackoffMinutes,
    DEFAULT_FAILURE_BACKOFF_MINUTES,
    0,
    1440,
  );
  const failurePauseMinutes = clampNumber(
    options.failurePauseMinutes ?? options.accountFailurePauseMinutes,
    DEFAULT_FAILURE_PAUSE_MINUTES,
    0,
    10080,
  );
  const accountLogs = logs
    .filter(
      (entry) =>
        entry.accountId === account.id &&
        (entry.type === "publish_success" || entry.type === "publish_failed") &&
        (!Number.isFinite(resetAtMs) ||
          new Date(entry.createdAt).getTime() > resetAtMs),
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const lastFailure = accountLogs.find((entry) => entry.type === "publish_failed");
  const lastSuccess = accountLogs.find((entry) => entry.type === "publish_success");
  let failureStreak = 0;
  for (const entry of accountLogs) {
    if (entry.type !== "publish_failed") break;
    failureStreak += 1;
  }
  const baseTripped = failureStreak >= failureTripCount;
  const lastFailureMs = lastFailure?.createdAt
    ? new Date(lastFailure.createdAt).getTime()
    : NaN;
  const backoffUntil =
    !baseTripped &&
    failureStreak > 0 &&
    failureBackoffMinutes > 0 &&
    Number.isFinite(lastFailureMs)
      ? new Date(
          lastFailureMs +
            Math.min(failureStreak, failureTripCount) *
              failureBackoffMinutes *
              60 *
              1000,
        ).toISOString()
      : null;
  const pauseUntil =
    baseTripped && failurePauseMinutes > 0 && Number.isFinite(lastFailureMs)
      ? new Date(lastFailureMs + failurePauseMinutes * 60 * 1000).toISOString()
      : null;
  const slowedDown =
    Boolean(backoffUntil) && new Date(backoffUntil).getTime() > now;
  const autoPaused =
    Boolean(pauseUntil) && new Date(pauseUntil).getTime() > now;
  const tripped = baseTripped && (failurePauseMinutes === 0 || autoPaused);
  return {
    status: tripped ? "tripped" : failureStreak > 0 ? "warn" : "ok",
    failureStreak,
    failureTripCount,
    tripped,
    slowedDown: slowedDown && !tripped,
    autoPaused,
    backoffUntil,
    pauseUntil,
    lastFailureAt: lastFailure?.createdAt ?? null,
    lastFailureMessage: lastFailure?.message
      ? String(lastFailure.message).slice(0, 240)
      : null,
    lastSuccessAt: lastSuccess?.createdAt ?? null,
  };
}

export function usageForAccounts(accounts, logs, dayKey = localDayKey(), options = {}) {
  const usedByAccount = new Map();
  const lastPublishedByAccount = new Map();
  const failureTripCount = clampNumber(
    options.failureTripCount,
    DEFAULT_FAILURE_TRIP_COUNT,
    1,
    20,
  );
  const failureBackoffMinutes = clampNumber(
    options.failureBackoffMinutes ?? options.accountFailureBackoffMinutes,
    DEFAULT_FAILURE_BACKOFF_MINUTES,
    0,
    1440,
  );
  const failurePauseMinutes = clampNumber(
    options.failurePauseMinutes ?? options.accountFailurePauseMinutes,
    DEFAULT_FAILURE_PAUSE_MINUTES,
    0,
    10080,
  );
  for (const entry of logs) {
    if (entry.type !== "publish_success" || !entry.accountId) {
      continue;
    }
    const createdAtMs = new Date(entry.createdAt).getTime();
    const previousMs = new Date(lastPublishedByAccount.get(entry.accountId) ?? 0).getTime();
    if (
      Number.isFinite(createdAtMs) &&
      (!Number.isFinite(previousMs) || createdAtMs > previousMs)
    ) {
      lastPublishedByAccount.set(entry.accountId, entry.createdAt);
    }
    if (localDayKey(entry.createdAt) === dayKey) {
      usedByAccount.set(entry.accountId, (usedByAccount.get(entry.accountId) ?? 0) + 1);
    }
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  return accounts.map((account) => {
    const dailyLimit = Number(account.dailyLimit) || 20;
    const cooldownMinutes = Math.max(0, Number(account.cooldownMinutes) || 0);
    const usedToday = usedByAccount.get(account.id) ?? 0;
    const lastPublishedAt = lastPublishedByAccount.get(account.id) ?? null;
    const publishCooldownUntil =
      cooldownMinutes > 0 && lastPublishedAt
        ? new Date(new Date(lastPublishedAt).getTime() + cooldownMinutes * 60 * 1000).toISOString()
        : null;
    const health = accountPublishHealth(account, logs, failureTripCount, {
      now,
      failureBackoffMinutes,
      failurePauseMinutes,
    });
    const cooldownUntil = maxIso(
      publishCooldownUntil,
      health.autoPaused ? health.pauseUntil : null,
      health.slowedDown ? health.backoffUntil : null,
    );
    const coolingDown =
      Boolean(cooldownUntil) && new Date(cooldownUntil).getTime() > now;
    const enabled = account.enabled !== false;
    return {
      account: publicAccount(account),
      dailyLimit,
      cooldownMinutes,
      usedToday,
      remainingToday: Math.max(0, dailyLimit - usedToday),
      lastPublishedAt,
      cooldownUntil,
      coolingDown,
      enabled,
      health,
      rotationRound: usedToday + 1,
      available: enabled && usedToday < dailyLimit && !coolingDown && !health.tripped,
    };
  });
}

export function publishSelectionOptions(settings = {}) {
  return {
    failureTripCount: clampNumber(
      settings.failureTripCount ?? settings.accountFailureTripCount,
      DEFAULT_FAILURE_TRIP_COUNT,
      1,
      20,
    ),
    failureBackoffMinutes: clampNumber(
      settings.failureBackoffMinutes ?? settings.accountFailureBackoffMinutes,
      DEFAULT_FAILURE_BACKOFF_MINUTES,
      0,
      1440,
    ),
    failurePauseMinutes: clampNumber(
      settings.failurePauseMinutes ?? settings.accountFailurePauseMinutes,
      DEFAULT_FAILURE_PAUSE_MINUTES,
      0,
      10080,
    ),
    now: Number.isFinite(Number(settings.now)) ? Number(settings.now) : undefined,
  };
}

export function chooseAccountForPublish(job, accounts, logs, options = {}) {
  if (accounts.length === 0) {
    return { account: null, error: "没有可用 token 配置" };
  }
  const accountGroup = cleanString(job?.accountGroup, 80);
  const candidateAccounts =
    job?.autoAssign && accountGroup
      ? accounts.filter((account) => (account.group ?? "") === accountGroup)
      : accounts;
  if (candidateAccounts.length === 0) {
    return { account: null, error: `账号分组「${accountGroup}」没有可用 token 配置` };
  }
  const selectionOptions = publishSelectionOptions(options);
  const usage = usageForAccounts(candidateAccounts, logs, localDayKey(), selectionOptions);
  const byId = new Map(usage.map((item) => [item.account.id, item]));
  if (job.accountId && !job.autoAssign) {
    const usageItem = byId.get(job.accountId);
    if (!usageItem) return { account: null, error: "队列任务找不到对应 token 配置" };
    if (!usageItem.enabled) {
      return {
        account: null,
        error: `账号「${usageItem.account.label}」已停用`,
      };
    }
    if (usageItem.health?.tripped) {
      return {
        account: null,
        error:
          usageItem.health.autoPaused && usageItem.health.pauseUntil
            ? `账号「${usageItem.account.label}」连续失败 ${usageItem.health.failureStreak} 次，已暂停到 ${usageItem.health.pauseUntil}`
            : `账号「${usageItem.account.label}」连续失败 ${usageItem.health.failureStreak} 次，已触发熔断；请检查 token 后再启用`,
      };
    }
    if (!usageItem.available) {
      return {
        account: null,
        error: usageItem.coolingDown
          ? usageItem.health?.slowedDown
            ? `账号「${usageItem.account.label}」失败降速中，最早 ${usageItem.cooldownUntil} 可用`
            : `账号「${usageItem.account.label}」冷却中，最早 ${usageItem.cooldownUntil} 可用`
          : `账号「${usageItem.account.label}」今日发布额度已用完`,
      };
    }
    return {
      account: accounts.find((account) => account.id === job.accountId) ?? null,
      usage: usageItem,
    };
  }
  const roundPool = usage.filter(
    (item) => item.enabled && item.remainingToday > 0 && !item.health?.tripped,
  );
  if (roundPool.length === 0) {
    return { account: null, error: "账号池没有可用账号：可能已停用、今日额度已用完或连续失败熔断" };
  }
  const currentRoundUse = Math.min(...roundPool.map((item) => item.usedToday));
  const currentRound = roundPool.filter((item) => item.usedToday === currentRoundUse);
  const available = currentRound
    .filter((item) => item.available)
    .sort((a, b) => {
      const lastA = a.lastPublishedAt ? new Date(a.lastPublishedAt).getTime() : 0;
      const lastB = b.lastPublishedAt ? new Date(b.lastPublishedAt).getTime() : 0;
      return lastA - lastB || a.account.createdAt.localeCompare(b.account.createdAt);
    });
  if (available.length === 0) {
    const nextReadyAt = currentRound
      .map((item) => item.cooldownUntil)
      .filter(Boolean)
      .sort()[0];
    return {
      account: null,
      error: nextReadyAt
        ? `第 ${currentRoundUse + 1} 轮账号冷却中，最早 ${nextReadyAt} 可继续`
        : `第 ${currentRoundUse + 1} 轮没有可用账号`,
    };
  }
  const selected = available[0];
  return {
    account: candidateAccounts.find((account) => account.id === selected.account.id) ?? null,
    usage: selected,
  };
}
