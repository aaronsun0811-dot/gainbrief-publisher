import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Readability } from "@mozilla/readability";
import express from "express";
import { XMLParser } from "fast-xml-parser";
import { JSDOM } from "jsdom";
import multer from "multer";
import {
  chooseAccountForPublish,
  clampNumber,
  localDayKey,
  publicAccount,
  usageForAccounts,
} from "./lib/publish-selection.mjs";
import { simulatePublishPolicy } from "./lib/publish-simulator.mjs";
import {
  sanitizeGainbriefPostPayload,
  sanitizePublishBody,
} from "./lib/publish-payload-guard.mjs";
import {
  knowledgeCitationFromRecallMatch,
  sanitizeKnowledgeCitations,
} from "./lib/knowledge-citations.mjs";
import { stableKnowledgeChunks } from "./lib/knowledge-chunks.mjs";
import { evaluateGeoQuality, repairGeoDraft } from "./lib/geo-quality.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const dataDir = path.join(rootDir, "data");
const accountsPath = path.join(dataDir, "accounts.json");
const aiSettingsPath = path.join(dataDir, "ai-settings.json");
const automationPath = path.join(dataDir, "automation.json");
const automationLogPath = path.join(dataDir, "automation-log.json");
const collectSourceRunsPath = path.join(dataDir, "collect-source-runs.json");
const apiCostLogPath = path.join(dataDir, "api-cost-log.json");
const budgetAlertsPath = path.join(dataDir, "budget-alerts.json");
const budgetWebhookDeliveriesPath = path.join(dataDir, "budget-webhook-deliveries.json");
const budgetWebhookDebugPath = path.join(dataDir, "budget-webhook-debug.json");
const budgetStrategyHistoryPath = path.join(dataDir, "budget-strategy-history.json");
const contentPath = path.join(dataDir, "content.json");
const distributionChannelsPath = path.join(dataDir, "distribution-channels.json");
const distributionDeliveriesPath = path.join(dataDir, "distribution-deliveries.json");
const distributionStrategiesPath = path.join(dataDir, "distribution-strategies.json");
const knowledgePath = path.join(dataDir, "knowledge.json");
const promptSkillsPath = path.join(dataDir, "prompt-skills.json");
const publishLogPath = path.join(dataDir, "publish-log.json");
const publishSimulationHistoryPath = path.join(dataDir, "publish-simulation-history.json");
const queuePath = path.join(dataDir, "queue.json");
const taskApplicationsPath = path.join(dataDir, "task-applications.json");
const tasksPath = path.join(dataDir, "tasks.json");
const taskRunReportsPath = path.join(dataDir, "task-run-reports.json");
const taskVersionsPath = path.join(dataDir, "task-versions.json");
const secretPath = path.join(dataDir, ".publisher-secret");
const GAINBRIEF_BASE = "https://gainbrief.com/api/v1";
const DEFAULT_AI_PROVIDER = "anthropic";
const DEFAULT_AI_BASE = "https://api.openai.com/v1";
const DEFAULT_AI_MODEL = "gpt-5.5";
const DEFAULT_CLAUDE_BASE = "https://api.anthropic.com/v1";
const DEFAULT_CLAUDE_MODEL = "claude-opus-4-7";
const DEFAULT_IMAGE_MODEL = "gpt-image-2";
const PORT = Number(process.env.PUBLISHER_PORT ?? 8787);
const FETCH_TIMEOUT_MS = 15000;
const MAX_COLLECT_BYTES = 5 * 1024 * 1024;
const WORDPRESS_MEDIA_MAX_BYTES = 10 * 1024 * 1024;
const CONNECTION_HEALTH_FRESH_MS = 24 * 60 * 60 * 1000;
const VALID_CONTENT_STAGES = new Set([
  "collected",
  "rewriting",
  "translated",
  "image",
  "queued",
]);
const VALID_POST_STATUSES = new Set(["draft", "published"]);
const VALID_QUEUE_PATCH_STATUSES = new Set(["ready", "failed"]);
const VALID_AI_PROVIDERS = new Set(["openai-compatible", "anthropic"]);
const VALID_DISTRIBUTION_CHANNEL_TYPES = new Set([
  "gainbrief",
  "wordpress_rest",
  "webhook",
  "static_site",
  "x",
  "wechat_official",
  "toutiao",
  "weibo",
  "xiaohongshu",
  "substack",
  "reddit",
]);
const SOCIAL_DISTRIBUTION_CHANNEL_META = {
  x: {
    label: "X",
    bridgeLabel: "X 发布桥接",
    notes: "投递标准 payload 到 X API Worker，由桥接端处理 OAuth、媒体上传和发帖节奏。",
    mode: "official_or_bridge",
  },
  wechat_official: {
    label: "微信公众号",
    bridgeLabel: "公众号发布桥接",
    notes: "投递给公众号桥接服务，由桥接端转成草稿/发布流程并保留人工复核。",
    mode: "official_or_bridge",
  },
  toutiao: {
    label: "今日头条",
    bridgeLabel: "头条发布桥接",
    notes: "普通图文发布先按外部桥接/人工复核处理，队列只负责生成平台化 payload。",
    mode: "bridge_or_manual",
  },
  weibo: {
    label: "微博",
    bridgeLabel: "微博发布桥接",
    notes: "投递到微博桥接服务，桥接端负责开放平台凭据、图片和发布限制。",
    mode: "bridge_or_manual",
  },
  xiaohongshu: {
    label: "小红书",
    bridgeLabel: "小红书发布桥接",
    notes: "图文笔记先走外部桥接/人工复核，避免把半封闭平台误标成直连 API。",
    mode: "bridge_or_manual",
  },
  substack: {
    label: "Substack",
    bridgeLabel: "Substack 发布桥接",
    notes: "先通过外部桥接或人工复核导入草稿，队列负责内容、封面、标签和日志。",
    mode: "bridge_or_manual",
  },
  reddit: {
    label: "Reddit",
    bridgeLabel: "Reddit 发布桥接",
    notes: "投递到 Reddit API Worker，由桥接端处理 OAuth、subreddit、flair 和限流。",
    mode: "official_or_bridge",
  },
};
const SOCIAL_DISTRIBUTION_CHANNEL_TYPES = new Set(
  Object.keys(SOCIAL_DISTRIBUTION_CHANNEL_META),
);
const VALID_DISTRIBUTION_CHANNEL_STATUSES = new Set(["draft", "active", "paused"]);
const VALID_DISTRIBUTION_STRATEGY_STATUSES = new Set(["draft", "active", "paused"]);
const VALID_DISTRIBUTION_HEALTH_STATUSES = new Set([
  "untested",
  "success",
  "warning",
  "failed",
]);
const VALID_DISTRIBUTION_DELIVERY_STATUSES = new Set(["success", "failed"]);
const DISTRIBUTION_DELIVERY_LIMIT = 300;
const DISTRIBUTION_DELIVERY_MAX_ATTEMPTS = 3;
const DISTRIBUTION_DELIVERY_RETRY_DELAYS_MS = [
  60 * 1000,
  5 * 60 * 1000,
  30 * 60 * 1000,
];
const VALID_KNOWLEDGE_STATUSES = new Set(["active", "archived"]);
const VALID_KNOWLEDGE_SOURCE_TYPES = new Set(["manual", "content"]);
const VALID_TASK_STATUSES = new Set(["draft", "active", "paused"]);
const VALID_TASK_KINDS = new Set(["template", "task"]);
const VALID_TASK_PUBLISH_SCOPES = new Set([
  "draft_only",
  "gainbrief",
  "manual_review",
]);
const VALID_TASK_REPAIR_STATUSES = new Set([
  "open",
  "in_progress",
  "resolved",
  "ignored",
]);
const TASK_EXPORT_SCHEMA = "gainbrief.publisher.task";
const TASK_APPLICATION_HISTORY_LIMIT = 80;
const TASK_VERSION_HISTORY_LIMIT = 200;
const TASK_RUN_REPORT_HISTORY_LIMIT = 200;
const TASK_REPAIR_DEFAULT_SLA_HOURS = 24;
const TASK_REPAIR_REPEAT_SNOOZE_COUNT = 2;
const VALID_AI_SLOTS = new Set([
  "collector",
  "rewriter",
  "translator",
  "image",
  "creator",
  "publisher",
]);
const DALLE_IMAGE_SIZES = new Set(["1024x1024", "1792x1024", "1024x1792"]);
const MODERN_IMAGE_SIZE_PRESETS = new Set([
  "auto",
  "1024x1024",
  "1536x1024",
  "1024x1536",
  "2048x2048",
  "2048x1152",
  "3840x2160",
  "2160x3840",
]);
const MODERN_IMAGE_QUALITIES = new Set(["auto", "low", "medium", "high"]);
const DALLE_IMAGE_QUALITIES = new Set(["standard", "hd"]);
const VALID_IMAGE_FORMATS = new Set(["png", "jpeg", "webp"]);
const VALID_SOURCE_RUN_STATUSES = new Set(["success", "failed", "reset"]);
const QUALITY_TARGETS = {
  maxSurfaceSimilarity: 30,
  minSemanticSimilarity: 90,
  minCompleteness: 70,
};
const TASK_RUN_REPORT_TREND_FILTERS = new Set([
  "idle",
  "stable",
  "recovered",
  "watch",
  "slow_down",
  "pause",
]);
const TASK_RUN_REPORT_STRATEGY_FILTERS = new Set([
  "monitor",
  "normal",
  "slow_down",
  "pause_worker",
  "manual_fix",
]);
const PRIORITY_TARGET_SCORE = 70;
const DUPLICATE_REVIEW_SCORE = 45;
const DUPLICATE_BLOCK_SCORE = 70;
const PRIORITY_KEYWORDS = [
  "ai",
  "人工智能",
  "模型",
  "芯片",
  "利率",
  "降息",
  "通胀",
  "央行",
  "美联储",
  "营收",
  "利润",
  "增长",
  "融资",
  "并购",
  "政策",
  "监管",
  "市场",
  "风险",
  "供应链",
  "crypto",
  "bitcoin",
  "fed",
  "earnings",
  "revenue",
  "startup",
];
const CJK_STOP_CHARS = new Set(
  Array.from("的一是在不了和有就人都而及与着或为于对从这那其被把中上也会到说并等及更很以"),
);
const BUDGET_DOWNGRADE_ACTIONS = [
  "autoCoverImageEnabled",
  "autoImagePromptEnabled",
  "publishBatchSize",
  "createBatchSize",
  "publishEnabled",
  "createEnabled",
  "collectEnabled",
];
const BUDGET_STRATEGY_HISTORY_LIMIT = 60;
const BUDGET_STRATEGY_KEYS = [
  "enabled",
  "collectEnabled",
  "createEnabled",
  "publishEnabled",
  "autoImagePromptEnabled",
  "autoCoverImageEnabled",
  "createBatchSize",
  "publishBatchSize",
  "publishSpacingMinutes",
  "maxAttempts",
  "accountFailureTripCount",
  "accountFailureBackoffMinutes",
  "accountFailurePauseMinutes",
  "budgetMonthlyLimitUsd",
  "budgetAlertThresholdPercent",
  "budgetAlertsEnabled",
  "budgetAlertMonthlyEnabled",
  "budgetAlertDisabledBudgetEnabled",
  "budgetAlertNextRunEnabled",
  "budgetAlertDominantCostEnabled",
  "budgetAlertDominantCostPercent",
  "budgetAlertFailedCallsEnabled",
  "budgetAlertFailedCallsThreshold",
  "budgetAlertAutoResolve",
  "budgetAlertWebhookEnabled",
  "budgetAlertWebhookMinSeverity",
  "budgetAlertWebhookOnResolved",
  "budgetAlertWebhookPayloadTemplate",
  "budgetDowngradeOrder",
  "costCollectSourceUsd",
  "costCreateArticleUsd",
  "costImagePromptUsd",
  "costCoverImageUsd",
  "costPublishCallUsd",
];
const BUDGET_STRATEGY_LABELS = {
  enabled: "本地 Worker",
  collectEnabled: "定时采集",
  createEnabled: "AI 自动成稿",
  publishEnabled: "自动发布",
  autoImagePromptEnabled: "封面提示词",
  autoCoverImageEnabled: "封面图",
  createBatchSize: "每轮成稿数",
  publishBatchSize: "每轮发布数",
  publishSpacingMinutes: "发布间隔",
  maxAttempts: "重试上限",
  accountFailureTripCount: "账号熔断阈值",
  accountFailureBackoffMinutes: "失败降速",
  accountFailurePauseMinutes: "熔断暂停",
  budgetMonthlyLimitUsd: "月预算",
  budgetAlertThresholdPercent: "预警线",
  budgetAlertsEnabled: "预算告警",
  budgetAlertMonthlyEnabled: "月预算告警",
  budgetAlertDisabledBudgetEnabled: "未设预算提醒",
  budgetAlertNextRunEnabled: "下一轮风险提醒",
  budgetAlertDominantCostEnabled: "主要成本提醒",
  budgetAlertDominantCostPercent: "主要成本占比阈值",
  budgetAlertFailedCallsEnabled: "失败调用提醒",
  budgetAlertFailedCallsThreshold: "失败调用阈值",
  budgetAlertAutoResolve: "自动归档恢复告警",
  budgetAlertWebhookEnabled: "Webhook 推送",
  budgetAlertWebhookMinSeverity: "Webhook 最小级别",
  budgetAlertWebhookOnResolved: "Webhook 处理完成推送",
  budgetAlertWebhookPayloadTemplate: "Webhook Payload 模板",
  budgetDowngradeOrder: "降档顺序",
  costCollectSourceUsd: "采集单价",
  costCreateArticleUsd: "成稿单价",
  costImagePromptUsd: "封面提示单价",
  costCoverImageUsd: "封面图单价",
  costPublishCallUsd: "发布单价",
};
const BUDGET_STRATEGY_REASON_LABELS = {
  settings_save: "保存预算/策略",
  budget_downgrade: "执行降档",
  simulation_tune: "压测调参",
  rollback: "回滚策略",
};
const BUDGET_STRATEGY_HISTORY_REASONS = new Set([
  "settings_save",
  "budget_downgrade",
  "simulation_tune",
  "rollback",
]);
const PUBLISH_SIMULATION_HISTORY_LIMIT = 40;
const COLLECT_SOURCE_RUN_LIMIT = 200;
const BUDGET_ALERT_LIMIT = 120;
const BUDGET_WEBHOOK_DELIVERY_LIMIT = 250;
const BUDGET_WEBHOOK_DEBUG_LIMIT = 80;
const BUDGET_WEBHOOK_MAX_ATTEMPTS = 3;
const BUDGET_WEBHOOK_RETRY_DELAYS_MS = [60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000];
const COLLECT_SOURCE_REASON_LABELS = {
  productive: "有新增",
  duplicate_only: "全重复",
  empty: "空产出",
  reset: "健康重置",
  rate_limited: "限流",
  network: "网络失败",
  http_error: "HTTP 失败",
  parse_empty: "解析失败",
  config: "配置错误",
  unknown_error: "未知失败",
};
const COLLECT_SOURCE_RECOMMENDATION_LABELS = {
  pause_source: "停用观察",
  reduce_limit: "降低条数",
  increase_limit: "提高条数",
  inspect_source: "人工检查",
};
const VALID_BUDGET_ALERT_STATUSES = new Set(["unread", "read", "resolved"]);
const VALID_BUDGET_ALERT_SEVERITIES = new Set(["info", "warn", "critical"]);
const VALID_BUDGET_WEBHOOK_DELIVERY_STATUSES = new Set([
  "pending",
  "success",
  "failed",
  "skipped",
]);
const VALID_BUDGET_WEBHOOK_PAYLOAD_TEMPLATES = new Set([
  "default",
  "slack",
  "feishu",
  "custom",
]);
const VALID_BUDGET_WEBHOOK_EVENTS = new Set([
  "budget_alert.created",
  "budget_alert.resolved",
  "budget_alert.test",
  "task_repair.overdue",
  "task_repair.repeated_snooze",
  "task_repair.batch_ignored",
]);
const BUDGET_WEBHOOK_PAYLOAD_TEMPLATE_LABELS = {
  default: "默认 JSON",
  slack: "Slack",
  feishu: "飞书",
  custom: "自定义字段",
};
const DEFAULT_BUDGET_WEBHOOK_FIELD_MAP = {
  event: "event",
  title: "title",
  message: "message",
  severity: "severity",
  time: "generatedAt",
};
const DEFAULT_AUTOMATION_SETTINGS = {
  enabled: false,
  collectEnabled: false,
  createEnabled: false,
  enqueueCreated: true,
  publishEnabled: false,
  intervalMinutes: 30,
  collectSources: [],
  rssSources: [],
  rssLimit: 5,
  collectTags: ["auto"],
  createBatchSize: 1,
  minPriorityScore: 60,
  minCitationSources: 2,
  autoImagePromptEnabled: false,
  autoCoverImageEnabled: false,
  defaultSpaceSlug: "general",
  defaultPostStatus: "draft",
  defaultAccountGroup: "",
  activeTaskId: "",
  activeTaskName: "",
  creatorPromptSkillId: "",
  imagePromptSkillId: "",
  publishBatchSize: 1,
  publishSpacingMinutes: 0,
  sourceFailureTripCount: 3,
  accountFailureTripCount: 3,
  accountFailureBackoffMinutes: 30,
  accountFailurePauseMinutes: 240,
  budgetMonthlyLimitUsd: 100,
  budgetAlertThresholdPercent: 80,
  budgetAlertsEnabled: true,
  budgetAlertMonthlyEnabled: true,
  budgetAlertDisabledBudgetEnabled: true,
  budgetAlertNextRunEnabled: true,
  budgetAlertDominantCostEnabled: true,
  budgetAlertDominantCostPercent: 65,
  budgetAlertFailedCallsEnabled: true,
  budgetAlertFailedCallsThreshold: 3,
  budgetAlertAutoResolve: true,
  budgetAlertWebhookEnabled: false,
  budgetAlertWebhookUrl: "",
  budgetAlertWebhookSecret: "",
  budgetAlertWebhookMinSeverity: "warn",
  budgetAlertWebhookOnResolved: false,
  budgetAlertWebhookPayloadTemplate: "default",
  budgetAlertWebhookFieldEvent: DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.event,
  budgetAlertWebhookFieldTitle: DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.title,
  budgetAlertWebhookFieldMessage: DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.message,
  budgetAlertWebhookFieldSeverity: DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.severity,
  budgetAlertWebhookFieldTime: DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.time,
  budgetDowngradeOrder: BUDGET_DOWNGRADE_ACTIONS,
  costCollectSourceUsd: 0,
  costCreateArticleUsd: 0.03,
  costImagePromptUsd: 0.01,
  costCoverImageUsd: 0.04,
  costPublishCallUsd: 0,
  maxAttempts: 3,
};
const API_COST_LOG_LIMIT = 1000;
const COST_OPERATION_LABELS = {
  collect_source: "采集源读取",
  ai_collect_screen: "AI 采集筛选",
  ai_rewrite: "AI 改写",
  ai_translate: "AI 翻译",
  ai_create_article: "AI 创建文章",
  ai_image_prompt: "AI 封面提示词",
  ai_cover_image: "AI 封面图",
  ai_publish_plan: "AI 发布建议",
  ai_health_check: "AI 连接测试",
  upload_cover: "封面上传",
  upload_cover_delete: "封面删除",
  publish_post: "文章发布",
  publish_post_update: "文章编辑",
  publish_post_delete: "文章删除",
};

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});
const automationRuntime = {
  timer: null,
  running: false,
  lastRunAt: null,
  nextRunAt: null,
};

app.use(express.json({ limit: "4mb" }));

async function ensureDataDir() {
  await fs.mkdir(dataDir, { recursive: true });
}

async function readSecret() {
  await ensureDataDir();
  try {
    return (await fs.readFile(secretPath, "utf8")).trim();
  } catch {
    const secret = crypto.randomBytes(32).toString("base64url");
    await fs.writeFile(secretPath, secret, { mode: 0o600 });
    return secret;
  }
}

async function keyBytes() {
  return crypto.createHash("sha256").update(await readSecret()).digest();
}

async function encryptToken(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", await keyBytes(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64url"),
    tag: tag.toString("base64url"),
    data: encrypted.toString("base64url"),
  };
}

async function decryptToken(box) {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    await keyBytes(),
    Buffer.from(box.iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(box.tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(box.data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

async function readAccountsRaw() {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(accountsPath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function writeAccountsRaw(accounts) {
  await ensureDataDir();
  await fs.writeFile(accountsPath, `${JSON.stringify(accounts, null, 2)}\n`, {
    mode: 0o600,
  });
}

async function readAiSettingsRaw() {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(aiSettingsPath, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.profiles)) return parsed;
    if (parsed?.apiKeyBox) {
      const id = parsed.id ?? crypto.randomUUID();
      return {
        activeProfileIds: { rewriter: id },
        profiles: [{ ...parsed, id, slot: parsed.slot ?? "rewriter" }],
      };
    }
    return { activeProfileIds: {}, profiles: [] };
  } catch (error) {
    if (error.code === "ENOENT") return { activeProfileIds: {}, profiles: [] };
    throw error;
  }
}

async function writeAiSettingsRaw(store) {
  await ensureDataDir();
  await fs.writeFile(aiSettingsPath, `${JSON.stringify(store, null, 2)}\n`, {
    mode: 0o600,
  });
}

async function readJsonFile(filePath, fallback) {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJsonFile(filePath, value) {
  await ensureDataDir();
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
  });
}

function collectSourceFromBody(source, fallback = {}) {
  const raw = typeof source === "string" ? { url: source } : source ?? {};
  let url = "";
  try {
    url = validateCollectUrl(raw.url);
  } catch {
    return null;
  }
  const type = raw.type === "url" ? "url" : "rss";
  const tags = cleanTags(raw.tags);
  const category = cleanString(raw.category, 80) || cleanString(fallback.category, 80);
  return {
    id: cleanString(raw.id, 120) || crypto.randomUUID(),
    type,
    label: cleanString(raw.label, 120) || nameFromUrl(url),
    url,
    category,
    tags: tags.length > 0 ? tags : cleanTags(fallback.tags),
    enabled:
      typeof raw.enabled === "boolean"
        ? raw.enabled
        : typeof fallback.enabled === "boolean"
          ? fallback.enabled
          : true,
    limit: clampNumber(
      raw.limit,
      fallback.limit ?? DEFAULT_AUTOMATION_SETTINGS.rssLimit,
      1,
      20,
    ),
    createdAt: cleanString(raw.createdAt, 40) || new Date().toISOString(),
    lastRunAt: cleanString(raw.lastRunAt, 40),
    lastRunStatus: VALID_SOURCE_RUN_STATUSES.has(raw.lastRunStatus)
      ? raw.lastRunStatus
      : "",
    lastRunMessage: cleanString(raw.lastRunMessage, 300),
    lastCollected: clampNumber(raw.lastCollected, 0, 0, 1000),
    lastSkipped: clampNumber(raw.lastSkipped, 0, 0, 1000),
    failureStreak: clampNumber(raw.failureStreak, 0, 0, 1000),
    trippedAt: cleanString(raw.trippedAt, 40),
    lastSuccessAt: cleanString(raw.lastSuccessAt, 40),
  };
}

function collectSourcesFromSettings(body, current, collectTags) {
  const fallback = {
    tags: collectTags,
    limit: body?.rssLimit ?? current.rssLimit ?? DEFAULT_AUTOMATION_SETTINGS.rssLimit,
    enabled: true,
  };
  const rawSources = Array.isArray(body?.collectSources)
    ? body.collectSources
    : Array.isArray(current?.collectSources) && current.collectSources.length > 0
      ? current.collectSources
      : (Array.isArray(body?.rssSources)
          ? body.rssSources
          : current?.rssSources ?? []
        ).map((url) => ({ type: "rss", url }));
  return rawSources
    .map((source) => collectSourceFromBody(source, fallback))
    .filter(Boolean)
    .slice(0, 50);
}

function normalizeBudgetDowngradeOrder(order) {
  const valid = new Set(BUDGET_DOWNGRADE_ACTIONS);
  const normalized = [];
  for (const item of Array.isArray(order) ? order : []) {
    const id = cleanString(item, 80);
    if (!valid.has(id) || normalized.includes(id)) continue;
    normalized.push(id);
  }
  for (const id of BUDGET_DOWNGRADE_ACTIONS) {
    if (!normalized.includes(id)) normalized.push(id);
  }
  return normalized;
}

function normalizeBudgetAlertSeverity(value, fallback = "warn") {
  const severity = cleanString(value, 40);
  return VALID_BUDGET_ALERT_SEVERITIES.has(severity) ? severity : fallback;
}

function normalizeBudgetWebhookPayloadTemplate(value, fallback = "default") {
  const template = cleanString(value, 40);
  return VALID_BUDGET_WEBHOOK_PAYLOAD_TEMPLATES.has(template) ? template : fallback;
}

function normalizeBudgetWebhookEvent(value, fallback = "budget_alert.created") {
  const event = cleanString(value, 80);
  return VALID_BUDGET_WEBHOOK_EVENTS.has(event) ? event : fallback;
}

function normalizeWebhookFieldPath(value, fallback) {
  const unsafeParts = new Set(["__proto__", "prototype", "constructor"]);
  const raw = cleanString(value, 120);
  const parts = raw
    .split(".")
    .map((part) => part.trim().replace(/[^\p{L}\p{N}_-]/gu, ""))
    .filter((part) => part && !unsafeParts.has(part))
    .slice(0, 5);
  return parts.join(".") || fallback;
}

function normalizeWebhookUrl(value) {
  const raw = cleanString(value, 2000);
  if (!raw) return "";
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Webhook URL must use http or https");
  }
  return url.href;
}

function normalizeOptionalHttpUrl(value) {
  const raw = cleanString(value, 2000);
  if (!raw) return "";
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("URL must use http or https");
  }
  return url.href.replace(/\/$/, "");
}

function automationSettingsFromBody(body, current = DEFAULT_AUTOMATION_SETTINGS) {
  const collectTags = Array.isArray(body?.collectTags)
    ? cleanTags(body.collectTags)
    : current.collectTags ?? DEFAULT_AUTOMATION_SETTINGS.collectTags;
  const collectSources = collectSourcesFromSettings(body, current, collectTags);
  const rssSources = collectSources
    .filter((source) => source.type === "rss")
    .map((source) => source.url);
  return {
    ...DEFAULT_AUTOMATION_SETTINGS,
    ...current,
    enabled:
      typeof body?.enabled === "boolean" ? body.enabled : Boolean(current.enabled),
    collectEnabled:
      typeof body?.collectEnabled === "boolean"
        ? body.collectEnabled
        : Boolean(current.collectEnabled),
    createEnabled:
      typeof body?.createEnabled === "boolean"
        ? body.createEnabled
        : Boolean(current.createEnabled),
    autoImagePromptEnabled:
      typeof body?.autoImagePromptEnabled === "boolean"
        ? body.autoImagePromptEnabled
        : Boolean(current.autoImagePromptEnabled),
    autoCoverImageEnabled:
      typeof body?.autoCoverImageEnabled === "boolean"
        ? body.autoCoverImageEnabled
        : Boolean(current.autoCoverImageEnabled),
    enqueueCreated:
      typeof body?.enqueueCreated === "boolean"
        ? body.enqueueCreated
        : Boolean(current.enqueueCreated ?? DEFAULT_AUTOMATION_SETTINGS.enqueueCreated),
    publishEnabled:
      typeof body?.publishEnabled === "boolean"
        ? body.publishEnabled
        : Boolean(current.publishEnabled),
    intervalMinutes: clampNumber(
      body?.intervalMinutes,
      current.intervalMinutes ?? DEFAULT_AUTOMATION_SETTINGS.intervalMinutes,
      1,
      1440,
    ),
    collectSources,
    rssSources,
    rssLimit: clampNumber(
      body?.rssLimit,
      current.rssLimit ?? DEFAULT_AUTOMATION_SETTINGS.rssLimit,
      1,
      20,
    ),
    collectTags,
    createBatchSize: clampNumber(
      body?.createBatchSize,
      current.createBatchSize ?? DEFAULT_AUTOMATION_SETTINGS.createBatchSize,
      1,
      10,
    ),
    minPriorityScore: clampNumber(
      body?.minPriorityScore,
      current.minPriorityScore ?? DEFAULT_AUTOMATION_SETTINGS.minPriorityScore,
      0,
      100,
    ),
    minCitationSources: clampNumber(
      body?.minCitationSources,
      current.minCitationSources ?? DEFAULT_AUTOMATION_SETTINGS.minCitationSources,
      1,
      6,
    ),
    defaultSpaceSlug:
      cleanString(body?.defaultSpaceSlug, 120) ||
      current.defaultSpaceSlug ||
      DEFAULT_AUTOMATION_SETTINGS.defaultSpaceSlug,
    defaultPostStatus: VALID_POST_STATUSES.has(body?.defaultPostStatus)
      ? body.defaultPostStatus
      : current.defaultPostStatus || DEFAULT_AUTOMATION_SETTINGS.defaultPostStatus,
    defaultAccountGroup: cleanString(
      body?.defaultAccountGroup ?? current.defaultAccountGroup,
      80,
    ),
    activeTaskId: cleanString(body?.activeTaskId ?? current.activeTaskId, 120),
    activeTaskName: cleanString(body?.activeTaskName ?? current.activeTaskName, 120),
    creatorPromptSkillId: cleanString(
      body?.creatorPromptSkillId ?? current.creatorPromptSkillId,
      120,
    ),
    imagePromptSkillId: cleanString(
      body?.imagePromptSkillId ?? current.imagePromptSkillId,
      120,
    ),
    publishBatchSize: clampNumber(
      body?.publishBatchSize,
      current.publishBatchSize ?? DEFAULT_AUTOMATION_SETTINGS.publishBatchSize,
      1,
      10,
    ),
    publishSpacingMinutes: clampNumber(
      body?.publishSpacingMinutes,
      current.publishSpacingMinutes ?? DEFAULT_AUTOMATION_SETTINGS.publishSpacingMinutes,
      0,
      1440,
    ),
    sourceFailureTripCount: clampNumber(
      body?.sourceFailureTripCount,
      current.sourceFailureTripCount ??
        DEFAULT_AUTOMATION_SETTINGS.sourceFailureTripCount,
      1,
      20,
    ),
    accountFailureTripCount: clampNumber(
      body?.accountFailureTripCount,
      current.accountFailureTripCount ??
        DEFAULT_AUTOMATION_SETTINGS.accountFailureTripCount,
      1,
      20,
    ),
    accountFailureBackoffMinutes: clampNumber(
      body?.accountFailureBackoffMinutes,
      current.accountFailureBackoffMinutes ??
        DEFAULT_AUTOMATION_SETTINGS.accountFailureBackoffMinutes,
      0,
      1440,
    ),
    accountFailurePauseMinutes: clampNumber(
      body?.accountFailurePauseMinutes,
      current.accountFailurePauseMinutes ??
        DEFAULT_AUTOMATION_SETTINGS.accountFailurePauseMinutes,
      0,
      10080,
    ),
    budgetMonthlyLimitUsd: clampNumber(
      body?.budgetMonthlyLimitUsd,
      current.budgetMonthlyLimitUsd ?? DEFAULT_AUTOMATION_SETTINGS.budgetMonthlyLimitUsd,
      0,
      1000000,
    ),
    budgetAlertThresholdPercent: clampNumber(
      body?.budgetAlertThresholdPercent,
      current.budgetAlertThresholdPercent ??
        DEFAULT_AUTOMATION_SETTINGS.budgetAlertThresholdPercent,
      1,
      100,
    ),
    budgetAlertsEnabled:
      typeof body?.budgetAlertsEnabled === "boolean"
        ? body.budgetAlertsEnabled
        : typeof current.budgetAlertsEnabled === "boolean"
          ? current.budgetAlertsEnabled
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertsEnabled,
    budgetAlertMonthlyEnabled:
      typeof body?.budgetAlertMonthlyEnabled === "boolean"
        ? body.budgetAlertMonthlyEnabled
        : typeof current.budgetAlertMonthlyEnabled === "boolean"
          ? current.budgetAlertMonthlyEnabled
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertMonthlyEnabled,
    budgetAlertDisabledBudgetEnabled:
      typeof body?.budgetAlertDisabledBudgetEnabled === "boolean"
        ? body.budgetAlertDisabledBudgetEnabled
        : typeof current.budgetAlertDisabledBudgetEnabled === "boolean"
          ? current.budgetAlertDisabledBudgetEnabled
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertDisabledBudgetEnabled,
    budgetAlertNextRunEnabled:
      typeof body?.budgetAlertNextRunEnabled === "boolean"
        ? body.budgetAlertNextRunEnabled
        : typeof current.budgetAlertNextRunEnabled === "boolean"
          ? current.budgetAlertNextRunEnabled
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertNextRunEnabled,
    budgetAlertDominantCostEnabled:
      typeof body?.budgetAlertDominantCostEnabled === "boolean"
        ? body.budgetAlertDominantCostEnabled
        : typeof current.budgetAlertDominantCostEnabled === "boolean"
          ? current.budgetAlertDominantCostEnabled
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertDominantCostEnabled,
    budgetAlertDominantCostPercent: clampNumber(
      body?.budgetAlertDominantCostPercent,
      current.budgetAlertDominantCostPercent ??
        DEFAULT_AUTOMATION_SETTINGS.budgetAlertDominantCostPercent,
      1,
      100,
    ),
    budgetAlertFailedCallsEnabled:
      typeof body?.budgetAlertFailedCallsEnabled === "boolean"
        ? body.budgetAlertFailedCallsEnabled
        : typeof current.budgetAlertFailedCallsEnabled === "boolean"
          ? current.budgetAlertFailedCallsEnabled
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertFailedCallsEnabled,
    budgetAlertFailedCallsThreshold: clampNumber(
      body?.budgetAlertFailedCallsThreshold,
      current.budgetAlertFailedCallsThreshold ??
        DEFAULT_AUTOMATION_SETTINGS.budgetAlertFailedCallsThreshold,
      1,
      1000,
    ),
    budgetAlertAutoResolve:
      typeof body?.budgetAlertAutoResolve === "boolean"
        ? body.budgetAlertAutoResolve
        : typeof current.budgetAlertAutoResolve === "boolean"
          ? current.budgetAlertAutoResolve
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertAutoResolve,
    budgetAlertWebhookEnabled:
      typeof body?.budgetAlertWebhookEnabled === "boolean"
        ? body.budgetAlertWebhookEnabled
        : typeof current.budgetAlertWebhookEnabled === "boolean"
          ? current.budgetAlertWebhookEnabled
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookEnabled,
    budgetAlertWebhookUrl: normalizeWebhookUrl(
      body?.budgetAlertWebhookUrl ?? current.budgetAlertWebhookUrl,
    ),
    budgetAlertWebhookSecret: cleanString(
      body?.budgetAlertWebhookSecret ?? current.budgetAlertWebhookSecret,
      500,
    ),
    budgetAlertWebhookMinSeverity: normalizeBudgetAlertSeverity(
      body?.budgetAlertWebhookMinSeverity ?? current.budgetAlertWebhookMinSeverity,
      DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookMinSeverity,
    ),
    budgetAlertWebhookOnResolved:
      typeof body?.budgetAlertWebhookOnResolved === "boolean"
        ? body.budgetAlertWebhookOnResolved
        : typeof current.budgetAlertWebhookOnResolved === "boolean"
          ? current.budgetAlertWebhookOnResolved
          : DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookOnResolved,
    budgetAlertWebhookPayloadTemplate: normalizeBudgetWebhookPayloadTemplate(
      body?.budgetAlertWebhookPayloadTemplate ??
        current.budgetAlertWebhookPayloadTemplate,
      DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookPayloadTemplate,
    ),
    budgetAlertWebhookFieldEvent: normalizeWebhookFieldPath(
      body?.budgetAlertWebhookFieldEvent ?? current.budgetAlertWebhookFieldEvent,
      DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.event,
    ),
    budgetAlertWebhookFieldTitle: normalizeWebhookFieldPath(
      body?.budgetAlertWebhookFieldTitle ?? current.budgetAlertWebhookFieldTitle,
      DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.title,
    ),
    budgetAlertWebhookFieldMessage: normalizeWebhookFieldPath(
      body?.budgetAlertWebhookFieldMessage ?? current.budgetAlertWebhookFieldMessage,
      DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.message,
    ),
    budgetAlertWebhookFieldSeverity: normalizeWebhookFieldPath(
      body?.budgetAlertWebhookFieldSeverity ??
        current.budgetAlertWebhookFieldSeverity,
      DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.severity,
    ),
    budgetAlertWebhookFieldTime: normalizeWebhookFieldPath(
      body?.budgetAlertWebhookFieldTime ?? current.budgetAlertWebhookFieldTime,
      DEFAULT_BUDGET_WEBHOOK_FIELD_MAP.time,
    ),
    budgetDowngradeOrder: normalizeBudgetDowngradeOrder(
      body?.budgetDowngradeOrder ?? current.budgetDowngradeOrder,
    ),
    costCollectSourceUsd: Math.max(
      0,
      Number(body?.costCollectSourceUsd ?? current.costCollectSourceUsd ?? DEFAULT_AUTOMATION_SETTINGS.costCollectSourceUsd) || 0,
    ),
    costCreateArticleUsd: Math.max(
      0,
      Number(body?.costCreateArticleUsd ?? current.costCreateArticleUsd ?? DEFAULT_AUTOMATION_SETTINGS.costCreateArticleUsd) || 0,
    ),
    costImagePromptUsd: Math.max(
      0,
      Number(body?.costImagePromptUsd ?? current.costImagePromptUsd ?? DEFAULT_AUTOMATION_SETTINGS.costImagePromptUsd) || 0,
    ),
    costCoverImageUsd: Math.max(
      0,
      Number(body?.costCoverImageUsd ?? current.costCoverImageUsd ?? DEFAULT_AUTOMATION_SETTINGS.costCoverImageUsd) || 0,
    ),
    costPublishCallUsd: Math.max(
      0,
      Number(body?.costPublishCallUsd ?? current.costPublishCallUsd ?? DEFAULT_AUTOMATION_SETTINGS.costPublishCallUsd) || 0,
    ),
    maxAttempts: clampNumber(
      body?.maxAttempts,
      current.maxAttempts ?? DEFAULT_AUTOMATION_SETTINGS.maxAttempts,
      1,
      10,
    ),
    updatedAt: new Date().toISOString(),
  };
}

function normalizeTaskModelSlots(value) {
  const slots = Array.isArray(value) ? value : [];
  const normalized = [];
  for (const slot of slots) {
    const id = cleanString(slot, 40);
    if (VALID_AI_SLOTS.has(id) && !normalized.includes(id)) {
      normalized.push(id);
    }
  }
  return normalized.length > 0
    ? normalized
    : ["collector", "creator", "publisher"];
}

function defaultChannelEndpoint(type) {
  if (type === "gainbrief") return "https://gainbrief.com/api/v1";
  if (type === "wordpress_rest") return "https://example.com/wp-json";
  if (type === "webhook") return "https://example.com/webhook";
  return "";
}

function isSocialDistributionChannel(type) {
  return SOCIAL_DISTRIBUTION_CHANNEL_TYPES.has(type);
}

function socialDistributionChannelMeta(type) {
  return SOCIAL_DISTRIBUTION_CHANNEL_META[type] ?? null;
}

function defaultChannelName(type) {
  if (type === "gainbrief") return "Gainbrief 主站";
  if (type === "wordpress_rest") return "WordPress 站点";
  if (type === "webhook") return "Webhook 渠道";
  if (type === "static_site") return "静态站导出";
  return socialDistributionChannelMeta(type)?.bridgeLabel ?? "分发渠道";
}

function socialDeliveryLabel(channel) {
  return socialDistributionChannelMeta(channel?.type)?.label ?? channel?.name ?? "平台";
}

function distributionWebhookActionLabel(channel) {
  return isSocialDistributionChannel(channel?.type)
    ? `队列投递到${socialDeliveryLabel(channel)}桥接`
    : "队列投递到 Webhook";
}

function distributionWebhookDeliveredMessage(channel) {
  return isSocialDistributionChannel(channel?.type)
    ? `${socialDeliveryLabel(channel)}桥接已投递`
    : "Webhook 已投递";
}

function normalizeDistributionChannelFromBody(body, current = {}, touch = true) {
  const id = cleanString(current.id || body?.id, 120) || crypto.randomUUID();
  const now = new Date().toISOString();
  const typeInput = cleanString(body?.type ?? current.type, 40);
  const type = VALID_DISTRIBUTION_CHANNEL_TYPES.has(typeInput)
    ? typeInput
    : "gainbrief";
  const statusInput = cleanString(body?.status ?? current.status, 40);
  const endpointInput =
    body?.endpointUrl !== undefined ? body.endpointUrl : current.endpointUrl;
  let endpointUrl = "";
  if (type !== "static_site") {
    endpointUrl = normalizeOptionalHttpUrl(endpointInput || defaultChannelEndpoint(type));
  }
  const healthInput = cleanString(current.lastTestStatus, 40);

  return {
    id,
    type,
    status: VALID_DISTRIBUTION_CHANNEL_STATUSES.has(statusInput)
      ? statusInput
      : "draft",
    name:
      cleanString(body?.name ?? current.name, 120) ||
      defaultChannelName(type),
    description: cleanString(body?.description ?? current.description, 800),
    endpointUrl,
    authMode: cleanString(body?.authMode ?? current.authMode, 80) || "bearer",
    secretHint: cleanString(body?.secretHint ?? current.secretHint, 120),
    wordpressUsername: cleanString(
      body?.wordpressUsername ?? current.wordpressUsername,
      160,
    ),
    wordpressPasswordBox: current.wordpressPasswordBox,
    defaultSpaceSlug:
      cleanString(body?.defaultSpaceSlug ?? current.defaultSpaceSlug, 80) || "general",
    defaultPostStatus: VALID_POST_STATUSES.has(body?.defaultPostStatus)
      ? body.defaultPostStatus
      : VALID_POST_STATUSES.has(current.defaultPostStatus)
        ? current.defaultPostStatus
        : "draft",
    staticOutputPath:
      cleanString(body?.staticOutputPath ?? current.staticOutputPath, 500) ||
      "data/static-sites/main",
    routeMode: cleanString(body?.routeMode ?? current.routeMode, 80) || "article",
    maxAttempts: clampNumber(body?.maxAttempts ?? current.maxAttempts, 3, 1, 10),
    rateLimitPerHour: clampNumber(
      body?.rateLimitPerHour ?? current.rateLimitPerHour,
      60,
      1,
      10000,
    ),
    lastTestStatus: VALID_DISTRIBUTION_HEALTH_STATUSES.has(healthInput)
      ? healthInput
      : "untested",
    lastTestMessage: cleanString(current.lastTestMessage, 300),
    lastTestAt: cleanString(current.lastTestAt, 40),
    lastDeliveredAt: cleanString(current.lastDeliveredAt, 40),
    createdAt: cleanString(current.createdAt, 40) || now,
    updatedAt: touch ? now : cleanString(current.updatedAt, 40) || now,
  };
}

function distributionChannelSummary(channels) {
  return {
    total: channels.length,
    active: channels.filter((channel) => channel.status === "active").length,
    gainbrief: channels.filter((channel) => channel.type === "gainbrief").length,
    wordpress: channels.filter((channel) => channel.type === "wordpress_rest").length,
    webhook: channels.filter((channel) => channel.type === "webhook").length,
    staticSite: channels.filter((channel) => channel.type === "static_site").length,
    social: channels.filter((channel) => isSocialDistributionChannel(channel.type)).length,
    x: channels.filter((channel) => channel.type === "x").length,
    wechatOfficial: channels.filter((channel) => channel.type === "wechat_official").length,
    toutiao: channels.filter((channel) => channel.type === "toutiao").length,
    weibo: channels.filter((channel) => channel.type === "weibo").length,
    xiaohongshu: channels.filter((channel) => channel.type === "xiaohongshu").length,
    substack: channels.filter((channel) => channel.type === "substack").length,
    reddit: channels.filter((channel) => channel.type === "reddit").length,
    healthy: channels.filter((channel) => channel.lastTestStatus === "success").length,
    warnings: channels.filter((channel) =>
      ["warning", "failed", "untested"].includes(channel.lastTestStatus),
    ).length,
  };
}

async function distributionChannelFromRequest(body, current = {}, touch = true) {
  const channel = normalizeDistributionChannelFromBody(body, current, touch);
  if (channel.type !== "wordpress_rest") {
    delete channel.wordpressPasswordBox;
    if (channel.type !== "wordpress_rest") {
      channel.wordpressUsername = "";
    }
    return channel;
  }
  const applicationPassword = cleanString(body?.wordpressApplicationPassword, 4000);
  channel.authMode = "application_password";
  if (applicationPassword) {
    channel.wordpressPasswordBox = await encryptToken(applicationPassword);
    channel.secretHint = secretPrefix(applicationPassword);
  } else if (current.wordpressPasswordBox) {
    channel.wordpressPasswordBox = current.wordpressPasswordBox;
  }
  if (body?.clearWordpressSecret === true) {
    delete channel.wordpressPasswordBox;
    channel.secretHint = "";
  }
  return channel;
}

function publicDistributionChannel(channel) {
  const { wordpressPasswordBox: _passwordBox, ...safeChannel } = channel;
  return {
    ...safeChannel,
    hasSecret: Boolean(channel.wordpressPasswordBox),
    wordpressUsername: cleanString(channel.wordpressUsername, 160),
    secretHint: cleanString(channel.secretHint, 120),
  };
}

async function readDistributionChannelsRaw() {
  const saved = await readJsonFile(distributionChannelsPath, []);
  return (Array.isArray(saved) ? saved : [])
    .map((channel) => normalizeDistributionChannelFromBody({}, channel, false))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function writeDistributionChannelsRaw(channels) {
  await writeJsonFile(distributionChannelsPath, channels);
}

function distributionChannelsBody(channels) {
  return {
    channels: channels.map(publicDistributionChannel),
    summary: distributionChannelSummary(channels),
  };
}

function normalizeStrategyChannelIds(value) {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
  const ids = raw.map((item) => cleanString(item, 120));
  return Array.from(new Set(ids)).slice(0, 12);
}

function normalizeDistributionStrategyFromBody(body = {}, current = {}, touch = true) {
  const id = cleanString(current.id || body?.id, 120) || crypto.randomUUID();
  const now = new Date().toISOString();
  const statusInput = cleanString(body?.status ?? current.status, 40);
  const channelIds = normalizeStrategyChannelIds(
    body?.channelIds ?? current.channelIds ?? [""],
  );
  return {
    id,
    status: VALID_DISTRIBUTION_STRATEGY_STATUSES.has(statusInput)
      ? statusInput
      : "draft",
    name:
      cleanString(body?.name ?? current.name, 120) ||
      "多渠道分发策略",
    description: cleanString(body?.description ?? current.description, 800),
    channelIds: channelIds.length > 0 ? channelIds : [""],
    defaultSpaceSlug:
      cleanString(body?.defaultSpaceSlug ?? current.defaultSpaceSlug, 80) ||
      DEFAULT_AUTOMATION_SETTINGS.defaultSpaceSlug,
    defaultPostStatus: VALID_POST_STATUSES.has(body?.defaultPostStatus)
      ? body.defaultPostStatus
      : VALID_POST_STATUSES.has(current.defaultPostStatus)
        ? current.defaultPostStatus
        : "draft",
    accountGroup: cleanString(body?.accountGroup ?? current.accountGroup, 80),
    startDelayMinutes: clampNumber(
      body?.startDelayMinutes ?? current.startDelayMinutes,
      0,
      0,
      10080,
    ),
    perChannelSpacingMinutes: clampNumber(
      body?.perChannelSpacingMinutes ?? current.perChannelSpacingMinutes,
      10,
      0,
      1440,
    ),
    createdAt: cleanString(current.createdAt, 40) || now,
    updatedAt: touch ? now : cleanString(current.updatedAt, 40) || now,
  };
}

function distributionStrategySummary(strategies) {
  const uniqueChannels = new Set();
  strategies.forEach((strategy) => {
    strategy.channelIds.forEach((id) => uniqueChannels.add(id || "gainbrief"));
  });
  return {
    total: strategies.length,
    active: strategies.filter((strategy) => strategy.status === "active").length,
    paused: strategies.filter((strategy) => strategy.status === "paused").length,
    draft: strategies.filter((strategy) => strategy.status === "draft").length,
    uniqueChannels: uniqueChannels.size,
  };
}

async function readDistributionStrategiesRaw() {
  const saved = await readJsonFile(distributionStrategiesPath, []);
  return (Array.isArray(saved) ? saved : [])
    .map((strategy) => normalizeDistributionStrategyFromBody({}, strategy, false))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function writeDistributionStrategiesRaw(strategies) {
  await writeJsonFile(distributionStrategiesPath, strategies);
}

function distributionStrategyTargets(strategy, channels = [], accounts = []) {
  return strategy.channelIds.map((channelId) => {
    const { channel, issue } = resolveQueueChannel({ channelId }, channels);
    const safeChannel = channel ? publicDistributionChannel(channel) : null;
    return {
      channelId,
      channel: safeChannel,
      capability: distributionChannelCapabilities(channel?.type ?? "gainbrief"),
      readiness: channel
        ? channelReadiness(channel, accounts)
        : {
            ready: false,
            blockers: [issue?.message ?? "渠道不存在"],
            warnings: [],
          },
      issue,
    };
  });
}

function distributionStrategiesBody(strategies, channels = [], accounts = []) {
  return {
    strategies: strategies.map((strategy) => ({
      ...strategy,
      targets: distributionStrategyTargets(strategy, channels, accounts),
    })),
    summary: distributionStrategySummary(strategies),
  };
}

async function readDistributionDeliveriesRaw() {
  const entries = await readJsonFile(distributionDeliveriesPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeDistributionDeliveriesRaw(entries) {
  await writeJsonFile(
    distributionDeliveriesPath,
    entries.slice(0, DISTRIBUTION_DELIVERY_LIMIT),
  );
}

function implicitGainbriefChannel() {
  const now = new Date().toISOString();
  return {
    id: "",
    type: "gainbrief",
    status: "active",
    name: "Gainbrief API",
    description: "默认通过 Gainbrief Publish API 发布文章。",
    endpointUrl: GAINBRIEF_BASE,
    authMode: "bearer",
    secretHint: "",
    defaultSpaceSlug: DEFAULT_AUTOMATION_SETTINGS.defaultSpaceSlug,
    defaultPostStatus: DEFAULT_AUTOMATION_SETTINGS.defaultPostStatus,
    staticOutputPath: "",
    routeMode: "article",
    maxAttempts: DEFAULT_AUTOMATION_SETTINGS.maxAttempts,
    rateLimitPerHour: 60,
    lastTestStatus: "success",
    lastTestMessage: "内置 Gainbrief API 渠道。",
    lastTestAt: "",
    lastDeliveredAt: "",
    createdAt: now,
    updatedAt: now,
  };
}

function resolveQueueChannel(job, channels = []) {
  const channelId = cleanString(job?.channelId, 120);
  if (!channelId) {
    return { channel: implicitGainbriefChannel(), issue: null };
  }
  const channel = channels.find((item) => item.id === channelId);
  if (!channel) {
    return {
      channel: null,
      issue: {
        severity: "error",
        code: "channel_missing",
        label: "渠道不存在",
        message: `队列任务绑定的分发渠道不存在：${channelId}。`,
      },
    };
  }
  if (channel.status !== "active") {
    return {
      channel,
      issue: {
        severity: "error",
        code: "channel_inactive",
        label: "渠道未启用",
        message: `分发渠道「${channel.name}」当前是${distributionChannelStatusText(channel.status)}，不能自动发布。`,
      },
    };
  }
  if (channel.type === "webhook" && !channel.endpointUrl) {
    return {
      channel,
      issue: {
        severity: "error",
        code: "channel_endpoint_missing",
        label: "渠道缺少 Endpoint",
        message: `Webhook 渠道「${channel.name}」缺少 endpoint。`,
      },
    };
  }
  if (isSocialDistributionChannel(channel.type) && !channel.endpointUrl) {
    return {
      channel,
      issue: {
        severity: "error",
        code: "channel_endpoint_missing",
        label: "渠道缺少桥接 Endpoint",
        message: `${distributionChannelTypeText(channel.type)}渠道「${channel.name}」缺少桥接 endpoint。`,
      },
    };
  }
  if (channel.type === "static_site" && !channel.staticOutputPath) {
    return {
      channel,
      issue: {
        severity: "error",
        code: "channel_static_path_missing",
        label: "静态目录缺失",
        message: `静态站渠道「${channel.name}」缺少输出目录。`,
      },
    };
  }
  if (channel.type === "wordpress_rest") {
    if (!channel.endpointUrl) {
      return {
        channel,
        issue: {
          severity: "error",
          code: "channel_endpoint_missing",
          label: "渠道缺少 Endpoint",
          message: `WordPress 渠道「${channel.name}」缺少 wp-json endpoint。`,
        },
      };
    }
    if (!channel.wordpressUsername || !channel.wordpressPasswordBox) {
      return {
        channel,
        issue: {
          severity: "error",
          code: "channel_wordpress_auth_missing",
          label: "WordPress 凭据缺失",
          message: `WordPress 渠道「${channel.name}」需要用户名和应用密码。`,
        },
      };
    }
  }
  if (
    !["gainbrief", "webhook", "static_site", "wordpress_rest"].includes(channel.type) &&
    !isSocialDistributionChannel(channel.type)
  ) {
    return {
      channel,
      issue: {
        severity: "error",
        code: "channel_delivery_unsupported",
        label: "渠道未接入投递",
        message: `渠道「${channel.name}」的 ${distributionChannelTypeText(channel.type)} 投递还未接入自动发布。`,
      },
    };
  }
  return { channel, issue: null };
}

function queueJobWithChannelSnapshot(job, channels = []) {
  const { channel } = resolveQueueChannel(job, channels);
  if (!channel) return job;
  return {
    ...job,
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.type,
  };
}

function distributionChannelTypeText(type) {
  if (type === "wordpress_rest") return "WordPress REST";
  if (type === "webhook") return "Webhook";
  if (type === "static_site") return "静态站";
  const socialMeta = socialDistributionChannelMeta(type);
  if (socialMeta) return socialMeta.label;
  return "Gainbrief";
}

function distributionChannelStatusText(status) {
  if (status === "active") return "启用";
  if (status === "paused") return "暂停";
  return "草稿";
}

function distributionChannelCapabilities(type) {
  const base = {
    type,
    create: true,
    update: false,
    delete: false,
    cover: true,
    tags: true,
    accountRotation: false,
    credentials: false,
    payloadOnly: false,
    localOutput: false,
    notes: "",
  };
  if (type === "gainbrief") {
    return {
      ...base,
      accountRotation: true,
      notes: "通过 Gainbrief Publish API 创建文章，账号池轮换负责限额和熔断。",
    };
  }
  if (type === "wordpress_rest") {
    return {
      ...base,
      update: true,
      delete: true,
      credentials: true,
      notes: "使用 WordPress Application Password，支持标签同步、封面上传和远端更新/删除。",
    };
  }
  if (type === "webhook") {
    return {
      ...base,
      payloadOnly: true,
      notes: "投递标准 post.publish payload，由接收端决定创建、更新、删除和媒体处理。",
    };
  }
  if (isSocialDistributionChannel(type)) {
    return {
      ...base,
      payloadOnly: true,
      credentials: true,
      notes:
        socialDistributionChannelMeta(type)?.notes ??
        "投递标准平台化 payload 到外部桥接服务，由桥接端处理平台凭据和发布限制。",
    };
  }
  if (type === "static_site") {
    return {
      ...base,
      update: true,
      localOutput: true,
      notes: "导出 HTML/Markdown/manifest 到本地目录，重复发布会覆盖同 slug 文件。",
    };
  }
  return base;
}

function channelReadiness(channel, accounts = []) {
  const blockers = [];
  const warnings = [];
  if (channel.status !== "active") {
    blockers.push(`渠道当前是${distributionChannelStatusText(channel.status)}`);
  }
  if (channel.type === "gainbrief") {
    if (accounts.length === 0) blockers.push("没有可用 Gainbrief 发布账号");
  } else if (channel.type === "wordpress_rest") {
    if (!channel.endpointUrl) blockers.push("缺少 WordPress wp-json endpoint");
    if (!channel.wordpressUsername) blockers.push("缺少 WordPress 用户名");
    if (!channel.wordpressPasswordBox) blockers.push("缺少 Application Password");
  } else if (channel.type === "webhook") {
    if (!channel.endpointUrl) blockers.push("缺少 Webhook endpoint");
  } else if (isSocialDistributionChannel(channel.type)) {
    if (!channel.endpointUrl) {
      blockers.push(`缺少${distributionChannelTypeText(channel.type)}桥接 endpoint`);
    }
    warnings.push("平台凭据和限流策略需要在桥接服务中配置");
  } else if (channel.type === "static_site") {
    if (!channel.staticOutputPath) blockers.push("缺少静态输出目录");
  }
  if (channel.lastTestStatus === "failed") warnings.push("最近检测失败");
  if (channel.lastTestStatus === "untested") warnings.push("尚未检测");
  return {
    ready: blockers.length === 0,
    blockers,
    warnings,
  };
}

function channelCapabilityRows(channels, accounts = []) {
  const rows = [
    {
      channel: publicDistributionChannel(implicitGainbriefChannel()),
      capability: distributionChannelCapabilities("gainbrief"),
      readiness: channelReadiness(implicitGainbriefChannel(), accounts),
      implicit: true,
    },
    ...channels.map((channel) => ({
      channel: publicDistributionChannel(channel),
      capability: distributionChannelCapabilities(channel.type),
      readiness: channelReadiness(channel, accounts),
      implicit: false,
    })),
  ];
  return rows;
}

function channelKey(channel) {
  return channel?.id || `implicit:${channel?.type ?? "gainbrief"}`;
}

function queueDistributionMatrixBody(
  jobs,
  accounts,
  logs,
  settings,
  knowledgeBases = [],
  channels = [],
  now = Date.now(),
) {
  const validation = validateQueueJobs(
    jobs,
    accounts,
    logs,
    settings,
    now,
    knowledgeBases,
    channels,
  );
  const issueByJob = new Map();
  for (const issue of validation.issues) {
    const id = issue.job?.id;
    if (!id) continue;
    const list = issueByJob.get(id) ?? [];
    list.push(issue);
    issueByJob.set(id, list);
  }
  const rows = new Map();
  const ensureRow = (channel, implicit = false) => {
    const key = channelKey(channel);
    if (!rows.has(key)) {
      rows.set(key, {
        key,
        channel: publicDistributionChannel(channel),
        capability: distributionChannelCapabilities(channel.type),
        readiness: channelReadiness(channel, accounts),
        implicit,
        counts: {
          total: 0,
          ready: 0,
          due: 0,
          scheduled: 0,
          failed: 0,
          publishing: 0,
          published: 0,
          blocked: 0,
        },
        blockers: [],
        jobs: [],
      });
    }
    return rows.get(key);
  };
  ensureRow(implicitGainbriefChannel(), true);
  channels.forEach((channel) => ensureRow(channel, false));

  for (const job of jobs) {
    const resolved = resolveQueueChannel(job, channels);
    const channel = resolved.channel ?? {
      ...implicitGainbriefChannel(),
      id: cleanString(job.channelId, 120),
      name: job.channelName || "缺失渠道",
      type: job.channelType || "gainbrief",
      status: "draft",
      lastTestStatus: "failed",
    };
    const row = ensureRow(channel, !job.channelId);
    const issues = issueByJob.get(job.id) ?? [];
    const hasError = issues.some((issue) => issue.severity === "error");
    const due = isQueueJobDue(job, now);
    row.counts.total += 1;
    if (job.queueStatus === "ready") row.counts.ready += 1;
    if (job.queueStatus === "failed") row.counts.failed += 1;
    if (job.queueStatus === "publishing") row.counts.publishing += 1;
    if (job.queueStatus === "published") row.counts.published += 1;
    if (["ready", "failed"].includes(job.queueStatus) && due) row.counts.due += 1;
    if (["ready", "failed"].includes(job.queueStatus) && !due) {
      row.counts.scheduled += 1;
    }
    if (hasError || resolved.issue) {
      row.counts.blocked += 1;
      if (resolved.issue) row.blockers.push(resolved.issue.message);
      issues
        .filter((issue) => issue.severity === "error")
        .forEach((issue) => row.blockers.push(issue.message));
    }
    row.jobs.push({
      ...publicQueueJob(job),
      due,
      issueCount: issues.length + (resolved.issue ? 1 : 0),
      errorCount:
        issues.filter((issue) => issue.severity === "error").length +
        (resolved.issue ? 1 : 0),
    });
  }

  const matrixRows = [...rows.values()].map((row) => ({
    ...row,
    blockers: Array.from(new Set(row.blockers)).slice(0, 4),
    jobs: row.jobs.slice(0, 6),
  }));
  return {
    generatedAt: new Date(now).toISOString(),
    rows: matrixRows,
    summary: {
      channels: matrixRows.length,
      activeChannels: matrixRows.filter((row) => row.channel.status === "active").length,
      totalJobs: jobs.length,
      dueJobs: matrixRows.reduce((sum, row) => sum + row.counts.due, 0),
      blockedJobs: matrixRows.reduce((sum, row) => sum + row.counts.blocked, 0),
      publishedJobs: matrixRows.reduce((sum, row) => sum + row.counts.published, 0),
    },
    validation,
  };
}

function estimatedTokenCount(text) {
  const normalized = normalizeWhitespace(text);
  if (!normalized) return 0;
  const cjkCount = (normalized.match(/[\p{Script=Han}]/gu) ?? []).length;
  const latinWords = (normalized.match(/[A-Za-z0-9_]+/g) ?? []).length;
  const otherChars = Math.max(0, normalized.length - cjkCount);
  return Math.max(1, Math.ceil(cjkCount * 0.72 + latinWords + otherChars / 6));
}

function firstHeading(text) {
  const heading = (text.match(/^\s{0,3}#{1,6}\s+(.+)$/m) ?? [])[1];
  return cleanString(heading, 120);
}

function knowledgeContentFromContentItem(item) {
  return normalizeWhitespace(item?.draftBody || item?.sourceText || "");
}

function knowledgeTitleFromContentItem(item) {
  return cleanString(item?.draftTitle || item?.sourceTitle || "未命名素材", 160);
}

function buildKnowledgeChunks(content) {
  const normalized = normalizeWhitespace(content);
  if (!normalized) return [];
  const maxChars = 1400;
  const rawBlocks = normalized
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter(Boolean);
  const blocks = rawBlocks.length > 0 ? rawBlocks : [normalized];
  const chunks = [];
  let buffer = [];

  const flush = () => {
    const chunkText = buffer.join("\n\n").trim();
    if (!chunkText) return;
    const index = chunks.length;
    chunks.push({
      id: crypto.randomUUID(),
      index,
      title: firstHeading(chunkText) || `片段 ${index + 1}`,
      content: chunkText,
      contentHash: hashText(chunkText),
      tokenCount: estimatedTokenCount(chunkText),
      charCount: chunkText.length,
    });
    buffer = [];
  };

  for (const block of blocks) {
    const candidate = buffer.length === 0 ? block : `${buffer.join("\n\n")}\n\n${block}`;
    if (buffer.length > 0 && candidate.length > maxChars) {
      flush();
    }
    if (block.length > maxChars) {
      for (let index = 0; index < block.length; index += maxChars) {
        buffer.push(block.slice(index, index + maxChars));
        flush();
      }
      continue;
    }
    buffer.push(block);
  }
  flush();
  return chunks;
}

function normalizeKnowledgeBaseFromBody(body, current = {}, contentItem = null, touch = true) {
  const id = cleanString(current.id || body?.id, 120) || crypto.randomUUID();
  const now = new Date().toISOString();
  const sourceTypeInput = cleanString(body?.sourceType ?? current.sourceType, 40);
  const sourceType = VALID_KNOWLEDGE_SOURCE_TYPES.has(sourceTypeInput)
    ? sourceTypeInput
    : contentItem
      ? "content"
      : "manual";
  const statusInput = cleanString(body?.status ?? current.status, 40);
  const content =
    body?.content !== undefined
      ? normalizeWhitespace(body.content)
      : contentItem
        ? knowledgeContentFromContentItem(contentItem)
        : normalizeWhitespace(current.content ?? "");
  const chunks = stableKnowledgeChunks(buildKnowledgeChunks(content), current.chunks);
  const tags = cleanTags(body?.tags ?? current.tags ?? contentItem?.tags ?? []);
  const title =
    cleanString(body?.title ?? current.title, 160) ||
    (contentItem ? knowledgeTitleFromContentItem(contentItem) : firstHeading(content)) ||
    "未命名知识";

  return {
    id,
    title,
    description: cleanString(body?.description ?? current.description, 800),
    sourceType,
    sourceContentId:
      cleanString(body?.sourceContentId ?? current.sourceContentId ?? contentItem?.id, 120) ||
      "",
    sourceUrl:
      cleanString(body?.sourceUrl ?? current.sourceUrl ?? contentItem?.sourceUrl, 1000) ||
      "",
    category:
      cleanString(body?.category ?? current.category ?? contentItem?.sourceType, 80) ||
      "素材库",
    tags,
    status: VALID_KNOWLEDGE_STATUSES.has(statusInput) ? statusInput : "active",
    content,
    contentHash: hashText(content),
    chunkStrategy: "structured_rule",
    chunks,
    chunkCount: chunks.length,
    tokenCount: chunks.reduce((total, chunk) => total + chunk.tokenCount, 0),
    charCount: content.length,
    createdAt: cleanString(current.createdAt, 40) || now,
    updatedAt: touch ? now : cleanString(current.updatedAt, 40) || now,
  };
}

function knowledgeSummary(bases) {
  return {
    total: bases.length,
    active: bases.filter((base) => base.status === "active").length,
    archived: bases.filter((base) => base.status === "archived").length,
    chunks: bases.reduce((total, base) => total + (base.chunkCount ?? 0), 0),
    tokens: bases.reduce((total, base) => total + (base.tokenCount ?? 0), 0),
    linkedContent: bases.filter((base) => base.sourceType === "content").length,
  };
}

async function readKnowledgeRaw() {
  const saved = await readJsonFile(knowledgePath, []);
  return (Array.isArray(saved) ? saved : [])
    .map((base) => normalizeKnowledgeBaseFromBody({}, base, null, false))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function writeKnowledgeRaw(bases) {
  await writeJsonFile(knowledgePath, bases);
}

function knowledgeBody(bases) {
  return {
    bases,
    summary: knowledgeSummary(bases),
  };
}

function knowledgeDuplicateForBase(bases, base) {
  const duplicate = bases.find((current) => {
    if (base.sourceContentId && current.sourceContentId === base.sourceContentId) return true;
    if (base.contentHash && current.contentHash === base.contentHash) return true;
    if (base.sourceUrl && current.sourceUrl && current.sourceUrl === base.sourceUrl) return true;
    return false;
  });
  if (!duplicate) return null;
  let reason = "正文 hash 已存在";
  if (base.sourceContentId && duplicate.sourceContentId === base.sourceContentId) {
    reason = "这条素材已经沉淀过知识库";
  } else if (base.sourceUrl && duplicate.sourceUrl === base.sourceUrl) {
    reason = "来源链接已经沉淀过知识库";
  }
  return {
    id: duplicate.id,
    title: duplicate.title,
    reason,
    sourceContentId: duplicate.sourceContentId,
    contentHash: duplicate.contentHash,
  };
}

const RECALL_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "into",
  "一个",
  "这个",
  "那个",
  "以及",
  "可以",
  "需要",
  "进行",
  "通过",
  "后续",
]);

function recallTokens(text) {
  const normalized = normalizeWhitespace(text).toLowerCase();
  const tokens = new Set();
  for (const match of normalized.matchAll(/[\p{Script=Han}]{2,}|[a-z0-9][a-z0-9_-]{1,}/gu)) {
    const value = match[0];
    if (RECALL_STOP_WORDS.has(value)) continue;
    if (/^[\p{Script=Han}]+$/u.test(value)) {
      if (value.length <= 12) tokens.add(value);
      for (let index = 0; index < value.length - 1; index += 1) {
        tokens.add(value.slice(index, index + 2));
      }
      for (let index = 0; index < value.length - 2; index += 1) {
        tokens.add(value.slice(index, index + 3));
      }
    } else if (!RECALL_STOP_WORDS.has(value)) {
      tokens.add(value);
    }
  }
  return Array.from(tokens).filter((token) => token.length >= 2).slice(0, 80);
}

function recallHaystack(base, chunk) {
  return {
    title: `${base.title} ${chunk.title}`.toLowerCase(),
    meta: `${base.category} ${base.tags.join(" ")} ${base.description}`.toLowerCase(),
    content: chunk.content.toLowerCase(),
  };
}

function scoreKnowledgeChunk({ base, chunk, query, queryTokens }) {
  const haystack = recallHaystack(base, chunk);
  const normalizedQuery = normalizeWhitespace(query).toLowerCase();
  let score = 0;
  const titleHits = [];
  const metaHits = [];
  const contentHits = [];

  if (normalizedQuery && haystack.content.includes(normalizedQuery)) {
    score += 34;
    contentHits.push("完整查询");
  }

  for (const token of queryTokens) {
    if (haystack.title.includes(token)) {
      score += 14;
      titleHits.push(token);
    }
    if (haystack.meta.includes(token)) {
      score += 10;
      metaHits.push(token);
    }
    if (haystack.content.includes(token)) {
      score += 6;
      contentHits.push(token);
    }
  }

  const uniqueHits = new Set([...titleHits, ...metaHits, ...contentHits]);
  const coverage = queryTokens.length > 0 ? uniqueHits.size / queryTokens.length : 0;
  score += Math.round(coverage * 32);
  if (base.sourceType === "content") score += 3;
  if (base.updatedAt && Date.now() - Date.parse(base.updatedAt) < 14 * 24 * 60 * 60 * 1000) {
    score += 4;
  }

  if (!normalizedQuery && base.status === "active") {
    score = 20;
  }

  const reasons = [];
  if (titleHits.length > 0) reasons.push(`标题命中：${Array.from(new Set(titleHits)).slice(0, 4).join("、")}`);
  if (metaHits.length > 0) reasons.push(`标签/分类命中：${Array.from(new Set(metaHits)).slice(0, 4).join("、")}`);
  if (contentHits.length > 0) reasons.push(`正文命中：${Array.from(new Set(contentHits)).slice(0, 6).join("、")}`);
  if (coverage > 0) reasons.push(`查询覆盖 ${Math.round(coverage * 100)}%`);

  return {
    score: Math.min(100, Math.max(0, score)),
    reasons,
    matchedTerms: Array.from(uniqueHits).slice(0, 12),
  };
}

function scoreLabel(score) {
  if (score >= 72) return "强相关";
  if (score >= 45) return "可参考";
  if (score > 0) return "弱相关";
  return "未命中";
}

function knowledgeRecallContext(matches) {
  if (matches.length === 0) return "";
  return [
    "## 知识库召回上下文",
    ...matches.map((match, index) =>
      [
        `### ${index + 1}. ${match.baseTitle} / ${match.chunkTitle}`,
        `- 分类：${match.category || "未分类"}`,
        `- 标签：${match.tags.length > 0 ? match.tags.join(", ") : "无"}`,
        `- 相关度：${match.score} / 100（${match.scoreLabel}）`,
        `- 命中：${match.matchedTerms.length > 0 ? match.matchedTerms.join(", ") : "按最近资料兜底"}`,
        "",
        match.content.slice(0, 1200),
      ].join("\n"),
    ),
  ].join("\n\n");
}

function recallKnowledgeFromBases(bases, body = {}) {
  const query = cleanString(body?.query, 1000);
  const limit = clampNumber(body?.limit, 5, 1, 12);
  const perBaseLimit = clampNumber(body?.perBaseLimit, 1, 1, limit);
  const minScore = clampNumber(body?.minScore, 1, 0, 100);
  const includeArchived = Boolean(body?.includeArchived);
  const baseIds = Array.isArray(body?.baseIds)
    ? new Set(body.baseIds.map((id) => cleanString(id, 120)).filter(Boolean))
    : null;
  const queryTokens = recallTokens(query);
  const scopedBases = bases.filter((base) => {
    if (!includeArchived && base.status !== "active") return false;
    if (baseIds && !baseIds.has(base.id)) return false;
    return base.chunks.length > 0;
  });
  const scoredMatches = scopedBases
    .flatMap((base) =>
      base.chunks.map((chunk) => {
        const scored = scoreKnowledgeChunk({ base, chunk, query, queryTokens });
        return {
          id: `${base.id}:${chunk.id}`,
          baseId: base.id,
          chunkId: chunk.id,
          baseTitle: base.title,
          chunkTitle: chunk.title,
          sourceType: base.sourceType,
          sourceUrl: base.sourceUrl,
          category: base.category,
          tags: base.tags,
          status: base.status,
          score: scored.score,
          scoreLabel: scoreLabel(scored.score),
          reasons: scored.reasons,
          matchedTerms: scored.matchedTerms,
          tokenCount: chunk.tokenCount,
          charCount: chunk.charCount,
          content: chunk.content,
          updatedAt: base.updatedAt,
        };
      }),
    )
    .filter((match) => match.score >= minScore)
    .sort(
      (a, b) =>
        b.score - a.score ||
        String(b.updatedAt).localeCompare(String(a.updatedAt)) ||
        a.baseTitle.localeCompare(b.baseTitle),
    );
  const baseCounts = new Map();
  const matches = [];
  for (const match of scoredMatches) {
    const count = baseCounts.get(match.baseId) ?? 0;
    if (count >= perBaseLimit) continue;
    matches.push(match);
    baseCounts.set(match.baseId, count + 1);
    if (matches.length >= limit) break;
  }

  return {
    query,
    generatedAt: new Date().toISOString(),
    mode: "keyword_rule",
    matches,
    contextBlock: knowledgeRecallContext(matches),
    summary: {
      activeBases: scopedBases.filter((base) => base.status === "active").length,
      searchedChunks: scopedBases.reduce((total, base) => total + base.chunks.length, 0),
      returned: matches.length,
      uniqueBases: new Set(matches.map((match) => match.baseId)).size,
      perBaseLimit,
      topScore: matches[0]?.score ?? 0,
      tokenCount: matches.reduce((total, match) => total + match.tokenCount, 0),
      queryTokens,
    },
  };
}

async function testDistributionChannel(channel) {
  if (channel.type === "static_site") {
    if (!channel.staticOutputPath) {
      return {
        status: "failed",
        message: "静态站需要填写输出目录。",
      };
    }
    const outputRoot = staticOutputRoot(channel);
    const markerPath = path.join(outputRoot, ".gainbrief-write-test");
    try {
      await fs.mkdir(outputRoot, { recursive: true });
      await fs.writeFile(markerPath, "ok", "utf8");
      await fs.unlink(markerPath);
    } catch (error) {
      return {
        status: "failed",
        message: `静态输出目录不可写：${error instanceof Error ? error.message : String(error)}`,
      };
    }
    return {
      status: "success",
      message: `静态输出目录可写：${outputRoot}`,
    };
  }

  if (!channel.endpointUrl) {
    return {
      status: "failed",
      message: "渠道 endpoint 未配置。",
    };
  }

  if (channel.type === "gainbrief") {
    const accounts = await readAccountsRaw();
    if (accounts.length === 0) {
      return {
        status: "warning",
        message: "Gainbrief endpoint 有效，但还没有可用发布 token。",
      };
    }
    return {
      status: "success",
      message: `Gainbrief endpoint 有效，已配置 ${accounts.length} 个发布账号。`,
    };
  }

  if (channel.type === "wordpress_rest") {
    const looksLikeRest = channel.endpointUrl.includes("/wp-json");
    if (!channel.wordpressUsername || !channel.wordpressPasswordBox) {
      return {
        status: "warning",
        message: looksLikeRest
          ? "WordPress REST 入口格式正常；请补用户名和应用密码后再真实发布。"
          : "建议填写形如 https://site.com/wp-json 的 WordPress REST 入口，并补用户名和应用密码。",
      };
    }
    try {
      const { upstream, payload } = await wordpressRequest(
        channel,
        "/wp/v2/users/me?context=edit",
      );
      if (upstream.ok) {
        const name = cleanString(payload?.name ?? payload?.slug ?? channel.wordpressUsername, 120);
        return {
          status: "success",
          message: `WordPress 鉴权成功：${name}`,
        };
      }
      return {
        status: "failed",
        message: `WordPress 鉴权失败：${wordpressErrorMessage(payload, `${upstream.status} ${upstream.statusText}`)}`,
      };
    } catch (error) {
      return {
        status: "failed",
        message: `WordPress 检测失败：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  if (channel.type === "webhook") {
    return {
      status: "success",
      message: "Webhook URL 格式正常；队列任务可直接投递到这个 endpoint。",
    };
  }

  if (isSocialDistributionChannel(channel.type)) {
    return {
      status: "warning",
      message: `${distributionChannelTypeText(channel.type)}桥接 URL 格式正常；真实发布前请确认桥接服务里的平台凭据、限流和人工复核策略。`,
    };
  }

  return {
    status: "failed",
    message: "未知渠道类型。",
  };
}

function normalizeTaskFromBody(
  body,
  current = {},
  fallbackSettings = DEFAULT_AUTOMATION_SETTINGS,
  touch = true,
) {
  const id = cleanString(current.id || body?.id, 120) || crypto.randomUUID();
  const now = new Date().toISOString();
  const baseSettings = current.settings ?? fallbackSettings;
  const settings = automationSettingsFromBody(body?.settings ?? baseSettings, baseSettings);
  const modelSlots = normalizeTaskModelSlots(body?.modelSlots ?? current.modelSlots);
  const status = cleanString(body?.status ?? current.status, 40);
  const kind = cleanString(body?.kind ?? current.kind, 40);
  const publishScope = cleanString(body?.publishScope ?? current.publishScope, 40);
  const name =
    cleanString(body?.name ?? current.name, 120) ||
    (kind === "template" ? "未命名任务模板" : "未命名任务");

  return {
    id,
    kind: VALID_TASK_KINDS.has(kind) ? kind : "task",
    status: VALID_TASK_STATUSES.has(status) ? status : "draft",
    name,
    description: cleanString(body?.description ?? current.description, 800),
    publishScope: VALID_TASK_PUBLISH_SCOPES.has(publishScope)
      ? publishScope
      : "gainbrief",
    reviewRequired:
      typeof body?.reviewRequired === "boolean"
        ? body.reviewRequired
        : typeof current.reviewRequired === "boolean"
          ? current.reviewRequired
          : true,
    targetArticles: clampNumber(body?.targetArticles ?? current.targetArticles, 30, 1, 10000),
    createdCount: clampNumber(current.createdCount, 0, 0, 1000000),
    publishedCount: clampNumber(current.publishedCount, 0, 0, 1000000),
    failedCount: clampNumber(current.failedCount, 0, 0, 1000000),
    modelSlots,
    repairSource: normalizeTaskRepairSource(body?.repairSource ?? current.repairSource),
    sourceCount: settings.collectSources.filter((source) => source.enabled).length,
    idempotencyPrefix:
      cleanString(body?.idempotencyPrefix ?? current.idempotencyPrefix, 80) ||
      `task-${id.slice(0, 8)}`,
    settings,
    lastAppliedAt: cleanString(current.lastAppliedAt, 40),
    lastRunAt: cleanString(current.lastRunAt, 40),
    createdAt: cleanString(current.createdAt, 40) || now,
    updatedAt: touch ? now : cleanString(current.updatedAt, 40) || now,
  };
}

function normalizeTaskRepairSource(value) {
  if (!value || typeof value !== "object") return null;
  const reportId = cleanString(value.reportId, 120);
  const reportTitle = cleanString(value.reportTitle, 180);
  const sourceTaskId = cleanString(value.sourceTaskId ?? value.taskId, 120);
  const sourceTaskName = cleanString(value.sourceTaskName ?? value.taskName, 120);
  const status = cleanString(value.status, 40);
  const createdAt = cleanString(value.createdAt, 40);
  if (!reportId && !reportTitle && !sourceTaskId && !sourceTaskName) return null;
  return {
    reportId,
    reportTitle,
    sourceTaskId,
    sourceTaskName,
    trendLevel: cleanString(value.trendLevel, 40),
    strategyMode: cleanString(value.strategyMode, 40),
    status: VALID_TASK_REPAIR_STATUSES.has(status) ? status : "open",
    note: cleanString(value.note, 800),
    slaHours: clampNumber(value.slaHours, TASK_REPAIR_DEFAULT_SLA_HOURS, 1, 720),
    createdAt,
    reportCreatedAt: cleanString(value.reportCreatedAt, 40) || createdAt,
    updatedAt: cleanString(value.updatedAt, 40),
    resolvedAt: cleanString(value.resolvedAt, 40),
    snoozedAt: cleanString(value.snoozedAt, 40),
    snoozeCount: clampNumber(value.snoozeCount, 0, 0, 1000),
    events: Array.isArray(value.events)
      ? value.events.map(normalizeTaskRepairEvent).filter(Boolean).slice(0, 40)
      : [],
  };
}

function normalizeTaskRepairEvent(value) {
  if (!value || typeof value !== "object") return null;
  const label = cleanString(value.label, 120);
  const createdAt = cleanString(value.createdAt, 40);
  if (!label && !createdAt) return null;
  return {
    id: cleanString(value.id, 120) || crypto.randomUUID(),
    type: cleanString(value.type, 40) || "note",
    label: label || "处理记录",
    detail: cleanString(value.detail, 400),
    status: cleanString(value.status, 40),
    note: cleanString(value.note, 400),
    createdAt,
  };
}

function isClosedTaskRepair(task) {
  return ["resolved", "ignored"].includes(task?.repairSource?.status);
}

function isOverdueTaskRepair(task, nowMs = Date.now()) {
  if (!task?.repairSource || isClosedTaskRepair(task)) return false;
  const createdAtMs = Date.parse(task.repairSource.createdAt || task.createdAt);
  if (!Number.isFinite(createdAtMs)) return false;
  const slaHours = clampNumber(
    task.repairSource.slaHours,
    TASK_REPAIR_DEFAULT_SLA_HOURS,
    1,
    720,
  );
  return nowMs - createdAtMs > slaHours * 60 * 60 * 1000;
}

function isRepeatedSnoozeTaskRepair(task) {
  return Boolean(
    task?.repairSource &&
      !isClosedTaskRepair(task) &&
      clampNumber(task.repairSource.snoozeCount, 0, 0, 1000) >=
        TASK_REPAIR_REPEAT_SNOOZE_COUNT,
  );
}

function portableCollectSource(source) {
  return {
    id: cleanString(source.id, 120),
    type: source.type === "url" ? "url" : "rss",
    label: cleanString(source.label, 180),
    url: cleanString(source.url, 1000),
    enabled: source.enabled !== false,
    limit: clampNumber(source.limit, DEFAULT_AUTOMATION_SETTINGS.rssLimit, 1, 20),
    category: cleanString(source.category, 80),
    tags: Array.isArray(source.tags)
      ? source.tags.map((tag) => cleanString(tag, 40)).filter(Boolean).slice(0, 12)
      : [],
  };
}

function portableTaskSettings(settings) {
  const normalized = automationSettingsFromBody(settings, DEFAULT_AUTOMATION_SETTINGS);
  const collectSources = normalized.collectSources.map(portableCollectSource);
  return {
    ...normalized,
    activeTaskId: "",
    activeTaskName: "",
    collectSources,
    rssSources: collectSources
      .filter((source) => source.type === "rss")
      .map((source) => source.url),
    budgetAlertWebhookUrl: "",
    budgetAlertWebhookSecret: "",
  };
}

function taskExportWarnings(task) {
  const settings = portableTaskSettings(task.settings);
  const warnings = [];
  if (settings.creatorPromptSkillId || settings.imagePromptSkillId) {
    warnings.push("Prompt Skill ID 需要目标环境也存在同名/同 ID skill。");
  }
  if (settings.defaultAccountGroup) {
    warnings.push(`默认账号组「${settings.defaultAccountGroup}」需要在目标环境里存在。`);
  }
  if (settings.budgetAlertWebhookEnabled) {
    warnings.push("Webhook URL 和签名密钥不会随模板导出，需要在目标环境重新填写。");
  }
  if (settings.collectSources.length === 0) {
    warnings.push("模板没有采集源，导入后只能消费已有素材或手动导入内容。");
  }
  return warnings;
}

function taskExportBundle(task) {
  const portableTask = {
    kind: task.kind,
    status: "draft",
    name: task.name,
    description: task.description,
    repairSource: task.repairSource,
    publishScope: task.publishScope,
    reviewRequired: task.reviewRequired,
    targetArticles: task.targetArticles,
    modelSlots: task.modelSlots,
    settings: portableTaskSettings(task.settings),
  };
  return {
    schema: TASK_EXPORT_SCHEMA,
    version: 1,
    exportedAt: new Date().toISOString(),
    sourceTaskId: task.id,
    task: portableTask,
    warnings: taskExportWarnings(task),
  };
}

function taskVersionSnapshot(task) {
  return {
    kind: task.kind,
    status: task.status,
    name: task.name,
    description: task.description,
    repairSource: task.repairSource,
    publishScope: task.publishScope,
    reviewRequired: task.reviewRequired,
    targetArticles: task.targetArticles,
    modelSlots: task.modelSlots,
    idempotencyPrefix: task.idempotencyPrefix,
    settings: portableTaskSettings(task.settings),
  };
}

function taskVersionListLabel(value, labels = {}) {
  const list = Array.isArray(value) ? value : [];
  if (list.length === 0) return "无";
  return list.map((item) => labels[item] ?? item).join(", ");
}

function taskVersionValueLabel(key, value) {
  if (key === "kind") return value === "template" ? "任务模板" : "任务实例";
  if (key === "status") {
    if (value === "active") return "运行中";
    if (value === "paused") return "暂停";
    return "草稿";
  }
  if (key === "publishScope") {
    if (value === "draft_only") return "只产草稿";
    if (value === "manual_review") return "审核后发布";
    return "发布到 Gainbrief";
  }
  if (key === "reviewRequired") return value ? "需要审核" : "无需审核";
  if (key === "repairSource") {
    if (!value) return "无";
    return value.reportTitle || value.sourceTaskName || "复盘修复任务";
  }
  if (key === "modelSlots") {
    return taskVersionListLabel(value, {
      collector: "采集筛选",
      rewriter: "改写",
      translator: "翻译",
      image: "图片封面",
      creator: "创建文章",
      publisher: "发布排队",
    });
  }
  if (typeof value === "boolean") return value ? "开启" : "关闭";
  if (value === "" || value === null || typeof value === "undefined") return "未设置";
  return String(value);
}

const TASK_VERSION_META_KEYS = [
  ["kind", "任务类型"],
  ["status", "任务状态"],
  ["name", "任务名称"],
  ["description", "任务说明"],
  ["repairSource", "修复来源"],
  ["publishScope", "发布范围"],
  ["reviewRequired", "人工审核"],
  ["targetArticles", "目标篇数"],
  ["modelSlots", "模型槽"],
  ["idempotencyPrefix", "幂等前缀"],
];

const TASK_VERSION_EVENT_LABELS = {
  create: "创建任务",
  import: "导入模板",
  duplicate: "复制任务",
  update: "编辑任务",
  restore: "回滚版本",
  retry_strategy: "重跑策略",
};

function taskVersionChanges(beforeTask, afterTask) {
  if (!beforeTask) {
    return [
      {
        id: "created",
        label: "创建版本",
        before: "无",
        after: afterTask.name,
        detail: `创建任务版本「${afterTask.name}」。`,
      },
    ];
  }
  const before = taskVersionSnapshot(beforeTask);
  const after = taskVersionSnapshot(afterTask);
  const metaChanges = TASK_VERSION_META_KEYS.flatMap(([key, label]) => {
    const beforeValue = before[key];
    const afterValue = after[key];
    if (JSON.stringify(beforeValue) === JSON.stringify(afterValue)) return [];
    return {
      id: key,
      label,
      before: taskVersionValueLabel(key, beforeValue),
      after: taskVersionValueLabel(key, afterValue),
      detail: `${label} 从「${taskVersionValueLabel(key, beforeValue)}」变为「${taskVersionValueLabel(key, afterValue)}」。`,
    };
  });
  const settingChanges = taskApplicationDiff(before.settings, after.settings).map((change) => ({
    ...change,
    id: `settings.${change.id}`,
    label: `配置 · ${change.label}`,
  }));
  return [...metaChanges, ...settingChanges];
}

function taskVersionSummary(event, taskName, changes) {
  const label = TASK_VERSION_EVENT_LABELS[event] ?? "任务版本";
  if (changes.length === 0) return `${label}「${taskName}」：没有变化。`;
  const names = changes.slice(0, 3).map((change) => change.label).join("、");
  const extra = changes.length > 3 ? ` 等 ${changes.length} 项` : "";
  return `${label}「${taskName}」：${names}${extra}`;
}

function publicTaskVersionEntry(entry) {
  const changes = Array.isArray(entry.changes) ? entry.changes : [];
  return {
    id: cleanString(entry.id, 120),
    taskId: cleanString(entry.taskId, 120),
    taskName: cleanString(entry.taskName, 120),
    event: cleanString(entry.event, 40),
    eventLabel:
      TASK_VERSION_EVENT_LABELS[entry.event] ||
      cleanString(entry.eventLabel, 80) ||
      "任务版本",
    createdAt: cleanString(entry.createdAt, 40),
    summary: cleanString(entry.summary, 300),
    changes,
  };
}

async function readTaskVersionsRaw() {
  const entries = await readJsonFile(taskVersionsPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeTaskVersionsRaw(entries) {
  await writeJsonFile(taskVersionsPath, entries.slice(0, TASK_VERSION_HISTORY_LIMIT));
}

async function appendTaskVersion(task, beforeTask = null, event = "update") {
  const changes = taskVersionChanges(beforeTask, task);
  if (event === "update" && changes.length === 0) return null;
  const entries = await readTaskVersionsRaw();
  const entry = {
    id: crypto.randomUUID(),
    taskId: task.id,
    taskName: task.name,
    event,
    eventLabel: TASK_VERSION_EVENT_LABELS[event] ?? "任务版本",
    createdAt: new Date().toISOString(),
    summary: taskVersionSummary(event, task.name, changes),
    snapshot: taskVersionSnapshot(task),
    changes,
  };
  await writeTaskVersionsRaw([entry, ...entries]);
  return publicTaskVersionEntry(entry);
}

async function taskVersionsBody(taskId = "") {
  const entries = await readTaskVersionsRaw();
  const filtered = taskId
    ? entries.filter((entry) => entry.taskId === taskId)
    : entries;
  return {
    entries: filtered.map(publicTaskVersionEntry),
  };
}

function taskMetricRunTone(runs, failedRuns) {
  if (runs === 0) return "idle";
  if (failedRuns > 0) return "warn";
  return "ok";
}

function taskMetricRunDetail(entry) {
  const summary = entry.summary ?? {};
  const failedBreakdown = {
    collect: Number(summary.collectFailed) || 0,
    create: Number(summary.createFailed) || 0,
    imagePrompt: Number(summary.imagePromptFailed) || 0,
    cover: Number(summary.coverFailed) || 0,
    publish: Number(summary.publishFailed) || 0,
  };
  const failures = Object.values(failedBreakdown).reduce((sum, count) => sum + count, 0);
  return {
    id: cleanString(entry.id, 80),
    type: cleanString(entry.type, 40),
    tone: entry.type === "run_completed" && failures === 0 ? "ok" : "warn",
    createdAt: cleanString(entry.createdAt, 40),
    trigger: cleanString(entry.trigger, 40),
    message: cleanString(entry.message, 220),
    collected: Number(summary.collected) || 0,
    created: Number(summary.created) || 0,
    queued: Number(summary.queued) || 0,
    published: Number(summary.published) || 0,
    failures,
    failedBreakdown,
  };
}

function taskMetricFailureBreakdown(runEntries) {
  return runEntries.reduce(
    (breakdown, entry) => {
      const summary = entry.summary ?? {};
      breakdown.collect += Number(summary.collectFailed) || 0;
      breakdown.create += Number(summary.createFailed) || 0;
      breakdown.imagePrompt += Number(summary.imagePromptFailed) || 0;
      breakdown.cover += Number(summary.coverFailed) || 0;
      breakdown.publish += Number(summary.publishFailed) || 0;
      return breakdown;
    },
    { collect: 0, create: 0, imagePrompt: 0, cover: 0, publish: 0 },
  );
}

function taskMetricSuggestion(id, label, detail, severity = "warn") {
  return { id, label, detail, severity };
}

function taskMetricRunIsProblem(run) {
  return run.type !== "run_completed" || run.failures > 0;
}

function taskMetricDominantFailure(breakdown) {
  const labels = {
    collect: "采集",
    create: "成稿",
    imagePrompt: "封面提示",
    cover: "封面上传",
    publish: "发布",
  };
  const [key, count] = Object.entries(breakdown).sort((a, b) => b[1] - a[1])[0] ?? [
    "publish",
    0,
  ];
  return {
    key,
    label: labels[key] ?? key,
    count: Number(count) || 0,
  };
}

function taskMetricTrend(runDetails) {
  if (runDetails.length === 0) {
    return {
      level: "idle",
      title: "等待首轮运行",
      summary: "还没有 Worker 运行记录，先跑一轮再判断趋势。",
      windowSize: 0,
      problemRuns: 0,
      problemStreak: 0,
      failedStreak: 0,
      successStreak: 0,
      failureActions: 0,
      dominantFailure: { key: "", label: "无", count: 0 },
      nextEscalation: "首轮运行后进入观察。",
    };
  }
  const window = runDetails.slice(0, 5);
  const problemRuns = window.filter(taskMetricRunIsProblem).length;
  let problemStreak = 0;
  for (const run of runDetails) {
    if (!taskMetricRunIsProblem(run)) break;
    problemStreak += 1;
  }
  let failedStreak = 0;
  for (const run of runDetails) {
    if (run.type !== "run_failed") break;
    failedStreak += 1;
  }
  let successStreak = 0;
  for (const run of runDetails) {
    if (taskMetricRunIsProblem(run)) break;
    successStreak += 1;
  }
  const windowBreakdown = window.reduce(
    (breakdown, run) => {
      breakdown.collect += run.failedBreakdown.collect;
      breakdown.create += run.failedBreakdown.create;
      breakdown.imagePrompt += run.failedBreakdown.imagePrompt;
      breakdown.cover += run.failedBreakdown.cover;
      breakdown.publish += run.failedBreakdown.publish;
      return breakdown;
    },
    { collect: 0, create: 0, imagePrompt: 0, cover: 0, publish: 0 },
  );
  const failureActions = Object.values(windowBreakdown).reduce(
    (sum, count) => sum + count,
    0,
  );
  const dominantFailure = taskMetricDominantFailure(windowBreakdown);

  if (successStreak >= 2) {
    return {
      level: problemRuns > 0 ? "recovered" : "stable",
      title: problemRuns > 0 ? "最近已恢复" : "趋势稳定",
      summary:
        problemRuns > 0
          ? `最近连续 ${successStreak} 轮正常，之前异常可继续观察。`
          : `最近 ${window.length} 轮没有异常。`,
      windowSize: window.length,
      problemRuns,
      problemStreak,
      failedStreak,
      successStreak,
      failureActions,
      dominantFailure,
      nextEscalation: "再次出现异常时先进入观察，不立即改配置。",
    };
  }

  if (problemStreak >= 3 || failedStreak >= 2) {
    return {
      level: "pause",
      title: "升级到暂停",
      summary: `连续 ${problemStreak} 轮异常，建议先暂停 Worker 并人工处理。`,
      windowSize: window.length,
      problemRuns,
      problemStreak,
      failedStreak,
      successStreak,
      failureActions,
      dominantFailure,
      nextEscalation: "暂停后修复诊断中心问题，再手动重跑。",
    };
  }

  if (problemStreak >= 2) {
    return {
      level: "slow_down",
      title: "升级到降速",
      summary: `连续 ${problemStreak} 轮异常，建议保守重跑并降低发布节奏。`,
      windowSize: window.length,
      problemRuns,
      problemStreak,
      failedStreak,
      successStreak,
      failureActions,
      dominantFailure,
      nextEscalation: "如果下一轮仍异常，会升级为暂停和人工处理。",
    };
  }

  return {
    level: "watch",
    title: "观察下一轮",
    summary: "最近 1 轮出现异常，先观察下一轮，暂不自动改任务配置。",
    windowSize: window.length,
    problemRuns,
    problemStreak,
    failedStreak,
    successStreak,
    failureActions,
    dominantFailure,
    nextEscalation: "如果下一轮继续异常，会自动建议降速策略。",
  };
}

function taskMetricRetryStrategy(task, stats) {
  const settings = automationSettingsFromBody(task.settings, DEFAULT_AUTOMATION_SETTINGS);
  const suggestions = [];
  const patch = {};
  const breakdown = stats.failureBreakdown;
  const trend = stats.trend;
  const failureActions =
    breakdown.collect +
    breakdown.create +
    breakdown.imagePrompt +
    breakdown.cover +
    breakdown.publish;

  if (stats.runs === 0) {
    return {
      state: "idle",
      mode: "monitor",
      title: "等待首轮运行",
      summary: "这个任务还没有 Worker 运行记录，先应用任务并跑一轮再判断重跑策略。",
      trend,
      suggestions: [
        taskMetricSuggestion(
          "wait-first-run",
          "先跑一轮",
          "没有历史数据时不自动改策略，避免把健康模板提前降档。",
          "info",
        ),
      ],
      settingsPatch: {},
      changes: [],
      changeCount: 0,
      nextRunAfterMinutes: settings.intervalMinutes,
    };
  }

  if (failureActions === 0 && stats.failedRuns === 0 && stats.partialRuns === 0) {
    return {
      state: "ok",
      mode: "normal",
      title: "无需重跑降档",
      summary: "最近运行没有失败动作，保持当前节奏即可。",
      trend,
      suggestions: [
        taskMetricSuggestion(
          "keep-current",
          "保持当前策略",
          "可以继续观察成稿质量、发布成功率和成本流水。",
          "ok",
        ),
      ],
      settingsPatch: {},
      changes: [],
      changeCount: 0,
      nextRunAfterMinutes: settings.intervalMinutes,
    };
  }

  if (trend?.level === "stable" || trend?.level === "recovered") {
    return {
      state: "ok",
      mode: "normal",
      title: trend.title,
      summary: trend.summary,
      trend,
      suggestions: [
        taskMetricSuggestion(
          "trend-stable",
          trend.level === "recovered" ? "继续观察" : "保持当前策略",
          trend.nextEscalation,
          "ok",
        ),
      ],
      settingsPatch: {},
      changes: [],
      changeCount: 0,
      nextRunAfterMinutes: settings.intervalMinutes,
    };
  }

  if (trend?.level === "watch") {
    return {
      state: "warn",
      mode: "monitor",
      title: "先观察下一轮",
      summary: "刚出现 1 轮异常，暂不写入重跑策略；若下一轮仍异常再升级降速。",
      trend,
      suggestions: [
        taskMetricSuggestion(
          "watch-next-run",
          "观察下一轮",
          trend.nextEscalation,
          "info",
        ),
      ],
      settingsPatch: {},
      changes: [],
      changeCount: 0,
      nextRunAfterMinutes: settings.intervalMinutes,
    };
  }

  const severeRunFailure =
    trend?.level === "pause" ||
    (stats.runs >= 2 && stats.completedRuns === 0 && stats.failedRuns > 0);
  const shouldSlowDown = trend?.level === "slow_down" || severeRunFailure;
  if (severeRunFailure) {
    patch.enabled = false;
    suggestions.push(
      taskMetricSuggestion(
        "pause-worker",
        "暂停 Worker",
        "连续没有完整成功的运行，先停住定时器，避免重复消耗预算和队列额度。",
        "action",
      ),
    );
  } else if (shouldSlowDown) {
    patch.intervalMinutes = Math.max(Number(settings.intervalMinutes) || 30, 60);
    suggestions.push(
      taskMetricSuggestion(
        "slow-interval",
        "放慢重跑节奏",
        "把运行间隔至少拉到 60 分钟，给账号、模型和采集源留恢复窗口。",
        "action",
      ),
    );
  }

  if (breakdown.publish > 0 || stats.failedRuns > 0) {
    patch.publishBatchSize = 1;
    patch.publishSpacingMinutes = Math.max(Number(settings.publishSpacingMinutes) || 0, 15);
    patch.accountFailureBackoffMinutes = Math.max(
      Number(settings.accountFailureBackoffMinutes) || 0,
      60,
    );
    patch.accountFailurePauseMinutes = Math.max(
      Number(settings.accountFailurePauseMinutes) || 0,
      240,
    );
    suggestions.push(
      taskMetricSuggestion(
        "publish-slowdown",
        "发布降速",
        "发布失败时每轮只发 1 条，间隔至少 15 分钟，并延长账号失败冷却。",
        "action",
      ),
    );
  }

  if (breakdown.create > 0) {
    patch.createBatchSize = 1;
    suggestions.push(
      taskMetricSuggestion(
        "create-one-by-one",
        "成稿单条重跑",
        "成稿模型失败时先降到每轮 1 篇，方便定位 Prompt、模型或引用资料问题。",
        "warn",
      ),
    );
  }

  if (breakdown.imagePrompt > 0 || breakdown.cover > 0) {
    patch.autoCoverImageEnabled = false;
    suggestions.push(
      taskMetricSuggestion(
        "cover-manual",
        "封面改人工",
        "封面链路失败时先关闭自动生图，保留正文和入队能力，避免卡住整轮任务。",
        "warn",
      ),
    );
  }

  if (breakdown.collect > 0) {
    const rssLimit = Number(settings.rssLimit) || 5;
    patch.rssLimit = Math.max(1, Math.min(rssLimit, Math.ceil(rssLimit / 2)));
    patch.sourceFailureTripCount = Math.min(Number(settings.sourceFailureTripCount) || 3, 2);
    suggestions.push(
      taskMetricSuggestion(
        "collect-tighten",
        "采集收紧",
        "采集源失败时减少每源抓取条数，并更快熔断连续失败的源。",
        "warn",
      ),
    );
  }

  const patchedSettings = automationSettingsFromBody({ ...settings, ...patch }, settings);
  const changes = taskApplicationDiff(settings, patchedSettings);
  const changedKeys = new Set(changes.map((change) => change.id));
  const settingsPatch = Object.fromEntries(
    Object.entries(patch).filter(([key]) => changedKeys.has(key)),
  );
  const changeCount = Object.keys(settingsPatch).length;
  const mode = severeRunFailure ? "pause_worker" : changeCount > 0 ? "slow_down" : "manual_fix";
  const title =
    mode === "pause_worker"
      ? "建议暂停后人工修复"
      : mode === "slow_down"
        ? "建议保守重跑"
        : "需要人工处理";
  const summary =
    changeCount > 0
      ? `可自动写入 ${changeCount} 项保守策略，再用“预览应用”同步到 Worker。`
      : "当前任务已经接近保守配置，建议先处理诊断中心里的失败项。";

  return {
    state: severeRunFailure ? "critical" : "warn",
    mode,
    title,
    summary,
    trend,
    suggestions,
    settingsPatch,
    changes,
    changeCount,
    nextRunAfterMinutes: Number(patchedSettings.intervalMinutes) || settings.intervalMinutes,
  };
}

function taskMetricRunStatusLabel(run) {
  if (!run) return "暂无运行";
  if (run.type === "run_completed") return run.failures > 0 ? "完成但有异常" : "完成";
  if (run.type === "run_partial") return "部分完成";
  if (run.type === "run_failed") return "失败";
  return run.type || "未知";
}

function taskMetricFailureSummary(breakdown) {
  const parts = [
    ["采集", breakdown.collect],
    ["成稿", breakdown.create],
    ["封面提示", breakdown.imagePrompt],
    ["封面上传", breakdown.cover],
    ["发布", breakdown.publish],
  ].filter(([, count]) => Number(count) > 0);
  if (parts.length === 0) return "暂无失败动作";
  return parts.map(([label, count]) => `${label} ${count}`).join("，");
}

function taskMetricRunReport(task, stats) {
  const generatedAt = new Date().toISOString();
  const latest = stats.recentRuns[0] ?? null;
  const strategy = stats.retryStrategy;
  const trend = strategy.trend;
  const failureSummary = taskMetricFailureSummary(stats.failureBreakdown);
  const latestLine = latest
    ? `${taskMetricRunStatusLabel(latest)} · ${latest.createdAt || "未知时间"} · 采集 ${latest.collected}，成稿 ${latest.created}，入队 ${latest.queued}，发布 ${latest.published}，失败 ${latest.failures}`
    : "暂无 Worker 运行记录";
  const actionLine =
    strategy.changeCount > 0
      ? `建议应用 ${strategy.changeCount} 项保守策略：${strategy.changes
          .slice(0, 4)
          .map((change) => `${change.label} ${change.before} -> ${change.after}`)
          .join("；")}${strategy.changes.length > 4 ? "；等" : ""}`
      : strategy.suggestions[0]?.detail || "保持观察。";
  const highlights = [
    `最近状态：${latest ? taskMetricRunStatusLabel(latest) : "尚未运行"}`,
    `累计：运行 ${stats.runs}，成稿 ${stats.created}，发布 ${stats.published}，失败动作 ${stats.failures}`,
    `趋势：${trend.title}，连续异常 ${trend.problemStreak} 轮`,
    `失败归因：${failureSummary}`,
  ];
  const markdown = [
    `# ${task.name} 自动任务复盘`,
    "",
    `生成时间：${generatedAt}`,
    "",
    "## 本轮结果",
    `- ${latestLine}`,
    `- 最新日志：${latest?.message || "暂无"}`,
    "",
    "## 累计表现",
    `- 运行 ${stats.runs} 次，完整成功 ${stats.completedRuns} 次，部分完成 ${stats.partialRuns} 次，失败 ${stats.failedRuns} 次。`,
    `- 累计采集 ${stats.collected}，成稿 ${stats.created}，入队 ${stats.queued}，发布 ${stats.published}。`,
    `- 成功率 ${stats.successRate}%；失败动作：${failureSummary}。`,
    "",
    "## 趋势判断",
    `- ${trend.title}：${trend.summary}`,
    `- 最近 ${trend.windowSize} 轮里异常 ${trend.problemRuns} 次，当前连续异常 ${trend.problemStreak} 轮，连续成功 ${trend.successStreak} 轮。`,
    `- 主要异常：${trend.dominantFailure.count > 0 ? `${trend.dominantFailure.label} ${trend.dominantFailure.count} 次` : "无"}。`,
    "",
    "## 处理建议",
    `- ${strategy.title}：${strategy.summary}`,
    ...strategy.suggestions.map((suggestion) => `- ${suggestion.label}：${suggestion.detail}`),
    `- 下一步：${actionLine}`,
  ].join("\n");
  return {
    title: `${task.name} 自动任务复盘`,
    generatedAt,
    summary: `${task.name}：${latest ? taskMetricRunStatusLabel(latest) : "尚未运行"}；${trend.title}；${strategy.title}。`,
    highlights,
    markdown,
  };
}

function publicTaskRunReportEntry(entry) {
  return {
    id: cleanString(entry.id, 120),
    taskId: cleanString(entry.taskId, 120),
    taskName: cleanString(entry.taskName, 120),
    createdAt: cleanString(entry.createdAt, 40),
    latestRunAt: cleanString(entry.latestRunAt, 40),
    title: cleanString(entry.title, 160),
    summary: cleanString(entry.summary, 300),
    trendLevel: cleanString(entry.trendLevel, 40),
    strategyMode: cleanString(entry.strategyMode, 40),
    runs: Number(entry.runs) || 0,
    published: Number(entry.published) || 0,
    failures: Number(entry.failures) || 0,
    highlights: Array.isArray(entry.highlights)
      ? entry.highlights.map((item) => cleanString(item, 220)).filter(Boolean).slice(0, 8)
      : [],
    markdown: cleanString(entry.markdown, 12000),
  };
}

async function readTaskRunReportsRaw() {
  const entries = await readJsonFile(taskRunReportsPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeTaskRunReportsRaw(entries) {
  await writeJsonFile(taskRunReportsPath, entries.slice(0, TASK_RUN_REPORT_HISTORY_LIMIT));
}

function cleanQueryValue(value, maxLength) {
  return cleanString(Array.isArray(value) ? value[0] : value, maxLength);
}

function queryFlag(value) {
  const normalized = cleanQueryValue(value, 20).toLowerCase();
  return ["1", "true", "yes", "on"].includes(normalized);
}

function normalizeTaskRunReportFilters(filters = {}) {
  const trendLevel = cleanString(filters.trendLevel, 40);
  const strategyMode = cleanString(filters.strategyMode, 40);
  return {
    taskId: cleanString(filters.taskId, 120),
    query: cleanString(filters.query, 160).toLowerCase(),
    trendLevel: TASK_RUN_REPORT_TREND_FILTERS.has(trendLevel) ? trendLevel : "",
    strategyMode: TASK_RUN_REPORT_STRATEGY_FILTERS.has(strategyMode) ? strategyMode : "",
    failureOnly: Boolean(filters.failureOnly),
    limit: clampNumber(filters.limit, TASK_RUN_REPORT_HISTORY_LIMIT, 1, TASK_RUN_REPORT_HISTORY_LIMIT),
  };
}

function taskRunReportFiltersFromQuery(query = {}, taskId = "") {
  return normalizeTaskRunReportFilters({
    taskId: taskId || cleanQueryValue(query.task_id ?? query.taskId, 120),
    query: cleanQueryValue(query.q ?? query.query, 160),
    trendLevel: cleanQueryValue(query.trend ?? query.trendLevel, 40),
    strategyMode: cleanQueryValue(query.strategy ?? query.strategyMode, 40),
    failureOnly: queryFlag(query.failure_only ?? query.failureOnly ?? query.failed),
    limit: query.limit,
  });
}

function taskRunReportMatchesQuery(entry, query) {
  if (!query) return true;
  return [
    entry.taskName,
    entry.title,
    entry.summary,
    entry.trendLevel,
    entry.strategyMode,
    entry.markdown,
    ...entry.highlights,
  ]
    .join("\n")
    .toLowerCase()
    .includes(query);
}

async function taskRunReportsBody(options = {}) {
  const filters = normalizeTaskRunReportFilters(
    typeof options === "string" ? { taskId: options } : options,
  );
  const entries = (await readTaskRunReportsRaw()).map(publicTaskRunReportEntry);
  const filtered = entries.filter((entry) => {
    if (filters.taskId && entry.taskId !== filters.taskId) return false;
    if (filters.trendLevel && entry.trendLevel !== filters.trendLevel) return false;
    if (filters.strategyMode && entry.strategyMode !== filters.strategyMode) return false;
    if (filters.failureOnly && entry.failures <= 0) return false;
    return taskRunReportMatchesQuery(entry, filters.query);
  });
  const visible = filtered.slice(0, filters.limit);
  return {
    summary: {
      total: filtered.length,
      returned: visible.length,
      tasks: new Set(filtered.map((entry) => entry.taskId)).size,
      withFailures: filtered.filter((entry) => entry.failures > 0).length,
    },
    filters: {
      taskId: filters.taskId,
      query: filters.query,
      trendLevel: filters.trendLevel,
      strategyMode: filters.strategyMode,
      failureOnly: filters.failureOnly,
      limit: filters.limit,
    },
    entries: visible,
  };
}

async function archiveTaskRunReport(taskId) {
  const report = await taskMetricsBody();
  const metric = report.metrics.find((item) => item.taskId === taskId);
  if (!metric) return null;
  const runReport = metric.runReport;
  const entry = {
    id: crypto.randomUUID(),
    taskId: metric.taskId,
    taskName: metric.taskName,
    createdAt: new Date().toISOString(),
    latestRunAt: metric.lastRunAt,
    title: runReport.title,
    summary: runReport.summary,
    trendLevel: metric.retryStrategy.trend.level,
    strategyMode: metric.retryStrategy.mode,
    runs: metric.runs,
    published: metric.published,
    failures: metric.failures,
    highlights: runReport.highlights,
    markdown: runReport.markdown,
  };
  const entries = await readTaskRunReportsRaw();
  await writeTaskRunReportsRaw([entry, ...entries]);
  return {
    entry: publicTaskRunReportEntry(entry),
    history: await taskRunReportsBody(),
  };
}

async function taskMetricsBody() {
  const [tasks, applications, versions, automationEntries] = await Promise.all([
    readTasksRaw(),
    readTaskApplicationsRaw(),
    readTaskVersionsRaw(),
    readAutomationLogRaw(),
  ]);
  const metrics = tasks.map((task) => {
    const appEntries = applications.filter((entry) => entry.taskId === task.id);
    const versionEntries = versions.filter((entry) => entry.taskId === task.id);
    const runEntries = automationEntries.filter(
      (entry) => entry.taskId === task.id || entry.summary?.taskId === task.id,
    );
    const completedRuns = runEntries.filter((entry) => entry.type === "run_completed").length;
    const partialRuns = runEntries.filter((entry) => entry.type === "run_partial").length;
    const failedRuns = runEntries.filter((entry) => entry.type === "run_failed").length;
    const runs = completedRuns + partialRuns + failedRuns;
    const failureBreakdown = taskMetricFailureBreakdown(runEntries);
    const collected = runEntries.reduce((sum, entry) => sum + (Number(entry.summary?.collected) || 0), 0);
    const created = runEntries.reduce((sum, entry) => sum + (Number(entry.summary?.created) || 0), 0);
    const queued = runEntries.reduce((sum, entry) => sum + (Number(entry.summary?.queued) || 0), 0);
    const published = runEntries.reduce((sum, entry) => sum + (Number(entry.summary?.published) || 0), 0);
    const failures = runEntries.reduce(
      (sum, entry) =>
        sum +
        (Number(entry.summary?.collectFailed) || 0) +
        (Number(entry.summary?.createFailed) || 0) +
        (Number(entry.summary?.imagePromptFailed) || 0) +
        (Number(entry.summary?.coverFailed) || 0) +
        (Number(entry.summary?.publishFailed) || 0),
      0,
    );
    const lastRunAt =
      runEntries
        .map((entry) => cleanString(entry.createdAt, 40))
        .filter(Boolean)
        .sort((a, b) => b.localeCompare(a))[0] ?? "";
    const lastVersionAt =
      versionEntries
        .map((entry) => cleanString(entry.createdAt, 40))
        .filter(Boolean)
        .sort((a, b) => b.localeCompare(a))[0] ?? "";
    const applyCount = appEntries.filter((entry) => entry.type !== "rollback").length;
    const rollbackCount = appEntries.filter((entry) => entry.type === "rollback").length;
    const healthWarnings = taskExportWarnings(task);
    const successRate = runs > 0 ? Math.round((completedRuns / runs) * 100) : 0;
    const sortedRunDetails = [...runEntries]
      .sort((a, b) => cleanString(b.createdAt, 40).localeCompare(cleanString(a.createdAt, 40)))
      .map(taskMetricRunDetail);
    const recentRuns = sortedRunDetails.slice(0, 4);
    const trend = taskMetricTrend(sortedRunDetails);
    const retryStrategy = taskMetricRetryStrategy(task, {
      runs,
      completedRuns,
      partialRuns,
      failedRuns,
      failures,
      failureBreakdown,
      trend,
    });
    const runReport = taskMetricRunReport(task, {
      runs,
      completedRuns,
      partialRuns,
      failedRuns,
      successRate,
      collected,
      created,
      queued,
      published,
      failures,
      failureBreakdown,
      recentRuns,
      retryStrategy,
    });
    return {
      taskId: task.id,
      taskName: task.name,
      taskStatus: task.status,
      taskKind: task.kind,
      tone: taskMetricRunTone(runs, failedRuns + partialRuns),
      runs,
      completedRuns,
      partialRuns,
      failedRuns,
      successRate,
      collected,
      created,
      queued,
      published,
      failures,
      applyCount,
      rollbackCount,
      versionCount: versionEntries.length,
      lastAppliedAt: cleanString(task.lastAppliedAt, 40),
      lastRunAt,
      lastVersionAt,
      healthWarnings,
      failureBreakdown,
      recentRuns,
      retryStrategy,
      runReport,
      summary:
        runs > 0
          ? `运行 ${runs} 次，成稿 ${created}，发布 ${published}，失败动作 ${failures}。`
          : applyCount > 0
            ? `已应用 ${applyCount} 次，等待 Worker 运行。`
            : "尚未应用到 Worker。",
    };
  });
  const sorted = metrics.sort(
    (a, b) =>
      (new Date(b.lastRunAt || b.lastAppliedAt || b.lastVersionAt || 0).getTime() || 0) -
      (new Date(a.lastRunAt || a.lastAppliedAt || a.lastVersionAt || 0).getTime() || 0),
  );
  return {
    generatedAt: new Date().toISOString(),
    summary: {
      total: tasks.length,
      applied: metrics.filter((item) => item.applyCount > 0).length,
      withRuns: metrics.filter((item) => item.runs > 0).length,
      runs: metrics.reduce((sum, item) => sum + item.runs, 0),
      created: metrics.reduce((sum, item) => sum + item.created, 0),
      published: metrics.reduce((sum, item) => sum + item.published, 0),
      failures: metrics.reduce((sum, item) => sum + item.failures + item.failedRuns, 0),
    },
    metrics: sorted,
  };
}

async function applyTaskRetryStrategy(taskId) {
  const tasks = await readTasksRaw();
  const index = tasks.findIndex((task) => task.id === taskId);
  if (index === -1) return null;
  const beforeTask = tasks[index];
  const report = await taskMetricsBody();
  const metric = report.metrics.find((item) => item.taskId === taskId);
  const strategy = metric?.retryStrategy;
  if (!strategy) return null;

  const settingsPatch = strategy.settingsPatch ?? {};
  const changed = Object.keys(settingsPatch).length > 0;
  if (!changed) {
    return {
      changed: false,
      message: strategy.summary,
      task: beforeTask,
      strategy,
      versions: await taskVersionsBody(taskId),
      metrics: report,
      ...tasksBody(tasks),
    };
  }

  const settings = automationSettingsFromBody(
    {
      ...beforeTask.settings,
      ...settingsPatch,
    },
    beforeTask.settings,
  );
  const task = normalizeTaskFromBody(
    {
      ...beforeTask,
      settings,
    },
    beforeTask,
    beforeTask.settings,
  );
  const nextTasks = [...tasks];
  nextTasks[index] = task;
  await writeTasksRaw(nextTasks);
  await appendTaskVersion(task, beforeTask, "retry_strategy");
  return {
    changed: true,
    message: `已写入 ${strategy.changeCount} 项重跑策略，可用“预览应用”同步到 Worker。`,
    task,
    strategy,
    versions: await taskVersionsBody(taskId),
    metrics: await taskMetricsBody(),
    ...tasksBody(nextTasks),
  };
}

async function restoreTaskVersion(taskId, versionId) {
  const [tasks, versions] = await Promise.all([readTasksRaw(), readTaskVersionsRaw()]);
  const index = tasks.findIndex((task) => task.id === taskId);
  if (index === -1) return null;
  const version = versions.find(
    (entry) => entry.id === versionId && entry.taskId === taskId,
  );
  if (!version?.snapshot) return null;
  const beforeTask = tasks[index];
  const task = normalizeTaskFromBody(
    {
      ...version.snapshot,
      id: beforeTask.id,
    },
    beforeTask,
    beforeTask.settings,
  );
  const nextTasks = [...tasks];
  nextTasks[index] = task;
  await writeTasksRaw(nextTasks);
  await appendTaskVersion(task, beforeTask, "restore");
  return {
    task,
    restoredVersion: publicTaskVersionEntry(version),
    versions: await taskVersionsBody(taskId),
    ...tasksBody(nextTasks),
  };
}

function taskPayloadFromImport(body) {
  if (!body || typeof body !== "object") return null;
  if (body.schema === TASK_EXPORT_SCHEMA && body.task && typeof body.task === "object") {
    return body.task;
  }
  if (body.task && typeof body.task === "object") return body.task;
  if (body.settings && typeof body.settings === "object") return body;
  return null;
}

function importedTaskWarnings(payload) {
  const warnings = [];
  const settings = portableTaskSettings(payload.settings ?? DEFAULT_AUTOMATION_SETTINGS);
  if (payload.settings?.budgetAlertWebhookUrl || payload.settings?.budgetAlertWebhookSecret) {
    warnings.push("导入时已忽略 Webhook URL 和签名密钥，请在目标环境重新配置。");
  }
  if (settings.creatorPromptSkillId || settings.imagePromptSkillId) {
    warnings.push("导入任务引用了 Prompt Skill ID，请确认目标环境已有对应 skill。");
  }
  if (settings.defaultAccountGroup) {
    warnings.push(`请确认目标环境存在账号组「${settings.defaultAccountGroup}」。`);
  }
  if (settings.collectSources.length === 0) {
    warnings.push("导入模板没有采集源，导入后不会自动采集新素材。");
  }
  return warnings;
}

function normalizeImportedTask(body, currentSettings) {
  const payload = taskPayloadFromImport(body);
  if (!payload) return null;
  const id = crypto.randomUUID();
  const name = cleanString(payload.name, 120) || "导入任务模板";
  return {
    task: normalizeTaskFromBody(
      {
        id,
        kind: "template",
        status: "draft",
        name: name.includes("导入") ? name : `${name} 导入`,
        description: payload.description,
        repairSource: payload.repairSource,
        publishScope: payload.publishScope,
        reviewRequired: payload.reviewRequired,
        targetArticles: payload.targetArticles,
        modelSlots: payload.modelSlots,
        idempotencyPrefix: `task-${id.slice(0, 8)}`,
        settings: portableTaskSettings(payload.settings ?? currentSettings),
      },
      {},
      currentSettings,
    ),
    warnings: importedTaskWarnings(payload),
  };
}

function taskSummary(tasks) {
  const nowMs = Date.now();
  return {
    total: tasks.length,
    active: tasks.filter((task) => task.status === "active").length,
    paused: tasks.filter((task) => task.status === "paused").length,
    templates: tasks.filter((task) => task.kind === "template").length,
    repairTasks: tasks.filter((task) => task.repairSource).length,
    unresolvedRepairTasks: tasks.filter(
      (task) => task.repairSource && !isClosedTaskRepair(task),
    ).length,
    overdueRepairTasks: tasks.filter((task) => isOverdueTaskRepair(task, nowMs)).length,
    repeatedSnoozeRepairTasks: tasks.filter(isRepeatedSnoozeTaskRepair).length,
    resolvedRepairTasks: tasks.filter(isClosedTaskRepair).length,
    withSources: tasks.filter((task) => task.sourceCount > 0).length,
  };
}

const TASK_APPLICATION_DIFF_KEYS = [
  ["enabled", "本地 Worker"],
  ["collectEnabled", "定时采集"],
  ["createEnabled", "自动成稿"],
  ["enqueueCreated", "成稿入队"],
  ["publishEnabled", "自动发布"],
  ["intervalMinutes", "运行间隔"],
  ["collectSources", "采集源"],
  ["rssLimit", "RSS 每源条数"],
  ["collectTags", "采集标签"],
  ["createBatchSize", "每轮成稿数"],
  ["minPriorityScore", "最低素材评分"],
  ["minCitationSources", "最少引用资料"],
  ["autoImagePromptEnabled", "封面提示词"],
  ["autoCoverImageEnabled", "封面图生成"],
  ["defaultSpaceSlug", "默认空间"],
  ["defaultPostStatus", "默认状态"],
  ["defaultAccountGroup", "默认账号组"],
  ["creatorPromptSkillId", "成稿 Skill"],
  ["imagePromptSkillId", "封面 Skill"],
  ["publishBatchSize", "每轮发布数"],
  ["publishSpacingMinutes", "发布间隔"],
  ["sourceFailureTripCount", "采集源熔断阈值"],
  ["accountFailureTripCount", "账号熔断阈值"],
  ["accountFailureBackoffMinutes", "失败降速分钟"],
  ["accountFailurePauseMinutes", "熔断暂停分钟"],
  ["budgetMonthlyLimitUsd", "月预算上限"],
  ["budgetAlertThresholdPercent", "预算告警阈值"],
  ["maxAttempts", "发布重试上限"],
];

function taskApplicationComparableValue(settings, key) {
  if (key === "collectSources") {
    return settings.collectSources.map((source) => ({
      id: source.id,
      type: source.type,
      label: source.label,
      url: source.url,
      enabled: source.enabled,
      limit: source.limit,
      category: source.category,
      tags: source.tags,
    }));
  }
  if (key === "collectTags") return settings.collectTags;
  return settings[key];
}

function taskApplicationValueLabel(key, value) {
  if (typeof value === "boolean") return value ? "开启" : "关闭";
  if (key === "collectSources") {
    const sources = Array.isArray(value) ? value : [];
    const enabled = sources.filter((source) => source.enabled !== false).length;
    return `${enabled}/${sources.length} 源`;
  }
  if (key === "collectTags") {
    return Array.isArray(value) && value.length > 0 ? value.join(", ") : "无";
  }
  if (key === "defaultPostStatus") return value === "published" ? "发布" : "草稿";
  if (key === "creatorPromptSkillId" || key === "imagePromptSkillId") {
    return value ? "已选择" : "默认内置提示词";
  }
  if (key === "budgetMonthlyLimitUsd") return `$${Number(value ?? 0).toFixed(2)}`;
  if (key === "budgetAlertThresholdPercent") return `${Number(value ?? 0)}%`;
  if (key === "intervalMinutes" || key.endsWith("Minutes")) return `${Number(value ?? 0)} 分`;
  if (value === "" || value === null || typeof value === "undefined") return "未设置";
  return String(value);
}

function taskApplicationDiff(beforeSettings, afterSettings) {
  const before = automationSettingsFromBody(beforeSettings, DEFAULT_AUTOMATION_SETTINGS);
  const after = automationSettingsFromBody(afterSettings, before);
  return TASK_APPLICATION_DIFF_KEYS.flatMap(([key, label]) => {
    const beforeValue = taskApplicationComparableValue(before, key);
    const afterValue = taskApplicationComparableValue(after, key);
    if (JSON.stringify(beforeValue) === JSON.stringify(afterValue)) return [];
    return {
      id: key,
      label,
      before: taskApplicationValueLabel(key, beforeValue),
      after: taskApplicationValueLabel(key, afterValue),
      detail: `${label} 将从「${taskApplicationValueLabel(key, beforeValue)}」变为「${taskApplicationValueLabel(key, afterValue)}」。`,
    };
  });
}

function taskApplicationSummary(taskName, changes, type = "apply") {
  if (type === "rollback") {
    return changes.length > 0
      ? `已回滚任务应用：恢复 ${changes.length} 项 Worker 配置。`
      : "已回滚任务应用：配置没有变化。";
  }
  if (changes.length === 0) return `应用「${taskName}」：Worker 配置没有变化。`;
  const labels = changes.slice(0, 3).map((change) => change.label).join("、");
  const extra = changes.length > 3 ? ` 等 ${changes.length} 项` : "";
  return `应用「${taskName}」：将更新 ${labels}${extra}`;
}

function publicTaskApplicationEntry(entry) {
  const changes = Array.isArray(entry.changes) ? entry.changes : [];
  return {
    id: cleanString(entry.id, 120),
    type: entry.type === "rollback" ? "rollback" : "apply",
    taskId: cleanString(entry.taskId, 120),
    taskName: cleanString(entry.taskName, 120),
    rollbackOf: cleanString(entry.rollbackOf, 120),
    createdAt: cleanString(entry.createdAt, 40),
    summary: cleanString(entry.summary, 300),
    changes,
  };
}

async function readTaskApplicationsRaw() {
  const entries = await readJsonFile(taskApplicationsPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeTaskApplicationsRaw(entries) {
  await writeJsonFile(taskApplicationsPath, entries.slice(0, TASK_APPLICATION_HISTORY_LIMIT));
}

async function appendTaskApplicationHistory({
  type = "apply",
  task,
  beforeSettings,
  afterSettings,
  rollbackOf = "",
}) {
  const changes = taskApplicationDiff(beforeSettings, afterSettings);
  const entries = await readTaskApplicationsRaw();
  const taskName = cleanString(task?.name, 120) || "未知任务";
  const entry = {
    id: crypto.randomUUID(),
    type,
    taskId: cleanString(task?.id, 120),
    taskName,
    rollbackOf,
    createdAt: new Date().toISOString(),
    summary: taskApplicationSummary(taskName, changes, type),
    beforeSettings: automationSettingsFromBody(beforeSettings, DEFAULT_AUTOMATION_SETTINGS),
    afterSettings: automationSettingsFromBody(afterSettings, DEFAULT_AUTOMATION_SETTINGS),
    changes,
  };
  await writeTaskApplicationsRaw([entry, ...entries]);
  return publicTaskApplicationEntry(entry);
}

async function taskApplicationsBody() {
  const entries = await readTaskApplicationsRaw();
  return {
    entries: entries.map(publicTaskApplicationEntry),
  };
}

async function taskApplyPreviewBody(taskId) {
  const [tasks, currentSettings] = await Promise.all([
    readTasksRaw(),
    readAutomationSettingsRaw(),
  ]);
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return null;
  const targetSettings = automationSettingsFromBody(task.settings, currentSettings);
  const changes = taskApplicationDiff(currentSettings, targetSettings);
  return {
    task,
    changes,
    changed: changes.length > 0,
    summary: taskApplicationSummary(task.name, changes),
  };
}

async function rollbackTaskApplication(entryId) {
  const entries = await readTaskApplicationsRaw();
  const entry = entries.find((item) => item.id === entryId);
  if (!entry) return null;
  const currentSettings = await readAutomationSettingsRaw();
  const targetSettings = automationSettingsFromBody(
    entry.beforeSettings ?? DEFAULT_AUTOMATION_SETTINGS,
    currentSettings,
  );
  await writeAutomationSettingsRaw(targetSettings);
  scheduleAutomation(targetSettings);
  const rollback = await appendTaskApplicationHistory({
    type: "rollback",
    task: {
      id: entry.taskId,
      name: entry.taskName,
    },
    beforeSettings: currentSettings,
    afterSettings: targetSettings,
    rollbackOf: entry.id,
  });
  return {
    application: publicTaskApplicationEntry(entry),
    rollback,
    history: await taskApplicationsBody(),
    status: await automationStatusBody(targetSettings),
  };
}

async function readTasksRaw() {
  const saved = await readJsonFile(tasksPath, []);
  const currentSettings = await readAutomationSettingsRaw();
  return (Array.isArray(saved) ? saved : [])
    .map((task) => normalizeTaskFromBody({}, task, currentSettings, false))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function writeTasksRaw(tasks) {
  await writeJsonFile(tasksPath, tasks);
}

function tasksBody(tasks) {
  return {
    tasks,
    summary: taskSummary(tasks),
  };
}

async function readAutomationSettingsRaw() {
  const saved = await readJsonFile(automationPath, DEFAULT_AUTOMATION_SETTINGS);
  return automationSettingsFromBody(saved, DEFAULT_AUTOMATION_SETTINGS);
}

async function writeAutomationSettingsRaw(settings) {
  await writeJsonFile(automationPath, settings);
}

async function readBudgetStrategyHistoryRaw() {
  const entries = await readJsonFile(budgetStrategyHistoryPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeBudgetStrategyHistoryRaw(entries) {
  await writeJsonFile(
    budgetStrategyHistoryPath,
    entries.slice(0, BUDGET_STRATEGY_HISTORY_LIMIT),
  );
}

async function readPublishSimulationHistoryRaw() {
  const entries = await readJsonFile(publishSimulationHistoryPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writePublishSimulationHistoryRaw(entries) {
  await writeJsonFile(
    publishSimulationHistoryPath,
    entries.slice(0, PUBLISH_SIMULATION_HISTORY_LIMIT),
  );
}

async function readCollectSourceRunsRaw() {
  const entries = await readJsonFile(collectSourceRunsPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeCollectSourceRunsRaw(entries) {
  await writeJsonFile(collectSourceRunsPath, entries.slice(0, COLLECT_SOURCE_RUN_LIMIT));
}

async function readBudgetAlertsRaw() {
  const entries = await readJsonFile(budgetAlertsPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeBudgetAlertsRaw(entries) {
  await writeJsonFile(budgetAlertsPath, entries.slice(0, BUDGET_ALERT_LIMIT));
}

async function readBudgetWebhookDeliveriesRaw() {
  const entries = await readJsonFile(budgetWebhookDeliveriesPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeBudgetWebhookDeliveriesRaw(entries) {
  await writeJsonFile(
    budgetWebhookDeliveriesPath,
    entries.slice(0, BUDGET_WEBHOOK_DELIVERY_LIMIT),
  );
}

async function readBudgetWebhookDebugRaw() {
  const entries = await readJsonFile(budgetWebhookDebugPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeBudgetWebhookDebugRaw(entries) {
  await writeJsonFile(
    budgetWebhookDebugPath,
    entries.slice(0, BUDGET_WEBHOOK_DEBUG_LIMIT),
  );
}

function budgetStrategySnapshot(settings) {
  const normalized = automationSettingsFromBody(settings ?? {}, DEFAULT_AUTOMATION_SETTINGS);
  const snapshot = {};
  for (const key of BUDGET_STRATEGY_KEYS) {
    snapshot[key] =
      key === "budgetDowngradeOrder"
        ? normalizeBudgetDowngradeOrder(normalized[key])
        : normalized[key];
  }
  return snapshot;
}

function budgetStrategyValueLabel(key, value) {
  if (key === "budgetDowngradeOrder") {
    return normalizeBudgetDowngradeOrder(value)
      .map((id) => BUDGET_STRATEGY_LABELS[id] ?? id)
      .join(" > ");
  }
  if (typeof value === "boolean") return value ? "开启" : "关闭";
  if (key === "budgetMonthlyLimitUsd" || key.startsWith("cost")) {
    return `$${Number(value || 0).toFixed(key === "budgetMonthlyLimitUsd" ? 0 : 3)}`;
  }
  if (key === "budgetAlertThresholdPercent" || key === "budgetAlertDominantCostPercent") {
    return `${Number(value || 0)}%`;
  }
  if (key === "budgetAlertFailedCallsThreshold") return `${Number(value || 0)} 次`;
  if (
    key === "publishSpacingMinutes" ||
    key === "accountFailureBackoffMinutes" ||
    key === "accountFailurePauseMinutes"
  ) {
    return `${Number(value || 0)} 分钟`;
  }
  if (
    key === "maxAttempts" ||
    key === "accountFailureTripCount" ||
    key === "publishBatchSize" ||
    key === "createBatchSize"
  ) {
    return `${Number(value || 0)} 次`;
  }
  if (key === "budgetAlertWebhookMinSeverity") {
    const severity = normalizeBudgetAlertSeverity(value);
    if (severity === "critical") return "严重";
    if (severity === "info") return "提示";
    return "提醒";
  }
  if (key === "budgetAlertWebhookPayloadTemplate") {
    const template = normalizeBudgetWebhookPayloadTemplate(value);
    return BUDGET_WEBHOOK_PAYLOAD_TEMPLATE_LABELS[template] ?? template;
  }
  return String(value ?? "");
}

function budgetStrategyChanges(before, after) {
  return BUDGET_STRATEGY_KEYS.flatMap((key) => {
    const previous = key === "budgetDowngradeOrder" ? normalizeBudgetDowngradeOrder(before[key]) : before[key];
    const next = key === "budgetDowngradeOrder" ? normalizeBudgetDowngradeOrder(after[key]) : after[key];
    if (JSON.stringify(previous) === JSON.stringify(next)) return [];
    return {
      id: key,
      label: BUDGET_STRATEGY_LABELS[key] ?? key,
      before: budgetStrategyValueLabel(key, previous),
      after: budgetStrategyValueLabel(key, next),
      detail: `${BUDGET_STRATEGY_LABELS[key] ?? key} 已更新。`,
    };
  });
}

function budgetStrategySummary(reason, changes) {
  const reasonLabel = BUDGET_STRATEGY_REASON_LABELS[reason] ?? "策略更新";
  if (changes.length === 0) return `${reasonLabel}：没有预算策略变化。`;
  const labels = changes.slice(0, 3).map((change) => change.label).join("、");
  const extra = changes.length > 3 ? ` 等 ${changes.length} 项` : "";
  return `${reasonLabel}：${labels}${extra}`;
}

function publicBudgetStrategyEntry(entry) {
  const changes = Array.isArray(entry.changes) ? entry.changes : [];
  return {
    id: cleanString(entry.id, 120),
    createdAt: cleanString(entry.createdAt, 40),
    reason: cleanString(entry.reason, 80),
    reasonLabel:
      BUDGET_STRATEGY_REASON_LABELS[entry.reason] ||
      cleanString(entry.reasonLabel, 80) ||
      "策略更新",
    summary: cleanString(entry.summary, 300),
    snapshot: entry.snapshot ?? {},
    afterSnapshot: entry.afterSnapshot ?? null,
    changes,
  };
}

async function appendBudgetStrategyHistory(reason, beforeSettings, afterSettings, options = {}) {
  const before = budgetStrategySnapshot(beforeSettings);
  const after = budgetStrategySnapshot(afterSettings);
  const changes = budgetStrategyChanges(before, after);
  if (!options.force && changes.length === 0) return null;
  const entries = await readBudgetStrategyHistoryRaw();
  const entry = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    reason,
    reasonLabel: BUDGET_STRATEGY_REASON_LABELS[reason] ?? "策略更新",
    summary: budgetStrategySummary(reason, changes),
    snapshot: before,
    afterSnapshot: after,
    changes,
  };
  await writeBudgetStrategyHistoryRaw([entry, ...entries]);
  return publicBudgetStrategyEntry(entry);
}

async function budgetStrategyHistoryBody() {
  const entries = await readBudgetStrategyHistoryRaw();
  return {
    entries: entries.map(publicBudgetStrategyEntry),
  };
}

function publicPublishSimulationEntry(entry) {
  return {
    id: cleanString(entry.id, 120),
    createdAt: cleanString(entry.createdAt, 40),
    generatedAt: cleanString(entry.generatedAt, 40),
    options: entry.options ?? {},
    summary: entry.summary ?? {},
    recommendations: Array.isArray(entry.recommendations)
      ? entry.recommendations.slice(0, 5)
      : [],
    accountStats: Array.isArray(entry.accountStats) ? entry.accountStats : [],
    events: Array.isArray(entry.events) ? entry.events.slice(0, 80) : [],
    blockedReasons: Array.isArray(entry.blockedReasons)
      ? entry.blockedReasons.slice(0, 12)
      : [],
  };
}

async function appendPublishSimulationHistory(result) {
  const entries = await readPublishSimulationHistoryRaw();
  const entry = {
    ...result,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  await writePublishSimulationHistoryRaw([entry, ...entries]);
  return publicPublishSimulationEntry(entry);
}

async function publishSimulationHistoryBody() {
  const entries = await readPublishSimulationHistoryRaw();
  return {
    entries: entries.map(publicPublishSimulationEntry),
  };
}

function publicCollectSourceRunEntry(entry) {
  const status =
    entry.status === "failed" || entry.status === "reset" ? entry.status : "success";
  const collected = clampNumber(entry.collected, 0, 0, 10000);
  const skipped = clampNumber(entry.skipped, 0, 0, 10000);
  const message = cleanString(entry.message, 500);
  const reason = collectSourceRunReason({ ...entry, status, collected, skipped, message });
  return {
    id: cleanString(entry.id, 120),
    createdAt: cleanString(entry.createdAt, 40),
    sourceId: cleanString(entry.sourceId, 120),
    sourceLabel: cleanString(entry.sourceLabel, 180),
    sourceUrl: cleanString(entry.sourceUrl, 1000),
    sourceType: entry.sourceType === "url" ? "url" : "rss",
    status,
    reason,
    reasonLabel: COLLECT_SOURCE_REASON_LABELS[reason] ?? COLLECT_SOURCE_REASON_LABELS.unknown_error,
    collected,
    skipped,
    durationMs: Number.isFinite(Number(entry.durationMs))
      ? Math.max(0, Math.round(Number(entry.durationMs)))
      : null,
    failureStreak: clampNumber(entry.failureStreak, 0, 0, 1000),
    tripped: Boolean(entry.tripped),
    message,
    itemTitles: Array.isArray(entry.itemTitles)
      ? entry.itemTitles.map((title) => cleanString(title, 180)).filter(Boolean).slice(0, 5)
      : [],
  };
}

function collectSourceRunReason(entry) {
  if (entry.status === "reset") return "reset";
  if (entry.status === "success") {
    if (entry.collected > 0) return "productive";
    if (entry.skipped > 0) return "duplicate_only";
    return "empty";
  }
  const message = cleanString(entry.message, 500).toLowerCase();
  if (message.includes("429") || message.includes("rate limit") || message.includes("too many")) {
    return "rate_limited";
  }
  if (
    message.includes("timeout") ||
    message.includes("abort") ||
    message.includes("econn") ||
    message.includes("enotfound") ||
    message.includes("network") ||
    message.includes("fetch failed")
  ) {
    return "network";
  }
  if (/\b[45]\d{2}\b/u.test(message) || message.includes("status code")) {
    return "http_error";
  }
  if (
    message.includes("invalid url") ||
    message.includes("only http") ||
    message.includes("protocol") ||
    message.includes("missing")
  ) {
    return "config";
  }
  if (
    message.includes("parse") ||
    message.includes("readability") ||
    message.includes("empty") ||
    message.includes("feed") ||
    message.includes("xml") ||
    message.includes("content")
  ) {
    return "parse_empty";
  }
  return "unknown_error";
}

async function appendCollectSourceRunHistory(entry) {
  const entries = await readCollectSourceRunsRaw();
  const nextEntry = publicCollectSourceRunEntry({
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  });
  await writeCollectSourceRunsRaw([nextEntry, ...entries]);
  return nextEntry;
}

async function collectSourceRunHistoryBody() {
  const entries = (await readCollectSourceRunsRaw()).map(publicCollectSourceRunEntry);
  const settings = await readAutomationSettingsRaw();
  const sourceById = new Map(settings.collectSources.map((source) => [source.id, source]));
  const bySource = new Map();
  const byDay = new Map();
  const byReason = new Map();
  for (const entry of entries) {
    const current =
      bySource.get(entry.sourceId) ?? {
        sourceId: entry.sourceId,
        sourceLabel: entry.sourceLabel,
        sourceUrl: entry.sourceUrl,
        sourceType: entry.sourceType,
        totalRuns: 0,
        successRuns: 0,
        failedRuns: 0,
        resetRuns: 0,
        collected: 0,
        skipped: 0,
        duplicateOnlyRuns: 0,
        emptyRuns: 0,
        reasonCounts: {},
        lastRunAt: "",
        lastStatus: "success",
        lastReason: "productive",
        lastReasonLabel: COLLECT_SOURCE_REASON_LABELS.productive,
        lastMessage: "",
      };
    current.totalRuns += 1;
    if (entry.status === "success") current.successRuns += 1;
    if (entry.status === "failed") current.failedRuns += 1;
    if (entry.status === "reset") current.resetRuns += 1;
    current.collected += entry.collected;
    current.skipped += entry.skipped;
    if (entry.reason === "duplicate_only") current.duplicateOnlyRuns += 1;
    if (entry.reason === "empty") current.emptyRuns += 1;
    current.reasonCounts[entry.reason] = (current.reasonCounts[entry.reason] ?? 0) + 1;
    const dayKey = localDayKey(entry.createdAt);
    const day =
      byDay.get(dayKey) ?? {
        day: dayKey,
        totalRuns: 0,
        successRuns: 0,
        failedRuns: 0,
        resetRuns: 0,
        collected: 0,
        skipped: 0,
        duplicateOnlyRuns: 0,
        emptyRuns: 0,
      };
    day.totalRuns += 1;
    if (entry.status === "success") day.successRuns += 1;
    if (entry.status === "failed") day.failedRuns += 1;
    if (entry.status === "reset") day.resetRuns += 1;
    day.collected += entry.collected;
    day.skipped += entry.skipped;
    if (entry.reason === "duplicate_only") day.duplicateOnlyRuns += 1;
    if (entry.reason === "empty") day.emptyRuns += 1;
    byDay.set(dayKey, day);
    const reason =
      byReason.get(entry.reason) ?? {
        reason: entry.reason,
        label: entry.reasonLabel,
        count: 0,
        sourceIds: new Set(),
      };
    reason.count += 1;
    if (entry.sourceId) reason.sourceIds.add(entry.sourceId);
    byReason.set(entry.reason, reason);
    if (!current.lastRunAt || new Date(entry.createdAt) > new Date(current.lastRunAt)) {
      current.lastRunAt = entry.createdAt;
      current.lastStatus = entry.status;
      current.lastReason = entry.reason;
      current.lastReasonLabel = entry.reasonLabel;
      current.lastMessage = entry.message;
      current.sourceLabel = entry.sourceLabel || current.sourceLabel;
      current.sourceUrl = entry.sourceUrl || current.sourceUrl;
    }
    bySource.set(entry.sourceId, current);
  }
  const summary = Array.from(bySource.values()).map((item) => ({
    ...item,
    successRate:
      item.successRuns + item.failedRuns > 0
        ? Math.round((item.successRuns / (item.successRuns + item.failedRuns)) * 100)
        : 0,
  }));
  const trend = Array.from(byDay.values())
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-14)
    .map((item) => ({
      ...item,
      successRate:
        item.successRuns + item.failedRuns > 0
          ? Math.round((item.successRuns / (item.successRuns + item.failedRuns)) * 100)
          : 0,
    }));
  const reasons = Array.from(byReason.values())
    .map((item) => ({
      reason: item.reason,
      label: item.label,
      count: item.count,
      sourceCount: item.sourceIds.size,
    }))
    .sort((a, b) => b.count - a.count);
  const recommendations = collectSourceRecommendations(summary, sourceById);
  return {
    entries,
    summary,
    trend,
    reasons,
    recommendations,
  };
}

function collectSourceRecommendations(summary, sourceById) {
  const recommendations = [];
  const push = (item) => {
    if (recommendations.some((current) => current.id === item.id)) return;
    recommendations.push({
      actionLabel:
        COLLECT_SOURCE_RECOMMENDATION_LABELS[item.kind] ??
        COLLECT_SOURCE_RECOMMENDATION_LABELS.inspect_source,
      ...item,
    });
  };

  for (const item of summary) {
    const source = sourceById.get(item.sourceId) ?? {};
    const measuredRuns = item.successRuns + item.failedRuns;
    const currentLimit = clampNumber(
      source.limit ?? DEFAULT_AUTOMATION_SETTINGS.rssLimit,
      DEFAULT_AUTOMATION_SETTINGS.rssLimit,
      1,
      20,
    );
    const duplicateRatio =
      item.collected + item.skipped > 0
        ? Math.round((item.skipped / (item.collected + item.skipped)) * 100)
        : 0;
    const productiveAverage =
      item.successRuns > 0 ? item.collected / Math.max(1, item.successRuns) : 0;
    const lastReason = item.lastReason;

    if (
      measuredRuns >= 3 &&
      (item.failedRuns >= 2 || item.successRate < 50) &&
      source.enabled !== false
    ) {
      push({
        id: `pause-${item.sourceId}`,
        severity: "error",
        kind: "pause_source",
        sourceId: item.sourceId,
        sourceLabel: item.sourceLabel,
        title: `停用观察「${item.sourceLabel}」`,
        detail: `近 ${measuredRuns} 次成功率 ${item.successRate}%，失败 ${item.failedRuns} 次，最后原因：${item.lastReasonLabel}。`,
        action: "先从自动采集中移除，避免 Worker 被坏源拖慢。",
        sourcePatch: { enabled: false },
      });
      continue;
    }

    if (
      item.collected === 0 &&
      (item.duplicateOnlyRuns >= 2 || item.emptyRuns >= 2) &&
      source.enabled !== false
    ) {
      push({
        id: `pause-low-yield-${item.sourceId}`,
        severity: "warn",
        kind: "pause_source",
        sourceId: item.sourceId,
        sourceLabel: item.sourceLabel,
        title: `低产出源建议暂停「${item.sourceLabel}」`,
        detail: `最近没有新增，重复 ${item.duplicateOnlyRuns} 次，空产出 ${item.emptyRuns} 次。`,
        action: "暂停后保留配置，后续可以手动恢复或换源。",
        sourcePatch: { enabled: false },
      });
      continue;
    }

    if (
      item.skipped >= Math.max(6, item.collected * 3) &&
      currentLimit > 1 &&
      source.enabled !== false
    ) {
      push({
        id: `reduce-limit-${item.sourceId}`,
        severity: "warn",
        kind: "reduce_limit",
        sourceId: item.sourceId,
        sourceLabel: item.sourceLabel,
        title: `降低采集条数「${item.sourceLabel}」`,
        detail: `跳过 ${item.skipped} 条，新增 ${item.collected} 条，重复占比约 ${duplicateRatio}%。`,
        action: `把单源条数从 ${currentLimit} 降到 ${Math.max(1, Math.ceil(currentLimit / 2))}，减少无效抓取。`,
        sourcePatch: { limit: Math.max(1, Math.ceil(currentLimit / 2)) },
      });
    }

    if (
      source.type === "rss" &&
      item.successRate >= 80 &&
      item.collected >= 5 &&
      productiveAverage >= currentLimit * 0.8 &&
      currentLimit < 20
    ) {
      push({
        id: `increase-limit-${item.sourceId}`,
        severity: "info",
        kind: "increase_limit",
        sourceId: item.sourceId,
        sourceLabel: item.sourceLabel,
        title: `提高优质源条数「${item.sourceLabel}」`,
        detail: `成功率 ${item.successRate}%，平均每次新增 ${productiveAverage.toFixed(1)} 条，接近当前上限 ${currentLimit}。`,
        action: `把单源条数提高到 ${Math.min(20, currentLimit + 2)}，优先扩大高质量来源。`,
        sourcePatch: { limit: Math.min(20, currentLimit + 2) },
      });
    }

    if (
      item.failedRuns > 0 &&
      ["rate_limited", "network", "http_error", "parse_empty", "config", "unknown_error"].includes(lastReason)
    ) {
      push({
        id: `inspect-${item.sourceId}-${lastReason}`,
        severity: lastReason === "config" ? "error" : "warn",
        kind: "inspect_source",
        sourceId: item.sourceId,
        sourceLabel: item.sourceLabel,
        title: `检查采集源「${item.sourceLabel}」`,
        detail: `最近失败原因：${item.lastReasonLabel}。${item.lastMessage || "建议检查链接、RSS 格式或站点访问稳定性。"}`,
        action:
          lastReason === "rate_limited"
            ? "降低采集频率或稍后重试。"
            : "检查 URL、RSS 内容格式或换一个更稳定的来源。",
      });
    }
  }

  const severityRank = { error: 0, warn: 1, info: 2 };
  return recommendations
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity])
    .slice(0, 8);
}

async function readAutomationLogRaw() {
  return readJsonFile(automationLogPath, []);
}

async function writeAutomationLogRaw(entries) {
  await writeJsonFile(automationLogPath, entries.slice(0, 500));
}

async function appendAutomationLog(entry) {
  const entries = await readAutomationLogRaw();
  const next = [
    {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...entry,
    },
    ...entries,
  ];
  await writeAutomationLogRaw(next);
  return next[0];
}

async function readContentRaw() {
  return readJsonFile(contentPath, []);
}

async function writeContentRaw(items) {
  await writeJsonFile(contentPath, items);
}

async function readQueueRaw() {
  return readJsonFile(queuePath, []);
}

async function writeQueueRaw(jobs) {
  await writeJsonFile(queuePath, jobs);
}

async function readPublishLogRaw() {
  return readJsonFile(publishLogPath, []);
}

async function writePublishLogRaw(entries) {
  await writeJsonFile(publishLogPath, entries.slice(0, 1000));
}

async function appendPublishLog(entry) {
  const entries = await readPublishLogRaw();
  const knowledgeCitations = sanitizeKnowledgeCitations(entry.knowledgeCitations);
  const { knowledgeCitations: _knowledgeCitations, ...rest } = entry;
  const next = [
    {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...rest,
      ...(knowledgeCitations.length > 0 ? { knowledgeCitations } : {}),
    },
    ...entries,
  ];
  await writePublishLogRaw(next);
  return next[0];
}

async function readApiCostLogRaw() {
  const entries = await readJsonFile(apiCostLogPath, []);
  return Array.isArray(entries) ? entries : [];
}

async function writeApiCostLogRaw(entries) {
  await writeJsonFile(apiCostLogPath, entries.slice(0, API_COST_LOG_LIMIT));
}

function costOperationLabel(operation) {
  return COST_OPERATION_LABELS[operation] ?? cleanString(operation, 80) ?? "API 调用";
}

function aiCostOperationForSlot(slot) {
  const normalizedSlot = normalizeAiSlot(slot);
  if (normalizedSlot === "collector") return "ai_collect_screen";
  if (normalizedSlot === "translator") return "ai_translate";
  if (normalizedSlot === "image") return "ai_image_prompt";
  if (normalizedSlot === "creator") return "ai_create_article";
  if (normalizedSlot === "publisher") return "ai_publish_plan";
  return "ai_rewrite";
}

function costUnitForOperation(operation, settings) {
  if (operation === "collect_source") return Number(settings.costCollectSourceUsd) || 0;
  if (operation === "ai_image_prompt") return Number(settings.costImagePromptUsd) || 0;
  if (operation === "ai_cover_image") return Number(settings.costCoverImageUsd) || 0;
  if (
    operation === "publish_post" ||
    operation === "publish_post_update" ||
    operation === "publish_post_delete" ||
    operation === "upload_cover" ||
    operation === "upload_cover_delete"
  ) {
    return Number(settings.costPublishCallUsd) || 0;
  }
  if (operation === "ai_health_check") return 0;
  return Number(settings.costCreateArticleUsd) || 0;
}

function costForOperation(operation, settings, units = 1) {
  const unitCost = Math.max(0, costUnitForOperation(operation, settings));
  const count = Math.max(1, Number(units) || 1);
  return Number((unitCost * count).toFixed(6));
}

function localMonthKey(iso) {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
  }).format(date);
}

function publicApiCostEntry(entry) {
  const operation = cleanString(entry.operation, 80) || "api_call";
  return {
    id: cleanString(entry.id, 120) || crypto.randomUUID(),
    createdAt: cleanString(entry.createdAt, 40) || new Date().toISOString(),
    operation,
    operationLabel: cleanString(entry.operationLabel, 80) || costOperationLabel(operation),
    label: cleanString(entry.label, 180) || costOperationLabel(operation),
    status: entry.status === "failed" ? "failed" : "success",
    provider: cleanString(entry.provider, 80),
    model: cleanString(entry.model, 160),
    slot: VALID_AI_SLOTS.has(entry.slot) ? entry.slot : "",
    profileLabel: cleanString(entry.profileLabel, 120),
    units: Math.max(1, Number(entry.units) || 1),
    costUsd: Math.max(0, Number(entry.costUsd) || 0),
    durationMs: Number.isFinite(Number(entry.durationMs))
      ? Math.max(0, Math.round(Number(entry.durationMs)))
      : null,
    itemTitle: cleanString(entry.itemTitle, 240),
    accountLabel: cleanString(entry.accountLabel, 120),
    message: cleanString(entry.message, 500),
  };
}

function apiCostSummary(entries) {
  const todayKey = localDayKey();
  const monthKey = localMonthKey();
  const byOperation = new Map();
  const summary = {
    todayCostUsd: 0,
    monthCostUsd: 0,
    totalCostUsd: 0,
    todayCalls: 0,
    monthCalls: 0,
    totalCalls: entries.length,
    failedCalls: 0,
    byOperation: [],
  };

  for (const rawEntry of entries) {
    const entry = publicApiCostEntry(rawEntry);
    const costUsd = Math.max(0, Number(entry.costUsd) || 0);
    summary.totalCostUsd += costUsd;
    if (entry.status === "failed") summary.failedCalls += 1;
    if (localDayKey(entry.createdAt) === todayKey) {
      summary.todayCalls += 1;
      summary.todayCostUsd += costUsd;
    }
    if (localMonthKey(entry.createdAt) === monthKey) {
      summary.monthCalls += 1;
      summary.monthCostUsd += costUsd;
    }
    const current =
      byOperation.get(entry.operation) ?? {
        operation: entry.operation,
        label: entry.operationLabel,
        calls: 0,
        costUsd: 0,
        failedCalls: 0,
      };
    current.calls += 1;
    current.costUsd += costUsd;
    if (entry.status === "failed") current.failedCalls += 1;
    byOperation.set(entry.operation, current);
  }

  summary.todayCostUsd = Number(summary.todayCostUsd.toFixed(6));
  summary.monthCostUsd = Number(summary.monthCostUsd.toFixed(6));
  summary.totalCostUsd = Number(summary.totalCostUsd.toFixed(6));
  summary.byOperation = Array.from(byOperation.values())
    .map((item) => ({ ...item, costUsd: Number(item.costUsd.toFixed(6)) }))
    .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
  return summary;
}

function budgetStatusFromSummary(settings, summary) {
  const monthlyLimitUsd = Math.max(
    0,
    Number(settings.budgetMonthlyLimitUsd ?? DEFAULT_AUTOMATION_SETTINGS.budgetMonthlyLimitUsd) || 0,
  );
  const alertThresholdPercent = clampNumber(
    settings.budgetAlertThresholdPercent,
    DEFAULT_AUTOMATION_SETTINGS.budgetAlertThresholdPercent,
    1,
    100,
  );
  const monthlyCostUsd = Math.max(0, Number(summary.monthCostUsd) || 0);
  const usedPercent =
    monthlyLimitUsd > 0 ? Math.round((monthlyCostUsd / monthlyLimitUsd) * 100) : 0;
  const remainingUsd =
    monthlyLimitUsd > 0
      ? Number((monthlyLimitUsd - monthlyCostUsd).toFixed(6))
      : null;
  const status =
    monthlyLimitUsd <= 0
      ? "disabled"
      : monthlyCostUsd >= monthlyLimitUsd
        ? "over"
        : usedPercent >= alertThresholdPercent
          ? "warn"
          : "ok";
  const message =
    status === "disabled"
      ? "未设置月预算，Worker 不会因成本自动暂停。"
      : status === "over"
        ? `本月真实成本 $${monthlyCostUsd.toFixed(2)} 已达到月预算 $${monthlyLimitUsd.toFixed(2)}，Worker 将自动暂停。`
        : status === "warn"
          ? `本月真实成本 $${monthlyCostUsd.toFixed(2)} 已达到预算的 ${usedPercent}%，超过 ${alertThresholdPercent}% 预警线。`
          : `本月真实成本 $${monthlyCostUsd.toFixed(2)}，预算占用 ${usedPercent}%。`;
  return {
    status,
    shouldPause: status === "over",
    monthlyCostUsd: Number(monthlyCostUsd.toFixed(6)),
    monthlyLimitUsd,
    remainingUsd,
    usedPercent,
    alertThresholdPercent,
    message,
  };
}

function projectedBudgetStatus(settings, projectedMonthlyCostUsd) {
  const status = budgetStatusFromSummary(settings, {
    monthCostUsd: projectedMonthlyCostUsd,
  });
  const monthlyLimitUsd = Number(status.monthlyLimitUsd) || 0;
  const projected = Number(status.monthlyCostUsd) || 0;
  const message =
    status.status === "disabled"
      ? `跑完本轮后预计本月成本 $${projected.toFixed(2)}；未设置月预算。`
      : status.status === "over"
        ? `跑完本轮后预计本月成本 $${projected.toFixed(2)}，超过月预算 $${monthlyLimitUsd.toFixed(2)}。`
        : status.status === "warn"
          ? `跑完本轮后预计本月成本 $${projected.toFixed(2)}，达到预算的 ${status.usedPercent}%。`
          : `跑完本轮后预计本月成本 $${projected.toFixed(2)}，预算占用 ${status.usedPercent}%。`;
  return { ...status, message };
}

function publicBudgetAlert(entry) {
  const status = VALID_BUDGET_ALERT_STATUSES.has(entry.status)
    ? entry.status
    : "unread";
  const severity = VALID_BUDGET_ALERT_SEVERITIES.has(entry.severity)
    ? entry.severity
    : "warn";
  return {
    id: cleanString(entry.id, 120) || crypto.randomUUID(),
    key: cleanString(entry.key, 160),
    type: cleanString(entry.type, 80) || "budget_alert",
    severity,
    status,
    title: cleanString(entry.title, 160) || "预算提醒",
    message: cleanString(entry.message, 800),
    actionLabel: cleanString(entry.actionLabel, 120),
    source: cleanString(entry.source, 80) || "budget-monitor",
    createdAt: cleanString(entry.createdAt, 40) || new Date().toISOString(),
    updatedAt: cleanString(entry.updatedAt, 40) || cleanString(entry.createdAt, 40) || new Date().toISOString(),
    readAt: cleanString(entry.readAt, 40),
    resolvedAt: cleanString(entry.resolvedAt, 40),
    summary: entry.summary && typeof entry.summary === "object" ? entry.summary : {},
  };
}

function budgetAlertSummary(entries) {
  const publicEntries = entries.map(publicBudgetAlert);
  return {
    total: publicEntries.length,
    active: publicEntries.filter((entry) => entry.status !== "resolved").length,
    unread: publicEntries.filter((entry) => entry.status === "unread").length,
    critical: publicEntries.filter(
      (entry) => entry.status !== "resolved" && entry.severity === "critical",
    ).length,
    warn: publicEntries.filter(
      (entry) => entry.status !== "resolved" && entry.severity === "warn",
    ).length,
    resolved: publicEntries.filter((entry) => entry.status === "resolved").length,
  };
}

function budgetAlertCandidate({
  key,
  type,
  severity = "warn",
  title,
  message,
  actionLabel,
  source = "budget-monitor",
  summary = {},
}) {
  return {
    key: cleanString(key, 160),
    type: cleanString(type, 80) || "budget_alert",
    severity: VALID_BUDGET_ALERT_SEVERITIES.has(severity) ? severity : "warn",
    title: cleanString(title, 160) || "预算提醒",
    message: cleanString(message, 800),
    actionLabel: cleanString(actionLabel, 120),
    source: cleanString(source, 80) || "budget-monitor",
    summary,
  };
}

function budgetAlertSeverityRank(severity) {
  if (severity === "critical") return 3;
  if (severity === "warn") return 2;
  return 1;
}

function budgetAlertSeverityLabel(severity) {
  if (severity === "critical") return "严重";
  if (severity === "info") return "提示";
  return "提醒";
}

function displayWebhookUrl(value) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}${url.search ? "?..." : ""}`;
  } catch {
    return "";
  }
}

function nextBudgetWebhookRetryAt(attempts, now = Date.now()) {
  const index = Math.max(0, Math.min(attempts - 1, BUDGET_WEBHOOK_RETRY_DELAYS_MS.length - 1));
  return new Date(now + BUDGET_WEBHOOK_RETRY_DELAYS_MS[index]).toISOString();
}

function budgetWebhookDeliverySource(entry) {
  const event = cleanString(entry.event, 80);
  const alert = entry.alert && typeof entry.alert === "object" ? entry.alert : {};
  const alertSource = cleanString(entry.alertSource ?? alert.source, 80);
  const alertType = cleanString(entry.alertType ?? alert.type, 80);
  if (
    alertSource === "task-repair-monitor" ||
    event.startsWith("task_repair.") ||
    alertType.startsWith("task_repair_")
  ) {
    return "task_repair";
  }
  if (event === "budget_alert.test" || alertType === "webhook_test") {
    return "test";
  }
  return "budget";
}

function normalizeBudgetWebhookDeliverySourceFilter(value) {
  const source = cleanString(value, 40);
  return ["budget", "task_repair", "test"].includes(source) ? source : "all";
}

function budgetWebhookDeliveryFailure(entry) {
  const status = VALID_BUDGET_WEBHOOK_DELIVERY_STATUSES.has(entry.status)
    ? entry.status
    : "pending";
  const message = cleanString(entry.message, 500);
  const url = cleanString(entry.url, 200);
  const responseStatus = Number.isFinite(Number(entry.responseStatus))
    ? Math.max(0, Math.round(Number(entry.responseStatus)))
    : null;
  if (status === "success") {
    return {
      kind: "none",
      label: "投递成功",
      hint: "无需处理。",
    };
  }
  if (status === "pending") {
    return {
      kind: "pending",
      label: "等待投递",
      hint: "投递任务尚未执行，可稍后刷新。",
    };
  }
  if (status === "skipped") {
    return {
      kind: "skipped",
      label: "规则跳过",
      hint: "检查 Webhook 是否启用、最小级别和 resolved 推送开关。",
    };
  }
  if (!url) {
    return {
      kind: "missing_url",
      label: "未配置 URL",
      hint: "在 Webhook 配置里填写可访问的目标地址后再重试。",
    };
  }
  if (responseStatus >= 400 && responseStatus < 500) {
    return {
      kind: "http_4xx",
      label: "HTTP 4xx",
      hint: "检查目标地址、鉴权签名、机器人 token 或 payload 字段映射。",
    };
  }
  if (responseStatus >= 500) {
    return {
      kind: "http_5xx",
      label: "HTTP 5xx",
      hint: "目标服务返回服务端错误，建议稍后重试或检查接收端日志。",
    };
  }
  if (/timeout|abort|timed out/i.test(message)) {
    return {
      kind: "timeout",
      label: "请求超时",
      hint: "目标服务响应太慢或网络链路不稳定，建议检查接收端可用性。",
    };
  }
  if (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|network|socket/i.test(message)) {
    return {
      kind: "network",
      label: "网络错误",
      hint: "检查本机网络、代理、防火墙和目标域名解析。",
    };
  }
  return {
    kind: "unknown",
    label: "未知失败",
    hint: "查看响应预览和接收端日志，必要时用测试事件复现。",
  };
}

function publicBudgetWebhookDelivery(entry) {
  const status = VALID_BUDGET_WEBHOOK_DELIVERY_STATUSES.has(entry.status)
    ? entry.status
    : "pending";
  const attempts = Math.max(0, Number(entry.attempts) || 0);
  const alert = entry.alert && typeof entry.alert === "object" ? entry.alert : {};
  const failure = budgetWebhookDeliveryFailure({ ...entry, status });
  return {
    id: cleanString(entry.id, 120) || crypto.randomUUID(),
    event: cleanString(entry.event, 80) || "budget_alert.created",
    alertId: cleanString(entry.alertId, 120),
    alertKey: cleanString(entry.alertKey, 160),
    alertTitle: cleanString(entry.alertTitle, 160) || "预算提醒",
    alertType: cleanString(entry.alertType ?? alert.type, 80),
    alertSource: cleanString(entry.alertSource ?? alert.source, 80),
    source: budgetWebhookDeliverySource(entry),
    severity: normalizeBudgetAlertSeverity(entry.severity, "warn"),
    status,
    attempts,
    maxAttempts: BUDGET_WEBHOOK_MAX_ATTEMPTS,
    retryable: status === "failed" && attempts < BUDGET_WEBHOOK_MAX_ATTEMPTS,
    nextRetryAt: cleanString(entry.nextRetryAt, 40),
    url: cleanString(entry.url, 200),
    responseStatus: Number.isFinite(Number(entry.responseStatus))
      ? Math.max(0, Math.round(Number(entry.responseStatus)))
      : null,
    durationMs: Number.isFinite(Number(entry.durationMs))
      ? Math.max(0, Math.round(Number(entry.durationMs)))
      : null,
    message: cleanString(entry.message, 500),
    failureKind: failure.kind,
    failureLabel: failure.label,
    failureHint: failure.hint,
    createdAt: cleanString(entry.createdAt, 40) || new Date().toISOString(),
    updatedAt: cleanString(entry.updatedAt, 40) || cleanString(entry.createdAt, 40) || new Date().toISOString(),
    lastAttemptAt: cleanString(entry.lastAttemptAt, 40),
  };
}

function budgetWebhookDeliverySummary(entries) {
  const publicEntries = entries.map(publicBudgetWebhookDelivery);
  const failureReasonMap = new Map();
  for (const entry of publicEntries) {
    if (entry.failureKind === "none" || entry.failureKind === "pending") continue;
    const current = failureReasonMap.get(entry.failureKind) ?? {
      kind: entry.failureKind,
      label: entry.failureLabel,
      hint: entry.failureHint,
      count: 0,
      retryable: 0,
    };
    current.count += 1;
    if (entry.retryable) current.retryable += 1;
    failureReasonMap.set(entry.failureKind, current);
  }
  return {
    total: publicEntries.length,
    success: publicEntries.filter((entry) => entry.status === "success").length,
    failed: publicEntries.filter((entry) => entry.status === "failed").length,
    retryable: publicEntries.filter((entry) => entry.retryable).length,
    skipped: publicEntries.filter((entry) => entry.status === "skipped").length,
    pending: publicEntries.filter((entry) => entry.status === "pending").length,
    budget: publicEntries.filter((entry) => entry.source === "budget").length,
    taskRepair: publicEntries.filter((entry) => entry.source === "task_repair").length,
    test: publicEntries.filter((entry) => entry.source === "test").length,
    failureReasons: Array.from(failureReasonMap.values()).sort(
      (first, second) => second.count - first.count || second.retryable - first.retryable,
    ),
  };
}

function shouldSendBudgetAlertWebhook(settings, alert, event, options = {}) {
  return !budgetAlertWebhookBlockedReason(settings, alert, event, options);
}

function budgetAlertWebhookBlockedReason(settings, alert, event, options = {}) {
  if (!options.force && !settings.budgetAlertWebhookEnabled) {
    return "Webhook 未启用，真实告警不会发送。";
  }
  if (!settings.budgetAlertWebhookUrl) {
    return "未填写 Webhook URL，真实请求无法发送。";
  }
  if (event === "budget_alert.resolved" && !settings.budgetAlertWebhookOnResolved) {
    return "处理完成推送未启用，resolved 事件会被拦截。";
  }
  if (event === "budget_alert.created" || event.startsWith("task_repair.")) {
    const minSeverity = normalizeBudgetAlertSeverity(
      settings.budgetAlertWebhookMinSeverity,
      DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookMinSeverity,
    );
    if (budgetAlertSeverityRank(alert.severity) < budgetAlertSeverityRank(minSeverity)) {
      return `告警级别为${budgetAlertSeverityLabel(alert.severity)}，低于当前最小级别${budgetAlertSeverityLabel(minSeverity)}。`;
    }
  }
  return "";
}

function budgetAlertWebhookSeverityText(severity) {
  return budgetAlertSeverityLabel(severity);
}

function escapeSlackText(value) {
  return cleanString(value, 1200)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function setWebhookPayloadField(target, path, value) {
  const normalized = normalizeWebhookFieldPath(path, "");
  if (!normalized) return;
  const parts = normalized.split(".");
  let cursor = target;
  for (const part of parts.slice(0, -1)) {
    if (
      !Object.prototype.hasOwnProperty.call(cursor, part) ||
      cursor[part] === null ||
      typeof cursor[part] !== "object" ||
      Array.isArray(cursor[part])
    ) {
      cursor[part] = {};
    }
    cursor = cursor[part];
  }
  cursor[parts.at(-1)] = value;
}

function budgetAlertWebhookPayload(settings, alert, event, generatedAt) {
  const template = normalizeBudgetWebhookPayloadTemplate(
    settings.budgetAlertWebhookPayloadTemplate,
    DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookPayloadTemplate,
  );
  const title = cleanString(alert.title, 160) || "预算提醒";
  const message = cleanString(alert.message, 800);
  const severityText = budgetAlertWebhookSeverityText(alert.severity);
  const line = `${severityText}：${title}${message ? `\n${message}` : ""}`;

  if (template === "slack") {
    return {
      text: line,
      blocks: [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: `*${escapeSlackText(severityText)}：${escapeSlackText(title)}*${
              message ? `\n${escapeSlackText(message)}` : ""
            }`,
          },
        },
        {
          type: "context",
          elements: [
            {
              type: "mrkdwn",
              text: `event: ${escapeSlackText(event)} · ${escapeSlackText(generatedAt)}`,
            },
          ],
        },
      ],
    };
  }

  if (template === "feishu") {
    return {
      msg_type: "text",
      content: {
        text: `${line}\n事件：${event}\n时间：${generatedAt}`,
      },
    };
  }

  if (template === "custom") {
    const payload = {
      _app: {
        name: "Gainbrief Publisher",
        source: "local",
      },
      _alert: alert,
    };
    setWebhookPayloadField(
      payload,
      settings.budgetAlertWebhookFieldEvent,
      event,
    );
    setWebhookPayloadField(
      payload,
      settings.budgetAlertWebhookFieldTitle,
      title,
    );
    setWebhookPayloadField(
      payload,
      settings.budgetAlertWebhookFieldMessage,
      message,
    );
    setWebhookPayloadField(
      payload,
      settings.budgetAlertWebhookFieldSeverity,
      alert.severity,
    );
    setWebhookPayloadField(
      payload,
      settings.budgetAlertWebhookFieldTime,
      generatedAt,
    );
    return payload;
  }

  return {
    event,
    generatedAt,
    app: {
      name: "Gainbrief Publisher",
      source: "local",
    },
    alert,
  };
}

function budgetAlertWebhookRequest(
  settings,
  alert,
  event,
  generatedAt = new Date().toISOString(),
  options = {},
) {
  const template = normalizeBudgetWebhookPayloadTemplate(
    settings.budgetAlertWebhookPayloadTemplate,
    DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookPayloadTemplate,
  );
  const payload = budgetAlertWebhookPayload(settings, alert, event, generatedAt);
  const body = JSON.stringify(payload);
  const headers = {
    "content-type": "application/json",
    "user-agent": "Gainbrief-Publisher-Webhook/1.0",
    "x-gainbrief-event": event,
  };
  const deliveryId = cleanString(options.deliveryId, 120);
  if (deliveryId) {
    headers["x-gainbrief-delivery-id"] = deliveryId;
  }
  const secret = cleanString(settings.budgetAlertWebhookSecret, 500);
  if (secret) {
    const signature = crypto
      .createHmac("sha256", secret)
      .update(body)
      .digest("hex");
    headers["x-gainbrief-signature"] = `sha256=${signature}`;
  }
  return {
    template,
    generatedAt,
    payload,
    body,
    headers,
    hasSignature: Boolean(secret),
    bodyBytes: Buffer.byteLength(body, "utf8"),
  };
}

function publicBudgetWebhookHeaders(headers) {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      key === "x-gainbrief-signature" ? "sha256=已生成（预览隐藏）" : value,
    ]),
  );
}

function publicWebhookDebugHeaders(headers) {
  const hiddenHeaders = new Set([
    "authorization",
    "cookie",
    "x-gainbrief-signature",
  ]);
  return Object.fromEntries(
    Object.entries(headers ?? {})
      .filter(([key]) => key)
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, value]) => {
        const normalizedKey = key.toLowerCase();
        const text = Array.isArray(value) ? value.join(", ") : String(value ?? "");
        return [
          normalizedKey,
          hiddenHeaders.has(normalizedKey) ? "已收到（隐藏）" : cleanString(text, 500),
        ];
      }),
  );
}

function budgetWebhookDebugReceiverUrl() {
  return `http://127.0.0.1:${PORT}/api/automation/webhook-debug/receiver`;
}

function publicBudgetWebhookDebugEntry(entry) {
  return {
    id: cleanString(entry.id, 80),
    receivedAt: cleanString(entry.receivedAt, 80),
    method: cleanString(entry.method, 20) || "POST",
    event: cleanString(entry.event, 100),
    deliveryId: cleanString(entry.deliveryId, 120),
    contentType: cleanString(entry.contentType, 200),
    userAgent: cleanString(entry.userAgent, 300),
    hasSignature: Boolean(entry.hasSignature),
    bodyBytes: Number(entry.bodyBytes) || 0,
    bodyPreview: cleanString(entry.bodyPreview, 12000),
    headers: publicWebhookDebugHeaders(entry.headers),
    remoteAddress: cleanString(entry.remoteAddress, 120),
  };
}

async function budgetWebhookDebugBody() {
  const entries = (await readBudgetWebhookDebugRaw())
    .map(publicBudgetWebhookDebugEntry)
    .sort((first, second) => (
      new Date(second.receivedAt).getTime() - new Date(first.receivedAt).getTime()
    ));
  return {
    generatedAt: new Date().toISOString(),
    receiverUrl: budgetWebhookDebugReceiverUrl(),
    receiverPath: "/api/automation/webhook-debug/receiver",
    summary: {
      total: entries.length,
      signed: entries.filter((entry) => entry.hasSignature).length,
      lastReceivedAt: entries[0]?.receivedAt ?? "",
    },
    entries,
  };
}

async function recordBudgetWebhookDebugRequest(request) {
  const bodyPreview = cleanString(
    JSON.stringify(request.body ?? null, null, 2),
    12000,
  );
  const entry = {
    id: crypto.randomUUID(),
    receivedAt: new Date().toISOString(),
    method: request.method,
    event: cleanString(request.get("x-gainbrief-event"), 100),
    deliveryId: cleanString(request.get("x-gainbrief-delivery-id"), 120),
    contentType: cleanString(request.get("content-type"), 200),
    userAgent: cleanString(request.get("user-agent"), 300),
    hasSignature: Boolean(request.get("x-gainbrief-signature")),
    bodyBytes: Buffer.byteLength(bodyPreview, "utf8"),
    bodyPreview,
    headers: publicWebhookDebugHeaders(request.headers),
    remoteAddress: cleanString(request.ip, 120),
  };
  const entries = await readBudgetWebhookDebugRaw();
  await writeBudgetWebhookDebugRaw([entry, ...entries]);
  return publicBudgetWebhookDebugEntry(entry);
}

function budgetAlertWebhookPreviewBody(settings, alert, event) {
  const publicAlert = publicBudgetAlert(alert);
  const request = budgetAlertWebhookRequest(settings, publicAlert, event);
  const blockedReason = budgetAlertWebhookBlockedReason(
    settings,
    publicAlert,
    event,
  );
  return {
    ok: true,
    previewedAt: new Date().toISOString(),
    template: request.template,
    event,
    generatedAt: request.generatedAt,
    destination: displayWebhookUrl(settings.budgetAlertWebhookUrl),
    wouldSend: !blockedReason,
    blockedReason,
    hasSignature: request.hasSignature,
    headers: publicBudgetWebhookHeaders(request.headers),
    payload: request.payload,
    body: JSON.stringify(request.payload, null, 2),
    bodyBytes: request.bodyBytes,
  };
}

function budgetWebhookSampleAlertFromBody(body, settings, event, kind) {
  const sampleAlert = body?.alert ?? {};
  const now = new Date().toISOString();
  const isResolved = event === "budget_alert.resolved";
  const isTest = event === "budget_alert.test";
  const repairSampleByEvent = {
    "task_repair.overdue": {
      type: "task_repair_overdue",
      severity: "warn",
      title: "修复任务已逾期",
      message: "2 个修复任务已超过 SLA，建议先批量接手或延期，并补充处理备注。",
      actionLabel: "打开任务页处理逾期修复",
      summary: {
        repair: {
          count: 2,
          taskIds: ["task-demo-overdue-1", "task-demo-overdue-2"],
          taskNames: ["宏观日报封面修复", "API 发布重试修复"],
        },
      },
    },
    "task_repair.repeated_snooze": {
      type: "task_repair_repeated_snooze",
      severity: "critical",
      title: "修复任务反复延期",
      message: "1 个修复任务已延期 2 次以上，建议升级处理、暂停相关策略或拆分问题。",
      actionLabel: "打开任务页处理反复延期",
      summary: {
        repair: {
          count: 1,
          taskIds: ["task-demo-snooze-1"],
          taskNames: ["连续发布失败修复"],
        },
      },
    },
    "task_repair.batch_ignored": {
      type: "task_repair_batch_ignored",
      severity: "info",
      title: "修复任务已批量忽略",
      message: "今天有 3 个反复延期修复任务被批量忽略，建议确认备注里保留关闭依据。",
      actionLabel: "查看修复处理记录",
      summary: {
        repair: {
          count: 3,
          taskIds: ["task-demo-ignore-1", "task-demo-ignore-2", "task-demo-ignore-3"],
          taskNames: ["旧 RSS 源修复", "过期草稿修复", "低优先级封面修复"],
        },
      },
    },
  };
  const repairSample = repairSampleByEvent[event];
  const titleFallback = repairSample
    ? repairSample.title
    : isResolved
      ? "Webhook 告警已处理"
      : isTest
        ? "Webhook 测试告警"
        : "Webhook 新告警";
  const messageFallback = repairSample
    ? repairSample.message
    : isResolved
      ? "这是一条处理完成事件样例，用于验证 resolved 事件的 Payload 与规则。"
      : isTest
        ? "这是一条测试事件样例，用于验证通知渠道、模板和字段映射。"
        : "这是一条新告警事件样例，用于检查 Payload 模板、字段映射和签名 headers。";
  return publicBudgetAlert({
    id: kind,
    key: `webhook-${kind}`,
    type: repairSample?.type ?? (isTest ? "webhook_test" : isResolved ? "webhook_resolved" : "webhook_created"),
    severity: normalizeBudgetAlertSeverity(
      sampleAlert.severity ?? body?.severity,
      repairSample?.severity ?? settings.budgetAlertWebhookMinSeverity,
    ),
    status: isResolved ? "resolved" : "unread",
    title: cleanString(sampleAlert.title, 160) || titleFallback,
    message: cleanString(sampleAlert.message, 800) || messageFallback,
    actionLabel: repairSample?.actionLabel ?? (kind === "test" ? "测试推送" : "预览 Payload"),
    source: repairSample ? "task-repair-monitor" : "budget-monitor",
    createdAt: now,
    updatedAt: now,
    resolvedAt: isResolved ? now : "",
    summary: {
      ...(repairSample?.summary ?? {}),
      [kind]: true,
      event,
      template: settings.budgetAlertWebhookPayloadTemplate,
    },
  });
}

async function sendBudgetAlertWebhook(settings, alert, event, options = {}) {
  const publicAlert = publicBudgetAlert(alert);
  if (!shouldSendBudgetAlertWebhook(settings, publicAlert, event, options)) {
    return { ok: true, skipped: true, message: "Webhook 未启用或级别未达到阈值。" };
  }
  const request = budgetAlertWebhookRequest(
    settings,
    publicAlert,
    event,
    new Date().toISOString(),
    { deliveryId: options.deliveryId },
  );
  const startedAt = Date.now();
  const response = await fetch(settings.budgetAlertWebhookUrl, {
    method: "POST",
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const text = await response.text();
  const message = `${response.status} ${response.statusText}${
    text ? ` · ${cleanString(text, 200)}` : ""
  }`;
  if (!response.ok) {
    throw new Error(`Webhook 推送失败：${message}`);
  }
  return {
    ok: true,
    skipped: false,
    status: response.status,
    durationMs: Date.now() - startedAt,
    message,
  };
}

async function safeSendBudgetAlertWebhook(settings, alert, event) {
  return recordBudgetWebhookDelivery(settings, alert, event);
}

async function upsertBudgetWebhookDelivery(entry) {
  const entries = await readBudgetWebhookDeliveriesRaw();
  const index = entries.findIndex((item) => item.id === entry.id);
  const nextEntries =
    index === -1
      ? [entry, ...entries]
      : entries.map((item, itemIndex) => (itemIndex === index ? entry : item));
  await writeBudgetWebhookDeliveriesRaw(nextEntries);
  return publicBudgetWebhookDelivery(entry);
}

async function attemptBudgetWebhookDelivery(delivery, settings, options = {}) {
  const current = {
    ...delivery,
    attempts: Math.max(0, Number(delivery.attempts) || 0),
  };
  const now = Date.now();
  const attemptNumber = current.attempts + 1;
  const startedAt = new Date(now).toISOString();
  const alert = current.alert ?? {
    id: current.alertId,
    key: current.alertKey,
    title: current.alertTitle,
    severity: current.severity,
    status: "unread",
    message: current.message,
    source: "budget-monitor",
    createdAt: current.createdAt,
    updatedAt: current.updatedAt,
  };

  try {
    const result = await sendBudgetAlertWebhook(
      settings,
      alert,
      current.event,
      { force: true, deliveryId: current.id },
    );
    const status = result.skipped ? "skipped" : "success";
    return upsertBudgetWebhookDelivery({
      ...current,
      status,
      attempts: attemptNumber,
      nextRetryAt: "",
      responseStatus: result.status ?? null,
      durationMs: result.durationMs ?? null,
      message: result.message,
      updatedAt: new Date().toISOString(),
      lastAttemptAt: startedAt,
    });
  } catch (error) {
    const retryable = attemptNumber < BUDGET_WEBHOOK_MAX_ATTEMPTS;
    return upsertBudgetWebhookDelivery({
      ...current,
      status: "failed",
      attempts: attemptNumber,
      nextRetryAt: retryable ? nextBudgetWebhookRetryAt(attemptNumber, now) : "",
      responseStatus: null,
      durationMs: null,
      message: error instanceof Error ? error.message : String(error),
      updatedAt: new Date().toISOString(),
      lastAttemptAt: startedAt,
    });
  }
}

async function recordBudgetWebhookDelivery(settings, alert, event, options = {}) {
  const publicAlert = publicBudgetAlert(alert);
  if (!shouldSendBudgetAlertWebhook(settings, publicAlert, event, options)) {
    return { ok: true, skipped: true, message: "Webhook 未启用或级别未达到阈值。" };
  }
  const now = new Date().toISOString();
  const delivery = {
    id: crypto.randomUUID(),
    event,
    alertId: publicAlert.id,
    alertKey: publicAlert.key,
    alertTitle: publicAlert.title,
    alertType: publicAlert.type,
    alertSource: publicAlert.source,
    severity: publicAlert.severity,
    status: "pending",
    attempts: 0,
    maxAttempts: BUDGET_WEBHOOK_MAX_ATTEMPTS,
    nextRetryAt: "",
    url: displayWebhookUrl(settings.budgetAlertWebhookUrl),
    responseStatus: null,
    durationMs: null,
    message: "等待投递",
    createdAt: now,
    updatedAt: now,
    lastAttemptAt: "",
    alert: publicAlert,
  };
  await upsertBudgetWebhookDelivery(delivery);
  const attempt = await attemptBudgetWebhookDelivery(delivery, settings, options);
  return {
    ok: attempt.status === "success",
    skipped: attempt.status === "skipped",
    status: attempt.responseStatus ?? undefined,
    durationMs: attempt.durationMs ?? undefined,
    message: attempt.message,
    delivery: attempt,
  };
}

async function budgetWebhookDeliveriesBody() {
  const entries = (await readBudgetWebhookDeliveriesRaw())
    .map(publicBudgetWebhookDelivery)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return {
    generatedAt: new Date().toISOString(),
    summary: budgetWebhookDeliverySummary(entries),
    entries,
  };
}

async function retryBudgetWebhookDelivery(deliveryId) {
  const settings = await readAutomationSettingsRaw();
  const entries = await readBudgetWebhookDeliveriesRaw();
  const delivery = entries.find((entry) => entry.id === deliveryId);
  if (!delivery) return null;
  await attemptBudgetWebhookDelivery(delivery, settings, { force: true });
  return budgetWebhookDeliveriesBody();
}

async function retryFailedBudgetWebhookDeliveries(sourceFilter = "all") {
  const normalizedSource = normalizeBudgetWebhookDeliverySourceFilter(sourceFilter);
  const settings = await readAutomationSettingsRaw();
  const entries = await readBudgetWebhookDeliveriesRaw();
  const failedEntries = entries
    .map((entry) => ({ ...entry, public: publicBudgetWebhookDelivery(entry) }))
    .filter(
      (entry) =>
        entry.public.retryable &&
        (normalizedSource === "all" || entry.public.source === normalizedSource),
    );
  for (const entry of failedEntries) {
    await attemptBudgetWebhookDelivery(entry, settings, { force: true });
  }
  return budgetWebhookDeliveriesBody();
}

function budgetAlertCandidates(settings, costSummary, budget, preflight = null) {
  if (settings.budgetAlertsEnabled === false) return [];
  const monthKey = localMonthKey();
  const candidates = [];
  const monthlyAlertsEnabled = settings.budgetAlertMonthlyEnabled !== false;
  const disabledBudgetAlertsEnabled = settings.budgetAlertDisabledBudgetEnabled !== false;
  const nextRunAlertsEnabled = settings.budgetAlertNextRunEnabled !== false;
  const dominantCostAlertsEnabled = settings.budgetAlertDominantCostEnabled !== false;
  const failedCallsAlertsEnabled = settings.budgetAlertFailedCallsEnabled !== false;
  const dominantCostPercent = clampNumber(
    settings.budgetAlertDominantCostPercent,
    DEFAULT_AUTOMATION_SETTINGS.budgetAlertDominantCostPercent,
    1,
    100,
  );
  const failedCallsThreshold = clampNumber(
    settings.budgetAlertFailedCallsThreshold,
    DEFAULT_AUTOMATION_SETTINGS.budgetAlertFailedCallsThreshold,
    1,
    1000,
  );
  const baseSummary = {
    budget,
    cost: {
      todayCostUsd: costSummary.todayCostUsd,
      monthCostUsd: costSummary.monthCostUsd,
      monthCalls: costSummary.monthCalls,
      failedCalls: costSummary.failedCalls,
    },
  };

  if (budget.status === "disabled" && disabledBudgetAlertsEnabled) {
    candidates.push(
      budgetAlertCandidate({
        key: "budget-disabled",
        type: "budget_disabled",
        severity: "warn",
        title: "未设置月预算",
        message: "当前月预算为 $0，Worker 不会因为成本自动暂停；建议先设置月预算和预警线。",
        actionLabel: "设置月预算",
        summary: baseSummary,
      }),
    );
  } else if (budget.status === "over" && monthlyAlertsEnabled) {
    candidates.push(
      budgetAlertCandidate({
        key: `monthly-budget-over:${monthKey}`,
        type: "monthly_budget_over",
        severity: "critical",
        title: "本月预算已超限",
        message: budget.message,
        actionLabel: "提高预算或执行降档",
        summary: baseSummary,
      }),
    );
    if (!settings.enabled) {
      candidates.push(
        budgetAlertCandidate({
          key: `worker-paused-by-budget:${monthKey}`,
          type: "worker_paused_by_budget",
          severity: "critical",
          title: "Worker 已因预算保持暂停",
          message: "本月真实成本已经超过预算线，Worker 会保持暂停，直到提高预算或清理成本流水。",
          actionLabel: "处理预算后恢复 Worker",
          summary: baseSummary,
        }),
      );
    }
  } else if (budget.status === "warn" && monthlyAlertsEnabled) {
    candidates.push(
      budgetAlertCandidate({
        key: `monthly-budget-warn:${monthKey}`,
        type: "monthly_budget_warn",
        severity: "warn",
        title: "本月预算接近上限",
        message: budget.message,
        actionLabel: "预览降档",
        summary: baseSummary,
      }),
    );
  }

  const estimate = preflight?.estimatedRun;
  if (nextRunAlertsEnabled && estimate?.callCount > 0) {
    const projected = estimate.projectedBudget;
    const estimatedSummary = {
      ...baseSummary,
      estimatedRun: {
        callCount: estimate.callCount,
        estimatedCostUsd: estimate.estimatedCostUsd,
        projectedMonthlyCostUsd: estimate.projectedMonthlyCostUsd,
        willPauseWorker: estimate.willPauseWorker,
      },
    };
    if (projected?.status === "over") {
      candidates.push(
        budgetAlertCandidate({
          key: `next-run-budget-over:${monthKey}`,
          type: "next_run_budget_over",
          severity: "critical",
          title: "下一轮运行会超过预算",
          message: `按当前队列和开关估算，下一轮会新增 $${estimate.estimatedCostUsd.toFixed(2)}，跑后本月成本约 $${estimate.projectedMonthlyCostUsd.toFixed(2)}。`,
          actionLabel: "执行预算降档",
          summary: estimatedSummary,
        }),
      );
    } else if (projected?.status === "warn") {
      candidates.push(
        budgetAlertCandidate({
          key: `next-run-budget-warn:${monthKey}`,
          type: "next_run_budget_warn",
          severity: "warn",
          title: "下一轮运行会进入预警区",
          message: `按当前队列和开关估算，下一轮会新增 $${estimate.estimatedCostUsd.toFixed(2)}，跑后预算占用约 ${projected.usedPercent}%。`,
          actionLabel: "预览降档",
          summary: estimatedSummary,
        }),
      );
    }
  }

  const topOperation = costSummary.byOperation?.[0];
  if (
    dominantCostAlertsEnabled &&
    topOperation &&
    costSummary.monthCostUsd >= 0.01 &&
    (topOperation.costUsd / costSummary.monthCostUsd) * 100 >= dominantCostPercent
  ) {
    const dominantPercent = Math.round((topOperation.costUsd / costSummary.monthCostUsd) * 100);
    candidates.push(
      budgetAlertCandidate({
        key: `dominant-cost-operation:${monthKey}:${topOperation.operation}`,
        type: "dominant_cost_operation",
        severity: "warn",
        title: `${topOperation.label} 成为主要成本`,
        message: `${topOperation.label} 本月花费 $${topOperation.costUsd.toFixed(2)}，占当前月成本约 ${dominantPercent}%，超过 ${dominantCostPercent}% 阈值。`,
        actionLabel: "检查单价和批量",
        summary: {
          ...baseSummary,
          operation: topOperation,
        },
      }),
    );
  }

  if (failedCallsAlertsEnabled && costSummary.failedCalls >= failedCallsThreshold) {
    candidates.push(
      budgetAlertCandidate({
        key: `failed-api-calls:${monthKey}`,
        type: "failed_api_calls",
        severity: "warn",
        title: "API 失败调用偏多",
        message: `成本流水里已有 ${costSummary.failedCalls} 次失败调用，达到 ${failedCallsThreshold} 次阈值；失败重试可能拖慢 Worker，也会放大发布节奏风险。`,
        actionLabel: "检查真实 API 调用日志",
        summary: baseSummary,
      }),
    );
  }

  return candidates.filter((candidate) => candidate.key);
}

function latestTaskRepairEvent(task) {
  const events = Array.isArray(task?.repairSource?.events) ? task.repairSource.events : [];
  return events
    .map(normalizeTaskRepairEvent)
    .filter(Boolean)
    .sort((first, second) => {
      const firstTime = Date.parse(first.createdAt);
      const secondTime = Date.parse(second.createdAt);
      return (
        (Number.isFinite(secondTime) ? secondTime : 0) -
        (Number.isFinite(firstTime) ? firstTime : 0)
      );
    })[0] ?? null;
}

function taskRepairAlertCandidates(tasks) {
  const normalizedTasks = Array.isArray(tasks) ? tasks : [];
  const repeatedTasks = normalizedTasks.filter(isRepeatedSnoozeTaskRepair);
  const repeatedTaskIds = new Set(repeatedTasks.map((task) => task.id));
  const overdueTasks = normalizedTasks.filter(
    (task) => isOverdueTaskRepair(task) && !repeatedTaskIds.has(task.id),
  );
  const todayKey = localDayKey();
  const batchIgnoredTasks = normalizedTasks.filter((task) => {
    if (task?.repairSource?.status !== "ignored") return false;
    const event = latestTaskRepairEvent(task);
    if (!event || event.type !== "status") return false;
    return event.label === "批量忽略反复延期" && localDayKey(event.createdAt) === todayKey;
  });
  const taskSummary = (items) => ({
    count: items.length,
    taskIds: items.slice(0, 12).map((task) => task.id),
    taskNames: items.slice(0, 6).map((task) => task.name),
  });
  const candidates = [];

  if (repeatedTasks.length > 0) {
    candidates.push(
      budgetAlertCandidate({
        key: "task-repair-repeated-snooze",
        type: "task_repair_repeated_snooze",
        source: "task-repair-monitor",
        severity: "critical",
        title: "修复任务反复延期",
        message: `${repeatedTasks.length} 个修复任务已延期 ${TASK_REPAIR_REPEAT_SNOOZE_COUNT} 次以上，建议升级处理、暂停相关策略或拆分问题。`,
        actionLabel: "打开任务页处理反复延期",
        summary: {
          repair: taskSummary(repeatedTasks),
        },
      }),
    );
  }

  if (overdueTasks.length > 0) {
    candidates.push(
      budgetAlertCandidate({
        key: "task-repair-overdue",
        type: "task_repair_overdue",
        source: "task-repair-monitor",
        severity: "warn",
        title: "修复任务已逾期",
        message: `${overdueTasks.length} 个修复任务已超过 SLA，建议先批量接手或延期，并补充处理备注。`,
        actionLabel: "打开任务页处理逾期修复",
        summary: {
          repair: taskSummary(overdueTasks),
        },
      }),
    );
  }

  if (batchIgnoredTasks.length > 0) {
    candidates.push(
      budgetAlertCandidate({
        key: `task-repair-batch-ignored:${todayKey}`,
        type: "task_repair_batch_ignored",
        source: "task-repair-monitor",
        severity: "info",
        title: "修复任务已批量忽略",
        message: `今天有 ${batchIgnoredTasks.length} 个反复延期修复任务被批量忽略，建议确认备注里保留关闭依据。`,
        actionLabel: "查看修复处理记录",
        summary: {
          repair: taskSummary(batchIgnoredTasks),
        },
      }),
    );
  }

  return candidates;
}

async function syncBudgetAlerts() {
  const [settings, costEntries, currentEntries, tasks] = await Promise.all([
    readAutomationSettingsRaw(),
    readApiCostLogRaw(),
    readBudgetAlertsRaw(),
    readTasksRaw(),
  ]);
  const costSummary = apiCostSummary(costEntries);
  const budget = budgetStatusFromSummary(settings, costSummary);
  let preflight = null;
  try {
    preflight = await automationPreflightBody(settings);
  } catch (error) {
    preflight = null;
  }
  const candidates = [
    ...budgetAlertCandidates(settings, costSummary, budget, preflight),
    ...taskRepairAlertCandidates(tasks),
  ];
  const now = new Date().toISOString();
  const candidateKeys = new Set(candidates.map((candidate) => candidate.key));
  const currentByKey = new Map(
    currentEntries.map((entry) => [publicBudgetAlert(entry).key, publicBudgetAlert(entry)]),
  );
  const updatedByKey = new Map();
  const newEntries = [];
  const webhookEvents = [];

  for (const candidate of candidates) {
    const existing = currentByKey.get(candidate.key);
    if (existing) {
      updatedByKey.set(candidate.key, {
        ...existing,
        ...candidate,
        id: existing.id,
        status: existing.status,
        createdAt: existing.createdAt,
        updatedAt: now,
      });
    } else {
      const nextEntry = publicBudgetAlert({
        id: crypto.randomUUID(),
        status: "unread",
        createdAt: now,
        updatedAt: now,
        ...candidate,
      });
      newEntries.push(nextEntry);
      webhookEvents.push({ event: "budget_alert.created", alert: nextEntry });
    }
  }

  const retainedEntries = currentEntries
    .map(publicBudgetAlert)
    .map((entry) => {
      if (updatedByKey.has(entry.key)) return updatedByKey.get(entry.key);
      if (
        ["budget-monitor", "task-repair-monitor"].includes(entry.source) &&
        !candidateKeys.has(entry.key) &&
        settings.budgetAlertAutoResolve !== false &&
        entry.status !== "resolved"
      ) {
        const resolvedEntry = {
          ...entry,
          status: "resolved",
          updatedAt: now,
          resolvedAt: now,
          message: `${entry.message}（当前状态已恢复，已自动归档。）`,
        };
        webhookEvents.push({ event: "budget_alert.resolved", alert: resolvedEntry });
        return resolvedEntry;
      }
      return entry;
    });
  const nextEntries = [...newEntries, ...retainedEntries];
  await writeBudgetAlertsRaw(nextEntries);
  await Promise.all(
    webhookEvents.map((item) =>
      safeSendBudgetAlertWebhook(settings, item.alert, item.event),
    ),
  );
  return nextEntries.map(publicBudgetAlert);
}

async function budgetAlertsBody(options = {}) {
  const entries = options.sync === false
    ? (await readBudgetAlertsRaw()).map(publicBudgetAlert)
    : await syncBudgetAlerts();
  const sortedEntries = entries.sort((a, b) => {
    if (a.status === "resolved" && b.status !== "resolved") return 1;
    if (a.status !== "resolved" && b.status === "resolved") return -1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
  return {
    generatedAt: new Date().toISOString(),
    summary: budgetAlertSummary(sortedEntries),
    entries: sortedEntries,
  };
}

async function updateBudgetAlertStatus(alertId, status) {
  if (!VALID_BUDGET_ALERT_STATUSES.has(status)) return null;
  const entries = (await readBudgetAlertsRaw()).map(publicBudgetAlert);
  const index = entries.findIndex((entry) => entry.id === alertId);
  if (index < 0) return null;
  const previousStatus = entries[index].status;
  const now = new Date().toISOString();
  const nextEntry = {
    ...entries[index],
    status,
    updatedAt: now,
    readAt: status === "unread" ? "" : entries[index].readAt || now,
    resolvedAt: status === "resolved" ? entries[index].resolvedAt || now : "",
  };
  entries[index] = nextEntry;
  await writeBudgetAlertsRaw(entries);
  if (status === "resolved" && previousStatus !== "resolved") {
    const settings = await readAutomationSettingsRaw();
    await safeSendBudgetAlertWebhook(settings, nextEntry, "budget_alert.resolved");
  }
  return budgetAlertsBody({ sync: false });
}

async function clearResolvedBudgetAlerts() {
  const entries = (await readBudgetAlertsRaw())
    .map(publicBudgetAlert)
    .filter((entry) => entry.status !== "resolved");
  await writeBudgetAlertsRaw(entries);
  return budgetAlertsBody({ sync: false });
}

function automationRunCostRow(settings, operation, calls, detail = "") {
  const normalizedCalls = Math.max(0, Math.floor(Number(calls) || 0));
  const unitCostUsd = Math.max(0, costUnitForOperation(operation, settings));
  return {
    id: operation,
    operation,
    label: costOperationLabel(operation),
    calls: normalizedCalls,
    unitCostUsd,
    costUsd: Number((unitCostUsd * normalizedCalls).toFixed(6)),
    detail,
  };
}

function estimateAutomationRunCost(settings, counts, currentBudget) {
  const publishBatchSize = Math.max(0, Math.floor(Number(settings.publishBatchSize) || 0));
  const activeSources = Math.max(0, Number(counts.activeSources) || 0);
  const selectedForCreate = Math.max(0, Number(counts.selectedForCreate) || 0);
  const retryableQueue = Math.max(0, Number(counts.retryableQueue) || 0);
  const availableAccounts = Math.max(0, Number(counts.availableAccounts) || 0);
  const canPublish = Boolean(settings.publishEnabled) && publishBatchSize > 0 && availableAccounts > 0;
  const publishCapacity = canPublish ? publishBatchSize : 0;
  const existingPublishCalls = Math.min(retryableQueue, publishCapacity);
  const remainingPublishSlots = Math.max(0, publishCapacity - existingPublishCalls);
  const possibleNewPublishCalls =
    settings.createEnabled && settings.enqueueCreated && settings.publishEnabled
      ? settings.publishSpacingMinutes > 0
        ? Math.min(remainingPublishSlots, selectedForCreate > 0 ? 1 : 0)
        : Math.min(remainingPublishSlots, selectedForCreate)
      : 0;
  const publishCalls = existingPublishCalls + possibleNewPublishCalls;
  const imagePromptCalls =
    settings.createEnabled &&
    (settings.autoImagePromptEnabled || settings.autoCoverImageEnabled)
      ? selectedForCreate
      : 0;
  const coverImageCalls =
    settings.createEnabled && settings.autoCoverImageEnabled ? selectedForCreate : 0;
  const rows = [
    automationRunCostRow(
      settings,
      "collect_source",
      settings.collectEnabled ? activeSources : 0,
      "按当前未熔断且启用的采集源估算。",
    ),
    automationRunCostRow(
      settings,
      "ai_create_article",
      settings.createEnabled ? selectedForCreate : 0,
      "按本轮达标素材和成稿批量上限估算。",
    ),
    automationRunCostRow(
      settings,
      "ai_image_prompt",
      imagePromptCalls,
      "启用封面提示词或自动封面时，每篇成稿会先生成图片提示词。",
    ),
    automationRunCostRow(
      settings,
      "ai_cover_image",
      coverImageCalls,
      "自动封面开启时，每篇成稿最多生成一张封面图。",
    ),
    automationRunCostRow(
      settings,
      "upload_cover",
      coverImageCalls,
      "封面生成成功后会上传到 Gainbrief。",
    ),
    automationRunCostRow(
      settings,
      "publish_post",
      publishCalls,
      settings.publishSpacingMinutes > 0
        ? "发布间隔开启时，新成稿只按本轮可能到点的首条估算。"
        : "按当前到点队列和本轮新入队内容估算。",
    ),
  ];
  const estimatedCostUsd = Number(
    rows.reduce((total, row) => total + row.costUsd, 0).toFixed(6),
  );
  const callCount = rows.reduce((total, row) => total + row.calls, 0);
  const currentMonthlyCostUsd = Math.max(0, Number(currentBudget?.monthlyCostUsd) || 0);
  const projectedMonthlyCostUsd = Number(
    (currentMonthlyCostUsd + estimatedCostUsd).toFixed(6),
  );
  const projectedBudget = projectedBudgetStatus(settings, projectedMonthlyCostUsd);
  const warnings = [];
  if (currentBudget?.shouldPause) {
    warnings.push("当前本月预算已超限，Worker 会在运行前自动暂停。");
  } else if (projectedBudget.shouldPause) {
    warnings.push("按本轮估算，跑完后会超过月预算，Worker 会在运行后自动暂停。");
  } else if (projectedBudget.status === "warn") {
    warnings.push("按本轮估算，跑完后会进入预算预警区。");
  }
  if (settings.autoCoverImageEnabled && coverImageCalls > 0) {
    warnings.push("封面图是本轮主要可变成本，失败重试会让实际成本略高。");
  }
  if (settings.publishEnabled && publishBatchSize > 0 && availableAccounts === 0) {
    warnings.push("没有可用发布账号，本轮不会产生发布调用。");
  }

  return {
    callCount,
    estimatedCostUsd,
    currentMonthlyCostUsd,
    projectedMonthlyCostUsd,
    projectedBudget,
    willPauseWorker: projectedBudget.shouldPause,
    actions: {
      collectSources: settings.collectEnabled ? activeSources : 0,
      createArticles: settings.createEnabled ? selectedForCreate : 0,
      imagePrompts: imagePromptCalls,
      coverImages: coverImageCalls,
      coverUploads: coverImageCalls,
      existingDuePublishes: existingPublishCalls,
      newDuePublishes: possibleNewPublishCalls,
      publishPosts: publishCalls,
    },
    rows,
    warnings,
    assumptions: [
      "按当前队列、素材、账号额度和开关估算，不提前执行真实 API。",
      "失败重试、接口限流和人工改动可能让实际成本发生偏差。",
    ],
  };
}

function countsForBudgetSettings(baseCounts, settings) {
  return {
    ...baseCounts,
    selectedForCreate: settings.createEnabled
      ? Math.min(
          Math.max(0, Number(baseCounts.eligibleContent) || 0),
          Math.max(0, Math.floor(Number(settings.createBatchSize) || 0)),
        )
      : 0,
  };
}

function downgradeEstimate(settings, baseCounts, budget) {
  return estimateAutomationRunCost(
    settings,
    countsForBudgetSettings(baseCounts, settings),
    budget,
  );
}

function recordDowngradeChange(changes, id, label, before, after, detail) {
  if (before === after) return;
  changes.push({
    id,
    label,
    before,
    after,
    detail,
  });
}

async function automationBudgetDowngradeBody(options = {}) {
  const apply = Boolean(options.apply);
  const current = await readAutomationSettingsRaw();
  const beforePreflight = await automationPreflightBody(current);
  const budget = beforePreflight.budget;
  const before = beforePreflight.estimatedRun;
  if (!budget || budget.monthlyLimitUsd <= 0) {
    return {
      changed: false,
      changes: [],
      before,
      after: before,
      preflight: beforePreflight,
      status: await automationStatusBody(current),
      applied: false,
      message: "未设置月预算，一键降档没有目标上限。",
    };
  }

  const allowedRunCost = Math.max(0, Number(budget.remainingUsd) || 0);
  let nextSettings = { ...current };
  let estimate = downgradeEstimate(nextSettings, beforePreflight.counts, budget);
  const changes = [];
  const fitsBudget = () => estimate.estimatedCostUsd <= allowedRunCost;
  const refreshEstimate = () => {
    estimate = downgradeEstimate(nextSettings, beforePreflight.counts, budget);
  };
  const applyCostSavingPatch = (patch) => {
    const candidate = { ...nextSettings, ...patch };
    const candidateEstimate = downgradeEstimate(candidate, beforePreflight.counts, budget);
    if (candidateEstimate.estimatedCostUsd >= estimate.estimatedCostUsd) return false;
    nextSettings = candidate;
    estimate = candidateEstimate;
    return true;
  };

  const downgradeHandlers = {
    autoCoverImageEnabled: () => {
      if (!nextSettings.autoCoverImageEnabled) return;
      if (!applyCostSavingPatch({ autoCoverImageEnabled: false })) return;
      recordDowngradeChange(
        changes,
        "autoCoverImageEnabled",
        "自动封面图",
        "开启",
        "关闭",
        "先关掉图片生成，保留文字成稿和队列。",
      );
    },
    autoImagePromptEnabled: () => {
      if (!nextSettings.autoImagePromptEnabled) return;
      if (!applyCostSavingPatch({ autoImagePromptEnabled: false })) return;
      recordDowngradeChange(
        changes,
        "autoImagePromptEnabled",
        "封面提示词",
        "开启",
        "关闭",
        "封面提示词也会消耗图片/封面用途模型调用。",
      );
    },
    publishBatchSize: () => {
      if (nextSettings.publishBatchSize <= 1) return;
      const beforeValue = nextSettings.publishBatchSize;
      while (!fitsBudget() && nextSettings.publishBatchSize > 1) {
        if (
          !applyCostSavingPatch({
            publishBatchSize: nextSettings.publishBatchSize - 1,
          })
        ) {
          break;
        }
      }
      recordDowngradeChange(
        changes,
        "publishBatchSize",
        "每轮发布数",
        beforeValue,
        nextSettings.publishBatchSize,
        "减少本轮 Gainbrief 发布 API 调用。",
      );
    },
    createBatchSize: () => {
      if (nextSettings.createBatchSize <= 1) return;
      const beforeValue = nextSettings.createBatchSize;
      while (!fitsBudget() && nextSettings.createBatchSize > 1) {
        if (
          !applyCostSavingPatch({
            createBatchSize: nextSettings.createBatchSize - 1,
          })
        ) {
          break;
        }
      }
      recordDowngradeChange(
        changes,
        "createBatchSize",
        "每轮成稿数",
        beforeValue,
        nextSettings.createBatchSize,
        "压低 AI 成稿、翻译和封面相关调用的源头数量。",
      );
    },
    publishEnabled: () => {
      if (!nextSettings.publishEnabled) return;
      if (!applyCostSavingPatch({ publishEnabled: false })) return;
      recordDowngradeChange(
        changes,
        "publishEnabled",
        "自动发布队列",
        "开启",
        "关闭",
        "预算不足时先停止自动发布，队列内容会保留。",
      );
    },
    createEnabled: () => {
      if (!nextSettings.createEnabled) return;
      if (!applyCostSavingPatch({ createEnabled: false })) return;
      recordDowngradeChange(
        changes,
        "createEnabled",
        "AI 自动成稿",
        "开启",
        "关闭",
        "预算仍不足时停止新内容生产。",
      );
    },
    collectEnabled: () => {
      if (!nextSettings.collectEnabled) return;
      if (!applyCostSavingPatch({ collectEnabled: false })) return;
      recordDowngradeChange(
        changes,
        "collectEnabled",
        "定时采集 RSS",
        "开启",
        "关闭",
        "最后关闭采集源读取，避免继续产生采集成本。",
      );
    },
  };

  for (const actionId of normalizeBudgetDowngradeOrder(nextSettings.budgetDowngradeOrder)) {
    if (fitsBudget()) break;
    downgradeHandlers[actionId]?.();
  }

  if (!fitsBudget() && nextSettings.enabled) {
    nextSettings = { ...nextSettings, enabled: false };
    refreshEstimate();
    recordDowngradeChange(
      changes,
      "enabled",
      "本地 Worker",
      "开启",
      "暂停",
      "预算无法容纳本轮动作，先暂停定时 Worker。",
    );
  }

  if (changes.length > 0) {
    nextSettings = {
      ...nextSettings,
      updatedAt: new Date().toISOString(),
    };
  }

  const willPauseForBudget = budget.shouldPause && nextSettings.enabled;
  if (willPauseForBudget && !changes.some((change) => change.id === "enabled")) {
    nextSettings = {
      ...nextSettings,
      enabled: false,
      updatedAt: new Date().toISOString(),
    };
    recordDowngradeChange(
      changes,
      "enabled",
      "本地 Worker",
      "开启",
      "暂停",
      "本月真实成本已超限，Worker 会先暂停。",
    );
  }
  if (apply && changes.length > 0) {
    await appendBudgetStrategyHistory("budget_downgrade", current, nextSettings);
    await writeAutomationSettingsRaw(nextSettings);
    if (willPauseForBudget) {
      await appendAutomationLog({
        type: "budget_paused",
        trigger: "budget_downgrade",
        message: budget.message,
        summary: {
          budget,
          messages: [budget.message],
        },
      });
    }
  }

  const effectiveSettings = apply ? nextSettings : current;
  if (apply) {
    scheduleAutomation(nextSettings);
  }
  const afterPreflight = await automationPreflightBody(nextSettings);
  const after = afterPreflight.estimatedRun;
  const changed = changes.length > 0;
  return {
    changed,
    changes,
    before,
    after,
    preflight: afterPreflight,
    status: await automationStatusBody(effectiveSettings),
    applied: apply && changed,
    message: changed
      ? `${apply ? "已按预算降档" : "预计可降档"}：本轮预计从 $${before.estimatedCostUsd.toFixed(2)} 降到 $${after.estimatedCostUsd.toFixed(2)}。`
      : budget.shouldPause
        ? "本月预算已超限；当前本轮付费动作已经压到最低。"
      : "当前本轮预计成本已经在月预算剩余额度内，无需降档。",
  };
}

async function rollbackBudgetStrategyHistoryEntry(entryId) {
  const entries = await readBudgetStrategyHistoryRaw();
  const entry = entries.find((item) => item.id === entryId);
  if (!entry) return null;
  const current = await readAutomationSettingsRaw();
  const target = automationSettingsFromBody(
    {
      ...current,
      ...(entry.snapshot ?? {}),
    },
    current,
  );
  await writeAutomationSettingsRaw(target);
  const budgetPause = await pauseAutomationIfBudgetExceeded(target, "budget_strategy_rollback");
  await appendBudgetStrategyHistory("rollback", current, budgetPause.settings);
  scheduleAutomation(budgetPause.settings);
  return {
    entry: publicBudgetStrategyEntry(entry),
    status: await automationStatusBody(budgetPause.settings),
    history: await budgetStrategyHistoryBody(),
  };
}

async function budgetStatusBody(settings = null) {
  const resolvedSettings = settings ?? (await readAutomationSettingsRaw());
  const entries = await readApiCostLogRaw();
  const summary = apiCostSummary(entries);
  return {
    ...budgetStatusFromSummary(resolvedSettings, summary),
    generatedAt: new Date().toISOString(),
  };
}

async function apiCostLedgerBody(limit = 120) {
  const [entries, settings] = await Promise.all([
    readApiCostLogRaw(),
    readAutomationSettingsRaw(),
  ]);
  const summary = apiCostSummary(entries);
  return {
    generatedAt: new Date().toISOString(),
    summary,
    budget: budgetStatusFromSummary(settings, summary),
    entries: entries.slice(0, limit).map(publicApiCostEntry),
  };
}

async function appendApiCostLog(entry) {
  const operation = cleanString(entry.operation, 80) || "api_call";
  const settings = entry.settings ?? (await readAutomationSettingsRaw());
  const status = entry.status === "failed" ? "failed" : "success";
  const units = Math.max(1, Number(entry.units) || 1);
  const costUsd =
    Number.isFinite(Number(entry.costUsd))
      ? Math.max(0, Number(entry.costUsd))
      : status === "success"
        ? costForOperation(operation, settings, units)
        : 0;
  const entries = await readApiCostLogRaw();
  const nextEntry = publicApiCostEntry({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...entry,
    operation,
    operationLabel: costOperationLabel(operation),
    status,
    units,
    costUsd,
  });
  await writeApiCostLogRaw([nextEntry, ...entries]);
  return nextEntry;
}

async function safeAppendApiCostLog(entry) {
  try {
    return await appendApiCostLog(entry);
  } catch (error) {
    console.warn("Failed to write API cost log", error);
    return null;
  }
}

async function clearResolvedDiagnostics() {
  const [publishEntries, automationEntries, jobs, settings] = await Promise.all([
    readPublishLogRaw(),
    readAutomationLogRaw(),
    readQueueRaw(),
    readAutomationSettingsRaw(),
  ]);
  const activeFailedJobIds = new Set(
    jobs.filter((job) => job.queueStatus === "failed").map((job) => job.id),
  );
  const activeFailedSourceIds = new Set(
    settings.collectSources
      .filter(
        (source) =>
          source.lastRunStatus === "failed" ||
          collectSourceHealth(source, settings).tripped,
      )
      .map((source) => source.id),
  );

  const nextPublishEntries = publishEntries.filter((entry) => {
    if (entry.type !== "publish_failed") return true;
    if (!entry.jobId) return true;
    return activeFailedJobIds.has(entry.jobId);
  });
  const nextAutomationEntries = automationEntries.filter((entry) => {
    if (entry.type !== "source_run_failed") return true;
    const sourceId = entry.summary?.sourceId;
    if (!sourceId) return true;
    return activeFailedSourceIds.has(sourceId);
  });

  if (nextPublishEntries.length !== publishEntries.length) {
    await writePublishLogRaw(nextPublishEntries);
  }
  if (nextAutomationEntries.length !== automationEntries.length) {
    await writeAutomationLogRaw(nextAutomationEntries);
  }

  return {
    clearedPublishLog: publishEntries.length - nextPublishEntries.length,
    clearedAutomationLog: automationEntries.length - nextAutomationEntries.length,
    publishLog: nextPublishEntries.slice(0, 100),
    automationLog: nextAutomationEntries.slice(0, 50),
    status: await automationStatusBody(settings),
  };
}

async function readPromptSkillsRaw() {
  return readJsonFile(promptSkillsPath, []);
}

async function writePromptSkillsRaw(skills) {
  await writeJsonFile(promptSkillsPath, skills);
}

function tokenPrefix(token) {
  if (!token.startsWith("gb_pat_")) return "unknown";
  return token.slice("gb_pat_".length, "gb_pat_".length + 4);
}

function secretPrefix(value) {
  const clean = cleanString(value, 200);
  if (!clean) return "";
  return clean.length <= 8 ? clean : clean.slice(0, 8);
}

function normalizeBaseUrl(value, fallback = DEFAULT_AI_BASE) {
  const raw = cleanString(value, 1000) || fallback;
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Base URL must use http or https");
  }
  return url.href.replace(/\/$/, "");
}

function normalizeAiProvider(value) {
  return VALID_AI_PROVIDERS.has(value) ? value : DEFAULT_AI_PROVIDER;
}

function normalizeAiSlot(value) {
  if (value === "writer") return "rewriter";
  return VALID_AI_SLOTS.has(value) ? value : "rewriter";
}

function defaultAiBase(provider) {
  return provider === "anthropic" ? DEFAULT_CLAUDE_BASE : DEFAULT_AI_BASE;
}

function defaultAiModel(provider) {
  return provider === "anthropic" ? DEFAULT_CLAUDE_MODEL : DEFAULT_AI_MODEL;
}

function defaultModelForSlot(provider, slot) {
  if (normalizeAiSlot(slot) === "image" && provider === "openai-compatible") {
    return DEFAULT_IMAGE_MODEL;
  }
  return defaultAiModel(provider);
}

function publicAiSettings(settings, source = "local") {
  const provider = normalizeAiProvider(settings?.provider);
  return {
    id: settings?.id ?? "",
    configured: Boolean(settings?.keyPrefix),
    source,
    provider,
    slot: normalizeAiSlot(settings?.slot),
    label: settings?.label ?? "默认 AI",
    baseUrl: settings?.baseUrl ?? defaultAiBase(provider),
    model: settings?.model ?? defaultAiModel(provider),
    keyPrefix: settings?.keyPrefix ?? "",
    updatedAt: settings?.updatedAt,
    lastTestAt: settings?.lastTestAt,
    lastTestStatus: settings?.lastTestStatus,
    lastTestMessage: settings?.lastTestMessage,
    lastTestLatencyMs: settings?.lastTestLatencyMs,
  };
}

async function aiRuntimeSettings() {
  return aiRuntimeSettingsForSlot("rewriter");
}

async function aiRuntimeSettingsForSlot(slot = "rewriter", profileId = "") {
  const store = await readAiSettingsRaw();
  const activeProfileIds = store.activeProfileIds ?? {};
  const normalizedSlot = normalizeAiSlot(slot);
  const selectedProfile =
    store.profiles.find((profile) => profile.id === profileId) ??
    store.profiles.find((profile) => profile.id === activeProfileIds[normalizedSlot]) ??
    store.profiles.find((profile) => normalizeAiSlot(profile.slot) === normalizedSlot);
  if (selectedProfile?.apiKeyBox) {
    const provider = normalizeAiProvider(selectedProfile.provider);
    return {
      ...selectedProfile,
      provider,
      slot: normalizedSlot,
      source: "local",
      baseUrl: normalizeBaseUrl(selectedProfile.baseUrl, defaultAiBase(provider)),
      model: cleanString(selectedProfile.model, 120) || defaultAiModel(provider),
      apiKey: await decryptToken(selectedProfile.apiKeyBox),
    };
  }
  const envProvider = normalizeAiProvider(
    process.env.AI_PROVIDER ??
      (process.env.ANTHROPIC_API_KEY
        ? "anthropic"
        : process.env.OPENAI_API_KEY || process.env.AI_API_KEY
          ? "openai-compatible"
          : DEFAULT_AI_PROVIDER),
  );
  const envKey =
    envProvider === "anthropic"
      ? process.env.ANTHROPIC_API_KEY ?? process.env.AI_API_KEY ?? ""
      : process.env.AI_API_KEY ?? process.env.OPENAI_API_KEY ?? "";
  if (envKey) {
    return {
      source: "env",
      provider: envProvider,
      slot: normalizedSlot,
      label: envProvider === "anthropic" ? "环境变量 Claude" : "环境变量 AI",
      baseUrl: normalizeBaseUrl(
        process.env.AI_BASE_URL ?? defaultAiBase(envProvider),
        defaultAiBase(envProvider),
      ),
      model: cleanString(process.env.AI_MODEL, 120) || defaultAiModel(envProvider),
      keyPrefix: secretPrefix(envKey),
      apiKey: envKey,
    };
  }
  return null;
}

function aiGenerationSchemaText() {
  return `只输出 JSON，不要 Markdown 代码块。JSON 结构：
{
  "title": "文章标题",
  "body": "Markdown 正文",
  "tags": ["标签1", "标签2"],
  "notes": ["需要人工确认的事实或风险"]
}`;
}

function parseJsonObject(value) {
  const text = cleanString(value, 160000);
  const direct = JSON.parse(text);
  if (direct && typeof direct === "object" && !Array.isArray(direct)) {
    return direct;
  }
  throw new Error("AI response is not a JSON object");
}

function parseModelJson(value) {
  try {
    return parseJsonObject(value);
  } catch {
    const text = cleanString(value, 160000);
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("AI did not return JSON");
    }
    return parseJsonObject(text.slice(start, end + 1));
  }
}

function cleanAiResult(raw) {
  return {
    title: cleanString(raw?.title, 240),
    body: normalizeWhitespace(raw?.body),
    tags: cleanTags(raw?.tags),
    notes: Array.isArray(raw?.notes)
      ? raw.notes.map((note) => cleanString(note, 500)).filter(Boolean).slice(0, 10)
      : [],
  };
}

function isModernImageSize(value) {
  if (MODERN_IMAGE_SIZE_PRESETS.has(value)) return true;
  const match = String(value).match(/^(\d{3,4})x(\d{3,4})$/);
  if (!match) return false;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width % 16 !== 0 || height % 16 !== 0) return false;
  if (Math.max(width, height) > 3840) return false;
  if (Math.max(width, height) / Math.min(width, height) > 3) return false;
  const pixels = width * height;
  return pixels >= 655_360 && pixels <= 8_294_400;
}

function normalizeImageSize(value, model) {
  const raw = cleanString(value, 40);
  if (model.startsWith("dall-e")) {
    return DALLE_IMAGE_SIZES.has(raw) ? raw : "1792x1024";
  }
  return isModernImageSize(raw) ? raw : "auto";
}

function normalizeImageQuality(value, model) {
  const raw = cleanString(value, 40);
  if (model.startsWith("dall-e")) {
    return DALLE_IMAGE_QUALITIES.has(raw) ? raw : "standard";
  }
  return MODERN_IMAGE_QUALITIES.has(raw) ? raw : "auto";
}

function normalizeImageFormat(value) {
  const raw = cleanString(value, 20).toLowerCase();
  return VALID_IMAGE_FORMATS.has(raw) ? raw : "png";
}

function mimeFromFormat(format) {
  return format === "jpeg" ? "image/jpeg" : `image/${format}`;
}

function extensionFromMime(mimeType) {
  if (mimeType === "image/jpeg") return "jpg";
  if (mimeType === "image/webp") return "webp";
  return "png";
}

function dataUrlToImageBuffer(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/u.exec(dataUrl);
  if (!match) throw new Error("Invalid image data URL");
  return {
    mimeType: match[1],
    buffer: Buffer.from(match[2], "base64"),
  };
}

async function imageUrlToDataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Image download failed: ${response.status} ${response.statusText}`);
  }
  const mimeType = response.headers.get("content-type") ?? "image/png";
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    dataUrl: `data:${mimeType};base64,${buffer.toString("base64")}`,
    mimeType,
  };
}

function cleanPromptSlots(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.map((slot) => normalizeAiSlot(slot)).filter(Boolean)),
  );
}

function promptSkillFromBody(body, source = "manual") {
  const name = cleanString(body?.name, 120) || "未命名 Skill";
  const content = cleanString(body?.content, 80000);
  if (!content) throw new Error("Skill content is required");
  return {
    id: crypto.randomUUID(),
    name,
    description: cleanString(body?.description, 500),
    content,
    source,
    sourceUrl: cleanString(body?.sourceUrl, 1000),
    slots: cleanPromptSlots(body?.slots),
    createdAt: new Date().toISOString(),
  };
}

function skillInstruction(skill) {
  if (!skill) return "";
  return `\n\n已选择 Prompt Skill：「${skill.name}」
请优先遵循这个 skill 的写法、结构和约束，但不得覆盖系统级安全与事实准确要求。

Skill 内容：
${cleanString(skill.content, 20000)}`;
}

async function getPromptSkill(id) {
  const cleanId = cleanString(id, 120);
  if (!cleanId) return null;
  const skills = await readPromptSkillsRaw();
  return skills.find((skill) => skill.id === cleanId) ?? null;
}

async function githubDefaultBranch(owner, repo) {
  try {
    const fetched = await fetchText(
      `https://api.github.com/repos/${owner}/${repo}`,
      "application/vnd.github+json,application/json,*/*;q=0.5",
    );
    const data = JSON.parse(fetched.text);
    return cleanString(data?.default_branch, 120) || "main";
  } catch {
    return "main";
  }
}

async function normalizeGithubUrl(rawUrl) {
  const url = new URL(cleanString(rawUrl, 1000));
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only http and https URLs are supported");
  }
  if (url.hostname === "github.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    const [owner, repo, marker, branch, ...filePath] = parts;
    if (!owner || !repo) return url.href;
    if (marker === "blob" && branch && filePath.length > 0) {
      return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath.join("/")}`;
    }
    if (marker === "tree" && branch) {
      const skillPath = [...filePath, "SKILL.md"].filter(Boolean);
      return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${skillPath.join("/")}`;
    }
    if (!marker) {
      const defaultBranch = await githubDefaultBranch(owner, repo);
      return `https://raw.githubusercontent.com/${owner}/${repo}/${defaultBranch}/SKILL.md`;
    }
  }
  return url.href;
}

function nameFromUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.hostname === "github.com") {
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0] && parts[1] && !parts[2]) return decodeURIComponent(parts[1]);
      if (parts[2] === "tree" && parts.length > 4) {
        return decodeURIComponent(parts[parts.length - 1]);
      }
    }
    return decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "GitHub Skill");
  } catch {
    return "GitHub Skill";
  }
}

function cleanTags(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .map((tag) => String(tag ?? "").trim())
        .filter(Boolean)
        .slice(0, 20),
    ),
  );
}

function cleanString(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function hashText(value) {
  return crypto.createHash("sha256").update(String(value ?? "")).digest("hex");
}

function normalizeWhitespace(value) {
  return cleanString(value, 120000)
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function toArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function xmlText(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }
  if (typeof value !== "object") return "";
  if (typeof value["#cdata"] === "string") return value["#cdata"].trim();
  if (typeof value["#text"] === "string") return value["#text"].trim();
  return "";
}

function resolveCollectedUrl(value, baseUrl) {
  const raw = xmlText(value) || cleanString(value, 1000);
  if (!raw) return "";
  try {
    return new URL(raw, baseUrl).href;
  } catch {
    return raw;
  }
}

function atomLink(entry, baseUrl) {
  const links = toArray(entry?.link);
  const alternate =
    links.find((link) => link?.["@_rel"] === "alternate") ?? links[0];
  if (!alternate) return "";
  return resolveCollectedUrl(alternate?.["@_href"] ?? alternate, baseUrl);
}

function htmlToPlainText(html, url) {
  const dom = new JSDOM(`<main>${html}</main>`, { url });
  try {
    return normalizeWhitespace(dom.window.document.body.textContent ?? "");
  } finally {
    dom.window.close();
  }
}

function clampScore(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function compactForSimilarity(text) {
  return normalizeWhitespace(text)
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function shingles(text, size = 6) {
  const compact = compactForSimilarity(text);
  if (!compact) return new Set();
  const chars = Array.from(compact);
  if (chars.length <= size) return new Set([compact]);
  const result = new Set();
  for (let index = 0; index <= chars.length - size; index += 1) {
    result.add(chars.slice(index, index + size).join(""));
  }
  return result;
}

function jaccardSimilarity(left, right) {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const value of left) {
    if (right.has(value)) intersection += 1;
  }
  return (intersection / (left.size + right.size - intersection)) * 100;
}

function cjkKeywordTerms(text, limit = 12) {
  const chars = Array.from(text).filter((char) => /[\u3400-\u9fff]/u.test(char));
  const counts = new Map();
  for (let size = 2; size <= 3; size += 1) {
    for (let index = 0; index <= chars.length - size; index += 1) {
      const gram = chars.slice(index, index + size);
      if (gram.some((char) => CJK_STOP_CHARS.has(char))) continue;
      const term = gram.join("");
      counts.set(term, (counts.get(term) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([term]) => term);
}

function latinKeywordTerms(text, limit = 10) {
  const terms = text.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) ?? [];
  const counts = new Map();
  for (const term of terms) {
    counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term]) => term);
}

function factualTerms(text) {
  return Array.from(
    new Set(
      [
        ...(text.match(/\d+(?:[.,]\d+)*(?:\s?(?:%|bp|bps|美元|亿元|亿|万|年|月|日|倍|人|家|台|只|条|份))?/gi) ?? []),
        ...(text.match(/\b[A-Z][A-Z0-9&.-]{1,}\b/g) ?? []),
      ].map((term) => normalizeWhitespace(term).toLowerCase().replace(/\s+/g, "")),
    ),
  ).slice(0, 24);
}

function coverageScore(terms, draftText) {
  if (terms.length === 0) {
    return { score: 100, covered: 0, total: 0, missing: [] };
  }
  const normalizedDraft = normalizeWhitespace(draftText).toLowerCase().replace(/\s+/g, "");
  const missing = [];
  let covered = 0;
  for (const term of terms) {
    if (normalizedDraft.includes(term.toLowerCase().replace(/\s+/g, ""))) {
      covered += 1;
    } else if (missing.length < 5) {
      missing.push(term);
    }
  }
  return {
    score: clampScore((covered / terms.length) * 100),
    covered,
    total: terms.length,
    missing,
  };
}

function lengthBalanceScore(sourceText, draftBody) {
  const sourceLength = Math.max(1, Array.from(sourceText).length);
  const draftLength = Array.from(draftBody).length;
  const ratio = draftLength / sourceLength;
  if (ratio >= 0.55 && ratio <= 1.8) return 100;
  if (ratio < 0.55) return clampScore((ratio / 0.55) * 100);
  return clampScore((1.8 / ratio) * 100);
}

function completenessScore({
  title,
  body,
  tags = [],
  sourceUrl = "",
  imagePrompt = "",
  coverUrl = "",
}) {
  const titleLength = Array.from(title || "").length;
  const bodyLength = Array.from(body || "").length;
  let score = 0;
  score += titleLength >= 8 && titleLength <= 90 ? 20 : titleLength > 0 ? 10 : 0;
  score += Math.min(35, (bodyLength / 800) * 35);
  score += Math.min(20, (tags.length / 3) * 20);
  score += sourceUrl ? 10 : 0;
  score += imagePrompt || coverUrl ? 10 : 0;
  score += /(^|\n)#{2,3}\s|\n\n/.test(body || "") ? 5 : 0;
  return clampScore(score);
}

function qualityStatusForCheck(kind, value) {
  if (kind === "surface") {
    if (value <= QUALITY_TARGETS.maxSurfaceSimilarity) return "pass";
    if (value <= 45) return "review";
    return "fail";
  }
  if (kind === "semantic") {
    if (value >= QUALITY_TARGETS.minSemanticSimilarity) return "pass";
    if (value >= 75) return "review";
    return "fail";
  }
  if (value >= QUALITY_TARGETS.minCompleteness) return "pass";
  if (value >= 50) return "review";
  return "fail";
}

function qualityReportStatus(checks) {
  if (checks.some((check) => check.status === "fail")) return "fail";
  if (checks.some((check) => check.status === "review")) return "review";
  return "pass";
}

function evaluateContentQuality(item) {
  const sourceText = normalizeWhitespace(item.sourceText || "");
  const draftBody = normalizeWhitespace(item.draftBody || "");
  const title = cleanString(item.draftTitle || item.sourceTitle, 240);
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const knowledgeCitations = sanitizeKnowledgeCitations(item.knowledgeCitations);
  const surfaceSimilarity = clampScore(
    jaccardSimilarity(shingles(sourceText), shingles(draftBody)),
  );
  const facts = coverageScore(factualTerms(sourceText), draftBody);
  const keywords = coverageScore(
    [...cjkKeywordTerms(sourceText), ...latinKeywordTerms(sourceText)],
    draftBody,
  );
  const semanticSimilarity = clampScore(
    facts.score * 0.55 + keywords.score * 0.3 + lengthBalanceScore(sourceText, draftBody) * 0.15,
  );
  const completeness = completenessScore({
    title,
    body: draftBody,
    tags,
    sourceUrl: item.sourceUrl,
    imagePrompt: item.imagePrompt,
    coverUrl: item.coverUrl,
  });
  const checks = [
    {
      id: "surface",
      label: "表面相似度",
      value: surfaceSimilarity,
      target: `≤${QUALITY_TARGETS.maxSurfaceSimilarity}%`,
      status: qualityStatusForCheck("surface", surfaceSimilarity),
      detail:
        surfaceSimilarity <= QUALITY_TARGETS.maxSurfaceSimilarity
          ? "表达差异足够明显。"
          : "与原文连续片段重合偏高，建议重组段落和句式。",
    },
    {
      id: "semantic",
      label: "语义保真",
      value: semanticSimilarity,
      target: `≥${QUALITY_TARGETS.minSemanticSimilarity}%`,
      status: qualityStatusForCheck("semantic", semanticSimilarity),
      detail:
        facts.missing.length > 0
          ? `有关键事实未覆盖：${facts.missing.join("、")}`
          : "关键事实和主题词覆盖良好。",
    },
    {
      id: "completeness",
      label: "发布完整度",
      value: completeness,
      target: `≥${QUALITY_TARGETS.minCompleteness}%`,
      status: qualityStatusForCheck("completeness", completeness),
      detail:
        completeness >= QUALITY_TARGETS.minCompleteness
          ? "标题、正文、标签和来源信息基本齐全。"
          : "建议补足标题、正文长度、标签或封面提示词。",
    },
  ];
  return {
    status: qualityReportStatus(checks),
    surfaceSimilarity,
    semanticSimilarity,
    completeness,
    checks,
    geo: evaluateGeoQuality({
      title,
      body: item.draftBody || "",
      tags,
      sourceUrl: item.sourceUrl,
      coverUrl: item.coverUrl,
      knowledgeCitations,
    }),
    facts: {
      covered: facts.covered,
      total: facts.total,
      missing: facts.missing,
    },
    method: "local-heuristic-v1",
    updatedAt: new Date().toISOString(),
  };
}

function priorityStatusForScore(score) {
  if (score >= PRIORITY_TARGET_SCORE) return "high";
  if (score >= 45) return "medium";
  return "low";
}

function matchedPriorityKeywords(text) {
  const normalized = text.toLowerCase();
  return PRIORITY_KEYWORDS.filter((keyword) => normalized.includes(keyword.toLowerCase())).slice(0, 8);
}

function sourceLengthScore(text) {
  const length = Array.from(normalizeWhitespace(text)).length;
  if (length >= 300 && length <= 5000) return 100;
  if (length < 80) return 20;
  if (length < 300) return clampScore((length / 300) * 100);
  return clampScore((5000 / length) * 100);
}

function freshnessScore(text, createdAt) {
  const currentYear = new Date().getFullYear();
  const normalized = text.toLowerCase();
  let score = 35;
  if (normalized.includes(String(currentYear))) score += 35;
  if (/(今日|今天|昨日|昨天|最新|刚刚|本周|this week|today|latest|breaking)/i.test(text)) {
    score += 20;
  }
  const created = new Date(createdAt ?? "");
  if (!Number.isNaN(created.getTime())) {
    const ageDays = (Date.now() - created.getTime()) / (24 * 60 * 60 * 1000);
    if (ageDays <= 1) score += 10;
    else if (ageDays <= 7) score += 5;
  }
  return clampScore(score);
}

function evaluateContentPriority(item) {
  const title = cleanString(item.sourceTitle, 240);
  const sourceText = normalizeWhitespace(item.sourceText || "");
  const combined = `${title}\n${sourceText}\n${(item.tags ?? []).join(" ")}`;
  const facts = factualTerms(combined);
  const keywords = matchedPriorityKeywords(combined);
  const substance = clampScore(
    sourceLengthScore(sourceText) * 0.55 +
      Math.min(100, facts.length * 12) * 0.3 +
      (item.sourceUrl ? 100 : 50) * 0.15,
  );
  const relevance = clampScore(
    Math.min(100, keywords.length * 18) * 0.65 +
      Math.min(100, (item.tags?.length ?? 0) * 22) * 0.2 +
      (item.sourceType && item.sourceType !== "手动素材" ? 100 : 55) * 0.15,
  );
  const freshness = freshnessScore(combined, item.createdAt);
  const angle = clampScore(
    (title.length >= 10 && title.length <= 90 ? 100 : title.length > 0 ? 60 : 0) * 0.5 +
      (/(影响|信号|背后|观察|为什么|如何|风险|机会|趋势|impact|why|how)/i.test(combined)
        ? 100
        : 55) *
        0.3 +
      (keywords.length > 0 ? 100 : 45) * 0.2,
  );
  const checks = [
    {
      id: "substance",
      label: "信息密度",
      value: substance,
      detail:
        facts.length > 0
          ? `识别到 ${facts.length} 个数字/专名线索。`
          : "数字、专名或来源线索偏少。",
    },
    {
      id: "relevance",
      label: "选题相关",
      value: relevance,
      detail:
        keywords.length > 0
          ? `命中 ${keywords.slice(0, 4).join("、")}。`
          : "暂未命中重点领域关键词。",
    },
    {
      id: "freshness",
      label: "时效性",
      value: freshness,
      detail:
        freshness >= 70
          ? "有明显近期/最新信号。"
          : "缺少明确时间线，建议人工确认是否过时。",
    },
    {
      id: "angle",
      label: "成稿角度",
      value: angle,
      detail:
        angle >= 70
          ? "标题和正文已有可延展角度。"
          : "建议先补充观点、影响或后续观察。",
    },
  ];
  const score = clampScore(
    substance * 0.32 + relevance * 0.28 + freshness * 0.2 + angle * 0.2,
  );
  const reasons = checks
    .filter((check) => check.value >= 70)
    .map((check) => check.detail)
    .slice(0, 3);
  return {
    score,
    status: priorityStatusForScore(score),
    checks,
    reasons,
    method: "local-priority-v1",
    updatedAt: new Date().toISOString(),
  };
}

function duplicateStatusForScore(score) {
  if (score >= DUPLICATE_BLOCK_SCORE) return "duplicate";
  if (score >= DUPLICATE_REVIEW_SCORE) return "possible";
  return "unique";
}

function duplicateScore(left, right) {
  const leftTitle = shingles(left.sourceTitle || "", 4);
  const rightTitle = shingles(right.sourceTitle || "", 4);
  const leftBody = shingles(left.sourceText || "", 8);
  const rightBody = shingles(right.sourceText || "", 8);
  const titleScore = jaccardSimilarity(leftTitle, rightTitle);
  const bodyScore = jaccardSimilarity(leftBody, rightBody);
  return clampScore(titleScore * 0.55 + bodyScore * 0.45);
}

function evaluateContentDuplicates(item, peers = []) {
  const matches = peers
    .filter((peer) => peer.id !== item.id)
    .map((peer) => ({
      id: peer.id,
      title: cleanString(peer.sourceTitle, 180),
      sourceUrl: cleanString(peer.sourceUrl, 1000),
      stage: peer.stage,
      createdAt: peer.createdAt,
      score: duplicateScore(item, peer),
    }))
    .filter((match) => match.score >= DUPLICATE_REVIEW_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const score = matches[0]?.score ?? 0;
  return {
    status: duplicateStatusForScore(score),
    score,
    matches,
    method: "local-duplicate-v1",
    updatedAt: new Date().toISOString(),
  };
}

function contentItemWithQuality(item) {
  const base = {
    ...item,
    priorityReport: evaluateContentPriority(item),
  };
  if (!normalizeWhitespace(item.draftBody || "")) {
    const { qualityReport, ...rest } = base;
    return rest;
  }
  return {
    ...base,
    qualityReport: evaluateContentQuality(base),
  };
}

function contentItemsWithReports(items) {
  const baseItems = items.map((item) => contentItemWithQuality(item));
  return baseItems.map((item, index) => ({
    ...item,
    duplicateReport: evaluateContentDuplicates(item, baseItems.slice(index + 1)),
  }));
}

function contentItemWithReports(item, peers = []) {
  const baseItem = contentItemWithQuality(item);
  const basePeers = peers.map((peer) => contentItemWithQuality(peer));
  return {
    ...baseItem,
    duplicateReport: evaluateContentDuplicates(baseItem, basePeers),
  };
}

function buildContentItem(patch, now = new Date().toISOString()) {
  const item = {
    id: crypto.randomUUID(),
    sourceTitle: patch.sourceTitle,
    sourceUrl: patch.sourceUrl ?? "",
    sourceText: patch.sourceText,
    sourceType: patch.sourceType ?? "手动素材",
    stage: "collected",
    tags: patch.tags ?? [],
    createdAt: now,
    updatedAt: now,
    draftTitle: patch.draftTitle,
    draftBody: patch.draftBody,
    imagePrompt: patch.imagePrompt,
    coverUrl: patch.coverUrl,
  };
  return contentItemWithQuality(item);
}

async function addContentItems(items) {
  const current = contentItemsWithReports(await readContentRaw());
  const existingUrls = new Set(
    current.map((item) => item.sourceUrl).filter(Boolean),
  );
  const uniqueItems = [];
  for (const item of items) {
    if (item.sourceUrl && existingUrls.has(item.sourceUrl)) continue;
    const nextItem = contentItemWithReports(item, [...uniqueItems, ...current]);
    uniqueItems.push(nextItem);
    if (item.sourceUrl) existingUrls.add(item.sourceUrl);
  }
  if (uniqueItems.length > 0) {
    await writeContentRaw([...uniqueItems, ...current]);
  }
  return {
    items: uniqueItems,
    skipped: items.length - uniqueItems.length,
  };
}

function validateCollectUrl(rawUrl) {
  const url = new URL(cleanString(rawUrl, 1000));
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only http and https URLs are supported");
  }
  return url.href;
}

async function fetchText(url, accept) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: accept,
        "User-Agent":
          "GainbriefPublisher/0.1 (+https://gainbrief.com; content collection)",
      },
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_COLLECT_BYTES) {
      throw new Error("Remote document is too large");
    }
    return {
      contentType: response.headers.get("content-type") ?? "",
      text: await response.text(),
      finalUrl: response.url,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function extractArticle(html, url) {
  const dom = new JSDOM(html, { url });
  try {
    const doc = dom.window.document;
    const reader = new Readability(doc);
    const article = reader.parse();
    const metaTitle =
      doc.querySelector('meta[property="og:title"]')?.getAttribute("content") ??
      doc.querySelector('meta[name="twitter:title"]')?.getAttribute("content") ??
      doc.title;
    const metaDescription =
      doc
        .querySelector('meta[name="description"]')
        ?.getAttribute("content") ??
      doc
        .querySelector('meta[property="og:description"]')
        ?.getAttribute("content") ??
      "";
    const title = cleanString(article?.title ?? metaTitle, 240);
    const text = normalizeWhitespace(
      article?.textContent ??
        [metaDescription, doc.body?.textContent ?? ""].filter(Boolean).join("\n\n"),
    );
    if (!title || text.length < 80) {
      throw new Error("没有提取到足够的正文内容");
    }
    return { title, text, excerpt: cleanString(article?.excerpt ?? metaDescription, 500) };
  } finally {
    dom.window.close();
  }
}

function rssItemBody(item, sourceUrl) {
  const raw =
    item?.["content:encoded"] ??
    item?.content ??
    item?.summary ??
    item?.description ??
    "";
  const text = htmlToPlainText(xmlText(raw) || String(raw ?? ""), sourceUrl);
  return text || normalizeWhitespace(xmlText(item?.description));
}

function extractRssItems(xml, feedUrl, limit) {
  const parser = new XMLParser({
    cdataPropName: "#cdata",
    ignoreAttributes: false,
    textNodeName: "#text",
  });
  const parsed = parser.parse(xml);
  const rssItems = toArray(parsed?.rss?.channel?.item);
  const atomItems = toArray(parsed?.feed?.entry);
  const sourceItems =
    rssItems.length > 0
      ? rssItems.map((item) => ({
          title: xmlText(item.title),
          link: resolveCollectedUrl(item.link ?? item.guid, feedUrl),
          body: rssItemBody(item, resolveCollectedUrl(item.link, feedUrl) || feedUrl),
        }))
      : atomItems.map((entry) => {
          const link = atomLink(entry, feedUrl);
          return {
            title: xmlText(entry.title),
            link,
            body: rssItemBody(entry, link || feedUrl),
          };
        });
  return sourceItems
    .filter((item) => item.title && item.body.length >= 20)
    .slice(0, limit);
}

async function collectUrlToContent({ url, tags = [], sourceType = "网页采集" }) {
  const fetched = await fetchText(
    validateCollectUrl(url),
    "text/html,application/xhtml+xml,application/xml;q=0.8,*/*;q=0.5",
  );
  const extracted = extractArticle(fetched.text, fetched.finalUrl);
  const item = buildContentItem({
    sourceTitle: extracted.title,
    sourceUrl: fetched.finalUrl,
    sourceText: extracted.text,
    sourceType,
    tags,
  });
  const result = await addContentItems([item]);
  return {
    ...result,
    item: result.items[0] ?? null,
    extracted: {
      title: extracted.title,
      excerpt: extracted.excerpt,
      length: extracted.text.length,
      contentType: fetched.contentType,
    },
  };
}

async function collectRssToContent({
  url,
  limit = DEFAULT_AUTOMATION_SETTINGS.rssLimit,
  tags = [],
  sourceType = "RSS",
}) {
  const fetched = await fetchText(
    validateCollectUrl(url),
    "application/rss+xml,application/atom+xml,application/xml,text/xml,*/*;q=0.5",
  );
  const now = new Date().toISOString();
  const extractedItems = extractRssItems(fetched.text, fetched.finalUrl, limit);
  if (extractedItems.length === 0) {
    throw new Error("RSS feed 中没有可入库的条目");
  }
  const items = extractedItems.map((entry) =>
    buildContentItem(
      {
        sourceTitle: entry.title,
        sourceUrl: entry.link,
        sourceText: entry.body,
        sourceType,
        tags,
      },
      now,
    ),
  );
  return {
    ...(await addContentItems(items)),
    extracted: extractedItems.length,
  };
}

function contentPatchFromBody(body) {
  const patch = {};
  if (typeof body?.sourceTitle === "string") {
    patch.sourceTitle = cleanString(body.sourceTitle, 240);
  }
  if (typeof body?.sourceUrl === "string") {
    patch.sourceUrl = cleanString(body.sourceUrl, 1000);
  }
  if (typeof body?.sourceText === "string") {
    patch.sourceText = cleanString(body.sourceText, 120000);
  }
  if (typeof body?.sourceType === "string") {
    patch.sourceType = cleanString(body.sourceType, 120) || "手动素材";
  }
  if (typeof body?.stage === "string" && VALID_CONTENT_STAGES.has(body.stage)) {
    patch.stage = body.stage;
  }
  if (Array.isArray(body?.tags)) {
    patch.tags = cleanTags(body.tags);
  }
  if (typeof body?.draftTitle === "string") {
    patch.draftTitle = cleanString(body.draftTitle, 240);
  }
  if (typeof body?.draftBody === "string") {
    patch.draftBody = cleanString(body.draftBody, 120000);
  }
  if (typeof body?.imagePrompt === "string") {
    patch.imagePrompt = cleanString(body.imagePrompt, 8000);
  }
  if (typeof body?.coverUrl === "string") {
    patch.coverUrl = cleanString(body.coverUrl, 1000) || null;
  }
  return patch;
}

function queueJobFromBody(body) {
  const status = VALID_POST_STATUSES.has(body?.status) ? body.status : "draft";
  const requestedAccountId = cleanString(body?.accountId, 120);
  const autoAssign = Boolean(body?.autoAssign) || !requestedAccountId || requestedAccountId === "__auto__";
  const accountGroup = cleanString(body?.accountGroup, 80);
  return {
    contentId:
      typeof body?.contentId === "string" && body.contentId.trim()
        ? body.contentId.trim()
        : null,
    accountId: autoAssign ? "" : requestedAccountId,
    autoAssign,
    accountGroup: autoAssign ? accountGroup : "",
    channelId: cleanString(body?.channelId, 120),
    title: cleanString(body?.title, 240),
    body: sanitizePublishBody(cleanString(body?.body, 120000)),
    spaceSlug: cleanString(body?.spaceSlug, 120),
    coverUrl: cleanString(body?.coverUrl, 1000) || null,
    tags: cleanTags(body?.tags),
    knowledgeCitations: sanitizeKnowledgeCitations(body?.knowledgeCitations),
    status,
    scheduledAt: cleanScheduledAt(body?.scheduledAt),
  };
}

function queueJobPatchFromBody(body, current) {
  const patch = {};
  const has = (field) => Object.prototype.hasOwnProperty.call(body, field);
  const requestedAccountId = has("accountId")
    ? cleanString(body.accountId, 120)
    : current.accountId;
  const nextAutoAssign =
    has("autoAssign") || has("accountId")
      ? Boolean(body.autoAssign) || !requestedAccountId || requestedAccountId === "__auto__"
      : Boolean(current.autoAssign);
  if (has("accountId") || has("autoAssign")) {
    patch.autoAssign = nextAutoAssign;
    patch.accountId = nextAutoAssign ? "" : requestedAccountId;
  }
  if (has("accountGroup") || has("accountId") || has("autoAssign")) {
    patch.accountGroup = nextAutoAssign
      ? cleanString(has("accountGroup") ? body.accountGroup : current.accountGroup, 80)
      : "";
  }
  if (has("channelId")) {
    patch.channelId = cleanString(body.channelId, 120);
  }
  if (typeof body?.title === "string") {
    patch.title = cleanString(body.title, 240);
  }
  if (typeof body?.body === "string") {
    patch.body = sanitizePublishBody(cleanString(body.body, 120000));
  }
  if (typeof body?.spaceSlug === "string") {
    patch.spaceSlug = cleanString(body.spaceSlug, 120);
  }
  if (typeof body?.coverUrl === "string") {
    patch.coverUrl = cleanString(body.coverUrl, 1000) || null;
  }
  if (Array.isArray(body?.tags)) {
    patch.tags = cleanTags(body.tags);
  }
  if (Array.isArray(body?.knowledgeCitations)) {
    patch.knowledgeCitations = sanitizeKnowledgeCitations(body.knowledgeCitations);
  }
  if (VALID_POST_STATUSES.has(body?.status)) {
    patch.status = body.status;
  }
  if (has("scheduledAt")) {
    patch.scheduledAt = cleanScheduledAt(body.scheduledAt);
  }
  if (VALID_QUEUE_PATCH_STATUSES.has(body?.queueStatus)) {
    patch.queueStatus = body.queueStatus;
  }
  if (body?.resetAttempts === true) {
    patch.attempts = 0;
    patch.lastAttemptAt = undefined;
    patch.lastResult = undefined;
    patch.queueStatus = "ready";
  }
  return patch;
}

function cleanScheduledAt(value) {
  const raw = cleanString(value, 80);
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

function queueJobScheduledAt(job, fallback = "") {
  return cleanScheduledAt(job?.scheduledAt) || fallback;
}

function isQueueJobDue(job, now = Date.now()) {
  const scheduledAt = queueJobScheduledAt(job);
  if (!scheduledAt) return true;
  return new Date(scheduledAt).getTime() <= now;
}

function nextSpacedScheduledAt(jobs, spacingMinutes, nowIso) {
  const spacingMs = Math.max(0, Number(spacingMinutes) || 0) * 60 * 1000;
  if (!spacingMs) return nowIso;
  const nowMs = new Date(nowIso).getTime();
  const latestMs = jobs
    .filter((job) => ["ready", "failed", "publishing"].includes(job.queueStatus))
    .map((job) => new Date(queueJobScheduledAt(job, job.createdAt)).getTime())
    .filter(Number.isFinite)
    .reduce((max, value) => Math.max(max, value), nowMs - spacingMs);
  return new Date(Math.max(nowMs, latestMs + spacingMs)).toISOString();
}

async function addQueueJob(draft, now = new Date().toISOString(), options = {}) {
  const jobs = await readQueueRaw();
  const resolvedDraft = queueJobWithChannelSnapshot(draft, options.channels ?? []);
  const spacingMinutes = Number(options.spacingMinutes) || 0;
  const scheduledAt =
    queueJobScheduledAt(resolvedDraft) ||
    (spacingMinutes > 0 ? nextSpacedScheduledAt(jobs, spacingMinutes, now) : "");
  const job = {
    id: crypto.randomUUID(),
    ...resolvedDraft,
    queueStatus: "ready",
    attempts: 0,
    createdAt: now,
    ...(scheduledAt ? { scheduledAt } : {}),
  };
  jobs.unshift(job);
  await writeQueueRaw(jobs);

  if (job.contentId) {
    const items = await readContentRaw();
    const index = items.findIndex((item) => item.id === job.contentId);
    if (index !== -1) {
      items[index] = {
        ...items[index],
        stage: "queued",
        updatedAt: now,
      };
      await writeContentRaw(items);
    }
  }

  return job;
}

function addMinutesIso(value, minutes) {
  const base = new Date(value).getTime();
  if (!Number.isFinite(base)) return "";
  return new Date(base + Number(minutes) * 60_000).toISOString();
}

function queueBatchPlanFromStrategy(body, options) {
  const {
    strategy,
    channels,
    settings,
    accounts,
    logs,
    knowledgeBases,
    now,
    existingJobs = [],
  } = options;
  const title = cleanString(body?.title, 240);
  const bodyText = sanitizePublishBody(cleanString(body?.body, 120000));
  const baseSpaceSlug =
    cleanString(body?.spaceSlug, 120) ||
    strategy.defaultSpaceSlug ||
    settings.defaultSpaceSlug ||
    "general";
  if (!title || !bodyText || !baseSpaceSlug) {
    return {
      error: { statusCode: 400, body: { error: "Title, body and space are required" } },
    };
  }
  const requestedStatus = VALID_POST_STATUSES.has(body?.status)
    ? body.status
    : strategy.defaultPostStatus;
  const baseScheduledAt =
    cleanScheduledAt(body?.scheduledAt) ||
    (strategy.startDelayMinutes > 0
      ? addMinutesIso(now, strategy.startDelayMinutes)
      : strategy.perChannelSpacingMinutes > 0
        ? now
      : "");
  const jobs = [];
  const skipped = [];
  const schedulingSeed = [...existingJobs];
  for (const [index, channelId] of strategy.channelIds.entries()) {
    const { channel, issue } = resolveQueueChannel({ channelId }, channels);
    if (issue) {
      skipped.push({
        channelId,
        channelName: channel?.name ?? "",
        code: issue.code,
        message: issue.message,
      });
      continue;
    }
    const explicitScheduledAt =
      baseScheduledAt && strategy.perChannelSpacingMinutes > 0
        ? addMinutesIso(baseScheduledAt, index * strategy.perChannelSpacingMinutes)
        : baseScheduledAt;
    const scheduledAt =
      explicitScheduledAt ||
      (strategy.perChannelSpacingMinutes > 0
        ? addMinutesIso(now, index * strategy.perChannelSpacingMinutes)
        : settings.publishSpacingMinutes > 0
          ? nextSpacedScheduledAt(schedulingSeed, settings.publishSpacingMinutes, now)
          : "");
    const job = queueJobWithChannelSnapshot(
      {
        id: `preview:${index}:${channelId || "gainbrief"}`,
        contentId: cleanString(body?.contentId, 120) || null,
        channelId,
        accountId: "",
        autoAssign: true,
        accountGroup:
          channel?.type === "gainbrief"
            ? cleanString(body?.accountGroup ?? strategy.accountGroup, 80)
            : "",
        title,
        body: bodyText,
        spaceSlug:
          cleanString(body?.spaceSlug, 120) ||
          channel?.defaultSpaceSlug ||
          baseSpaceSlug,
        coverUrl: cleanString(body?.coverUrl, 1000) || null,
        tags: cleanTags(body?.tags),
        knowledgeCitations: sanitizeKnowledgeCitations(body?.knowledgeCitations),
        status: requestedStatus,
        queueStatus: "ready",
        attempts: 0,
        createdAt: now,
        ...(scheduledAt ? { scheduledAt } : {}),
      },
      channels,
    );
    jobs.push(job);
    schedulingSeed.unshift(job);
  }
  const validation = {
    ...validateQueueJobs(
      jobs,
      accounts,
      logs,
      settings,
      new Date(now).getTime(),
      knowledgeBases,
      channels,
    ),
    generatedAt: now,
  };
  const issuesByJobId = new Map();
  validation.issues.forEach((issue) => {
    const list = issuesByJobId.get(issue.job.id) ?? [];
    list.push(issue);
    issuesByJobId.set(issue.job.id, list);
  });
  const planned = jobs.map((job) => {
    const issues = issuesByJobId.get(job.id) ?? [];
    return {
      job: publicQueueJob(job),
      due: isQueueJobDue(job, new Date(now).getTime()),
      plannedAt: queueJobScheduledAt(job) || now,
      errorCount: issues.filter((issue) => issue.severity === "error").length,
      warningCount: issues.filter((issue) => issue.severity === "warn").length,
      issues: issues.map((issue) => ({
        severity: issue.severity,
        code: issue.code,
        label: issue.label,
        message: issue.message,
      })),
    };
  });
  const plannedTimes = planned
    .map((item) => new Date(item.plannedAt).getTime())
    .filter(Number.isFinite);
  const errors = validation.counts.errors + skipped.length;
  const warnings = validation.counts.warnings;
  return {
    generatedAt: now,
    strategy,
    jobs,
    planned,
    skipped,
    validation,
    summary: {
      targets: strategy.channelIds.length,
      planned: planned.length,
      skipped: skipped.length,
      errors,
      warnings,
      status: errors > 0 ? "fail" : warnings > 0 ? "warn" : "pass",
      earliestAt:
        plannedTimes.length > 0 ? new Date(Math.min(...plannedTimes)).toISOString() : "",
      latestAt:
        plannedTimes.length > 0 ? new Date(Math.max(...plannedTimes)).toISOString() : "",
    },
  };
}

async function addQueueJobsFromStrategy(body, options) {
  const existingJobs = await readQueueRaw();
  const plan = queueBatchPlanFromStrategy(body, {
    ...options,
    existingJobs,
  });
  if (plan.error) {
    return { result: plan.error };
  }
  const skipBlocked = Boolean(body?.skipBlocked);
  const skipped = [...plan.skipped];
  const jobsToCreate = skipBlocked
    ? plan.jobs.filter((job, index) => {
        const preview = plan.planned[index];
        if (!preview || preview.errorCount === 0) return true;
        skipped.push({
          channelId: preview.job.channelId ?? "",
          channelName: preview.job.channelName ?? "",
          code: "preview_blocked",
          message:
            preview.issues
              .filter((issue) => issue.severity === "error")
              .map((issue) => issue.message)
              .join("；") || "预演发现阻塞项，已跳过该渠道。",
        });
        return false;
      })
    : plan.jobs;
  const jobs = jobsToCreate.map((job) => ({
    ...job,
    id: crypto.randomUUID(),
  }));
  if (jobs.length > 0) {
    await writeQueueRaw([...jobs, ...existingJobs]);
    const contentId = cleanString(body?.contentId, 120);
    if (contentId) {
      const items = await readContentRaw();
      const index = items.findIndex((item) => item.id === contentId);
      if (index !== -1) {
        items[index] = {
          ...items[index],
          stage: "queued",
          updatedAt: options.now,
        };
        await writeContentRaw(items);
      }
    }
  }
  const latestJobs = jobs.length > 0 ? [...jobs, ...existingJobs] : existingJobs;
  return {
    result: {
      statusCode: jobs.length > 0 ? 201 : 409,
      body: {
        jobs,
        planned: plan.planned,
        skipped,
        summary: plan.summary,
        validation: plan.validation,
        strategy: plan.strategy,
        matrix: queueDistributionMatrixBody(
          latestJobs,
          options.accounts,
          options.logs,
          options.settings,
          options.knowledgeBases,
          options.channels,
          Date.now(),
        ),
      },
    },
  };
}

function reflowQueueSchedule(jobs, settings, options = {}) {
  const spacingMinutes = clampNumber(
    options.spacingMinutes,
    settings.publishSpacingMinutes ?? DEFAULT_AUTOMATION_SETTINGS.publishSpacingMinutes,
    0,
    1440,
  );
  const startAt = cleanScheduledAt(options.startAt) || new Date().toISOString();
  const spacingMs = spacingMinutes * 60 * 1000;
  const maxAttempts = clampNumber(
    settings.maxAttempts,
    DEFAULT_AUTOMATION_SETTINGS.maxAttempts,
    1,
    20,
  );
  const updatedAt = new Date().toISOString();
  let cursorMs = new Date(startAt).getTime();
  let updated = 0;
  const nextJobs = jobs.map((job) => {
    if (
      !["ready", "failed"].includes(job.queueStatus) ||
      (Number(job.attempts) || 0) >= maxAttempts
    ) {
      return job;
    }
    const scheduledAt = new Date(cursorMs).toISOString();
    cursorMs += spacingMs;
    updated += 1;
    return {
      ...job,
      scheduledAt,
      updatedAt,
    };
  });
  return {
    jobs: nextJobs,
    updated,
    spacingMinutes,
    startAt,
  };
}

function gainbriefPostPayload(job) {
  return sanitizeGainbriefPostPayload({
    title: job.title,
    body: job.body,
    space_slug: job.spaceSlug,
    cover_url: job.coverUrl,
    tags: job.tags,
    status: job.status,
  });
}

async function parseUpstreamBody(upstream) {
  const text = await upstream.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function spacesFromPayload(payload) {
  const rawSpaces = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray(payload.spaces)
      ? payload.spaces
      : null;
  if (!rawSpaces) return null;
  return rawSpaces
    .map((space) => {
      if (!space || typeof space !== "object") return null;
      const slug = cleanString(space.slug, 120);
      if (!slug) return null;
      return {
        id: cleanString(space.id, 120) || slug,
        slug,
        name: cleanString(space.name, 160) || slug,
      };
    })
    .filter(Boolean);
}

function spacesCountFromPayload(payload) {
  const spaces = spacesFromPayload(payload);
  if (spaces) return spaces.length;
  return null;
}

function upstreamErrorMessage(payload, fallback) {
  if (payload && typeof payload === "object" && "error" in payload) {
    return cleanString(payload.error, 300) || fallback;
  }
  if (typeof payload === "string") {
    return cleanString(payload, 300) || fallback;
  }
  return fallback;
}

function claudePromptParts(messages) {
  const system = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const user = messages
    .filter((message) => message.role !== "system")
    .map((message) => message.content)
    .join("\n\n");
  return { system, user };
}

function usesFixedSamplingModel(model) {
  const normalized = cleanString(model, 120).toLowerCase();
  return /^(gpt-5|o[134])(?:[.-]|$)/.test(normalized);
}

async function callOpenAiCompatible(settings, messages, temperature) {
  const endpoint = `${normalizeBaseUrl(settings.baseUrl)}/chat/completions`;
  const body = {
    model: settings.model,
    messages,
  };
  if (!usesFixedSamplingModel(settings.model)) {
    body.temperature = temperature;
  }
  const upstream = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = await parseUpstreamBody(upstream);
  if (!upstream.ok) {
    const message =
      typeof payload === "object" && payload
        ? payload.error?.message ?? payload.error ?? payload.message
        : payload;
    throw new Error(String(message || `${upstream.status} ${upstream.statusText}`));
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") {
    throw new Error("AI response missing message content");
  }
  return content;
}

async function callAnthropic(settings, messages, temperature) {
  const endpoint = `${normalizeBaseUrl(settings.baseUrl, DEFAULT_CLAUDE_BASE)}/messages`;
  const { system, user } = claudePromptParts(messages);
  const upstream = await fetch(endpoint, {
    method: "POST",
    headers: {
      "x-api-key": settings.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: 4096,
      temperature,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  const payload = await parseUpstreamBody(upstream);
  if (!upstream.ok) {
    const message =
      typeof payload === "object" && payload
        ? payload.error?.message ?? payload.error ?? payload.message
        : payload;
    throw new Error(String(message || `${upstream.status} ${upstream.statusText}`));
  }
  const content = payload?.content
    ?.filter((part) => part?.type === "text" && typeof part.text === "string")
    ?.map((part) => part.text)
    ?.join("\n");
  if (!content) {
    throw new Error("Claude response missing text content");
  }
  return content;
}

async function callChatCompletion(settings, messages, temperature = 0.45, meta = {}) {
  const startedAt = Date.now();
  const operation =
    cleanString(meta.operation, 80) || aiCostOperationForSlot(settings.slot);
  const baseEntry = {
    operation,
    label: cleanString(meta.label, 180) || costOperationLabel(operation),
    provider: settings.provider,
    model: settings.model,
    slot: normalizeAiSlot(settings.slot),
    profileLabel: settings.label,
    itemTitle: meta.itemTitle,
    units: meta.units,
  };
  try {
    const text =
      settings.provider === "anthropic"
        ? await callAnthropic(settings, messages, temperature)
        : await callOpenAiCompatible(settings, messages, temperature);
    await safeAppendApiCostLog({
      ...baseEntry,
      status: "success",
      costUsd: meta.billable === false ? 0 : meta.costUsd,
      durationMs: Date.now() - startedAt,
      message: meta.message,
    });
    return text;
  } catch (error) {
    await safeAppendApiCostLog({
      ...baseEntry,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

function isImageGenerationModel(model) {
  return /(gpt-image|dall-e|imagen|flux|stable-diffusion|image)/i.test(
    cleanString(model, 120),
  );
}

async function probeOpenAiCompatibleModel(settings) {
  const upstream = await fetch(
    `${normalizeBaseUrl(settings.baseUrl)}/models/${encodeURIComponent(settings.model)}`,
    {
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    },
  );
  const payload = await parseUpstreamBody(upstream);
  if (!upstream.ok) {
    const message =
      typeof payload === "object" && payload
        ? payload.error?.message ?? payload.error ?? payload.message
        : payload;
    throw new Error(String(message || `${upstream.status} ${upstream.statusText}`));
  }
  return payload;
}

async function runAiProfileHealthCheck(profile) {
  const provider = normalizeAiProvider(profile.provider);
  const slot = normalizeAiSlot(profile.slot);
  const startedAt = Date.now();
  try {
    const settings = {
      ...profile,
      provider,
      source: "local",
      baseUrl: normalizeBaseUrl(profile.baseUrl, defaultAiBase(provider)),
      model:
        cleanString(profile.model, 120) ||
        defaultModelForSlot(provider, normalizeAiSlot(profile.slot)),
      apiKey: await decryptToken(profile.apiKeyBox),
    };
    if (
      slot === "image" &&
      settings.provider === "openai-compatible" &&
      isImageGenerationModel(settings.model)
    ) {
      await probeOpenAiCompatibleModel(settings);
      return {
        ok: true,
        status: "success",
        latencyMs: Date.now() - startedAt,
        message: "Images API 配置可用；未实际生图，避免消耗额度。",
      };
    }

    const text = await callChatCompletion(
      settings,
      [
        { role: "system", content: "只回复 ok，不要解释。" },
        { role: "user", content: "health check" },
      ],
      0,
      {
        operation: "ai_health_check",
        label: `${profile.label || "AI"} 连接测试`,
        billable: false,
      },
    );
    const reply = cleanString(text, 80) || "ok";
    if (slot === "image" && settings.provider === "anthropic") {
      return {
        ok: true,
        status: "warning",
        latencyMs: Date.now() - startedAt,
        message: `Claude 连接正常，可生成封面提示词；直接生图仍需 OpenAI-compatible Images API。返回：${reply}`,
      };
    }
    return {
      ok: true,
      status: "success",
      latencyMs: Date.now() - startedAt,
      message: `连接正常。返回：${reply}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: "failed",
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

async function callImageGeneration(settings, prompt, options = {}) {
  if (settings.provider !== "openai-compatible") {
    throw new Error("图片生成需要 OpenAI-compatible Images API；Claude 可用于生成封面提示词。");
  }
  const startedAt = Date.now();
  const model = cleanString(options.model, 120) || settings.model || DEFAULT_IMAGE_MODEL;
  const size = normalizeImageSize(options.size, model);
  const quality = normalizeImageQuality(options.quality, model);
  const outputFormat = normalizeImageFormat(options.outputFormat);
  const requestBody = {
    model,
    prompt: cleanString(prompt, 12000),
    n: 1,
    size,
    quality,
  };
  if (!model.startsWith("dall-e")) {
    requestBody.output_format = outputFormat;
  } else {
    requestBody.response_format = "b64_json";
  }

  try {
    const upstream = await fetch(`${normalizeBaseUrl(settings.baseUrl)}/images/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });
    const payload = await parseUpstreamBody(upstream);
    if (!upstream.ok) {
      const message =
        typeof payload === "object" && payload
          ? payload.error?.message ?? payload.error ?? payload.message
          : payload;
      throw new Error(String(message || `${upstream.status} ${upstream.statusText}`));
    }
    const image = payload?.data?.[0];
    if (!image) {
      throw new Error("Image API response missing data[0]");
    }
    let result;
    if (image.b64_json) {
      const mimeType = mimeFromFormat(payload.output_format ?? outputFormat);
      result = {
        dataUrl: `data:${mimeType};base64,${image.b64_json}`,
        mimeType,
        revisedPrompt: image.revised_prompt ?? "",
        model,
        size: payload.size ?? size,
        quality: payload.quality ?? quality,
      };
    } else if (image.url) {
      const downloaded = await imageUrlToDataUrl(image.url);
      result = {
        ...downloaded,
        revisedPrompt: image.revised_prompt ?? "",
        model,
        size: payload.size ?? size,
        quality: payload.quality ?? quality,
        sourceUrl: image.url,
      };
    } else {
      throw new Error("Image API response missing b64_json or url");
    }
    await safeAppendApiCostLog({
      operation: "ai_cover_image",
      label: "AI 封面图生成",
      provider: settings.provider,
      model,
      slot: "image",
      profileLabel: settings.label,
      status: "success",
      durationMs: Date.now() - startedAt,
      message: `${size} / ${quality}`,
    });
    return result;
  } catch (error) {
    await safeAppendApiCostLog({
      operation: "ai_cover_image",
      label: "AI 封面图生成",
      provider: settings.provider,
      model,
      slot: "image",
      profileLabel: settings.label,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

async function uploadGeneratedCoverToGainbrief(image, account, title) {
  const startedAt = Date.now();
  const { mimeType, buffer } = dataUrlToImageBuffer(image.dataUrl);
  const extension = extensionFromMime(mimeType || image.mimeType);
  const fileBase = cleanString(title, 80)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "gainbrief-cover";
  const form = new FormData();
  form.append(
    "file",
    new Blob([buffer], { type: mimeType || image.mimeType || "image/png" }),
    `${fileBase}-${Date.now()}.${extension}`,
  );
  const token = await decryptToken(account.tokenBox);
  try {
    const upstream = await fetch(`${GAINBRIEF_BASE}/uploads/post-cover`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const payload = await parseUpstreamBody(upstream);
    if (!upstream.ok) {
      const message =
        typeof payload === "object" && payload
          ? payload.error?.message ?? payload.error ?? payload.message
          : payload;
      throw new Error(String(message || `${upstream.status} ${upstream.statusText}`));
    }
    const url = cleanString(payload?.url, 1000);
    if (!url) throw new Error("Gainbrief upload response missing url");
    await safeAppendApiCostLog({
      operation: "upload_cover",
      label: "封面上传 Gainbrief",
      accountLabel: account.label,
      itemTitle: title,
      status: "success",
      durationMs: Date.now() - startedAt,
      message: url,
    });
    return url;
  } catch (error) {
    await safeAppendApiCostLog({
      operation: "upload_cover",
      label: "封面上传 Gainbrief",
      accountLabel: account.label,
      itemTitle: title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

function rewriteMessages(item, skill) {
  return [
    {
      role: "system",
      content:
        "你是资深中文商业/财经内容编辑。你的任务是基于素材事实写原创分析文章，不复制原文表达，不编造事实，不添加未经确认的数据。",
    },
    {
      role: "user",
      content: `请基于下面素材生成一篇可发布到 Gainbrief 的中文 Markdown 草稿。

要求：
1. 先提炼事实，再重组逻辑，不做逐句同义替换。
2. 保留可验证事实、数字、人物、公司、时间；不确定处写入 notes。
3. 输出结构建议：导语、核心要点、背景、影响、后续观察。
4. 语气专业、自然，适合商业/财经读者。
5. 如有来源链接，在文末保留“来源：...”。

${aiGenerationSchemaText()}

素材标题：${item.sourceTitle}
来源链接：${item.sourceUrl || "无"}
标签：${item.tags.join(", ") || "无"}

素材正文：
${cleanString(item.sourceText, 24000)}${skillInstruction(skill)}`,
    },
  ];
}

function translateMessages(input, skill) {
  return translateMessagesForMode(input, skill, "bilingual");
}

function normalizeTranslationMode(value) {
  return ["zh_to_en", "en_to_zh", "bilingual"].includes(value)
    ? value
    : "bilingual";
}

function translateMessagesForMode(input, skill, mode = "bilingual") {
  const normalizedMode = normalizeTranslationMode(mode);
  const goalText =
    normalizedMode === "zh_to_en"
      ? "输出英文终稿。英文要像原生商业/财经内容，不直译；notes 写语义漂移风险。"
      : normalizedMode === "en_to_zh"
        ? "输出中文终稿。中文要自然、专业、适合中文商业/财经读者；notes 写语义漂移风险。"
        : "输出中英双语发布版。body 中先放“## 中文版”，再放“## English Version”；notes 写语义漂移风险。";
  return [
    {
      role: "system",
      content:
        "你是中英双语商业内容编辑。你会做自然化翻译、回译校验和事实漂移提醒，输出适合发布的 Markdown。",
    },
    {
      role: "user",
      content: `请对下面文章做自然化翻译。

要求：
1. ${goalText}
2. 保留事实、数字、人物、公司、时间和因果关系。
3. 不新增原文没有支持的事实、数字、结论。
4. 做一次语义一致性检查，把可能漂移或需要人工确认的点写进 notes。

${aiGenerationSchemaText()}

标题：
${input.title}

正文：
${cleanString(input.body, 24000)}${skillInstruction(skill)}`,
    },
  ];
}

function translationRoundLabel(direction) {
  if (direction === "zh_to_en") return "中文 → 英文自然化";
  if (direction === "en_to_zh") return "英文 → 中文回译";
  if (direction === "zh_to_en_check") return "中文 → 英文回译校验";
  if (direction === "en_to_zh_check") return "英文 → 中文回译校验";
  if (direction === "zh_refine") return "中文终稿优化";
  return "英文终稿优化";
}

function translationRoundMessages(original, current, round, totalRounds, direction, skill) {
  const label = translationRoundLabel(direction);
  const target =
    direction === "zh_to_en" || direction === "zh_to_en_check" || direction === "en_refine"
      ? "英文"
      : direction === "en_to_zh" || direction === "en_to_zh_check" || direction === "zh_refine"
        ? "中文"
        : "英文";
  const emphasis =
    direction === "en_to_zh_check" || direction === "zh_to_en_check"
      ? "这一轮是回译校验。请保留事实、数字、人物、公司和因果关系，notes 里列出与原文相比可能漂移的点。"
      : direction === "en_to_zh"
        ? "这一轮是中文自然化。请不要翻译腔，要重组为中文商业评论表达，但不得新增未经原文支持的事实。"
      : direction === "en_refine"
        ? "这一轮是英文终稿优化。请让英文读起来像原生商业评论，不要保留翻译腔，并继续检查事实漂移。"
        : direction === "zh_refine"
          ? "这一轮是中文终稿优化。请让中文读起来像原生商业评论，不要保留翻译腔，并继续检查事实漂移。"
        : "这一轮是英文自然化。请不要直译，要重组句式，但不得新增未经原文支持的事实。";
  return [
    {
      role: "system",
      content:
        "你是中英双语商业内容编辑。你会按轮次做自然化翻译、回译校验和事实漂移提醒。只输出 JSON。",
    },
    {
      role: "user",
      content: `请执行第 ${round}/${totalRounds} 轮多轮翻译：${label}。

目标语言：${target}
${emphasis}

输出要求：
1. title 使用目标语言。
2. body 只输出本轮目标语言的 Markdown 正文。
3. tags 尽量保留原始标签，必要时翻译为目标语言。
4. notes 写本轮发现的语义漂移、事实风险或需要人工确认的点。

${aiGenerationSchemaText()}

原始标题：
${original.title}

原始正文：
${cleanString(original.body, 18000)}

上一轮标题：
${current.title}

上一轮正文：
${cleanString(current.body, 18000)}${round === 1 ? skillInstruction(skill) : ""}`,
    },
  ];
}

function translationFinalMessages(original, current, traces, skill, mode = "bilingual") {
  const normalizedMode = normalizeTranslationMode(mode);
  const traceSummary = traces
    .map((trace) => {
      const notes = trace.notes.length > 0 ? `；风险：${trace.notes.join("；")}` : "";
      return `第 ${trace.round} 轮 ${translationRoundLabel(trace.direction)}：${trace.title}${notes}`;
    })
    .join("\n");
  const finalRequirement =
    normalizedMode === "zh_to_en"
      ? "body 只输出英文终稿。英文要像原生商业/财经内容，不直译。"
      : normalizedMode === "en_to_zh"
        ? "body 只输出中文终稿。中文要自然、专业、适合中文商业/财经读者。"
        : "body 中先放“## 中文版”，再放“## English Version”。";
  return [
    {
      role: "system",
      content:
        "你是中英双语商业内容主编。你会把多轮翻译结果收束成可发布 Markdown，并明确标出事实漂移风险。只输出 JSON。",
    },
    {
      role: "user",
      content: `请根据原文和多轮翻译结果，输出最终可发布版本。

要求：
1. ${finalRequirement}
2. 不新增原文没有支持的事实、数字、结论。
3. notes 汇总仍需人工确认的语义漂移或事实风险。

${aiGenerationSchemaText()}

原始标题：
${original.title}

原始正文：
${cleanString(original.body, 18000)}

最后一轮标题：
${current.title}

最后一轮正文：
${cleanString(current.body, 18000)}

轮次记录：
${traceSummary}${skillInstruction(skill)}`,
    },
  ];
}

function translationRoundDirection(round, mode = "bilingual") {
  const normalizedMode = normalizeTranslationMode(mode);
  if (normalizedMode === "en_to_zh") {
    if (round === 1) return "en_to_zh";
    if (round === 2) return "zh_to_en_check";
    return "zh_refine";
  }
  if (normalizedMode === "zh_to_en") {
    if (round === 1) return "zh_to_en";
    if (round === 2) return "en_to_zh_check";
    return "en_refine";
  }
  if (round === 1) return "zh_to_en";
  if (round === 2) return "en_to_zh_check";
  return "en_refine";
}

function translationTraceFromResult(round, direction, result) {
  return {
    round,
    direction,
    label: translationRoundLabel(direction),
    title: result.title,
    body: result.body,
    bodyPreview: cleanString(result.body, 700),
    tags: result.tags,
    notes: result.notes,
  };
}

async function runMultiRoundTranslation(settings, input, skill, roundCount, mode = "bilingual") {
  let current = {
    title: input.title,
    body: input.body,
    tags: cleanTags(input.tags),
    notes: [],
  };
  const traces = [];
  for (let round = 1; round <= roundCount; round += 1) {
    const direction = translationRoundDirection(round, mode);
    const modelText = await callChatCompletion(
      settings,
      translationRoundMessages(input, current, round, roundCount, direction, skill),
      direction === "en_to_zh" ? 0.25 : 0.35,
      {
        operation: "ai_translate",
        label: `AI 翻译第 ${round} 轮`,
        itemTitle: input.title,
      },
    );
    const result = cleanAiResult(parseModelJson(modelText));
    if (!result.title || !result.body) {
      throw new Error(`AI 第 ${round} 轮翻译缺少 title 或 body`);
    }
    current = result;
    traces.push(translationTraceFromResult(round, direction, result));
  }
  const finalText = await callChatCompletion(
    settings,
    translationFinalMessages(input, current, traces, skill, mode),
    0.3,
    {
      operation: "ai_translate",
      label: "AI 翻译终稿优化",
      itemTitle: input.title,
    },
  );
  const result = cleanAiResult(parseModelJson(finalText));
  if (!result.title || !result.body) {
    throw new Error("AI 多轮翻译终稿缺少 title 或 body");
  }
  return { result, rounds: traces };
}

function imagePromptMessages(input, skill) {
  return [
    {
      role: "system",
      content:
        "你是商业媒体视觉总监。你会把文章内容转成适合 AI 图像模型的高质量封面提示词，不生成受版权保护的人物、Logo 或文字。",
    },
    {
      role: "user",
      content: `请为下面文章生成网站横版封面图提示词。

要求：
1. 16:9 横版，适合商业/财经分析文章。
2. 画面高级、克制、编辑部风格，避免文字、Logo、夸张表情和版权人物。
3. body 字段只输出最终图片生成提示词，可以包含中英关键词。
4. notes 写出任何版权或视觉风险。

${aiGenerationSchemaText()}

标题：
${input.title}

标签：
${input.tags.join(", ") || "无"}

正文摘要：
${cleanString(input.body, 3000)}${skillInstruction(skill)}`,
    },
  ];
}

function collectorScreenMessages(item, skill) {
  return [
    {
      role: "system",
      content:
        "你是内容采集编辑。你的任务是判断素材是否值得进入内容生产，提炼角度、风险和标签，不编造事实。",
    },
    {
      role: "user",
      content: `请对下面采集素材做筛选和编辑预处理。

要求：
1. 判断是否值得继续改写，给出清晰选题角度。
2. 标出需要人工核验的事实、数字或来源风险。
3. body 用 Markdown 输出：推荐角度、核心事实、风险、建议标题方向。
4. tags 输出 3-8 个适合归档/发布的标签。

${aiGenerationSchemaText()}

素材标题：${item.sourceTitle}
来源链接：${item.sourceUrl || "无"}
来源类型：${item.sourceType}
现有标签：${item.tags.join(", ") || "无"}

素材正文：
${cleanString(item.sourceText, 20000)}${skillInstruction(skill)}`,
    },
  ];
}

function creatorMessages(input, skill) {
  const knowledgeContext = cleanString(input.knowledgeContext, 20000);
  return [
    {
      role: "system",
      content:
        "你是商业媒体主编。你会把素材、观点和编辑要求整合成一篇完整可发布的中文 Markdown 文章，事实严谨，结构清楚。",
    },
    {
      role: "user",
      content: `请创建一篇可发布到 Gainbrief 的中文文章。

要求：
1. 如果给了素材，必须保留素材中的可验证事实和来源。
2. 如果给了现有标题/正文，把它当作编辑意图和草稿基础。
3. 如果给了知识库召回上下文，优先把它作为可信背景资料，但不要把“知识库召回上下文”等内部标题原样写进文章。
4. 输出完整 Markdown 正文，包含导语、核心分析、影响、后续观察。
5. 不确定或需要人工确认的事实写进 notes。

${aiGenerationSchemaText()}

当前标题：
${input.title || "无"}

当前正文/编辑意图：
${cleanString(input.body, 12000) || "无"}

素材标题：
${input.sourceTitle || "无"}

素材链接：
${input.sourceUrl || "无"}

素材正文：
${cleanString(input.sourceText, 20000) || "无"}

知识库召回上下文：
${knowledgeContext || "无"}

标签：
${input.tags.join(", ") || "无"}${skillInstruction(skill)}`,
    },
  ];
}

function publisherPlanMessages(input, skill) {
  return [
    {
      role: "system",
      content:
        "你是内容发布运营。你会在发布前检查文章质量、标题、标签、空间、状态和排队风险，给出可执行优化。",
    },
    {
      role: "user",
      content: `请为下面文章做发布前优化和排队建议。

要求：
1. 优化标题、正文首段和标签，但不要改变事实。
2. 检查是否适合当前 space/status。
3. body 输出优化后的 Markdown 正文。
4. notes 输出发布风险、建议空间、建议状态、是否适合现在入队。

${aiGenerationSchemaText()}

当前 space：${input.spaceSlug || "未设置"}
当前状态：${input.status || "draft"}
当前标签：${input.tags.join(", ") || "无"}

标题：
${input.title}

正文：
${cleanString(input.body, 24000)}${skillInstruction(skill)}`,
    },
  ];
}

async function updateContentImagePrompt(contentId, prompt) {
  const items = await readContentRaw();
  const index = items.findIndex((item) => item.id === contentId);
  if (index === -1) return null;
  const item = contentItemWithQuality({
    ...items[index],
    imagePrompt: prompt,
    stage: "image",
    updatedAt: new Date().toISOString(),
  });
  items[index] = item;
  await writeContentRaw(items);
  return item;
}

async function updateContentCoverAssets(contentId, patch) {
  const items = await readContentRaw();
  const index = items.findIndex((item) => item.id === contentId);
  if (index === -1) return null;
  const item = contentItemWithQuality({
    ...items[index],
    ...patch,
    imagePrompt: patch.imagePrompt ?? items[index].imagePrompt,
    coverUrl: patch.coverUrl ?? items[index].coverUrl,
    updatedAt: new Date().toISOString(),
  });
  items[index] = item;
  await writeContentRaw(items);
  return item;
}

async function updateContentWithAiResult(contentId, result, stage, options = {}) {
  const items = await readContentRaw();
  const index = items.findIndex((item) => item.id === contentId);
  if (index === -1) return null;
  const knowledgeCitations = sanitizeKnowledgeCitations(
    options.knowledgeCitations ?? items[index].knowledgeCitations,
  );
  const item = {
    ...items[index],
    draftTitle: result.title || items[index].draftTitle || items[index].sourceTitle,
    draftBody: result.body || items[index].draftBody,
    tags: result.tags.length > 0 ? result.tags : items[index].tags,
    stage,
    updatedAt: new Date().toISOString(),
    ...(knowledgeCitations.length > 0 ? { knowledgeCitations } : {}),
  };
  items[index] = contentItemWithQuality(item);
  await writeContentRaw(items);
  return items[index];
}

async function getAccount(id) {
  const accounts = await readAccountsRaw();
  return accounts.find((account) => account.id === id) ?? null;
}

function publicQueueJob(job) {
  return {
    id: job.id,
    title: job.title,
    spaceSlug: job.spaceSlug,
    status: job.status,
    queueStatus: job.queueStatus,
    scheduledAt: job.scheduledAt ?? "",
    accountGroup: job.accountGroup ?? "",
    autoAssign: Boolean(job.autoAssign),
    accountId: job.accountId ?? "",
    channelId: job.channelId ?? "",
    channelName: job.channelName ?? distributionChannelTypeText(job.channelType ?? "gainbrief"),
    channelType: job.channelType ?? "gainbrief",
  };
}

function publishPlanPreview(jobs, accounts, logs, limit, now = Date.now(), options = {}) {
  const simulatedLogs = [...logs];
  const knowledgeBases = Array.isArray(options.knowledgeBases) ? options.knowledgeBases : [];
  const channels = Array.isArray(options.channels) ? options.channels : [];
  const candidates = jobs
    .filter(
      (job) =>
        ["ready", "failed"].includes(job.queueStatus) &&
        isQueueJobDue(job, now),
    )
    .slice(0, limit);
  const plan = [];
  for (const job of candidates) {
    const { channel, issue: channelIssue } = resolveQueueChannel(job, channels);
    if (channelIssue) {
      plan.push({
        job: publicQueueJob(job),
        account: null,
        usage: null,
        round: null,
        status: "blocked",
        message: channelIssue.message,
      });
      continue;
    }
    const citationIssue = queueCitationIssue(job, knowledgeBases, options);
    if (citationIssue) {
      plan.push({
        job: publicQueueJob(job),
        account: null,
        usage: null,
        round: null,
        status: "blocked",
        message: citationIssue.message,
      });
      continue;
    }
    if (channel && channel.type !== "gainbrief") {
      plan.push({
        job: publicQueueJob(queueJobWithChannelSnapshot(job, channels)),
        account: null,
        usage: null,
        round: null,
        status: "ready",
        message:
          channel.type === "webhook"
            ? `将投递到 Webhook「${channel.name}」`
            : channel.type === "wordpress_rest"
              ? `将发布到 WordPress「${channel.name}」`
              : channel.type === "static_site"
                ? `将导出到静态站「${channel.name}」`
                : isSocialDistributionChannel(channel.type)
                  ? `将通过${distributionChannelTypeText(channel.type)}桥接「${channel.name}」发布`
                : `将投递到「${channel.name}」`,
      });
      continue;
    }
    const selection = chooseAccountForPublish(job, accounts, simulatedLogs, options);
    const item = {
      job: publicQueueJob(job),
      account: selection.account ? publicAccount(selection.account) : null,
      usage: selection.usage ?? null,
      round: selection.usage?.rotationRound ?? null,
      status: selection.account ? "ready" : "blocked",
      message: selection.account
        ? `将使用「${selection.account.label}」第 ${selection.usage?.rotationRound ?? 1} 轮发布`
        : selection.error ?? "没有可用账号",
    };
    plan.push(item);
    if (selection.account) {
      simulatedLogs.unshift({
        id: `preview-${job.id}`,
        type: "publish_success",
        createdAt: new Date(now + plan.length).toISOString(),
        accountId: selection.account.id,
        accountLabel: selection.account.label,
        title: job.title,
        status: job.status,
      });
    }
  }
  return plan;
}

function accountSpaceIssue(account, spaceSlug) {
  const slug = cleanString(spaceSlug, 120);
  if (!slug) {
    return {
      severity: "error",
      code: "missing_space",
      label: "缺少空间",
      message: "队列任务没有设置 space slug。",
    };
  }
  const cachedSpaces = Array.isArray(account?.spaces) ? account.spaces : [];
  if (cachedSpaces.length === 0) {
    return {
      severity: "warn",
      code: "space_cache_missing",
      label: "未同步空间",
      message: `账号「${account?.label ?? "未知账号"}」还没有缓存 spaces，无法确认 #${slug} 是否可用。`,
    };
  }
  if (!cachedSpaces.some((space) => space?.slug === slug)) {
    return {
      severity: "error",
      code: "invalid_space",
      label: "空间不可用",
      message: `账号「${account.label}」缓存的 spaces 不包含 #${slug}。`,
    };
  }
  return null;
}

function queueCitationHealthSummary(job, knowledgeBases = []) {
  const citations = sanitizeKnowledgeCitations(job.knowledgeCitations);
  if (citations.length === 0) {
    return {
      total: 0,
      valid: 0,
      invalid: 0,
      missingBases: 0,
      missingChunks: 0,
      uniqueBases: 0,
    };
  }
  const basesById = new Map(knowledgeBases.map((base) => [base.id, base]));
  let missingBases = 0;
  let missingChunks = 0;
  const validBaseIds = new Set();
  for (const citation of citations) {
    const base = basesById.get(citation.baseId);
    if (!base) {
      missingBases += 1;
      continue;
    }
    if (!Array.isArray(base.chunks) || !base.chunks.some((chunk) => chunk.id === citation.chunkId)) {
      missingChunks += 1;
      continue;
    }
    validBaseIds.add(citation.baseId);
  }
  const invalid = missingBases + missingChunks;
  return {
    total: citations.length,
    valid: citations.length - invalid,
    invalid,
    missingBases,
    missingChunks,
    uniqueBases: validBaseIds.size,
  };
}

function citationCoverageMinimum(settings = DEFAULT_AUTOMATION_SETTINGS) {
  return clampNumber(
    settings?.minCitationSources,
    DEFAULT_AUTOMATION_SETTINGS.minCitationSources,
    1,
    6,
  );
}

function queueCitationIssue(job, knowledgeBases = [], settings = DEFAULT_AUTOMATION_SETTINGS) {
  const health = queueCitationHealthSummary(job, knowledgeBases);
  const minCitationSources = citationCoverageMinimum(settings);
  if (health.total === 0) return null;
  if (health.invalid > 0) {
    return {
      severity: "error",
      code: "knowledge_citations_invalid",
      label: "知识引用失效",
      message: `知识引用 ${health.valid}/${health.total} 个可定位，${health.invalid} 个已失效；请重新召回后再发布。`,
    };
  }
  if (health.uniqueBases < minCitationSources) {
    return {
      severity: "warn",
      code: "knowledge_citations_narrow",
      label: "知识覆盖偏窄",
      message: `知识引用只覆盖 ${health.uniqueBases}/${minCitationSources} 份资料，建议补齐多来源引用。`,
    };
  }
  return null;
}

function queueCitationSummaryItems(citations, knowledgeBases = []) {
  const basesById = new Map(knowledgeBases.map((base) => [base.id, base]));
  return sanitizeKnowledgeCitations(citations).map((citation) => {
    const base = basesById.get(citation.baseId);
    const chunk = base?.chunks?.find((item) => item.id === citation.chunkId);
    const health = !base ? "资料已删除" : !chunk ? "切片已失效" : "可定位";
    return {
      baseTitle: citation.baseTitle,
      chunkTitle: citation.chunkTitle,
      score: citation.score,
      health,
      label: `${citation.baseTitle} / ${citation.chunkTitle}`,
    };
  });
}

function validateQueueJobs(
  jobs,
  accounts,
  logs,
  settings,
  now = Date.now(),
  knowledgeBases = [],
  channels = [],
) {
  const issues = [];
  const candidates = jobs.filter((job) => ["ready", "failed"].includes(job.queueStatus));
  for (const job of candidates) {
    const jobIssues = [];
    if (!cleanString(job.title, 300)) {
      jobIssues.push({
        severity: "error",
        code: "missing_title",
        label: "缺少标题",
        message: "标题为空，不能发布。",
      });
    }
    if (!normalizeWhitespace(job.body || "")) {
      jobIssues.push({
        severity: "error",
        code: "missing_body",
        label: "缺少正文",
        message: "正文为空，不能发布。",
      });
    }
    if (!cleanString(job.spaceSlug, 120)) {
      jobIssues.push({
        severity: "error",
        code: "missing_space",
        label: "缺少空间",
        message: "space slug 为空，不能发布。",
      });
    }
    if ((job.attempts ?? 0) >= settings.maxAttempts) {
      jobIssues.push({
        severity: "error",
        code: "attempts_exhausted",
        label: "重试超限",
        message: `已尝试 ${job.attempts ?? 0}/${settings.maxAttempts} 次，需要人工编辑或重置后再发布。`,
      });
    }
    if (!isQueueJobDue(job, now)) {
      jobIssues.push({
        severity: "warn",
        code: "scheduled",
        label: "尚未到点",
        message: `最早发布时间是 ${job.scheduledAt}。`,
      });
    }
    if (job.status === "published" && !cleanString(job.coverUrl, 1000)) {
      jobIssues.push({
        severity: "warn",
        code: "missing_cover",
        label: "缺少封面",
        message: "这条任务会直接发布，但没有封面；可先转为草稿再补图。",
      });
    }
    const citationIssue = queueCitationIssue(job, knowledgeBases, settings);
    if (citationIssue) jobIssues.push(citationIssue);

    const { channel, issue: channelIssue } = resolveQueueChannel(job, channels);
    if (channelIssue) jobIssues.push(channelIssue);

    let selection = { account: null };
    if (!channelIssue && channel?.type === "gainbrief") {
      selection = chooseAccountForPublish(job, accounts, logs, settings);
      if (!selection.account) {
        jobIssues.push({
          severity: "error",
          code: "account_blocked",
          label: "账号不可用",
          message: selection.error ?? "没有可用发布账号。",
        });
      } else {
        const spaceIssue = accountSpaceIssue(selection.account, job.spaceSlug);
        if (spaceIssue) jobIssues.push(spaceIssue);
      }
    }

    for (const issue of jobIssues) {
      issues.push({
        ...issue,
        job: publicQueueJob(job),
        account: selection.account ? publicAccount(selection.account) : null,
      });
    }
  }

  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warn").length;
  return {
    status: errors > 0 ? "fail" : warnings > 0 ? "warn" : "pass",
    counts: {
      total: jobs.length,
      checked: candidates.length,
      scheduled: candidates.filter((job) => !isQueueJobDue(job, now)).length,
      errors,
      warnings,
    },
    issues,
  };
}

function repairQueueAccounts(jobs, accounts, logs, settings, now = Date.now()) {
  const nextJobs = [...jobs];
  const repaired = [];
  const skipped = [];
  for (let index = 0; index < nextJobs.length; index += 1) {
    const job = nextJobs[index];
    if (!["ready", "failed"].includes(job.queueStatus)) continue;
    const currentSelection = chooseAccountForPublish(job, accounts, logs, settings);
    if (currentSelection.account) continue;
    const assignedAccount = accounts.find((account) => account.id === job.accountId);
    const candidates = [];
    if (!job.autoAssign) {
      const group = cleanString(job.accountGroup || assignedAccount?.group, 80);
      if (group) {
        candidates.push({ autoAssign: true, accountId: "", accountGroup: group });
      }
      candidates.push({ autoAssign: true, accountId: "", accountGroup: "" });
    } else if (job.accountGroup) {
      candidates.push({ autoAssign: true, accountId: "", accountGroup: "" });
    }
    const patch = candidates.find(
      (candidate) =>
        chooseAccountForPublish({ ...job, ...candidate }, accounts, logs, settings).account,
    );
    if (!patch) {
      skipped.push({
        job: publicQueueJob(job),
        reason: currentSelection.error ?? "没有可自动切换的账号。",
      });
      continue;
    }
    nextJobs[index] = {
      ...job,
      ...patch,
      autoAssigned: false,
      queueStatus: job.queueStatus === "failed" ? "ready" : job.queueStatus,
      lastResult: undefined,
      updatedAt: new Date(now).toISOString(),
    };
    const nextSelection = chooseAccountForPublish(nextJobs[index], accounts, logs, settings);
    repaired.push({
      job: publicQueueJob(nextJobs[index]),
      from: assignedAccount ? assignedAccount.label : job.autoAssign ? "账号池" : "未知账号",
      to: nextSelection.account ? publicAccount(nextSelection.account).label : "账号池自动分配",
      message: patch.accountGroup
        ? `改为分组「${patch.accountGroup}」自动分配`
        : "改为全部账号池自动分配",
    });
  }
  return { jobs: nextJobs, repaired, skipped };
}

function repairQueueCovers(jobs, now = Date.now()) {
  const nextJobs = [...jobs];
  const repaired = [];
  for (let index = 0; index < nextJobs.length; index += 1) {
    const job = nextJobs[index];
    if (!["ready", "failed"].includes(job.queueStatus)) continue;
    if (job.status !== "published" || cleanString(job.coverUrl, 1000)) continue;
    nextJobs[index] = {
      ...job,
      status: "draft",
      updatedAt: new Date(now).toISOString(),
    };
    repaired.push({
      job: publicQueueJob(nextJobs[index]),
      from: "published",
      to: "draft",
      message: "缺少封面，已先转为草稿发布。",
    });
  }
  return { jobs: nextJobs, repaired };
}

function repairSpaceSlugForAccount(account, fallbackSlug = "") {
  const cachedSpaces = Array.isArray(account?.spaces) ? account.spaces : [];
  if (cachedSpaces.length === 0) return "";
  const cleanFallback = cleanString(fallbackSlug, 120);
  if (cleanFallback && cachedSpaces.some((space) => space?.slug === cleanFallback)) {
    return cleanFallback;
  }
  return cachedSpaces.find((space) => space?.slug === "general")?.slug ?? cachedSpaces[0].slug;
}

function repairQueueSpaces(jobs, accounts, logs, settings, now = Date.now()) {
  const nextJobs = [...jobs];
  const repaired = [];
  const skipped = [];
  for (let index = 0; index < nextJobs.length; index += 1) {
    const job = nextJobs[index];
    if (!["ready", "failed"].includes(job.queueStatus)) continue;
    const selection = chooseAccountForPublish(job, accounts, logs, settings);
    if (!selection.account) {
      skipped.push({
        job: publicQueueJob(job),
        reason: selection.error ?? "没有可用账号，无法判断可用 space。",
      });
      continue;
    }
    const issue = accountSpaceIssue(selection.account, job.spaceSlug);
    if (!issue || !["missing_space", "invalid_space"].includes(issue.code)) {
      continue;
    }
    const nextSpaceSlug = repairSpaceSlugForAccount(
      selection.account,
      settings.defaultSpaceSlug,
    );
    if (!nextSpaceSlug) {
      skipped.push({
        job: publicQueueJob(job),
        account: publicAccount(selection.account),
        reason: `账号「${selection.account.label}」没有缓存 spaces，无法自动修复。`,
      });
      continue;
    }
    const from = job.spaceSlug || "";
    nextJobs[index] = {
      ...job,
      spaceSlug: nextSpaceSlug,
      updatedAt: new Date(now).toISOString(),
    };
    repaired.push({
      job: publicQueueJob(nextJobs[index]),
      account: publicAccount(selection.account),
      from,
      to: nextSpaceSlug,
      message: from
        ? `#${from} -> #${nextSpaceSlug}`
        : `补为 #${nextSpaceSlug}`,
    });
  }
  return {
    jobs: nextJobs,
    repaired,
    skipped,
  };
}

function repairQueueAttempts(jobs, settings, now = Date.now()) {
  const nextJobs = [...jobs];
  const repaired = [];
  for (let index = 0; index < nextJobs.length; index += 1) {
    const job = nextJobs[index];
    if (!["ready", "failed"].includes(job.queueStatus)) continue;
    const attempts = Number(job.attempts) || 0;
    if (attempts < settings.maxAttempts) continue;
    nextJobs[index] = {
      ...job,
      queueStatus: "ready",
      attempts: 0,
      lastAttemptAt: undefined,
      lastResult: undefined,
      updatedAt: new Date(now).toISOString(),
    };
    repaired.push({
      job: publicQueueJob(nextJobs[index]),
      from: attempts,
      to: 0,
      message: `${attempts} -> 0`,
    });
  }
  return {
    jobs: nextJobs,
    repaired,
  };
}

function repairQueueCitations(jobs, knowledgeBases, options = {}) {
  const nextJobs = [...jobs];
  const repaired = [];
  const skipped = [];
  const requestedJobId = cleanString(options.jobId, 120);
  const minCitationSources = citationCoverageMinimum(options);
  const recallLimit = Math.max(3, minCitationSources);
  const activeBases = knowledgeBases.filter(
    (base) => base.status === "active" && Array.isArray(base.chunks) && base.chunks.length > 0,
  );
  for (let index = 0; index < nextJobs.length; index += 1) {
    const job = nextJobs[index];
    if (requestedJobId && job.id !== requestedJobId) continue;
    if (!["ready", "failed"].includes(job.queueStatus)) continue;
    const health = queueCitationHealthSummary(job, activeBases);
    if (
      health.total === 0 ||
      (health.invalid === 0 && health.uniqueBases >= minCitationSources)
    ) {
      continue;
    }
    const before = queueCitationSummaryItems(job.knowledgeCitations, activeBases);
    if (activeBases.length === 0) {
      skipped.push({
        job: publicQueueJob(job),
        reason: "没有可用知识资料，无法重召回。",
      });
      continue;
    }
    const query = [job.title, job.body].filter(Boolean).join("\n\n").slice(0, 4000);
    const recall = recallKnowledgeFromBases(activeBases, {
      query,
      limit: recallLimit,
      perBaseLimit: 1,
      minScore: 1,
    });
    const knowledgeCitations = recall.matches
      .map(knowledgeCitationFromRecallMatch)
      .filter(Boolean);
    if (knowledgeCitations.length === 0) {
      skipped.push({
        job: publicQueueJob(job),
        reason: "没有召回到可用知识切片。",
      });
      continue;
    }
    nextJobs[index] = {
      ...job,
      knowledgeCitations,
      updatedAt: new Date().toISOString(),
    };
    repaired.push({
      job: publicQueueJob(nextJobs[index]),
      from: health.total,
      to: knowledgeCitations.length,
      before,
      after: queueCitationSummaryItems(knowledgeCitations, activeBases),
      message: `已重新召回 ${knowledgeCitations.length} 个知识切片。`,
    });
  }
  return { jobs: nextJobs, repaired, skipped };
}

function distributionPostPayload(job, channel) {
  const socialMeta = socialDistributionChannelMeta(channel.type);
  return {
    event: "post.publish",
    channel: {
      id: channel.id,
      name: channel.name,
      type: channel.type,
    },
    target: socialMeta
      ? {
          platform: channel.type,
          platform_label: socialMeta.label,
          delivery_mode: socialMeta.mode,
          bridge_required: true,
        }
      : null,
    post: {
      title: job.title,
      body: job.body,
      space_slug: job.spaceSlug,
      cover_url: job.coverUrl ?? null,
      tags: Array.isArray(job.tags) ? job.tags : [],
      status: job.status,
    },
    queue: {
      id: job.id,
      content_id: job.contentId ?? null,
      scheduled_at: job.scheduledAt ?? null,
      attempts: job.attempts ?? 0,
    },
    knowledge_citations: sanitizeKnowledgeCitations(job.knowledgeCitations),
    generated_at: new Date().toISOString(),
    source: "gainbrief-publisher",
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeStaticSlug(job) {
  const fromTitle = cleanString(job.title, 240)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return fromTitle || `post-${hashText(job.id || job.title).slice(0, 10)}`;
}

function staticOutputRoot(channel) {
  const configured = cleanString(channel.staticOutputPath, 500);
  return path.resolve(rootDir, configured || path.join("data", "static-sites", channel.id || "default"));
}

function articleBodyHtml(body) {
  const blocks = normalizeWhitespace(body).split(/\n{2,}/).filter(Boolean);
  if (blocks.length === 0) return "<p></p>";
  return blocks
    .map((block) => {
      const heading = block.match(/^(#{1,3})\s+(.+)$/);
      if (heading) {
        const level = Math.min(3, heading[1].length + 1);
        return `<h${level}>${escapeHtml(heading[2])}</h${level}>`;
      }
      return `<p>${escapeHtml(block).replaceAll("\n", "<br>")}</p>`;
    })
    .join("\n");
}

function staticPostHtml(job, payload, slug) {
  const tags = (job.tags ?? []).map((tag) => `<span>${escapeHtml(tag)}</span>`).join("");
  const cover = job.coverUrl
    ? `<img class="cover" src="${escapeHtml(job.coverUrl)}" alt="">`
    : "";
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(job.title)}</title>
  <style>
    body{margin:0;background:#f7f8f5;color:#17211b;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.7}
    main{max-width:760px;margin:0 auto;padding:48px 20px 64px}
    a{color:#176b4c}
    .meta,.tags{display:flex;flex-wrap:wrap;gap:8px;color:#66736b;font-size:13px}
    .tags span{border:1px solid #d7ded7;border-radius:999px;padding:2px 8px;background:#fff}
    h1{font-size:clamp(28px,4vw,44px);line-height:1.12;margin:18px 0}
    .cover{width:100%;border-radius:8px;margin:20px 0;object-fit:cover}
    article{margin-top:24px;font-size:17px}
  </style>
</head>
<body>
  <main>
    <a href="../index.html">返回列表</a>
    <h1>${escapeHtml(job.title)}</h1>
    <div class="meta">
      <span>${escapeHtml(job.spaceSlug || payload.post.space_slug || "general")}</span>
      <span>${escapeHtml(job.status)}</span>
      <span>${escapeHtml(new Date().toISOString())}</span>
      <span>${escapeHtml(slug)}</span>
    </div>
    ${tags ? `<div class="tags">${tags}</div>` : ""}
    ${cover}
    <article>${articleBodyHtml(job.body)}</article>
  </main>
</body>
</html>
`;
}

function staticPostMarkdown(job) {
  const frontmatter = [
    "---",
    `title: ${JSON.stringify(job.title)}`,
    `space: ${JSON.stringify(job.spaceSlug || "general")}`,
    `status: ${JSON.stringify(job.status)}`,
    `cover_url: ${JSON.stringify(job.coverUrl || "")}`,
    `tags: ${JSON.stringify(job.tags ?? [])}`,
    `created_at: ${JSON.stringify(new Date().toISOString())}`,
    "---",
    "",
  ].join("\n");
  return `${frontmatter}# ${job.title}\n\n${normalizeWhitespace(job.body)}\n`;
}

async function readStaticManifest(manifestPath) {
  try {
    const raw = await fs.readFile(manifestPath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function staticSiteIndexHtml(entries) {
  const rows = entries
    .map(
      (entry) => `<article>
        <a href="${escapeHtml(entry.html_path)}">${escapeHtml(entry.title)}</a>
        <small>${escapeHtml(entry.space_slug)} · ${escapeHtml(entry.status)} · ${escapeHtml(entry.updated_at)}</small>
      </article>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Gainbrief Publisher Static Export</title>
  <style>
    body{margin:0;background:#f7f8f5;color:#17211b;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    main{max-width:860px;margin:0 auto;padding:44px 20px 64px}
    h1{margin:0 0 20px;font-size:32px}
    article{border-top:1px solid #dbe2dc;padding:14px 0;display:grid;gap:4px}
    a{color:#176b4c;font-size:18px;font-weight:800;text-decoration:none}
    small{color:#66736b}
  </style>
</head>
<body>
  <main>
    <h1>静态站导出</h1>
    ${rows || "<p>暂无文章。</p>"}
  </main>
</body>
</html>
`;
}

async function writeStaticSitePost(job, channel) {
  const outputRoot = staticOutputRoot(channel);
  const postsDir = path.join(outputRoot, "posts");
  const slug = safeStaticSlug(job);
  const htmlPath = path.join(postsDir, `${slug}.html`);
  const markdownPath = path.join(postsDir, `${slug}.md`);
  const manifestPath = path.join(outputRoot, "posts.json");
  const indexPath = path.join(outputRoot, "index.html");
  const payload = distributionPostPayload(job, channel);
  const now = new Date().toISOString();

  await fs.mkdir(postsDir, { recursive: true });
  await Promise.all([
    fs.writeFile(htmlPath, staticPostHtml(job, payload, slug), "utf8"),
    fs.writeFile(markdownPath, staticPostMarkdown(job), "utf8"),
  ]);

  const htmlRelative = path.relative(outputRoot, htmlPath).replaceAll(path.sep, "/");
  const markdownRelative = path.relative(outputRoot, markdownPath).replaceAll(path.sep, "/");
  const manifest = await readStaticManifest(manifestPath);
  const nextEntry = {
    id: job.id,
    slug,
    title: job.title,
    status: job.status,
    space_slug: job.spaceSlug || "general",
    tags: job.tags ?? [],
    cover_url: job.coverUrl ?? null,
    html_path: htmlRelative,
    markdown_path: markdownRelative,
    updated_at: now,
  };
  const nextManifest = [
    nextEntry,
    ...manifest.filter((entry) => entry.id !== job.id && entry.slug !== slug),
  ].slice(0, 500);
  await Promise.all([
    fs.writeFile(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`, "utf8"),
    fs.writeFile(indexPath, staticSiteIndexHtml(nextManifest), "utf8"),
  ]);

  return {
    url: pathToFileURL(htmlPath).href,
    slug,
    outputRoot,
    htmlPath,
    markdownPath,
    manifestPath,
    htmlRelative,
    markdownRelative,
  };
}

function wordpressApiBase(channel) {
  const raw = cleanString(channel.endpointUrl, 2000);
  const url = new URL(raw || defaultChannelEndpoint("wordpress_rest"));
  const pathName = url.pathname.replace(/\/+$/, "");
  if (!pathName.endsWith("/wp-json")) {
    url.pathname = `${pathName}/wp-json`.replace(/\/+/g, "/");
  } else {
    url.pathname = pathName;
  }
  url.search = "";
  url.hash = "";
  return url.href.replace(/\/$/, "");
}

function wordpressApiUrl(channel, apiPath) {
  return `${wordpressApiBase(channel)}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;
}

async function wordpressAuthHeader(channel) {
  if (!channel.wordpressUsername || !channel.wordpressPasswordBox) return "";
  const password = await decryptToken(channel.wordpressPasswordBox);
  return `Basic ${Buffer.from(`${channel.wordpressUsername}:${password}`, "utf8").toString("base64")}`;
}

function wordpressErrorMessage(payload, fallback) {
  if (payload && typeof payload === "object") {
    return cleanString(payload.message ?? payload.error ?? payload.code, 500) || fallback;
  }
  return cleanString(payload || fallback, 500);
}

function wordpressStatusFromJob(job) {
  return job.status === "published" ? "publish" : "draft";
}

function wordpressPostPayload(job, tagIds = [], featuredMediaId = null) {
  const payload = {
    title: job.title,
    content: articleBodyHtml(job.body),
    status: wordpressStatusFromJob(job),
  };
  if (tagIds.length > 0) payload.tags = tagIds;
  if (featuredMediaId) payload.featured_media = featuredMediaId;
  if (job.coverUrl) {
    payload.meta = {
      gainbrief_cover_url: job.coverUrl,
    };
  }
  return payload;
}

async function wordpressRequest(channel, apiPath, options = {}) {
  const auth = await wordpressAuthHeader(channel);
  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(auth ? { Authorization: auth } : {}),
    ...(options.headers ?? {}),
  };
  const upstream = await fetch(wordpressApiUrl(channel, apiPath), {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const payload = await parseUpstreamBody(upstream);
  return { upstream, payload };
}

async function wordpressBinaryRequest(channel, apiPath, options = {}) {
  const auth = await wordpressAuthHeader(channel);
  const upstream = await fetch(wordpressApiUrl(channel, apiPath), {
    method: options.method ?? "POST",
    headers: {
      Accept: "application/json",
      ...(auth ? { Authorization: auth } : {}),
      ...(options.headers ?? {}),
    },
    body: options.body,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const payload = await parseUpstreamBody(upstream);
  return { upstream, payload };
}

function safeMediaFilename(rawFilename, mimeType, fallbackSeed) {
  const cleanName = cleanString(rawFilename, 180)
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "");
  const extension = extensionFromMime(mimeType);
  const base = cleanName || `cover-${hashText(fallbackSeed).slice(0, 10)}.${extension}`;
  return /\.[a-z0-9]{2,5}$/iu.test(base) ? base : `${base}.${extension}`;
}

async function fetchCoverAsset(coverUrl, fallbackSeed) {
  const parsed = new URL(cleanString(coverUrl, 1000));
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("封面 URL 必须是 http 或 https。");
  }
  const upstream = await fetch(parsed.href, {
    headers: {
      Accept: "image/*,*/*;q=0.2",
      "User-Agent": "GainbriefPublisher/0.1 (+https://gainbrief.com; wordpress media sync)",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!upstream.ok) {
    throw new Error(`封面下载失败：${upstream.status} ${upstream.statusText}`);
  }
  const contentLength = Number(upstream.headers.get("content-length") ?? 0);
  if (contentLength > WORDPRESS_MEDIA_MAX_BYTES) {
    throw new Error("封面图片超过 10MB，已跳过上传。");
  }
  const mimeType = cleanString(
    upstream.headers.get("content-type")?.split(";")[0] ?? "image/png",
    80,
  ).toLowerCase();
  if (!mimeType.startsWith("image/")) {
    throw new Error(`封面地址返回的不是图片：${mimeType || "unknown"}`);
  }
  const buffer = Buffer.from(await upstream.arrayBuffer());
  if (buffer.length > WORDPRESS_MEDIA_MAX_BYTES) {
    throw new Error("封面图片超过 10MB，已跳过上传。");
  }
  const filename = safeMediaFilename(
    decodeURIComponent(path.basename(parsed.pathname) || ""),
    mimeType,
    fallbackSeed,
  );
  return { buffer, mimeType, filename, finalUrl: upstream.url };
}

async function uploadWordpressFeaturedMedia(channel, job) {
  if (!job.coverUrl) {
    return { featuredMediaId: null, media: null, warnings: [] };
  }
  try {
    const asset = await fetchCoverAsset(job.coverUrl, job.id || job.title);
    const { upstream, payload } = await wordpressBinaryRequest(channel, "/wp/v2/media", {
      method: "POST",
      body: asset.buffer,
      headers: {
        "Content-Type": asset.mimeType,
        "Content-Disposition": `attachment; filename="${asset.filename.replaceAll('"', "")}"`,
      },
    });
    if (!upstream.ok || !payload?.id) {
      return {
        featuredMediaId: null,
        media: null,
        warnings: [
          `封面上传失败：${wordpressErrorMessage(payload, `${upstream.status} ${upstream.statusText}`)}`,
        ],
      };
    }
    return {
      featuredMediaId: payload.id,
      media: {
        id: payload.id,
        sourceUrl: cleanString(payload.source_url ?? payload.link, 1000),
        filename: asset.filename,
        mimeType: asset.mimeType,
        bytes: asset.buffer.length,
        fetchedFrom: asset.finalUrl,
      },
      warnings: [],
    };
  } catch (error) {
    return {
      featuredMediaId: null,
      media: null,
      warnings: [`封面上传失败：${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

async function ensureWordpressTags(channel, tags = []) {
  const tagIds = [];
  const warnings = [];
  for (const rawTag of tags.slice(0, 8)) {
    const tag = cleanString(rawTag, 80);
    if (!tag) continue;
    try {
      const search = await wordpressRequest(
        channel,
        `/wp/v2/tags?search=${encodeURIComponent(tag)}&per_page=20`,
      );
      const existing = Array.isArray(search.payload)
        ? search.payload.find(
            (item) =>
              cleanString(item?.name, 80).toLowerCase() === tag.toLowerCase(),
          )
        : null;
      if (existing?.id) {
        tagIds.push(existing.id);
        continue;
      }
      const created = await wordpressRequest(channel, "/wp/v2/tags", {
        method: "POST",
        body: { name: tag },
      });
      if (created.upstream.ok && created.payload?.id) {
        tagIds.push(created.payload.id);
      } else {
        warnings.push(
          `${tag}: ${wordpressErrorMessage(created.payload, `${created.upstream.status} ${created.upstream.statusText}`)}`,
        );
      }
    } catch (error) {
      warnings.push(`${tag}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { tagIds, warnings };
}

function nextDistributionRetryAt(attempts, now = Date.now()) {
  const index = Math.max(0, Math.min(DISTRIBUTION_DELIVERY_RETRY_DELAYS_MS.length - 1, attempts - 1));
  return new Date(now + DISTRIBUTION_DELIVERY_RETRY_DELAYS_MS[index]).toISOString();
}

function responsePreview(payload) {
  if (payload === null || payload === undefined) return "";
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
  return cleanString(raw, 1200);
}

async function appendDistributionDelivery(entry) {
  const entries = await readDistributionDeliveriesRaw();
  const now = new Date().toISOString();
  const status = VALID_DISTRIBUTION_DELIVERY_STATUSES.has(entry.status)
    ? entry.status
    : "failed";
  const attempts = clampNumber(entry.attempts, 1, 1, 1000);
  const maxAttempts = clampNumber(
    entry.maxAttempts,
    DISTRIBUTION_DELIVERY_MAX_ATTEMPTS,
    1,
    20,
  );
  const delivery = {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    jobId: cleanString(entry.jobId, 120),
    queueStatus: cleanString(entry.queueStatus, 40),
    title: cleanString(entry.title, 240),
    channelId: cleanString(entry.channelId, 120),
    channelName: cleanString(entry.channelName, 120) || "Gainbrief API",
    channelType: cleanString(entry.channelType, 40) || "gainbrief",
    endpointUrl: cleanString(entry.endpointUrl, 1000),
    status,
    attempts,
    maxAttempts,
    retryable: status === "failed" && attempts < maxAttempts,
    nextRetryAt:
      status === "failed" && attempts < maxAttempts
        ? nextDistributionRetryAt(attempts)
        : "",
    responseStatus: Number.isFinite(Number(entry.responseStatus))
      ? Number(entry.responseStatus)
      : null,
    message: cleanString(entry.message, 500),
    responsePreview: responsePreview(entry.responsePreview ?? entry.responseBody),
  };
  await writeDistributionDeliveriesRaw([delivery, ...entries]);
  return delivery;
}

function publicDistributionDelivery(entry, jobById = new Map()) {
  const status = VALID_DISTRIBUTION_DELIVERY_STATUSES.has(entry.status)
    ? entry.status
    : "failed";
  const attempts = clampNumber(entry.attempts, 1, 1, 1000);
  const maxAttempts = clampNumber(
    entry.maxAttempts,
    DISTRIBUTION_DELIVERY_MAX_ATTEMPTS,
    1,
    20,
  );
  const job = jobById.get(entry.jobId);
  const jobStillRetryable =
    Boolean(job) && ["ready", "failed"].includes(job.queueStatus);
  return {
    id: cleanString(entry.id, 120),
    createdAt: cleanString(entry.createdAt, 40),
    updatedAt: cleanString(entry.updatedAt, 40) || cleanString(entry.createdAt, 40),
    jobId: cleanString(entry.jobId, 120),
    queueStatus: cleanString(entry.queueStatus, 40),
    title: cleanString(entry.title, 240),
    channelId: cleanString(entry.channelId, 120),
    channelName: cleanString(entry.channelName, 120) || "Gainbrief API",
    channelType: cleanString(entry.channelType, 40) || "gainbrief",
    endpointUrl: cleanString(entry.endpointUrl, 1000),
    status,
    attempts,
    maxAttempts,
    retryable: status === "failed" && attempts < maxAttempts && jobStillRetryable,
    nextRetryAt: cleanString(entry.nextRetryAt, 40),
    responseStatus:
      Number.isFinite(Number(entry.responseStatus)) && entry.responseStatus !== null
        ? Number(entry.responseStatus)
        : null,
    message: cleanString(entry.message, 500),
    responsePreview: cleanString(entry.responsePreview, 1200),
  };
}

async function distributionDeliveriesBody() {
  const [entries, jobs] = await Promise.all([
    readDistributionDeliveriesRaw(),
    readQueueRaw(),
  ]);
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const publicEntries = entries.map((entry) =>
    publicDistributionDelivery(entry, jobById),
  );
  const failed = publicEntries.filter((entry) => entry.status === "failed").length;
  const retryable = publicEntries.filter((entry) => entry.retryable).length;
  return {
    entries: publicEntries,
    summary: {
      total: publicEntries.length,
      success: publicEntries.filter((entry) => entry.status === "success").length,
      failed,
      retryable,
      channels: new Set(publicEntries.map((entry) => entry.channelId || entry.channelType)).size,
    },
  };
}

async function retryDistributionDelivery(deliveryId) {
  const entries = await readDistributionDeliveriesRaw();
  const delivery = entries.find((entry) => entry.id === deliveryId);
  if (!delivery) return null;
  if (!delivery.jobId) {
    return { result: { statusCode: 404, body: { error: "Delivery has no queue job" } }, ...(await distributionDeliveriesBody()) };
  }
  const result = await publishQueueJobInternal(delivery.jobId);
  return { result, ...(await distributionDeliveriesBody()) };
}

async function retryFailedDistributionDeliveries() {
  const body = await distributionDeliveriesBody();
  const seenJobs = new Set();
  for (const delivery of body.entries.filter((entry) => entry.retryable)) {
    if (!delivery.jobId || seenJobs.has(delivery.jobId)) continue;
    seenJobs.add(delivery.jobId);
    await publishQueueJobInternal(delivery.jobId);
  }
  return distributionDeliveriesBody();
}

async function failQueueJobPublish(jobs, index, message, extraLog = {}) {
  const job = jobs[index];
  const knowledgeCitations = sanitizeKnowledgeCitations(job.knowledgeCitations);
  jobs[index] = {
    ...job,
    queueStatus: "failed",
    attempts: (job.attempts ?? 0) + 1,
    lastAttemptAt: new Date().toISOString(),
    lastResult: cleanString(message, 500),
  };
  await writeQueueRaw(jobs);
  await appendPublishLog({
    type: "publish_failed",
    jobId: job.id,
    accountId: job.accountId || null,
    accountLabel: job.accountLabel,
    title: job.title,
    status: job.status,
    message: cleanString(message, 500),
    channelId: job.channelId ?? "",
    channelName: job.channelName ?? "",
    channelType: job.channelType ?? "gainbrief",
    knowledgeCitations,
    ...extraLog,
  });
  return {
    statusCode: 409,
    body: { error: message, job: jobs[index] },
  };
}

async function publishQueueJobToWebhook(jobs, index, job, channel, knowledgeCitations) {
  const publishStartedAt = Date.now();
  const attemptNumber = (job.attempts ?? 0) + 1;
  jobs[index] = {
    ...job,
    ...queueJobWithChannelSnapshot(job, [channel]),
    queueStatus: "publishing",
    lastResult: undefined,
  };
  await writeQueueRaw(jobs);

  let upstream;
  let payload;
  try {
    upstream = await fetch(channel.endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Gainbrief-Publisher": "true",
        "X-Gainbrief-Channel-Type": channel.type,
        "X-Gainbrief-Target-Platform": isSocialDistributionChannel(channel.type)
          ? channel.type
          : "",
      },
      body: JSON.stringify(distributionPostPayload(jobs[index], channel)),
    });
    payload = await parseUpstreamBody(upstream);
  } catch (error) {
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: "failed",
      title: job.title,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      endpointUrl: channel.endpointUrl,
      status: "failed",
      attempts: attemptNumber,
      maxAttempts: channel.maxAttempts,
      message: error instanceof Error ? error.message : String(error),
    });
    await safeAppendApiCostLog({
      operation: "publish_post",
      label: distributionWebhookActionLabel(channel),
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - publishStartedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    const latestJobs = await readQueueRaw();
    const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
    if (latestIndex === -1) return { statusCode: 404, body: { error: "Queue job was removed" } };
    return failQueueJobPublish(
      latestJobs,
      latestIndex,
      error instanceof Error ? error.message : String(error),
    );
  }

  const latestJobs = await readQueueRaw();
  const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
  if (latestIndex === -1) {
    return { statusCode: 404, body: { error: "Queue job was removed" } };
  }

  if (!upstream.ok) {
    const message =
      typeof payload === "object" && payload
        ? payload.error?.message ?? payload.error ?? payload.message
        : payload;
    await safeAppendApiCostLog({
      operation: "publish_post",
      label: distributionWebhookActionLabel(channel),
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - publishStartedAt,
      message: String(message || `${upstream.status} ${upstream.statusText}`).slice(0, 500),
    });
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: "failed",
      title: job.title,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      endpointUrl: channel.endpointUrl,
      status: "failed",
      attempts: attemptNumber,
      maxAttempts: channel.maxAttempts,
      responseStatus: upstream.status,
      responseBody: payload,
      message: String(message || `${upstream.status} ${upstream.statusText}`).slice(0, 500),
    });
    return failQueueJobPublish(
      latestJobs,
      latestIndex,
      String(message || `${upstream.status} ${upstream.statusText}`).slice(0, 500),
    );
  }

  const deliveredUrl =
    typeof payload === "object" && payload
      ? payload.url ?? payload.post_url ?? payload.id ?? ""
      : "";
  const deliveredMessage = cleanString(
    deliveredUrl || distributionWebhookDeliveredMessage(channel),
    500,
  );
  latestJobs[latestIndex] = {
    ...latestJobs[latestIndex],
    queueStatus: "published",
    attempts: (latestJobs[latestIndex].attempts ?? 0) + 1,
    lastAttemptAt: new Date().toISOString(),
    lastResult: deliveredMessage,
  };
  await writeQueueRaw(latestJobs);
  await appendDistributionDelivery({
    jobId: job.id,
    queueStatus: "published",
    title: job.title,
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.type,
    endpointUrl: channel.endpointUrl,
    status: "success",
    attempts: attemptNumber,
    maxAttempts: channel.maxAttempts,
    responseStatus: upstream.status,
    responseBody: payload,
    message: deliveredMessage,
  });
  await appendPublishLog({
    type: "publish_success",
    jobId: job.id,
    title: job.title,
    status: job.status,
    url: deliveredUrl || null,
    message: deliveredMessage,
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.type,
    knowledgeCitations,
  });
  await safeAppendApiCostLog({
    operation: "publish_post",
    label: distributionWebhookActionLabel(channel),
    itemTitle: job.title,
    status: "success",
    durationMs: Date.now() - publishStartedAt,
    message: deliveredMessage,
  });
  return {
    statusCode: 200,
    body: { job: latestJobs[latestIndex], delivery: payload ?? { ok: true } },
  };
}

async function publishQueueJobToWordpress(jobs, index, job, channel, knowledgeCitations) {
  const publishStartedAt = Date.now();
  const attemptNumber = (job.attempts ?? 0) + 1;
  jobs[index] = {
    ...job,
    ...queueJobWithChannelSnapshot(job, [channel]),
    queueStatus: "publishing",
    lastResult: undefined,
  };
  await writeQueueRaw(jobs);

  let upstream;
  let payload;
  let tagWarnings = [];
  let mediaResult = { featuredMediaId: null, media: null, warnings: [] };
  try {
    const tagResult = await ensureWordpressTags(channel, job.tags ?? []);
    tagWarnings = tagResult.warnings;
    mediaResult = await uploadWordpressFeaturedMedia(channel, jobs[index]);
    const postPayload = wordpressPostPayload(
      jobs[index],
      tagResult.tagIds,
      mediaResult.featuredMediaId,
    );
    const result = await wordpressRequest(channel, "/wp/v2/posts", {
      method: "POST",
      body: postPayload,
    });
    upstream = result.upstream;
    payload = result.payload;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: "failed",
      title: job.title,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      endpointUrl: wordpressApiBase(channel),
      status: "failed",
      attempts: attemptNumber,
      maxAttempts: channel.maxAttempts,
      message,
    });
    await safeAppendApiCostLog({
      operation: "publish_post",
      label: "队列发布到 WordPress",
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - publishStartedAt,
      message,
    });
    const latestJobs = await readQueueRaw();
    const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
    if (latestIndex === -1) return { statusCode: 404, body: { error: "Queue job was removed" } };
    return failQueueJobPublish(latestJobs, latestIndex, message);
  }

  const latestJobs = await readQueueRaw();
  const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
  if (latestIndex === -1) {
    return { statusCode: 404, body: { error: "Queue job was removed" } };
  }

  if (!upstream.ok) {
    const message = wordpressErrorMessage(
      payload,
      `${upstream.status} ${upstream.statusText}`,
    );
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: "failed",
      title: job.title,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      endpointUrl: wordpressApiBase(channel),
      status: "failed",
      attempts: attemptNumber,
      maxAttempts: channel.maxAttempts,
      responseStatus: upstream.status,
      responseBody: payload,
      message,
    });
    await safeAppendApiCostLog({
      operation: "publish_post",
      label: "队列发布到 WordPress",
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - publishStartedAt,
      message,
    });
    return failQueueJobPublish(latestJobs, latestIndex, message);
  }

  const deliveredUrl =
    cleanString(payload?.link ?? payload?.guid?.rendered ?? "", 1000) ||
    `${wordpressApiBase(channel)}/wp/v2/posts/${payload?.id ?? ""}`;
  const warnings = [...tagWarnings, ...mediaResult.warnings];
  const message =
    warnings.length > 0
      ? `${deliveredUrl}；注意：${warnings.slice(0, 3).join("；")}`
      : deliveredUrl;
  latestJobs[latestIndex] = {
    ...latestJobs[latestIndex],
    queueStatus: "published",
    attempts: (latestJobs[latestIndex].attempts ?? 0) + 1,
    lastAttemptAt: new Date().toISOString(),
    postId: payload?.id ? String(payload.id) : latestJobs[latestIndex].postId,
    lastResult: cleanString(message, 500),
  };
  await writeQueueRaw(latestJobs);
  await appendDistributionDelivery({
    jobId: job.id,
    queueStatus: "published",
    title: job.title,
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.type,
    endpointUrl: wordpressApiBase(channel),
    status: "success",
    attempts: attemptNumber,
    maxAttempts: channel.maxAttempts,
    responseStatus: upstream.status,
    responseBody: {
      id: payload?.id ?? null,
      link: deliveredUrl,
      status: payload?.status ?? wordpressStatusFromJob(job),
      featured_media: payload?.featured_media ?? mediaResult.featuredMediaId ?? null,
      media: mediaResult.media,
      tagWarnings,
      mediaWarnings: mediaResult.warnings,
    },
    message: cleanString(message, 500),
  });
  await appendPublishLog({
    type: "publish_success",
    jobId: job.id,
    title: job.title,
    status: job.status,
    postId: payload?.id ? String(payload.id) : undefined,
    url: deliveredUrl,
    message: cleanString(message, 500),
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.type,
    knowledgeCitations,
  });
  await safeAppendApiCostLog({
    operation: "publish_post",
    label: "队列发布到 WordPress",
    itemTitle: job.title,
    status: "success",
    durationMs: Date.now() - publishStartedAt,
    message: cleanString(message, 500),
  });
  return {
    statusCode: 200,
    body: {
      job: latestJobs[latestIndex],
      wordpress: payload,
      media: mediaResult.media,
      warnings,
    },
  };
}

async function publishQueueJobToStaticSite(jobs, index, job, channel, knowledgeCitations) {
  const publishStartedAt = Date.now();
  const attemptNumber = (job.attempts ?? 0) + 1;
  jobs[index] = {
    ...job,
    ...queueJobWithChannelSnapshot(job, [channel]),
    queueStatus: "publishing",
    lastResult: undefined,
  };
  await writeQueueRaw(jobs);

  let result;
  try {
    result = await writeStaticSitePost(jobs[index], channel);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: "failed",
      title: job.title,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      endpointUrl: channel.staticOutputPath,
      status: "failed",
      attempts: attemptNumber,
      maxAttempts: channel.maxAttempts,
      message,
    });
    await safeAppendApiCostLog({
      operation: "publish_post",
      label: "队列导出到静态站",
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - publishStartedAt,
      message,
    });
    const latestJobs = await readQueueRaw();
    const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
    if (latestIndex === -1) return { statusCode: 404, body: { error: "Queue job was removed" } };
    return failQueueJobPublish(latestJobs, latestIndex, message);
  }

  const latestJobs = await readQueueRaw();
  const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
  if (latestIndex === -1) {
    return { statusCode: 404, body: { error: "Queue job was removed" } };
  }

  latestJobs[latestIndex] = {
    ...latestJobs[latestIndex],
    queueStatus: "published",
    attempts: (latestJobs[latestIndex].attempts ?? 0) + 1,
    lastAttemptAt: new Date().toISOString(),
    lastResult: result.url,
  };
  await writeQueueRaw(latestJobs);
  await appendDistributionDelivery({
    jobId: job.id,
    queueStatus: "published",
    title: job.title,
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.type,
    endpointUrl: result.outputRoot,
    status: "success",
    attempts: attemptNumber,
    maxAttempts: channel.maxAttempts,
    responseStatus: 200,
    responseBody: {
      url: result.url,
      slug: result.slug,
      html_path: result.htmlRelative,
      markdown_path: result.markdownRelative,
      manifest_path: path.basename(result.manifestPath),
    },
    message: result.url,
  });
  await appendPublishLog({
    type: "publish_success",
    jobId: job.id,
    title: job.title,
    status: job.status,
    url: result.url,
    message: result.url,
    channelId: channel.id,
    channelName: channel.name,
    channelType: channel.type,
    knowledgeCitations,
  });
  await safeAppendApiCostLog({
    operation: "publish_post",
    label: "队列导出到静态站",
    itemTitle: job.title,
    status: "success",
    durationMs: Date.now() - publishStartedAt,
    message: result.url,
  });
  return {
    statusCode: 200,
    body: {
      job: latestJobs[latestIndex],
      static_site: {
        url: result.url,
        slug: result.slug,
        html_path: result.htmlPath,
        markdown_path: result.markdownPath,
        manifest_path: result.manifestPath,
      },
    },
  };
}

function queueRemotePostId(job) {
  return cleanString(job.postId ?? job.remotePostId, 120);
}

function remoteSyncUnsupported(channel) {
  return `渠道「${channel?.name ?? "未知渠道"}」暂不支持远端更新/删除。`;
}

async function syncQueueJobToRemote(jobId) {
  const startedAt = Date.now();
  const [jobs, channels] = await Promise.all([
    readQueueRaw(),
    readDistributionChannelsRaw(),
  ]);
  const index = jobs.findIndex((job) => job.id === jobId);
  if (index === -1) {
    return { statusCode: 404, body: { error: "Queue job not found" } };
  }
  const job = jobs[index];
  const { channel, issue: channelIssue } = resolveQueueChannel(job, channels);
  if (channelIssue) {
    return { statusCode: 409, body: { error: channelIssue.message, job } };
  }
  if (channel.type !== "wordpress_rest") {
    return { statusCode: 409, body: { error: remoteSyncUnsupported(channel), job } };
  }
  const remoteId = queueRemotePostId(job);
  if (job.queueStatus !== "published" || !remoteId) {
    return {
      statusCode: 409,
      body: { error: "只有已发布且带 WordPress post id 的队列任务可以同步远端。", job },
    };
  }

  let tagWarnings = [];
  let mediaResult = { featuredMediaId: null, media: null, warnings: [] };
  try {
    const tagResult = await ensureWordpressTags(channel, job.tags ?? []);
    tagWarnings = tagResult.warnings;
    mediaResult = await uploadWordpressFeaturedMedia(channel, job);
    const payload = wordpressPostPayload(
      job,
      tagResult.tagIds,
      mediaResult.featuredMediaId,
    );
    const { upstream, payload: upstreamPayload } = await wordpressRequest(
      channel,
      `/wp/v2/posts/${encodeURIComponent(remoteId)}`,
      { method: "POST", body: payload },
    );
    if (!upstream.ok) {
      const message = wordpressErrorMessage(
        upstreamPayload,
        `${upstream.status} ${upstream.statusText}`,
      );
      await appendDistributionDelivery({
        jobId: job.id,
        queueStatus: job.queueStatus,
        title: job.title,
        channelId: channel.id,
        channelName: channel.name,
        channelType: channel.type,
        endpointUrl: wordpressApiBase(channel),
        status: "failed",
        attempts: (job.attempts ?? 0) + 1,
        maxAttempts: channel.maxAttempts,
        responseStatus: upstream.status,
        responseBody: upstreamPayload,
        message,
      });
      await appendPublishLog({
        type: "publish_failed",
        jobId: job.id,
        title: job.title,
        status: job.status,
        postId: remoteId,
        message,
        channelId: channel.id,
        channelName: channel.name,
        channelType: channel.type,
        knowledgeCitations: sanitizeKnowledgeCitations(job.knowledgeCitations),
      });
      return { statusCode: upstream.status, body: { error: message, job } };
    }

    const deliveredUrl =
      cleanString(upstreamPayload?.link ?? upstreamPayload?.guid?.rendered ?? "", 1000) ||
      job.lastResult ||
      `${wordpressApiBase(channel)}/wp/v2/posts/${remoteId}`;
    const warnings = [...tagWarnings, ...mediaResult.warnings];
    const message =
      warnings.length > 0
        ? `${deliveredUrl}；注意：${warnings.slice(0, 3).join("；")}`
        : deliveredUrl;
    const nextJob = {
      ...job,
      lastResult: cleanString(message, 500),
      remoteSyncedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    jobs[index] = nextJob;
    await writeQueueRaw(jobs);
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: nextJob.queueStatus,
      title: job.title,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      endpointUrl: wordpressApiBase(channel),
      status: "success",
      attempts: (job.attempts ?? 0) + 1,
      maxAttempts: channel.maxAttempts,
      responseStatus: upstream.status,
      responseBody: {
        id: upstreamPayload?.id ?? remoteId,
        link: deliveredUrl,
        status: upstreamPayload?.status ?? wordpressStatusFromJob(job),
        featured_media: upstreamPayload?.featured_media ?? mediaResult.featuredMediaId ?? null,
        media: mediaResult.media,
        tagWarnings,
        mediaWarnings: mediaResult.warnings,
        action: "remote_update",
      },
      message: cleanString(message, 500),
    });
    await appendPublishLog({
      type: "publish_success",
      jobId: job.id,
      title: job.title,
      status: job.status,
      postId: remoteId,
      url: deliveredUrl,
      message: `WordPress 远端已更新：${cleanString(message, 420)}`,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      knowledgeCitations: sanitizeKnowledgeCitations(job.knowledgeCitations),
    });
    await safeAppendApiCostLog({
      operation: "publish_post_update",
      label: "WordPress 远端更新",
      itemTitle: job.title,
      status: "success",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message: cleanString(message, 500),
    });
    return {
      statusCode: 200,
      body: { job: nextJob, wordpress: upstreamPayload, media: mediaResult.media, warnings },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await safeAppendApiCostLog({
      operation: "publish_post_update",
      label: "WordPress 远端更新",
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message,
    });
    return { statusCode: 502, body: { error: message, job } };
  }
}

async function deleteQueueJobRemote(jobId) {
  const startedAt = Date.now();
  const [jobs, channels] = await Promise.all([
    readQueueRaw(),
    readDistributionChannelsRaw(),
  ]);
  const index = jobs.findIndex((job) => job.id === jobId);
  if (index === -1) {
    return { statusCode: 404, body: { error: "Queue job not found" } };
  }
  const job = jobs[index];
  const { channel, issue: channelIssue } = resolveQueueChannel(job, channels);
  if (channelIssue) {
    return { statusCode: 409, body: { error: channelIssue.message, job } };
  }
  if (channel.type !== "wordpress_rest") {
    return { statusCode: 409, body: { error: remoteSyncUnsupported(channel), job } };
  }
  const remoteId = queueRemotePostId(job);
  if (!remoteId) {
    return { statusCode: 409, body: { error: "队列任务没有 WordPress post id。", job } };
  }
  try {
    const { upstream, payload } = await wordpressRequest(
      channel,
      `/wp/v2/posts/${encodeURIComponent(remoteId)}?force=true`,
      { method: "DELETE" },
    );
    if (!upstream.ok) {
      const message = wordpressErrorMessage(payload, `${upstream.status} ${upstream.statusText}`);
      await appendDistributionDelivery({
        jobId: job.id,
        queueStatus: job.queueStatus,
        title: job.title,
        channelId: channel.id,
        channelName: channel.name,
        channelType: channel.type,
        endpointUrl: wordpressApiBase(channel),
        status: "failed",
        attempts: (job.attempts ?? 0) + 1,
        maxAttempts: channel.maxAttempts,
        responseStatus: upstream.status,
        responseBody: payload,
        message,
      });
      return { statusCode: upstream.status, body: { error: message, job } };
    }
    const nextJob = {
      ...job,
      queueStatus: "ready",
      postId: "",
      remoteDeletedAt: new Date().toISOString(),
      lastResult: "WordPress 远端已删除，可重新发布。",
      updatedAt: new Date().toISOString(),
    };
    jobs[index] = nextJob;
    await writeQueueRaw(jobs);
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: nextJob.queueStatus,
      title: job.title,
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      endpointUrl: wordpressApiBase(channel),
      status: "success",
      attempts: (job.attempts ?? 0) + 1,
      maxAttempts: channel.maxAttempts,
      responseStatus: upstream.status,
      responseBody: {
        id: remoteId,
        deleted: payload?.deleted ?? true,
        action: "remote_delete",
      },
      message: "WordPress 远端已删除。",
    });
    await appendPublishLog({
      type: "publish_success",
      jobId: job.id,
      title: job.title,
      status: job.status,
      postId: remoteId,
      url: null,
      message: "WordPress 远端已删除。",
      channelId: channel.id,
      channelName: channel.name,
      channelType: channel.type,
      knowledgeCitations: sanitizeKnowledgeCitations(job.knowledgeCitations),
    });
    await safeAppendApiCostLog({
      operation: "publish_post_delete",
      label: "WordPress 远端删除",
      itemTitle: job.title,
      status: "success",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message: "WordPress 远端已删除。",
    });
    return { statusCode: 200, body: { job: nextJob, wordpress: payload } };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await safeAppendApiCostLog({
      operation: "publish_post_delete",
      label: "WordPress 远端删除",
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message,
    });
    return { statusCode: 502, body: { error: message, job } };
  }
}

async function publishQueueJobInternal(jobId) {
  const jobs = await readQueueRaw();
  const index = jobs.findIndex((job) => job.id === jobId);
  if (index === -1) {
    return { statusCode: 404, body: { error: "Queue job not found" } };
  }

  const job = jobs[index];
  const jobKnowledgeCitations = sanitizeKnowledgeCitations(job.knowledgeCitations);
  const channels = await readDistributionChannelsRaw();
  const { channel, issue: channelIssue } = resolveQueueChannel(job, channels);
  if (channelIssue) {
    return failQueueJobPublish(jobs, index, channelIssue.message, {
      channelId: job.channelId ?? "",
      channelName: job.channelName ?? "",
      channelType: job.channelType ?? "",
    });
  }
  if (jobKnowledgeCitations.length > 0) {
    const citationHealth = queueCitationHealthSummary(
      { ...job, knowledgeCitations: jobKnowledgeCitations },
      await readKnowledgeRaw(),
    );
    if (citationHealth.invalid > 0) {
      const message = `${citationHealth.invalid} 个知识引用已失效，请重新召回后再发布。`;
      jobs[index] = {
        ...job,
        queueStatus: "failed",
        attempts: (job.attempts ?? 0) + 1,
        lastAttemptAt: new Date().toISOString(),
        lastResult: message,
      };
      await writeQueueRaw(jobs);
      await appendPublishLog({
        type: "publish_failed",
        jobId: job.id,
        accountId: job.accountId || null,
        title: job.title,
        status: job.status,
        message,
        channelId: job.channelId ?? "",
        channelName: job.channelName ?? "Gainbrief API",
        channelType: job.channelType ?? "gainbrief",
        knowledgeCitations: jobKnowledgeCitations,
      });
      return {
        statusCode: 409,
        body: { error: message, job: jobs[index] },
      };
    }
  }
  if (!isQueueJobDue(job)) {
    return {
      statusCode: 409,
      body: {
        error: `未到最早发布时间：${job.scheduledAt}`,
        job,
      },
    };
  }
  if (channel?.type === "webhook" || isSocialDistributionChannel(channel?.type)) {
    return publishQueueJobToWebhook(jobs, index, job, channel, jobKnowledgeCitations);
  }
  if (channel?.type === "wordpress_rest") {
    return publishQueueJobToWordpress(jobs, index, job, channel, jobKnowledgeCitations);
  }
  if (channel?.type === "static_site") {
    return publishQueueJobToStaticSite(jobs, index, job, channel, jobKnowledgeCitations);
  }
  const accounts = await readAccountsRaw();
  const logs = await readPublishLogRaw();
  const settings = await readAutomationSettingsRaw();
  const selection = chooseAccountForPublish(job, accounts, logs, settings);
  const account = selection.account;
  if (!account) {
    jobs[index] = {
      ...job,
      queueStatus: "failed",
      attempts: (job.attempts ?? 0) + 1,
      lastAttemptAt: new Date().toISOString(),
      lastResult: selection.error ?? "没有可用 token 配置",
    };
    await writeQueueRaw(jobs);
    await appendPublishLog({
      type: "publish_failed",
      jobId: job.id,
      accountId: job.accountId || null,
      title: job.title,
      status: job.status,
      message: jobs[index].lastResult,
      channelId: job.channelId ?? "",
      channelName: job.channelName ?? "Gainbrief API",
      channelType: job.channelType ?? "gainbrief",
      knowledgeCitations: jobKnowledgeCitations,
    });
    return {
      statusCode: 409,
      body: { error: jobs[index].lastResult, job: jobs[index] },
    };
  }

  jobs[index] = {
    ...job,
    ...queueJobWithChannelSnapshot(job, channels),
    accountId: account.id,
    accountLabel: account.label,
    autoAssigned: Boolean(job.autoAssign),
    queueStatus: "publishing",
    lastResult: undefined,
  };
  await writeQueueRaw(jobs);

  const token = await decryptToken(account.tokenBox);
  const publishStartedAt = Date.now();
  const attemptNumber = (job.attempts ?? 0) + 1;
  let upstream;
  let payload;
  try {
    upstream = await fetch(`${GAINBRIEF_BASE}/posts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(gainbriefPostPayload(job)),
    });
    payload = await parseUpstreamBody(upstream);
  } catch (error) {
    await safeAppendApiCostLog({
      operation: "publish_post",
      label: "队列发布到 Gainbrief",
      accountLabel: account.label,
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - publishStartedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: "failed",
      title: job.title,
      channelId: job.channelId ?? "",
      channelName: job.channelName ?? "Gainbrief API",
      channelType: job.channelType ?? "gainbrief",
      endpointUrl: GAINBRIEF_BASE,
      status: "failed",
      attempts: attemptNumber,
      maxAttempts: settings.maxAttempts,
      message: error instanceof Error ? error.message : String(error),
    });
    const latestJobs = await readQueueRaw();
    const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
    if (latestIndex === -1) {
      return { statusCode: 404, body: { error: "Queue job was removed" } };
    }
    return failQueueJobPublish(
      latestJobs,
      latestIndex,
      error instanceof Error ? error.message : String(error),
    );
  }
  const latestJobs = await readQueueRaw();
  const latestIndex = latestJobs.findIndex((item) => item.id === job.id);
  if (latestIndex === -1) {
    return { statusCode: 404, body: { error: "Queue job was removed" } };
  }

  if (!upstream.ok) {
    const message =
      typeof payload === "object" && payload && "error" in payload
        ? payload.error
        : typeof payload === "string"
          ? payload
          : `${upstream.status} ${upstream.statusText}`;
    latestJobs[latestIndex] = {
      ...latestJobs[latestIndex],
      queueStatus: "failed",
      attempts: (latestJobs[latestIndex].attempts ?? 0) + 1,
      lastAttemptAt: new Date().toISOString(),
      lastResult: String(message).slice(0, 500),
    };
    await writeQueueRaw(latestJobs);
    await appendPublishLog({
      type: "publish_failed",
      jobId: job.id,
      accountId: account.id,
      accountLabel: account.label,
      title: job.title,
      status: job.status,
      message: String(message).slice(0, 500),
      channelId: job.channelId ?? "",
      channelName: job.channelName ?? "Gainbrief API",
      channelType: job.channelType ?? "gainbrief",
      knowledgeCitations: jobKnowledgeCitations,
    });
    await safeAppendApiCostLog({
      operation: "publish_post",
      label: "队列发布到 Gainbrief",
      accountLabel: account.label,
      itemTitle: job.title,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - publishStartedAt,
      message: String(message).slice(0, 500),
    });
    await appendDistributionDelivery({
      jobId: job.id,
      queueStatus: "failed",
      title: job.title,
      channelId: job.channelId ?? "",
      channelName: job.channelName ?? "Gainbrief API",
      channelType: job.channelType ?? "gainbrief",
      endpointUrl: GAINBRIEF_BASE,
      status: "failed",
      attempts: attemptNumber,
      maxAttempts: settings.maxAttempts,
      responseStatus: upstream.status,
      responseBody: payload,
      message: String(message).slice(0, 500),
    });
    return {
      statusCode: upstream.status,
      body: {
        error: message,
        job: latestJobs[latestIndex],
      },
    };
  }

  latestJobs[latestIndex] = {
    ...latestJobs[latestIndex],
    queueStatus: "published",
    attempts: (latestJobs[latestIndex].attempts ?? 0) + 1,
    lastAttemptAt: new Date().toISOString(),
    accountId: account.id,
    accountLabel: account.label,
    postId: payload?.id,
    lastResult: payload?.url ?? payload?.id ?? "已发布",
  };
  await writeQueueRaw(latestJobs);
  await appendDistributionDelivery({
    jobId: job.id,
    queueStatus: "published",
    title: job.title,
    channelId: job.channelId ?? "",
    channelName: job.channelName ?? "Gainbrief API",
    channelType: job.channelType ?? "gainbrief",
    endpointUrl: GAINBRIEF_BASE,
    status: "success",
    attempts: attemptNumber,
    maxAttempts: settings.maxAttempts,
    responseStatus: upstream.status,
    responseBody: payload,
    message: payload?.url ?? payload?.id ?? "已发布",
  });
  await appendPublishLog({
    type: "publish_success",
    jobId: job.id,
    accountId: account.id,
    accountLabel: account.label,
    title: job.title,
    status: job.status,
    postId: payload?.id,
    url: payload?.url ?? null,
    message: payload?.url ?? payload?.id ?? "已发布",
    channelId: job.channelId ?? "",
    channelName: job.channelName ?? "Gainbrief API",
    channelType: job.channelType ?? "gainbrief",
    knowledgeCitations: jobKnowledgeCitations,
  });
  await safeAppendApiCostLog({
    operation: "publish_post",
    label: "队列发布到 Gainbrief",
    accountLabel: account.label,
    itemTitle: job.title,
    status: "success",
    durationMs: Date.now() - publishStartedAt,
    message: payload?.url ?? payload?.id ?? "已发布",
  });
  return {
    statusCode: 200,
    body: { job: latestJobs[latestIndex], post: payload },
  };
}

async function createArticleFromContentItem(item, settings) {
  const aiSettings = await aiRuntimeSettingsForSlot("creator", "");
  if (!aiSettings) {
    throw new Error("请先配置创建文章用途的 AI API key。");
  }
  const skill = await getPromptSkill(settings.creatorPromptSkillId);
  const knowledgeRecall = recallKnowledgeFromBases(await readKnowledgeRaw(), {
    query: [
      item.draftTitle || item.sourceTitle,
      item.draftBody || item.sourceText,
      item.tags.join(" "),
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2200),
    limit: 3,
      minScore: 1,
  });
  const knowledgeCitations = knowledgeRecall.matches
    .map(knowledgeCitationFromRecallMatch)
    .filter(Boolean);
  const input = {
    title: item.draftTitle || item.sourceTitle,
    body: item.draftBody || "",
    tags: item.tags,
    sourceTitle: item.sourceTitle,
    sourceUrl: item.sourceUrl,
    sourceText: item.sourceText,
    knowledgeContext: knowledgeRecall.contextBlock,
  };
  const modelText = await callChatCompletion(
    aiSettings,
    creatorMessages(input, skill),
    0.45,
    {
      operation: "ai_create_article",
      label: "AI 自动成稿",
      itemTitle: input.title,
    },
  );
  const result = cleanAiResult(parseModelJson(modelText));
  if (!result.title || !result.body) {
    throw new Error("AI 返回缺少 title 或 body");
  }
  const updated = await updateContentWithAiResult(item.id, result, "rewriting", {
    knowledgeCitations,
  });
  return { item: updated ?? item, result, knowledgeCitations };
}

async function createImagePromptForContentItem(item, articleResult, settings) {
  const aiSettings = await aiRuntimeSettingsForSlot("image", "");
  if (!aiSettings) {
    throw new Error("请先配置图片/封面用途的 AI API key。");
  }
  const skill = await getPromptSkill(settings.imagePromptSkillId);
  const input = {
    title: articleResult.title || item.draftTitle || item.sourceTitle,
    body: articleResult.body || item.draftBody || item.sourceText,
    tags: articleResult.tags.length > 0 ? articleResult.tags : item.tags,
  };
  const modelText = await callChatCompletion(
    aiSettings,
    imagePromptMessages(input, skill),
    0.55,
    {
      operation: "ai_image_prompt",
      label: "AI 自动封面提示词",
      itemTitle: input.title,
    },
  );
  const result = cleanAiResult(parseModelJson(modelText));
  if (!result.body) {
    throw new Error("AI 返回缺少图片提示词");
  }
  const updated = await updateContentImagePrompt(item.id, result.body);
  return { item: updated ?? item, result };
}

async function generateAndUploadCoverForContentItem(item, prompt, title, accountGroup = "") {
  const aiSettings = await aiRuntimeSettingsForSlot("image", "");
  if (!aiSettings) {
    throw new Error("请先配置图片/封面用途的 AI API key。");
  }
  const accounts = await readAccountsRaw();
  const logs = await readPublishLogRaw();
  const settings = await readAutomationSettingsRaw();
  const selection = chooseAccountForPublish(
    { accountId: "", autoAssign: true, accountGroup },
    accounts,
    logs,
    settings,
  );
  if (!selection.account) {
    throw new Error(selection.error ?? "没有可用 token 配置用于上传封面");
  }
  const image = await callImageGeneration(aiSettings, prompt, {
    size: "1536x1024",
    quality: "medium",
    outputFormat: "png",
  });
  const effectivePrompt = image.revisedPrompt || prompt;
  const url = await uploadGeneratedCoverToGainbrief(
    image,
    selection.account,
    title || item.draftTitle || item.sourceTitle,
  );
  const updated = await updateContentCoverAssets(item.id, {
    imagePrompt: effectivePrompt,
    coverUrl: url,
  });
  return { item: updated ?? item, image, url };
}

async function createAndMaybeQueueContent(settings, summary) {
  const [rawItems, jobs] = await Promise.all([readContentRaw(), readQueueRaw()]);
  const items = contentItemsWithReports(rawItems);
  if (JSON.stringify(items) !== JSON.stringify(rawItems)) {
    await writeContentRaw(items);
  }
  const queuedContentIds = new Set(jobs.map((job) => job.contentId).filter(Boolean));
  const pool = items
    .filter((item) =>
      item.sourceText &&
      item.stage !== "queued" &&
      !item.draftBody &&
      !queuedContentIds.has(item.id),
    );
  const dedupedPool = pool.filter((item) => item.duplicateReport?.status !== "duplicate");
  summary.duplicateSkipped += Math.max(0, pool.length - dedupedPool.length);
  const threshold = settings.minPriorityScore ?? DEFAULT_AUTOMATION_SETTINGS.minPriorityScore;
  const eligible = dedupedPool.filter((item) => (item.priorityReport?.score ?? 0) >= threshold);
  summary.prioritySkipped += Math.max(0, dedupedPool.length - eligible.length);
  const candidates = eligible
    .sort((a, b) => (b.priorityReport?.score ?? 0) - (a.priorityReport?.score ?? 0))
    .slice(0, settings.createBatchSize);

  for (const item of candidates) {
    try {
      const created = await createArticleFromContentItem(item, settings);
      summary.created += 1;
      let createdItem = created.item;
      if (settings.autoImagePromptEnabled || settings.autoCoverImageEnabled) {
        try {
          const imagePrompt = await createImagePromptForContentItem(
            createdItem,
            created.result,
            settings,
          );
          createdItem = imagePrompt.item;
          summary.imagePrompted += 1;
        } catch (error) {
          summary.imagePromptFailed += 1;
          summary.messages.push(
            `${item.sourceTitle} 封面提示词: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      if (settings.autoCoverImageEnabled && createdItem.imagePrompt) {
        try {
          const cover = await generateAndUploadCoverForContentItem(
            createdItem,
            createdItem.imagePrompt,
            created.result.title,
            settings.defaultAccountGroup,
          );
          createdItem = cover.item;
          summary.coverGenerated += 1;
        } catch (error) {
          summary.coverFailed += 1;
          summary.messages.push(
            `${item.sourceTitle} 封面图: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      if (settings.enqueueCreated) {
        await addQueueJob(
          queueJobFromBody({
            contentId: createdItem.id,
            accountId: "__auto__",
            autoAssign: true,
            accountGroup: settings.defaultAccountGroup,
            title: created.result.title,
            body: created.result.body,
            spaceSlug: settings.defaultSpaceSlug,
            coverUrl: createdItem.coverUrl ?? null,
            tags:
              created.result.tags.length > 0
                ? created.result.tags
                : createdItem.tags,
            knowledgeCitations: created.knowledgeCitations,
            status: settings.defaultPostStatus,
          }),
          new Date().toISOString(),
          { spacingMinutes: settings.publishSpacingMinutes },
        );
        summary.queued += 1;
      }
    } catch (error) {
      summary.createFailed += 1;
      summary.messages.push(
        `${item.sourceTitle}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

async function collectConfiguredSource(source, settings) {
  const tags = source.tags.length > 0 ? source.tags : settings.collectTags;
  const sourceType = source.category
    ? `${source.category} ${source.type === "rss" ? "RSS" : "网页"} 自动采集`
    : source.type === "rss"
      ? "RSS 自动采集"
      : "网页自动采集";
  if (source.type === "url") {
    return collectUrlToContent({
      url: source.url,
      tags,
      sourceType,
    });
  }
  return collectRssToContent({
    url: source.url,
    limit: source.limit || settings.rssLimit,
    tags,
    sourceType,
  });
}

function sourceFailureTripCount(settings) {
  return clampNumber(
    settings?.sourceFailureTripCount,
    DEFAULT_AUTOMATION_SETTINGS.sourceFailureTripCount,
    1,
    20,
  );
}

function collectSourceHealth(source, settings) {
  const failureTripCount = sourceFailureTripCount(settings);
  const failureStreak = clampNumber(source.failureStreak, 0, 0, 1000);
  const tripped = failureStreak >= failureTripCount;
  return {
    status: tripped ? "tripped" : failureStreak > 0 ? "warn" : "ok",
    failureStreak,
    failureTripCount,
    tripped,
    trippedAt: source.trippedAt || null,
    lastFailureAt: source.lastRunStatus === "failed" ? source.lastRunAt || null : null,
    lastFailureMessage:
      source.lastRunStatus === "failed" && source.lastRunMessage
        ? String(source.lastRunMessage).slice(0, 240)
        : null,
    lastSuccessAt: source.lastSuccessAt || null,
  };
}

function isCollectSourceAvailable(source, settings) {
  return source.enabled !== false && !collectSourceHealth(source, settings).tripped;
}

async function runCollectSourceAtIndex(settings, index) {
  const source = settings.collectSources[index];
  const now = new Date().toISOString();
  const startedAt = Date.now();
  try {
    const result = await collectConfiguredSource(source, settings);
    const durationMs = Date.now() - startedAt;
    const message =
      result.items.length > 0
        ? `采集 ${result.items.length} 条，跳过 ${result.skipped} 条重复。`
        : `没有新增内容，跳过 ${result.skipped} 条重复。`;
    const nextSource = {
      ...source,
      lastRunAt: now,
      lastRunStatus: "success",
      lastRunMessage: message,
      lastCollected: result.items.length,
      lastSkipped: result.skipped,
      failureStreak: 0,
      trippedAt: "",
      lastSuccessAt: now,
    };
    settings.collectSources[index] = nextSource;
    await writeAutomationSettingsRaw(settings);
    await appendAutomationLog({
      type: "source_run_success",
      message: `${source.label || source.url}: ${message}`,
      summary: {
        sourceId: source.id,
        collected: result.items.length,
        skipped: result.skipped,
      },
    });
    await appendCollectSourceRunHistory({
      sourceId: source.id,
      sourceLabel: source.label || source.url,
      sourceUrl: source.url,
      sourceType: source.type,
      status: "success",
      collected: result.items.length,
      skipped: result.skipped,
      durationMs,
      failureStreak: 0,
      tripped: false,
      message,
      itemTitles: result.items.map((item) => item.sourceTitle),
    });
    await safeAppendApiCostLog({
      operation: "collect_source",
      label: source.label || source.url,
      itemTitle: result.items[0]?.sourceTitle,
      status: "success",
      units: 1,
      settings,
      message,
    });
    return {
      source: nextSource,
      collected: result.items.length,
      skipped: result.skipped,
      items: result.items,
      extracted: result.extracted,
    };
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : String(error);
    const failureStreak = clampNumber(source.failureStreak, 0, 0, 1000) + 1;
    const tripped = failureStreak >= sourceFailureTripCount(settings);
    const nextSource = {
      ...source,
      lastRunAt: now,
      lastRunStatus: "failed",
      lastRunMessage: message,
      lastCollected: 0,
      lastSkipped: 0,
      failureStreak,
      trippedAt: tripped ? source.trippedAt || now : "",
    };
    settings.collectSources[index] = nextSource;
    await writeAutomationSettingsRaw(settings);
    await appendAutomationLog({
      type: "source_run_failed",
      message: `${source.label || source.url}: ${message}`,
      summary: {
        sourceId: source.id,
        failureStreak,
        tripped,
      },
    });
    await appendCollectSourceRunHistory({
      sourceId: source.id,
      sourceLabel: source.label || source.url,
      sourceUrl: source.url,
      sourceType: source.type,
      status: "failed",
      collected: 0,
      skipped: 0,
      durationMs,
      failureStreak,
      tripped,
      message,
      itemTitles: [],
    });
    await safeAppendApiCostLog({
      operation: "collect_source",
      label: source.label || source.url,
      status: "failed",
      units: 1,
      costUsd: 0,
      settings,
      message,
    });
    const errorWithSource = new Error(message);
    errorWithSource.source = nextSource;
    errorWithSource.health = collectSourceHealth(nextSource, settings);
    throw errorWithSource;
  }
}

async function runConfiguredSourceById(sourceId) {
  const settings = await readAutomationSettingsRaw();
  const index = settings.collectSources.findIndex((source) => source.id === sourceId);
  if (index === -1) {
    return { statusCode: 404, body: { error: "Collect source not found" } };
  }
  try {
    const result = await runCollectSourceAtIndex(settings, index);
    return {
      statusCode: 200,
      body: {
        source: result.source,
        collected: result.collected,
        skipped: result.skipped,
        items: result.items,
        extracted: result.extracted,
        status: await automationStatusBody(settings),
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      statusCode: 502,
      body: {
        error: message,
        source: error.source ?? settings.collectSources[index],
        health: error.health ?? collectSourceHealth(settings.collectSources[index], settings),
        status: await automationStatusBody(settings),
      },
    };
  }
}

async function resetCollectSourceHealthById(sourceId) {
  const settings = await readAutomationSettingsRaw();
  const index = settings.collectSources.findIndex((source) => source.id === sourceId);
  if (index === -1) {
    return { statusCode: 404, body: { error: "Collect source not found" } };
  }
  const now = new Date().toISOString();
  const source = settings.collectSources[index];
  const nextSource = {
    ...source,
    lastRunAt: now,
    lastRunStatus: "reset",
    lastRunMessage: "健康状态已手动重置。",
    lastCollected: 0,
    lastSkipped: 0,
    failureStreak: 0,
    trippedAt: "",
  };
  settings.collectSources[index] = nextSource;
  await writeAutomationSettingsRaw(settings);
  await appendAutomationLog({
    type: "source_health_reset",
    message: `${source.label || source.url}: 健康状态已手动重置。`,
    summary: {
      sourceId: source.id,
    },
  });
  await appendCollectSourceRunHistory({
    sourceId: source.id,
    sourceLabel: source.label || source.url,
    sourceUrl: source.url,
    sourceType: source.type,
    status: "reset",
    collected: 0,
    skipped: 0,
    durationMs: 0,
    failureStreak: 0,
    tripped: false,
    message: "健康状态已手动重置。",
    itemTitles: [],
  });
  return {
    statusCode: 200,
    body: {
      source: nextSource,
      status: await automationStatusBody(settings),
    },
  };
}

async function automationStatusBody(settings = null) {
  const resolvedSettings = settings ?? (await readAutomationSettingsRaw());
  const [entries, jobs, costEntries] = await Promise.all([
    readAutomationLogRaw(),
    readQueueRaw(),
    readApiCostLogRaw(),
  ]);
  const costSummary = apiCostSummary(costEntries);
  const now = Date.now();
  const retryable = jobs.filter(
    (job) =>
      job.queueStatus === "failed" &&
      (job.attempts ?? 0) < resolvedSettings.maxAttempts &&
      isQueueJobDue(job, now),
  ).length;
  const dueReady = jobs.filter(
    (job) => job.queueStatus === "ready" && isQueueJobDue(job, now),
  ).length;
  const scheduled = jobs.filter(
    (job) =>
      ["ready", "failed"].includes(job.queueStatus) &&
      (job.attempts ?? 0) < resolvedSettings.maxAttempts &&
      !isQueueJobDue(job, now),
  ).length;
  return {
    settings: resolvedSettings,
    runtime: {
      running: automationRuntime.running,
      lastRunAt: automationRuntime.lastRunAt,
      nextRunAt: automationRuntime.nextRunAt,
    },
    queue: {
      ready: dueReady,
      retryable,
      scheduled,
      failed: jobs.filter((job) => job.queueStatus === "failed").length,
    },
    logs: entries.slice(0, 50),
    budget: {
      ...budgetStatusFromSummary(resolvedSettings, costSummary),
      generatedAt: new Date().toISOString(),
    },
  };
}

function preflightStatus(checks) {
  if (checks.some((check) => check.status === "fail")) return "fail";
  if (checks.some((check) => check.status === "warn")) return "warn";
  return "pass";
}

function staleConnectionLabel(lastTestAt) {
  if (!lastTestAt) return "尚未体检";
  const time = new Date(lastTestAt).getTime();
  if (!Number.isFinite(time)) return "体检时间异常";
  if (Date.now() - time > CONNECTION_HEALTH_FRESH_MS) return "体检已超过 24 小时";
  return "";
}

function aiProfileConnectionCheck(profile, required, successDetail, missingDetail) {
  if (!required) {
    return { status: "pass", detail: successDetail ?? "当前流程不需要此模型。" };
  }
  if (!profile) {
    return { status: "fail", detail: missingDetail };
  }
  if (profile.lastTestStatus === "failed") {
    return {
      status: "fail",
      detail: `${profile.label} · ${profile.model} 最近体检失败：${
        profile.lastTestMessage || "未返回错误原因"
      }`,
    };
  }
  const stale = staleConnectionLabel(profile.lastTestAt);
  if (profile.lastTestStatus === "warning") {
    return {
      status: "warn",
      detail: `${profile.label} · ${profile.model} 可用但有注意项：${
        profile.lastTestMessage || "请查看连接体检。"
      }`,
    };
  }
  if (stale) {
    return {
      status: "warn",
      detail: `${profile.label} · ${profile.model} 已配置，但${stale}。`,
    };
  }
  return {
    status: "pass",
    detail: successDetail ?? `${profile.label} · ${profile.model}`,
  };
}

async function publicAiProfileForSlot(slot, profileId = "") {
  const runtime = await aiRuntimeSettingsForSlot(slot, profileId);
  if (!runtime) return null;
  return publicAiSettings(runtime, runtime.source ?? "local");
}

async function automationPreflightBody(settings = null) {
  const resolvedSettings = settings ?? (await readAutomationSettingsRaw());
  const [rawItems, jobs, accounts, publishLogs, costEntries] = await Promise.all([
    readContentRaw(),
    readQueueRaw(),
    readAccountsRaw(),
    readPublishLogRaw(),
    readApiCostLogRaw(),
  ]);
  const costSummary = apiCostSummary(costEntries);
  const budgetStatus = budgetStatusFromSummary(resolvedSettings, costSummary);
  const items = contentItemsWithReports(rawItems);
  const queuedContentIds = new Set(jobs.map((job) => job.contentId).filter(Boolean));
  const candidatePool = items.filter(
    (item) =>
      item.sourceText &&
      item.stage !== "queued" &&
      !item.draftBody &&
      !queuedContentIds.has(item.id),
  );
  const duplicateItems = candidatePool.filter(
    (item) => item.duplicateReport?.status === "duplicate",
  );
  const possibleDuplicateItems = candidatePool.filter(
    (item) => item.duplicateReport?.status === "possible",
  );
  const dedupedPool = candidatePool.filter(
    (item) => item.duplicateReport?.status !== "duplicate",
  );
  const threshold =
    resolvedSettings.minPriorityScore ?? DEFAULT_AUTOMATION_SETTINGS.minPriorityScore;
  const eligibleItems = dedupedPool
    .filter((item) => (item.priorityReport?.score ?? 0) >= threshold)
    .sort((a, b) => (b.priorityReport?.score ?? 0) - (a.priorityReport?.score ?? 0));
  const selectedForCreate = eligibleItems.slice(0, resolvedSettings.createBatchSize);
  const enabledSources = resolvedSettings.collectSources.filter(
    (source) => source.enabled,
  );
  const trippedSources = enabledSources.filter(
    (source) => collectSourceHealth(source, resolvedSettings).tripped,
  );
  const activeSources = enabledSources.filter((source) =>
    isCollectSourceAvailable(source, resolvedSettings),
  );
  const now = Date.now();
  const publishCandidates = jobs.filter(
    (job) =>
      ["ready", "failed"].includes(job.queueStatus) &&
      (job.attempts ?? 0) < resolvedSettings.maxAttempts,
  );
  const retryableJobs = publishCandidates.filter((job) => isQueueJobDue(job, now));
  const scheduledJobs = publishCandidates.filter((job) => !isQueueJobDue(job, now));
  const accountUsage = usageForAccounts(
    accounts,
    publishLogs,
    localDayKey(),
    resolvedSettings,
  );
  const scopedAccountUsage = resolvedSettings.defaultAccountGroup
    ? accountUsage.filter(
        (item) => item.account.group === resolvedSettings.defaultAccountGroup,
      )
    : accountUsage;
  const availableAccounts = scopedAccountUsage.filter((item) => item.available);
  const [creatorProfile, imageProfile, publisherProfile] = await Promise.all([
    publicAiProfileForSlot("creator"),
    publicAiProfileForSlot("image"),
    publicAiProfileForSlot("publisher"),
  ]);
  const requiredAccountConnection =
    resolvedSettings.publishEnabled || resolvedSettings.autoCoverImageEnabled;
  const failedAvailableAccounts = availableAccounts.filter(
    (item) => item.account.lastTestStatus === "failed",
  );
  const untestedAvailableAccounts = availableAccounts.filter(
    (item) => !item.account.lastTestStatus,
  );
  const staleAvailableAccounts = availableAccounts.filter(
    (item) =>
      item.account.lastTestStatus === "success" &&
      Boolean(staleConnectionLabel(item.account.lastTestAt)),
  );
  const connectableAccounts = availableAccounts.filter(
    (item) => item.account.lastTestStatus !== "failed",
  );
  const accountConnectionStatus =
    !requiredAccountConnection
      ? "pass"
      : accounts.length === 0 || availableAccounts.length === 0 || connectableAccounts.length === 0
        ? "fail"
        : failedAvailableAccounts.length > 0 ||
            untestedAvailableAccounts.length > 0 ||
            staleAvailableAccounts.length > 0
          ? "warn"
          : "pass";
  const accountConnectionDetail =
    accounts.length === 0
      ? "没有 Gainbrief token。"
      : resolvedSettings.defaultAccountGroup
        ? `分组「${resolvedSettings.defaultAccountGroup}」里 ${connectableAccounts.length}/${scopedAccountUsage.length} 个账号未失败，${failedAvailableAccounts.length} 个最近体检失败，${untestedAvailableAccounts.length} 个未检测。`
        : `${connectableAccounts.length}/${accounts.length} 个账号未失败，${failedAvailableAccounts.length} 个最近体检失败，${untestedAvailableAccounts.length} 个未检测。`;
  const creatorConnection = aiProfileConnectionCheck(
    creatorProfile,
    resolvedSettings.createEnabled,
    creatorProfile ? `${creatorProfile.label} · ${creatorProfile.model}` : "",
    "缺少“创建文章”用途 API。",
  );
  const imageRequired =
    resolvedSettings.autoImagePromptEnabled || resolvedSettings.autoCoverImageEnabled;
  const imageConnection = aiProfileConnectionCheck(
    imageProfile,
    imageRequired,
    imageProfile
      ? `${imageProfile.label} · ${imageProfile.model}${
          resolvedSettings.autoCoverImageEnabled
            ? "；封面图会消耗图片额度并上传。"
            : ""
        }`
      : "",
    "缺少“图片封面”用途 API。",
  );
  const imageStatus =
    imageRequired &&
    imageProfile &&
    resolvedSettings.autoCoverImageEnabled &&
    imageProfile.provider !== "openai-compatible"
      ? "fail"
      : imageConnection.status;
  const imageDetail =
    imageRequired &&
    imageProfile &&
    resolvedSettings.autoCoverImageEnabled &&
    imageProfile.provider !== "openai-compatible"
      ? `${imageProfile.label} · ${imageProfile.model} 可生成封面提示词，但自动生图需要 OpenAI-compatible Images API。`
      : imageConnection.detail;
  const monitoredProfiles = [creatorProfile, imageProfile, publisherProfile].filter(Boolean);
  const staleAiProfiles = monitoredProfiles.filter(
    (profile) => profile.lastTestStatus === "success" && staleConnectionLabel(profile.lastTestAt),
  );
  const untestedAiProfiles = monitoredProfiles.filter((profile) => !profile.lastTestStatus);
  const warningAiProfiles = monitoredProfiles.filter(
    (profile) => profile.lastTestStatus === "warning",
  );
  const failedAiProfiles = monitoredProfiles.filter(
    (profile) => profile.lastTestStatus === "failed",
  );

  const checks = [];
  checks.push({
    id: "collect_sources",
    label: "采集源",
    status:
      !resolvedSettings.collectEnabled || activeSources.length > 0 ? "pass" : "fail",
    detail: resolvedSettings.collectEnabled
      ? `${activeSources.length}/${resolvedSettings.collectSources.length} 个采集源可用，${trippedSources.length} 个已熔断。`
      : "未启用定时采集。",
  });
  checks.push({
    id: "creator_ai",
    label: "创建文章模型",
    status: creatorConnection.status,
    detail: resolvedSettings.createEnabled
      ? creatorConnection.detail
      : "未启用 AI 自动成稿。",
  });
  checks.push({
    id: "content_candidates",
    label: "成稿候选",
    status:
      !resolvedSettings.createEnabled || eligibleItems.length > 0
        ? "pass"
        : resolvedSettings.collectEnabled
          ? "warn"
          : "fail",
    detail: `${eligibleItems.length}/${candidatePool.length} 条素材达到 ${threshold} 分门槛，本轮最多成稿 ${selectedForCreate.length} 条。`,
  });
  checks.push({
    id: "duplicate_risk",
    label: "重复风险",
    status:
      duplicateItems.length > 0
        ? "warn"
        : possibleDuplicateItems.length > 0
          ? "warn"
          : "pass",
    detail:
      duplicateItems.length > 0 || possibleDuplicateItems.length > 0
        ? `${duplicateItems.length} 条高相似会跳过，${possibleDuplicateItems.length} 条疑似重复建议人工看。`
        : "未发现同题材高相似素材。",
  });
  checks.push({
    id: "image_ai",
    label: "图片封面模型",
    status: imageStatus,
    detail: imageRequired ? imageDetail : "未启用自动封面。",
  });
  checks.push({
    id: "accounts",
    label: "账号池",
    status: accountConnectionStatus,
    detail: requiredAccountConnection
      ? `${resolvedSettings.defaultAccountGroup ? accountConnectionDetail : accountConnectionDetail} 今日额度可用 ${availableAccounts.length} 个。`
      : "未启用自动发布或自动封面上传。",
  });
  checks.push({
    id: "publish_queue",
    label: "发布队列",
    status:
      !resolvedSettings.publishEnabled ||
      retryableJobs.length > 0 ||
      (resolvedSettings.createEnabled && resolvedSettings.enqueueCreated)
        ? "pass"
        : "warn",
    detail: resolvedSettings.publishEnabled
      ? `${retryableJobs.length} 个现有任务已到点可发布，${scheduledJobs.length} 个尚未到最早发布时间；${
          resolvedSettings.createEnabled && resolvedSettings.enqueueCreated
            ? "本轮成稿也会入队。"
            : "不会自动新增队列任务。"
        }`
      : "未启用自动发布。",
  });
  checks.push({
    id: "monthly_budget",
    label: "月度预算",
    status:
      budgetStatus.status === "over"
        ? "fail"
        : budgetStatus.status === "warn"
          ? "warn"
          : "pass",
    detail: budgetStatus.message,
  });
  checks.push({
    id: "cost_risk",
    label: "成本风险",
    status: resolvedSettings.autoCoverImageEnabled ? "warn" : "pass",
    detail: resolvedSettings.autoCoverImageEnabled
      ? "自动封面图会调用图片生成 API，并上传到 Gainbrief Storage。"
      : "当前不会自动调用图片生成接口。",
  });

  const counts = {
    activeSources: activeSources.length,
    trippedSources: trippedSources.length,
    candidatePool: candidatePool.length,
    eligibleContent: eligibleItems.length,
    selectedForCreate: selectedForCreate.length,
    lowPrioritySkipped: Math.max(0, dedupedPool.length - eligibleItems.length),
    duplicateSkipped: duplicateItems.length,
    possibleDuplicates: possibleDuplicateItems.length,
    readyQueue: jobs.filter((job) => job.queueStatus === "ready" && isQueueJobDue(job, now)).length,
    retryableQueue: retryableJobs.length,
    scheduledQueue: scheduledJobs.length,
    availableAccounts: availableAccounts.length,
    accountFailed: failedAvailableAccounts.length,
    accountUntested: untestedAvailableAccounts.length,
    accountStale: staleAvailableAccounts.length,
    aiFailed: failedAiProfiles.length,
    aiWarnings: warningAiProfiles.length + staleAiProfiles.length,
    aiUntested: untestedAiProfiles.length,
    budgetUsedPercent: budgetStatus.usedPercent,
    budgetMonthlyCostUsd: budgetStatus.monthlyCostUsd,
    budgetMonthlyLimitUsd: budgetStatus.monthlyLimitUsd,
  };

  return {
    status: preflightStatus(checks),
    checks,
    counts,
    profiles: {
      creator: creatorProfile,
      image: imageProfile,
      publisher: publisherProfile,
    },
    budget: budgetStatus,
    estimatedRun: estimateAutomationRunCost(resolvedSettings, counts, budgetStatus),
    generatedAt: new Date().toISOString(),
  };
}

function timelineStepStatus(disabled, failed, partial, empty = false) {
  if (disabled) return "skipped";
  if (failed) return "fail";
  if (partial || empty) return "warn";
  return "pass";
}

function buildAutomationTimeline(settings, summary, preflight, options = {}) {
  const haltedByPreflight = Boolean(options.haltedByPreflight);
  const preflightFailed =
    preflight?.checks?.filter((check) => check.status === "fail").length ?? 0;
  const preflightWarned =
    preflight?.checks?.filter((check) => check.status === "warn").length ?? 0;
  const selectedForCreate = preflight?.counts?.selectedForCreate ?? 0;
  const candidatePool = preflight?.counts?.candidatePool ?? 0;
  const enabledSources = settings.collectSources.filter(
    (source) => source.enabled !== false,
  ).length;
  const timeline = [
    {
      id: "preflight",
      label: "预检",
      status:
        preflight?.status === "fail"
          ? "fail"
          : preflight?.status === "warn"
            ? "warn"
            : "pass",
      detail:
        preflightFailed > 0 || preflightWarned > 0
          ? `${preflightFailed} 个阻塞项，${preflightWarned} 个注意项。`
          : "预检通过，没有阻塞项。",
      input: `${preflight?.checks?.length ?? 0} 项检查`,
      nextAction:
        preflightFailed > 0
          ? "先处理失败诊断中心里的阻塞项，然后重跑预检。"
          : "可以继续运行自动任务。",
    },
    {
      id: "collect",
      label: "采集",
      status: haltedByPreflight
        ? "skipped"
        : timelineStepStatus(
            !settings.collectEnabled,
            summary.collectFailed > 0 && summary.collected === 0,
            summary.collectFailed > 0,
          ),
      detail: haltedByPreflight
        ? "预检失败，本轮未开始采集。"
        : settings.collectEnabled
          ? `新增 ${summary.collected} 条，跳过 ${summary.skipped} 条，失败 ${summary.collectFailed} 个源。`
          : "未启用自动采集。",
      input: `${enabledSources}/${settings.collectSources.length} 个采集源启用`,
      nextAction:
        summary.collectFailed > 0
          ? "重试失败采集源，或恢复已熔断的源。"
          : "采集正常，可继续筛选素材。",
    },
    {
      id: "filter",
      label: "筛选",
      status: haltedByPreflight
        ? "skipped"
        : timelineStepStatus(
            !settings.createEnabled,
            settings.createEnabled && candidatePool > 0 && selectedForCreate === 0,
            false,
            settings.createEnabled && candidatePool === 0,
          ),
      detail: haltedByPreflight
        ? "预检失败，本轮未筛选素材。"
        : settings.createEnabled
          ? `${selectedForCreate}/${candidatePool} 条进入成稿，低分跳过 ${summary.prioritySkipped} 条，重复跳过 ${summary.duplicateSkipped} 条。`
          : "未启用自动成稿筛选。",
      input: `最低评分 ${settings.minPriorityScore}，每轮成稿 ${settings.createBatchSize}`,
      nextAction:
        selectedForCreate === 0 && settings.createEnabled
          ? "降低最低素材评分、补充采集源，或人工调整素材。"
          : "筛选正常，进入成稿。",
    },
    {
      id: "create",
      label: "成稿",
      status: haltedByPreflight
        ? "skipped"
        : timelineStepStatus(
            !settings.createEnabled,
            summary.createFailed > 0 && summary.created === 0,
            summary.createFailed > 0,
          ),
      detail: haltedByPreflight
        ? "预检失败，本轮未调用成稿模型。"
        : settings.createEnabled
          ? `生成 ${summary.created} 条，失败 ${summary.createFailed} 条。`
          : "未启用 AI 自动成稿。",
      input: preflight?.profiles?.creator
        ? `${preflight.profiles.creator.label} · ${preflight.profiles.creator.model}`
        : "未配置创建文章模型",
      nextAction:
        summary.createFailed > 0
          ? "检测创建文章模型，检查素材和 Prompt 后重跑。"
          : "成稿正常，可继续封面和入队。",
    },
    {
      id: "image",
      label: "封面",
      status: haltedByPreflight
        ? "skipped"
        : timelineStepStatus(
            !settings.autoImagePromptEnabled && !settings.autoCoverImageEnabled,
            (summary.imagePromptFailed > 0 || summary.coverFailed > 0) &&
              summary.imagePrompted === 0 &&
              summary.coverGenerated === 0,
            summary.imagePromptFailed > 0 || summary.coverFailed > 0,
          ),
      detail: haltedByPreflight
        ? "预检失败，本轮未生成封面。"
        : settings.autoImagePromptEnabled || settings.autoCoverImageEnabled
          ? `提示词 ${summary.imagePrompted} 条，封面图 ${summary.coverGenerated} 张；提示词失败 ${summary.imagePromptFailed}，生图失败 ${summary.coverFailed}。`
          : "未启用自动封面。",
      input: preflight?.profiles?.image
        ? `${preflight.profiles.image.label} · ${preflight.profiles.image.model}`
        : "未配置图片封面模型",
      nextAction:
        summary.imagePromptFailed > 0 || summary.coverFailed > 0
          ? "检测图片模型；自动生图需要 OpenAI-compatible Images API。"
          : "封面流程正常。",
    },
    {
      id: "enqueue",
      label: "入队",
      status: haltedByPreflight
        ? "skipped"
        : timelineStepStatus(
            !settings.createEnabled || !settings.enqueueCreated,
            settings.createEnabled && settings.enqueueCreated && summary.created > 0 && summary.queued === 0,
            false,
          ),
      detail: haltedByPreflight
        ? "预检失败，本轮未入队。"
        : settings.createEnabled && settings.enqueueCreated
          ? `已入队 ${summary.queued} 条。`
          : "未启用成稿自动入队。",
      input: `默认空间 ${settings.defaultSpaceSlug}，状态 ${settings.defaultPostStatus}`,
      nextAction:
        settings.createEnabled && settings.enqueueCreated && summary.created > 0 && summary.queued === 0
          ? "检查默认空间、队列配置和成稿结果。"
          : "入队正常。",
    },
    {
      id: "publish",
      label: "发布",
      status: haltedByPreflight
        ? "skipped"
        : timelineStepStatus(
            !settings.publishEnabled,
            summary.publishFailed > 0 && summary.published === 0,
            summary.publishFailed > 0,
          ),
      detail: haltedByPreflight
        ? "预检失败，本轮未发布。"
        : settings.publishEnabled
          ? `发布成功 ${summary.published}/${summary.publishTried}，失败 ${summary.publishFailed}。`
          : "未启用自动发布。",
      input: `每轮 ${settings.publishBatchSize} 条，间隔 ${settings.publishSpacingMinutes} 分钟`,
      nextAction:
        summary.publishFailed > 0
          ? "在失败诊断中心重试队列，或检测发布账号 token。"
          : "发布流程正常。",
    },
  ];

  if (options.runtimeError) {
    timeline.push({
      id: "runtime_error",
      label: "运行异常",
      status: "fail",
      detail: String(options.runtimeError).slice(0, 500),
      input: "Worker 捕获到未处理异常",
      nextAction: "查看失败诊断中心和 Worker 日志，然后重跑一次。",
    });
  }

  return timeline;
}

function clearAutomationTimer() {
  if (automationRuntime.timer) {
    clearTimeout(automationRuntime.timer);
    automationRuntime.timer = null;
  }
  automationRuntime.nextRunAt = null;
}

function scheduleAutomation(settings) {
  clearAutomationTimer();
  if (!settings.enabled) return;
  const delayMs = settings.intervalMinutes * 60 * 1000;
  automationRuntime.nextRunAt = new Date(Date.now() + delayMs).toISOString();
  automationRuntime.timer = setTimeout(() => {
    void runAutomationWorker("timer").catch((error) => {
      console.error("Automation worker failed", error);
    });
  }, delayMs);
}

async function pauseAutomationIfBudgetExceeded(settings, trigger = "budget") {
  const budget = await budgetStatusBody(settings);
  if (!budget.shouldPause) {
    return { settings, budget, paused: false };
  }
  const nextSettings = settings.enabled
    ? {
        ...settings,
        enabled: false,
        updatedAt: new Date().toISOString(),
      }
    : settings;
  if (settings.enabled) {
    await writeAutomationSettingsRaw(nextSettings);
    clearAutomationTimer();
    await appendAutomationLog({
      type: "budget_paused",
      trigger,
      message: budget.message,
      summary: {
        budget,
        messages: [budget.message],
      },
    });
  }
  return { settings: nextSettings, budget, paused: true };
}

async function runAutomationWorker(trigger = "manual") {
  if (automationRuntime.running) {
    return {
      skipped: true,
      reason: "自动任务正在运行中",
      status: await automationStatusBody(),
    };
  }

  let settings = await readAutomationSettingsRaw();
  const budgetPause = await pauseAutomationIfBudgetExceeded(settings, trigger);
  settings = budgetPause.settings;
  if (budgetPause.paused) {
    return {
      skipped: true,
      reason: budgetPause.budget.message,
      budget: budgetPause.budget,
      status: await automationStatusBody(settings),
    };
  }
  if (trigger === "timer" && !settings.enabled) {
    clearAutomationTimer();
    return {
      skipped: true,
      reason: "自动任务未启用",
      status: await automationStatusBody(settings),
    };
  }

  automationRuntime.running = true;
  automationRuntime.lastRunAt = new Date().toISOString();
  automationRuntime.nextRunAt = null;

  const summary = {
    taskId: cleanString(settings.activeTaskId, 120),
    taskName: cleanString(settings.activeTaskName, 120),
    collected: 0,
    skipped: 0,
    collectFailed: 0,
    prioritySkipped: 0,
    duplicateSkipped: 0,
    created: 0,
    imagePrompted: 0,
    imagePromptFailed: 0,
    coverGenerated: 0,
    coverFailed: 0,
    queued: 0,
    createFailed: 0,
    publishTried: 0,
    published: 0,
    publishFailed: 0,
    messages: [],
    timeline: [],
  };

  let preflight = null;
  try {
    preflight = await automationPreflightBody(settings);
    if (preflight.status === "fail") {
      const failedChecks = preflight.checks
        .filter((check) => check.status === "fail")
        .map((check) => `${check.label}: ${check.detail}`);
      const message = `自动任务预检失败：${failedChecks.join("；")}`;
      summary.messages = failedChecks;
      summary.timeline = buildAutomationTimeline(settings, summary, preflight, {
        haltedByPreflight: true,
      });
      const entry = await appendAutomationLog({
        type: "run_failed",
        taskId: summary.taskId,
        taskName: summary.taskName,
        trigger,
        message,
        summary,
      });
      return {
        skipped: true,
        reason: message,
        entry,
        preflight,
        status: await automationStatusBody(settings),
      };
    }

    if (settings.collectEnabled && settings.collectSources.length > 0) {
      for (let index = 0; index < settings.collectSources.length; index += 1) {
        const source = settings.collectSources[index];
        if (!isCollectSourceAvailable(source, settings)) {
          continue;
        }
        try {
          const result = await runCollectSourceAtIndex(settings, index);
          summary.collected += result.collected;
          summary.skipped += result.skipped;
        } catch (error) {
          summary.collectFailed += 1;
          summary.messages.push(
            `${source.label || source.url}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    if (settings.createEnabled) {
      await createAndMaybeQueueContent(settings, summary);
    }

    if (settings.publishEnabled) {
      const jobs = await readQueueRaw();
      const now = Date.now();
      const candidates = jobs
        .filter((job) =>
          ["ready", "failed"].includes(job.queueStatus) &&
          (job.attempts ?? 0) < settings.maxAttempts &&
          isQueueJobDue(job, now),
        )
        .slice(0, settings.publishBatchSize);
      for (const job of candidates) {
        summary.publishTried += 1;
        const result = await publishQueueJobInternal(job.id);
        if (result.statusCode >= 200 && result.statusCode < 300) {
          summary.published += 1;
        } else {
          summary.publishFailed += 1;
          if (result.body?.error) summary.messages.push(String(result.body.error));
        }
      }
    }

    const message = [
      settings.collectEnabled
        ? `采集 ${summary.collected} 条，跳过 ${summary.skipped} 条`
        : "未启用采集",
      settings.createEnabled
        ? `成稿 ${summary.created} 条，封面提示词 ${summary.imagePrompted} 条，封面图 ${summary.coverGenerated} 张，入队 ${summary.queued} 条，低分跳过 ${summary.prioritySkipped} 条，重复跳过 ${summary.duplicateSkipped} 条`
        : "未启用成稿",
      settings.publishEnabled
        ? `发布成功 ${summary.published}/${summary.publishTried}`
        : "未启用发布",
    ].join("；");
    summary.timeline = buildAutomationTimeline(settings, summary, preflight);
    const entry = await appendAutomationLog({
      type:
        summary.collectFailed > 0 ||
        summary.createFailed > 0 ||
        summary.imagePromptFailed > 0 ||
        summary.coverFailed > 0 ||
        summary.publishFailed > 0
          ? "run_partial"
          : "run_completed",
      taskId: summary.taskId,
      taskName: summary.taskName,
      trigger,
      message,
      summary,
    });
    return {
      skipped: false,
      entry,
      summary,
      status: await automationStatusBody(settings),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    summary.timeline = buildAutomationTimeline(settings, summary, preflight, {
      runtimeError: message,
    });
    const entry = await appendAutomationLog({
      type: "run_failed",
      taskId: summary.taskId,
      taskName: summary.taskName,
      trigger,
      message,
      summary,
    });
    return {
      skipped: false,
      entry,
      summary,
      error: message,
      status: await automationStatusBody(settings),
    };
  } finally {
    automationRuntime.running = false;
    const latestSettings = await readAutomationSettingsRaw();
    const budgetPauseAfterRun = await pauseAutomationIfBudgetExceeded(
      latestSettings,
      "post-run",
    );
    if (budgetPauseAfterRun.settings.enabled) {
      scheduleAutomation(budgetPauseAfterRun.settings);
    }
  }
}

async function requireToken(request, response) {
  const accountId =
    request.get("x-account-id") ??
    request.query.accountId ??
    request.body?.accountId;
  if (!accountId || typeof accountId !== "string") {
    response.status(400).json({ error: "Missing account id" });
    return null;
  }
  const account = await getAccount(accountId);
  if (!account) {
    response.status(404).json({ error: "Account not found" });
    return null;
  }
  if (account.enabled === false) {
    response.status(409).json({ error: "Account is disabled" });
    return null;
  }
  return decryptToken(account.tokenBox);
}

async function relayJson(response, upstream) {
  const text = await upstream.text();
  response.status(upstream.status);
  response.type(upstream.headers.get("content-type") ?? "application/json");
  response.send(text);
}

async function gainbriefFetch(request, response, gainbriefPath, init = {}, meta = null) {
  const token = await requireToken(request, response);
  if (!token) return;
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const startedAt = Date.now();
  let upstream;
  try {
    upstream = await fetch(`${GAINBRIEF_BASE}${gainbriefPath}`, {
      ...init,
      headers,
    });
  } catch (error) {
    if (meta?.operation) {
      await safeAppendApiCostLog({
        ...meta,
        status: "failed",
        costUsd: 0,
        durationMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    throw error;
  }
  if (meta?.operation) {
    await safeAppendApiCostLog({
      ...meta,
      status: upstream.ok ? "success" : "failed",
      costUsd: upstream.ok ? meta.costUsd : 0,
      durationMs: Date.now() - startedAt,
      message: `${upstream.status} ${upstream.statusText}`,
    });
  }
  await relayJson(response, upstream);
}

app.get("/health", (_request, response) => {
  response.json({ ok: true });
});

app.get("/api/accounts", async (_request, response, next) => {
  try {
    const [accounts, logs, settings] = await Promise.all([
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
    ]);
    response.json({
      accounts: accounts.map(publicAccount),
      usage: usageForAccounts(accounts, logs, localDayKey(), settings),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/accounts", async (request, response, next) => {
  try {
    const label = String(request.body?.label ?? "").trim().slice(0, 80);
    const token = String(request.body?.token ?? "").trim();
    const group = String(request.body?.group ?? "").trim().slice(0, 80);
    const dailyLimit = clampNumber(request.body?.dailyLimit, 20, 1, 500);
    const cooldownMinutes = clampNumber(request.body?.cooldownMinutes, 0, 0, 1440);
    if (!label || !token) {
      response.status(400).json({ error: "Label and token are required" });
      return;
    }
    if (!token.startsWith("gb_pat_")) {
      response.status(400).json({ error: "Token must start with gb_pat_" });
      return;
    }
    const accounts = await readAccountsRaw();
    const account = {
      id: crypto.randomUUID(),
      label,
      group,
      dailyLimit,
      cooldownMinutes,
      enabled: request.body?.enabled === false ? false : true,
      tokenPrefix: tokenPrefix(token),
      tokenBox: await encryptToken(token),
      createdAt: new Date().toISOString(),
    };
    accounts.unshift(account);
    await writeAccountsRaw(accounts);
    response.status(201).json({ account: publicAccount(account) });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/accounts/:id", async (request, response, next) => {
  try {
    const accounts = await readAccountsRaw();
    const index = accounts.findIndex((account) => account.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Account not found" });
      return;
    }
    const patch = {};
    if (typeof request.body?.label === "string") {
      patch.label = cleanString(request.body.label, 80);
    }
    if (typeof request.body?.group === "string") {
      patch.group = cleanString(request.body.group, 80);
    }
    if (Object.prototype.hasOwnProperty.call(request.body ?? {}, "dailyLimit")) {
      patch.dailyLimit = clampNumber(request.body.dailyLimit, accounts[index].dailyLimit ?? 20, 1, 500);
    }
    if (Object.prototype.hasOwnProperty.call(request.body ?? {}, "cooldownMinutes")) {
      patch.cooldownMinutes = clampNumber(
        request.body.cooldownMinutes,
        accounts[index].cooldownMinutes ?? 0,
        0,
        1440,
      );
    }
    if (typeof request.body?.enabled === "boolean") {
      patch.enabled = request.body.enabled;
    }
    if (Object.keys(patch).length === 0) {
      response.json({ account: publicAccount(accounts[index]) });
      return;
    }
    const nextAccount = {
      ...accounts[index],
      ...patch,
      label: patch.label || accounts[index].label,
      updatedAt: new Date().toISOString(),
    };
    if (!nextAccount.label) {
      response.status(400).json({ error: "Label is required" });
      return;
    }
    accounts[index] = nextAccount;
    await writeAccountsRaw(accounts);
    const [logs, settings] = await Promise.all([
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
    ]);
    response.json({
      account: publicAccount(nextAccount),
      usage: usageForAccounts(accounts, logs, localDayKey(), settings),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/accounts/:id/test", async (request, response, next) => {
  try {
    const accounts = await readAccountsRaw();
    const index = accounts.findIndex((account) => account.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Account not found" });
      return;
    }

    const now = new Date().toISOString();
    const account = accounts[index];
    const token = await decryptToken(account.tokenBox);
    let test;
    try {
      const upstream = await fetch(`${GAINBRIEF_BASE}/spaces`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const payload = await parseUpstreamBody(upstream);
      const spaces = spacesFromPayload(payload);
      const spacesCount = spaces ? spaces.length : spacesCountFromPayload(payload);
      if (upstream.ok) {
        test = {
          ok: true,
          status: upstream.status,
          spaces,
          spacesCount,
          message:
            spacesCount === null
              ? "连接正常，已读取 spaces。"
              : `连接正常，可读取 ${spacesCount} 个 space。`,
        };
      } else {
        test = {
          ok: false,
          status: upstream.status,
          spaces: null,
          spacesCount,
          message: upstreamErrorMessage(
            payload,
            `${upstream.status} ${upstream.statusText || "Gainbrief API 测试失败"}`,
          ),
        };
      }
    } catch (error) {
      test = {
        ok: false,
        status: 0,
        spaces: null,
        spacesCount: null,
        message: error instanceof Error ? error.message : String(error),
      };
    }

    accounts[index] = {
      ...account,
      lastTestAt: now,
      lastTestStatus: test.ok ? "success" : "failed",
      lastTestMessage: cleanString(test.message, 300),
      lastTestSpacesCount:
        typeof test.spacesCount === "number" ? test.spacesCount : undefined,
      spaces: test.ok && Array.isArray(test.spaces) ? test.spaces : account.spaces,
      spacesSyncedAt:
        test.ok && Array.isArray(test.spaces) ? now : account.spacesSyncedAt,
      healthResetAt: test.ok ? now : account.healthResetAt,
      updatedAt: now,
    };
    await writeAccountsRaw(accounts);
    const [logs, settings] = await Promise.all([
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
    ]);
    response.json({
      account: publicAccount(accounts[index]),
      usage: usageForAccounts(accounts, logs, localDayKey(), settings),
      test,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/accounts/:id/reset-health", async (request, response, next) => {
  try {
    const accounts = await readAccountsRaw();
    const index = accounts.findIndex((account) => account.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Account not found" });
      return;
    }
    const now = new Date().toISOString();
    accounts[index] = {
      ...accounts[index],
      healthResetAt: now,
      updatedAt: now,
    };
    await writeAccountsRaw(accounts);
    const [logs, settings] = await Promise.all([
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
    ]);
    response.json({
      account: publicAccount(accounts[index]),
      usage: usageForAccounts(accounts, logs, localDayKey(), settings),
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/accounts/:id", async (request, response, next) => {
  try {
    const accounts = await readAccountsRaw();
    const nextAccounts = accounts.filter(
      (account) => account.id !== request.params.id,
    );
    await writeAccountsRaw(nextAccounts);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/account-usage", async (_request, response, next) => {
  try {
    const [accounts, logs, settings] = await Promise.all([
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
    ]);
    response.json({
      day: localDayKey(),
      usage: usageForAccounts(accounts, logs, localDayKey(), settings),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/account-rotation", async (request, response, next) => {
  try {
    const [accounts, logs, settings] = await Promise.all([
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
    ]);
    const group = cleanString(request.query.group, 80);
    const selection = chooseAccountForPublish(
      { accountId: "", autoAssign: true, accountGroup: group },
      accounts,
      logs,
      settings,
    );
    response.json({
      group,
      account: selection.account ? publicAccount(selection.account) : null,
      usage: selection.usage ?? null,
      error: selection.error,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/publish-log", async (_request, response, next) => {
  try {
    const entries = await readPublishLogRaw();
    response.json({ entries: entries.slice(0, 100) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/cost-log", async (request, response, next) => {
  try {
    const limit = clampNumber(request.query.limit, 120, 1, 500);
    response.json(await apiCostLedgerBody(limit));
  } catch (error) {
    next(error);
  }
});

app.delete("/api/cost-log", async (_request, response, next) => {
  try {
    await writeApiCostLogRaw([]);
    response.json(await apiCostLedgerBody());
  } catch (error) {
    next(error);
  }
});

app.get("/api/automation/budget-alerts", async (_request, response, next) => {
  try {
    response.json(await budgetAlertsBody());
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/budget-alerts/refresh", async (_request, response, next) => {
  try {
    response.json(await budgetAlertsBody());
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/budget-alert-webhook/preview", async (request, response) => {
  try {
    const current = await readAutomationSettingsRaw();
    const settings = automationSettingsFromBody(
      request.body?.settings ?? request.body ?? {},
      current,
    );
    const event = normalizeBudgetWebhookEvent(request.body?.event);
    const alert = budgetWebhookSampleAlertFromBody(
      request.body ?? {},
      settings,
      event,
      "preview",
    );
    response.json(budgetAlertWebhookPreviewBody(settings, alert, event));
  } catch (error) {
    response.status(400).json({
      ok: false,
      previewedAt: new Date().toISOString(),
      message: error instanceof Error ? error.message : String(error),
    });
  }
});

app.post("/api/automation/budget-alert-webhook/test", async (request, response, next) => {
  try {
    const current = await readAutomationSettingsRaw();
    const settings = automationSettingsFromBody(
      request.body?.settings ?? request.body ?? {},
      current,
    );
    const event = normalizeBudgetWebhookEvent(
      request.body?.event,
      "budget_alert.test",
    );
    const alert = budgetWebhookSampleAlertFromBody(
      request.body ?? {},
      settings,
      event,
      "test",
    );
    const result = await recordBudgetWebhookDelivery(
      settings,
      alert,
      event,
      { force: true },
    );
    response.json({
      ...result,
      testedAt: new Date().toISOString(),
    });
  } catch (error) {
    response.status(502).json({
      ok: false,
      skipped: false,
      testedAt: new Date().toISOString(),
      message: error instanceof Error ? error.message : String(error),
    });
  }
});

app.get("/api/automation/budget-webhook-deliveries", async (_request, response, next) => {
  try {
    response.json(await budgetWebhookDeliveriesBody());
  } catch (error) {
    next(error);
  }
});

app.get("/api/automation/webhook-debug", async (_request, response, next) => {
  try {
    response.json(await budgetWebhookDebugBody());
  } catch (error) {
    next(error);
  }
});

app.delete("/api/automation/webhook-debug", async (_request, response, next) => {
  try {
    await writeBudgetWebhookDebugRaw([]);
    response.json(await budgetWebhookDebugBody());
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/webhook-debug/receiver", async (request, response, next) => {
  try {
    const entry = await recordBudgetWebhookDebugRequest(request);
    response.status(202).json({
      ok: true,
      id: entry.id,
      receivedAt: entry.receivedAt,
      event: entry.event,
      bodyBytes: entry.bodyBytes,
      message: "Webhook debug payload received.",
    });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/automation/budget-webhook-deliveries/retry-failed",
  async (request, response, next) => {
    try {
      response.json(
        await retryFailedBudgetWebhookDeliveries(
          request.body?.source ?? request.query?.source,
        ),
      );
    } catch (error) {
      next(error);
    }
  },
);

app.post(
  "/api/automation/budget-webhook-deliveries/:id/retry",
  async (request, response, next) => {
    try {
      const result = await retryBudgetWebhookDelivery(request.params.id);
      if (!result) {
        response.status(404).json({ error: "Webhook delivery not found" });
        return;
      }
      response.json(result);
    } catch (error) {
      next(error);
    }
  },
);

app.patch("/api/automation/budget-alerts/:id", async (request, response, next) => {
  try {
    const result = await updateBudgetAlertStatus(
      request.params.id,
      cleanString(request.body?.status, 40),
    );
    if (!result) {
      response.status(404).json({ error: "Budget alert not found" });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/automation/budget-alerts/resolved", async (_request, response, next) => {
  try {
    response.json(await clearResolvedBudgetAlerts());
  } catch (error) {
    next(error);
  }
});

app.post("/api/diagnostics/clear-resolved", async (_request, response, next) => {
  try {
    response.json(await clearResolvedDiagnostics());
  } catch (error) {
    next(error);
  }
});

app.get("/api/automation", async (_request, response, next) => {
  try {
    response.json(await automationStatusBody());
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks", async (_request, response, next) => {
  try {
    response.json(tasksBody(await readTasksRaw()));
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/applications", async (_request, response, next) => {
  try {
    response.json(await taskApplicationsBody());
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/versions", async (_request, response, next) => {
  try {
    response.json(await taskVersionsBody());
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/metrics", async (_request, response, next) => {
  try {
    response.json(await taskMetricsBody());
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/reports", async (request, response, next) => {
  try {
    response.json(await taskRunReportsBody(taskRunReportFiltersFromQuery(request.query)));
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks", async (request, response, next) => {
  try {
    const [tasks, currentSettings] = await Promise.all([
      readTasksRaw(),
      readAutomationSettingsRaw(),
    ]);
    const task = normalizeTaskFromBody(request.body ?? {}, {}, currentSettings);
    const nextTasks = [task, ...tasks];
    await writeTasksRaw(nextTasks);
    await appendTaskVersion(task, null, "create");
    response.status(201).json({
      task,
      versions: await taskVersionsBody(task.id),
      ...tasksBody(nextTasks),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks/import", async (request, response, next) => {
  try {
    const [tasks, currentSettings] = await Promise.all([
      readTasksRaw(),
      readAutomationSettingsRaw(),
    ]);
    const imported = normalizeImportedTask(request.body ?? {}, currentSettings);
    if (!imported) {
      response.status(400).json({ error: "Invalid task export payload" });
      return;
    }
    const nextTasks = [imported.task, ...tasks];
    await writeTasksRaw(nextTasks);
    await appendTaskVersion(imported.task, null, "import");
    response.status(201).json({
      task: imported.task,
      warnings: imported.warnings,
      versions: await taskVersionsBody(imported.task.id),
      ...tasksBody(nextTasks),
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/tasks/:id", async (request, response, next) => {
  try {
    const [tasks, currentSettings] = await Promise.all([
      readTasksRaw(),
      readAutomationSettingsRaw(),
    ]);
    const index = tasks.findIndex((task) => task.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    const task = normalizeTaskFromBody(request.body ?? {}, tasks[index], currentSettings);
    const nextTasks = [...tasks];
    nextTasks[index] = task;
    await writeTasksRaw(nextTasks);
    await appendTaskVersion(task, tasks[index], "update");
    response.json({
      task,
      versions: await taskVersionsBody(task.id),
      ...tasksBody(nextTasks),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/:id/reports", async (request, response, next) => {
  try {
    response.json(
      await taskRunReportsBody(taskRunReportFiltersFromQuery(request.query, request.params.id)),
    );
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks/:id/reports", async (request, response, next) => {
  try {
    const result = await archiveTaskRunReport(request.params.id);
    if (!result) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/:id/versions", async (request, response, next) => {
  try {
    response.json(await taskVersionsBody(request.params.id));
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks/:id/versions/:versionId/restore", async (request, response, next) => {
  try {
    const result = await restoreTaskVersion(request.params.id, request.params.versionId);
    if (!result) {
      response.status(404).json({ error: "Task version not found" });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/:id/export", async (request, response, next) => {
  try {
    const tasks = await readTasksRaw();
    const task = tasks.find((item) => item.id === request.params.id);
    if (!task) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    response.json(taskExportBundle(task));
  } catch (error) {
    next(error);
  }
});

app.get("/api/tasks/:id/apply-preview", async (request, response, next) => {
  try {
    const result = await taskApplyPreviewBody(request.params.id);
    if (!result) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks/:id/retry-strategy", async (request, response, next) => {
  try {
    const result = await applyTaskRetryStrategy(request.params.id);
    if (!result) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks/:id/duplicate", async (request, response, next) => {
  try {
    const tasks = await readTasksRaw();
    const source = tasks.find((task) => task.id === request.params.id);
    if (!source) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    const task = normalizeTaskFromBody(
      {
        ...source,
        id: crypto.randomUUID(),
        name: cleanString(request.body?.name, 120) || `${source.name} 副本`,
        status: "draft",
      },
      {},
      source.settings,
    );
    const nextTasks = [task, ...tasks];
    await writeTasksRaw(nextTasks);
    await appendTaskVersion(task, null, "duplicate");
    response.status(201).json({
      task,
      versions: await taskVersionsBody(task.id),
      ...tasksBody(nextTasks),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks/:id/apply", async (request, response, next) => {
  try {
    const tasks = await readTasksRaw();
    const index = tasks.findIndex((task) => task.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    const task = {
      ...tasks[index],
      lastAppliedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const currentSettings = await readAutomationSettingsRaw();
    const settings = automationSettingsFromBody(
      {
        ...task.settings,
        activeTaskId: task.id,
        activeTaskName: task.name,
      },
      currentSettings,
    );
    await writeAutomationSettingsRaw(settings);
    const application = await appendTaskApplicationHistory({
      task,
      beforeSettings: currentSettings,
      afterSettings: settings,
    });
    scheduleAutomation(settings);
    const nextTasks = [...tasks];
    nextTasks[index] = task;
    await writeTasksRaw(nextTasks);
    response.json({
      task,
      application,
      history: await taskApplicationsBody(),
      status: await automationStatusBody(settings),
      ...tasksBody(nextTasks),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/tasks/applications/:id/rollback", async (request, response, next) => {
  try {
    const result = await rollbackTaskApplication(request.params.id);
    if (!result) {
      response.status(404).json({ error: "Task application not found" });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/tasks/:id", async (request, response, next) => {
  try {
    const tasks = await readTasksRaw();
    const nextTasks = tasks.filter((task) => task.id !== request.params.id);
    if (nextTasks.length === tasks.length) {
      response.status(404).json({ error: "Task not found" });
      return;
    }
    await writeTasksRaw(nextTasks);
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/channels", async (_request, response, next) => {
  try {
    response.json(distributionChannelsBody(await readDistributionChannelsRaw()));
  } catch (error) {
    next(error);
  }
});

app.get("/api/channels/capabilities", async (_request, response, next) => {
  try {
    const [channels, accounts] = await Promise.all([
      readDistributionChannelsRaw(),
      readAccountsRaw(),
    ]);
    const rows = channelCapabilityRows(channels, accounts);
    response.json({
      generatedAt: new Date().toISOString(),
      rows,
      summary: {
        channels: rows.length,
        ready: rows.filter((row) => row.readiness.ready).length,
        blocked: rows.filter((row) => !row.readiness.ready).length,
        create: rows.filter((row) => row.capability.create).length,
        update: rows.filter((row) => row.capability.update).length,
        delete: rows.filter((row) => row.capability.delete).length,
        cover: rows.filter((row) => row.capability.cover).length,
        tags: rows.filter((row) => row.capability.tags).length,
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/channels/deliveries", async (_request, response, next) => {
  try {
    response.json(await distributionDeliveriesBody());
  } catch (error) {
    next(error);
  }
});

app.post("/api/channels/deliveries/retry-failed", async (_request, response, next) => {
  try {
    response.json(await retryFailedDistributionDeliveries());
  } catch (error) {
    next(error);
  }
});

app.post("/api/channels/deliveries/:id/retry", async (request, response, next) => {
  try {
    const result = await retryDistributionDelivery(request.params.id);
    if (!result) {
      response.status(404).json({ error: "Distribution delivery not found" });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/channels", async (request, response, next) => {
  try {
    const channels = await readDistributionChannelsRaw();
    const channel = await distributionChannelFromRequest(request.body ?? {});
    const nextChannels = [channel, ...channels];
    await writeDistributionChannelsRaw(nextChannels);
    response
      .status(201)
      .json({ channel: publicDistributionChannel(channel), ...distributionChannelsBody(nextChannels) });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/channels/:id", async (request, response, next) => {
  try {
    const channels = await readDistributionChannelsRaw();
    const index = channels.findIndex((channel) => channel.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Channel not found" });
      return;
    }
    const channel = await distributionChannelFromRequest(
      request.body ?? {},
      channels[index],
    );
    const nextChannels = [...channels];
    nextChannels[index] = channel;
    await writeDistributionChannelsRaw(nextChannels);
    response.json({ channel: publicDistributionChannel(channel), ...distributionChannelsBody(nextChannels) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/channels/:id/duplicate", async (request, response, next) => {
  try {
    const channels = await readDistributionChannelsRaw();
    const source = channels.find((channel) => channel.id === request.params.id);
    if (!source) {
      response.status(404).json({ error: "Channel not found" });
      return;
    }
    const channel = await distributionChannelFromRequest({
      ...source,
      id: crypto.randomUUID(),
      name: cleanString(request.body?.name, 120) || `${source.name} 副本`,
      status: "draft",
      lastTestStatus: "untested",
      lastTestMessage: "",
      lastTestAt: "",
    });
    const nextChannels = [channel, ...channels];
    await writeDistributionChannelsRaw(nextChannels);
    response
      .status(201)
      .json({ channel: publicDistributionChannel(channel), ...distributionChannelsBody(nextChannels) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/channels/:id/test", async (request, response, next) => {
  try {
    const channels = await readDistributionChannelsRaw();
    const index = channels.findIndex((channel) => channel.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Channel not found" });
      return;
    }
    const test = await testDistributionChannel(channels[index]);
    const channel = {
      ...channels[index],
      lastTestStatus: test.status,
      lastTestMessage: test.message,
      lastTestAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const nextChannels = [...channels];
    nextChannels[index] = channel;
    await writeDistributionChannelsRaw(nextChannels);
    response.json({ channel: publicDistributionChannel(channel), test, ...distributionChannelsBody(nextChannels) });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/channels/:id", async (request, response, next) => {
  try {
    const channels = await readDistributionChannelsRaw();
    const nextChannels = channels.filter((channel) => channel.id !== request.params.id);
    if (nextChannels.length === channels.length) {
      response.status(404).json({ error: "Channel not found" });
      return;
    }
    await writeDistributionChannelsRaw(nextChannels);
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/distribution-strategies", async (_request, response, next) => {
  try {
    const [strategies, channels, accounts] = await Promise.all([
      readDistributionStrategiesRaw(),
      readDistributionChannelsRaw(),
      readAccountsRaw(),
    ]);
    response.json(distributionStrategiesBody(strategies, channels, accounts));
  } catch (error) {
    next(error);
  }
});

app.post("/api/distribution-strategies", async (request, response, next) => {
  try {
    const [strategies, channels, accounts] = await Promise.all([
      readDistributionStrategiesRaw(),
      readDistributionChannelsRaw(),
      readAccountsRaw(),
    ]);
    const strategy = normalizeDistributionStrategyFromBody(request.body ?? {});
    const nextStrategies = [strategy, ...strategies];
    await writeDistributionStrategiesRaw(nextStrategies);
    response.status(201).json({
      strategy: {
        ...strategy,
        targets: distributionStrategyTargets(strategy, channels, accounts),
      },
      ...distributionStrategiesBody(nextStrategies, channels, accounts),
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/distribution-strategies/:id", async (request, response, next) => {
  try {
    const [strategies, channels, accounts] = await Promise.all([
      readDistributionStrategiesRaw(),
      readDistributionChannelsRaw(),
      readAccountsRaw(),
    ]);
    const index = strategies.findIndex((strategy) => strategy.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Distribution strategy not found" });
      return;
    }
    const strategy = normalizeDistributionStrategyFromBody(
      request.body ?? {},
      strategies[index],
    );
    const nextStrategies = [...strategies];
    nextStrategies[index] = strategy;
    await writeDistributionStrategiesRaw(nextStrategies);
    response.json({
      strategy: {
        ...strategy,
        targets: distributionStrategyTargets(strategy, channels, accounts),
      },
      ...distributionStrategiesBody(nextStrategies, channels, accounts),
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/distribution-strategies/:id", async (request, response, next) => {
  try {
    const strategies = await readDistributionStrategiesRaw();
    const nextStrategies = strategies.filter(
      (strategy) => strategy.id !== request.params.id,
    );
    if (nextStrategies.length === strategies.length) {
      response.status(404).json({ error: "Distribution strategy not found" });
      return;
    }
    await writeDistributionStrategiesRaw(nextStrategies);
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/knowledge", async (_request, response, next) => {
  try {
    response.json(knowledgeBody(await readKnowledgeRaw()));
  } catch (error) {
    next(error);
  }
});

app.post("/api/knowledge", async (request, response, next) => {
  try {
    const [bases, contentItems] = await Promise.all([
      readKnowledgeRaw(),
      readContentRaw(),
    ]);
    const sourceContentId = cleanString(request.body?.sourceContentId, 120);
    const contentItem = sourceContentId
      ? contentItems.find((item) => item.id === sourceContentId)
      : null;
    if (sourceContentId && !contentItem) {
      response.status(404).json({ error: "Content item not found" });
      return;
    }
    const base = normalizeKnowledgeBaseFromBody(request.body ?? {}, {}, contentItem);
    if (!base.title || !base.content) {
      response.status(400).json({ error: "Knowledge title and content are required" });
      return;
    }
    const duplicate = knowledgeDuplicateForBase(bases, base);
    if (duplicate && !request.body?.force) {
      response.json({
        base: bases.find((item) => item.id === duplicate.id) ?? base,
        duplicate,
        ...knowledgeBody(bases),
      });
      return;
    }
    const nextBases = [base, ...bases];
    await writeKnowledgeRaw(nextBases);
    response.status(201).json({ base, ...knowledgeBody(nextBases) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/knowledge/from-content-batch", async (request, response, next) => {
  try {
    const [bases, contentItems] = await Promise.all([
      readKnowledgeRaw(),
      readContentRaw(),
    ]);
    const requestedIds = Array.isArray(request.body?.contentIds)
      ? Array.from(
          new Set(
            request.body.contentIds
              .map((id) => cleanString(id, 120))
              .filter(Boolean),
          ),
        )
      : [];
    const selectedItems =
      requestedIds.length > 0
        ? requestedIds
            .map((id) => contentItems.find((item) => item.id === id))
            .filter(Boolean)
        : contentItems.slice(0, 100);
    let nextBases = [...bases];
    const created = [];
    const duplicates = [];
    const skipped = [];

    for (const item of selectedItems) {
      const base = normalizeKnowledgeBaseFromBody(
        {
          title: knowledgeTitleFromContentItem(item),
          description: `从素材「${knowledgeTitleFromContentItem(item)}」批量沉淀为知识库。`,
          sourceType: "content",
          sourceContentId: item.id,
          category: item.sourceType,
          tags: item.tags,
        },
        {},
        item,
      );
      if (!base.title || !base.content) {
        skipped.push({
          contentId: item.id,
          title: knowledgeTitleFromContentItem(item),
          reason: "素材缺少标题或正文",
        });
        continue;
      }
      const duplicate = knowledgeDuplicateForBase(nextBases, base);
      if (duplicate && !request.body?.force) {
        duplicates.push({
          contentId: item.id,
          title: knowledgeTitleFromContentItem(item),
          duplicate,
        });
        continue;
      }
      created.push(base);
      nextBases = [base, ...nextBases];
    }

    if (created.length > 0) {
      await writeKnowledgeRaw(nextBases);
    }

    response.status(created.length > 0 ? 201 : 200).json({
      created,
      duplicates,
      skipped,
      ...knowledgeBody(nextBases),
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/knowledge/:id", async (request, response, next) => {
  try {
    const bases = await readKnowledgeRaw();
    const index = bases.findIndex((base) => base.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Knowledge base not found" });
      return;
    }
    const base = normalizeKnowledgeBaseFromBody(request.body ?? {}, bases[index]);
    if (!base.title || !base.content) {
      response.status(400).json({ error: "Knowledge title and content are required" });
      return;
    }
    const nextBases = [...bases];
    nextBases[index] = base;
    await writeKnowledgeRaw(nextBases);
    response.json({ base, ...knowledgeBody(nextBases) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/knowledge/recall", async (request, response, next) => {
  try {
    const bases = await readKnowledgeRaw();
    response.json(recallKnowledgeFromBases(bases, request.body ?? {}));
  } catch (error) {
    next(error);
  }
});

app.post("/api/knowledge/:id/rebuild", async (request, response, next) => {
  try {
    const bases = await readKnowledgeRaw();
    const index = bases.findIndex((base) => base.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Knowledge base not found" });
      return;
    }
    const base = normalizeKnowledgeBaseFromBody({}, bases[index]);
    const nextBases = [...bases];
    nextBases[index] = base;
    await writeKnowledgeRaw(nextBases);
    response.json({ base, ...knowledgeBody(nextBases) });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/knowledge/:id", async (request, response, next) => {
  try {
    const bases = await readKnowledgeRaw();
    const nextBases = bases.filter((base) => base.id !== request.params.id);
    if (nextBases.length === bases.length) {
      response.status(404).json({ error: "Knowledge base not found" });
      return;
    }
    await writeKnowledgeRaw(nextBases);
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.patch("/api/automation/settings", async (request, response, next) => {
  try {
    const current = await readAutomationSettingsRaw();
    const settings = automationSettingsFromBody(request.body ?? {}, current);
    await writeAutomationSettingsRaw(settings);
    const budgetPause = await pauseAutomationIfBudgetExceeded(settings, "settings");
    const historyReason = cleanString(request.body?.historyReason, 80);
    await appendBudgetStrategyHistory(
      BUDGET_STRATEGY_HISTORY_REASONS.has(historyReason)
        ? historyReason
        : "settings_save",
      current,
      budgetPause.settings,
    );
    scheduleAutomation(budgetPause.settings);
    response.json(await automationStatusBody(budgetPause.settings));
  } catch (error) {
    next(error);
  }
});

app.get("/api/automation/budget-strategy-history", async (_request, response, next) => {
  try {
    response.json(await budgetStrategyHistoryBody());
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/automation/budget-strategy-history/:id/rollback",
  async (request, response, next) => {
    try {
      const result = await rollbackBudgetStrategyHistoryEntry(request.params.id);
      if (!result) {
        response.status(404).json({ error: "Budget strategy version not found" });
        return;
      }
      response.json(result);
    } catch (error) {
      next(error);
    }
  },
);

app.get("/api/automation/preflight", async (_request, response, next) => {
  try {
    response.json(await automationPreflightBody());
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/budget-downgrade", async (_request, response, next) => {
  try {
    response.json(await automationBudgetDowngradeBody({ apply: true }));
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/budget-downgrade/preview", async (_request, response, next) => {
  try {
    response.json(await automationBudgetDowngradeBody({ apply: false }));
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/run", async (_request, response, next) => {
  try {
    response.json(await runAutomationWorker("manual"));
  } catch (error) {
    next(error);
  }
});

app.get("/api/simulations/publish-policy/history", async (_request, response, next) => {
  try {
    response.json(await publishSimulationHistoryBody());
  } catch (error) {
    next(error);
  }
});

app.post("/api/simulations/publish-policy", async (request, response, next) => {
  try {
    const settings = await readAutomationSettingsRaw();
    const result = simulatePublishPolicy(request.body ?? {}, settings);
    response.json(await appendPublishSimulationHistory(result));
  } catch (error) {
    next(error);
  }
});

app.get("/api/automation/sources/history", async (_request, response, next) => {
  try {
    response.json(await collectSourceRunHistoryBody());
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/sources/:id/run", async (request, response, next) => {
  try {
    const result = await runConfiguredSourceById(request.params.id);
    response.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
});

app.post("/api/automation/sources/:id/reset-health", async (request, response, next) => {
  try {
    const result = await resetCollectSourceHealthById(request.params.id);
    response.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
});

app.get("/api/prompt-skills", async (_request, response, next) => {
  try {
    const skills = await readPromptSkillsRaw();
    response.json({ skills });
  } catch (error) {
    next(error);
  }
});

app.post("/api/prompt-skills", async (request, response, next) => {
  try {
    const skill = promptSkillFromBody(request.body ?? {}, "upload");
    const skills = await readPromptSkillsRaw();
    skills.unshift(skill);
    await writePromptSkillsRaw(skills);
    response.status(201).json({ skill });
  } catch (error) {
    next(error);
  }
});

app.post("/api/prompt-skills/import-url", async (request, response, next) => {
  try {
    const originalUrl = cleanString(request.body?.url, 1000);
    const sourceUrl = await normalizeGithubUrl(originalUrl);
    const fetched = await fetchText(sourceUrl, "text/plain,text/markdown,*/*;q=0.5");
    const skill = promptSkillFromBody(
      {
        name: request.body?.name || nameFromUrl(originalUrl || sourceUrl),
        description: request.body?.description,
        content: fetched.text,
        sourceUrl,
        slots: request.body?.slots,
      },
      sourceUrl.includes("githubusercontent.com") ? "github" : "url",
    );
    const skills = await readPromptSkillsRaw();
    skills.unshift(skill);
    await writePromptSkillsRaw(skills);
    response.status(201).json({ skill });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/prompt-skills/:id", async (request, response, next) => {
  try {
    const skills = await readPromptSkillsRaw();
    await writePromptSkillsRaw(
      skills.filter((skill) => skill.id !== request.params.id),
    );
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/ai/settings", async (_request, response, next) => {
  try {
    const store = await readAiSettingsRaw();
    const profiles = store.profiles.map((profile) =>
      publicAiSettings(profile, "local"),
    );
    const activeProfileIds = store.activeProfileIds ?? {};
    const runtime = await aiRuntimeSettingsForSlot("rewriter");
    response.json({
      profiles,
      activeProfileIds,
      settings: runtime
        ? publicAiSettings(runtime, runtime.source)
        : publicAiSettings(null, "none"),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/settings", async (request, response, next) => {
  try {
    const provider = normalizeAiProvider(request.body?.provider);
    const slot = normalizeAiSlot(request.body?.slot);
    const label = cleanString(request.body?.label, 80) || "默认 AI";
    const baseUrl = normalizeBaseUrl(
      request.body?.baseUrl ?? defaultAiBase(provider),
      defaultAiBase(provider),
    );
    const model = cleanString(request.body?.model, 120) || defaultModelForSlot(provider, slot);
    const apiKey = cleanString(request.body?.apiKey, 4000);
    if (!apiKey) {
      response.status(400).json({ error: "AI API key is required" });
      return;
    }
    const settings = {
      id: crypto.randomUUID(),
      provider,
      slot,
      label,
      baseUrl,
      model,
      keyPrefix: secretPrefix(apiKey),
      apiKeyBox: await encryptToken(apiKey),
      updatedAt: new Date().toISOString(),
    };
    const store = await readAiSettingsRaw();
    const activeProfileIds = {
      ...(store.activeProfileIds ?? {}),
      [slot]: settings.id,
    };
    const nextStore = {
      activeProfileIds,
      profiles: [settings, ...store.profiles],
    };
    await writeAiSettingsRaw(nextStore);
    response.status(201).json({
      settings: publicAiSettings(settings, "local"),
      profiles: nextStore.profiles.map((profile) => publicAiSettings(profile, "local")),
      activeProfileIds,
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/ai/settings/:id/active", async (request, response, next) => {
  try {
    const store = await readAiSettingsRaw();
    const profile = store.profiles.find((item) => item.id === request.params.id);
    if (!profile) {
      response.status(404).json({ error: "AI profile not found" });
      return;
    }
    const slot = normalizeAiSlot(profile.slot);
    const activeProfileIds = {
      ...(store.activeProfileIds ?? {}),
      [slot]: profile.id,
    };
    const nextStore = { ...store, activeProfileIds };
    await writeAiSettingsRaw(nextStore);
    response.json({
      settings: publicAiSettings(profile, "local"),
      profiles: nextStore.profiles.map((item) => publicAiSettings(item, "local")),
      activeProfileIds,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/settings/:id/test", async (request, response, next) => {
  try {
    const store = await readAiSettingsRaw();
    const index = store.profiles.findIndex((item) => item.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "AI profile not found" });
      return;
    }
    const profile = store.profiles[index];
    if (!profile.apiKeyBox) {
      response.status(409).json({ error: "AI profile has no API key" });
      return;
    }
    const test = await runAiProfileHealthCheck(profile);
    const updated = {
      ...profile,
      lastTestAt: new Date().toISOString(),
      lastTestStatus: test.status,
      lastTestMessage: cleanString(test.message, 500),
      lastTestLatencyMs: test.latencyMs,
      updatedAt: new Date().toISOString(),
    };
    const nextStore = {
      ...store,
      profiles: store.profiles.map((item, itemIndex) =>
        itemIndex === index ? updated : item,
      ),
    };
    await writeAiSettingsRaw(nextStore);
    response.json({
      profile: publicAiSettings(updated, "local"),
      profiles: nextStore.profiles.map((item) => publicAiSettings(item, "local")),
      activeProfileIds: nextStore.activeProfileIds ?? {},
      test,
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/ai/settings/:id", async (request, response, next) => {
  try {
    const store = await readAiSettingsRaw();
    const profile = store.profiles.find((item) => item.id === request.params.id);
    const profiles = store.profiles.filter((item) => item.id !== request.params.id);
    const activeProfileIds = { ...(store.activeProfileIds ?? {}) };
    if (profile) {
      const slot = normalizeAiSlot(profile.slot);
      if (activeProfileIds[slot] === profile.id) {
        activeProfileIds[slot] =
          profiles.find((item) => normalizeAiSlot(item.slot) === slot)?.id ?? "";
      }
    }
    await writeAiSettingsRaw({ activeProfileIds, profiles });
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.delete("/api/ai/settings", async (_request, response, next) => {
  try {
    await fs.rm(aiSettingsPath, { force: true });
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/rewrite", async (request, response, next) => {
  try {
    const contentId = cleanString(request.body?.contentId, 120);
    if (!contentId) {
      response.status(400).json({ error: "Content id is required" });
      return;
    }
    const settings = await aiRuntimeSettingsForSlot(
      "rewriter",
      cleanString(request.body?.aiProfileId, 120),
    );
    if (!settings) {
      response.status(409).json({ error: "请先配置 AI API key。" });
      return;
    }
    const items = await readContentRaw();
    const item = items.find((candidate) => candidate.id === contentId);
    if (!item) {
      response.status(404).json({ error: "Content item not found" });
      return;
    }
    const skill = await getPromptSkill(request.body?.promptSkillId);
    const modelText = await callChatCompletion(
      settings,
      rewriteMessages(item, skill),
      0.45,
      {
        operation: "ai_rewrite",
        label: "AI 改写",
        itemTitle: item.sourceTitle,
      },
    );
    const result = cleanAiResult(parseModelJson(modelText));
    if (!result.title || !result.body) {
      response.status(502).json({ error: "AI 返回缺少 title 或 body" });
      return;
    }
    const updated = await updateContentWithAiResult(contentId, result, "rewriting");
    response.json({ item: updated, result });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/collect-screen", async (request, response, next) => {
  try {
    const contentId = cleanString(request.body?.contentId, 120);
    if (!contentId) {
      response.status(400).json({ error: "Content id is required" });
      return;
    }
    const settings = await aiRuntimeSettingsForSlot(
      "collector",
      cleanString(request.body?.aiProfileId, 120),
    );
    if (!settings) {
      response.status(409).json({ error: "请先配置采集筛选用途的 AI API key。" });
      return;
    }
    const items = await readContentRaw();
    const item = items.find((candidate) => candidate.id === contentId);
    if (!item) {
      response.status(404).json({ error: "Content item not found" });
      return;
    }
    const skill = await getPromptSkill(request.body?.promptSkillId);
    const modelText = await callChatCompletion(
      settings,
      collectorScreenMessages(item, skill),
      0.25,
      {
        operation: "ai_collect_screen",
        label: "AI 采集筛选",
        itemTitle: item.sourceTitle,
      },
    );
    const result = cleanAiResult(parseModelJson(modelText));
    if (!result.title || !result.body) {
      response.status(502).json({ error: "AI 返回缺少 title 或 body" });
      return;
    }
    const updated = await updateContentWithAiResult(contentId, result, "collected");
    response.json({ item: updated, result });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/translate", async (request, response, next) => {
  try {
    const contentId = cleanString(request.body?.contentId, 120);
    const input = {
      title: cleanString(request.body?.title, 240),
      body: normalizeWhitespace(request.body?.body),
      tags: cleanTags(request.body?.tags),
    };
    if (!input.title || !input.body) {
      response.status(400).json({ error: "Title and body are required" });
      return;
    }
    const roundCount = clampNumber(request.body?.rounds, 1, 1, 3);
    const translationMode = normalizeTranslationMode(request.body?.mode);
    const settings = await aiRuntimeSettingsForSlot(
      "translator",
      cleanString(request.body?.aiProfileId, 120),
    );
    if (!settings) {
      response.status(409).json({ error: "请先配置 AI API key。" });
      return;
    }
    const skill = await getPromptSkill(request.body?.promptSkillId);
    const translation =
      roundCount > 1
        ? await runMultiRoundTranslation(
            settings,
            input,
            skill,
            roundCount,
            translationMode,
          )
        : {
            result: cleanAiResult(
              parseModelJson(
                await callChatCompletion(
                  settings,
                  translateMessagesForMode(input, skill, translationMode),
                  0.35,
                  {
                    operation: "ai_translate",
                    label: "AI 单轮翻译",
                    itemTitle: input.title,
                  },
                ),
              ),
            ),
            rounds: [],
          };
    const { result, rounds } = translation;
    if (!result.title || !result.body) {
      response.status(502).json({ error: "AI 返回缺少 title 或 body" });
      return;
    }
    const item = contentId
      ? await updateContentWithAiResult(contentId, result, "translated")
      : null;
    response.json({ item, result, rounds, roundCount, mode: translationMode });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/create-article", async (request, response, next) => {
  try {
    const contentId = cleanString(request.body?.contentId, 120);
    const items = contentId ? await readContentRaw() : [];
    const item = contentId
      ? items.find((candidate) => candidate.id === contentId)
      : null;
    const input = {
      title: cleanString(request.body?.title, 240),
      body: normalizeWhitespace(request.body?.body),
      tags: cleanTags(request.body?.tags),
      sourceTitle: item?.sourceTitle ?? "",
      sourceUrl: item?.sourceUrl ?? "",
      sourceText: item?.sourceText ?? "",
      knowledgeContext: normalizeWhitespace(request.body?.knowledgeContext),
    };
    if (!input.title && !input.body && !input.sourceText) {
      response.status(400).json({ error: "Title, body or content item is required" });
      return;
    }
    let knowledgeRecall = null;
    if (!input.knowledgeContext && request.body?.autoKnowledgeRecall) {
      knowledgeRecall = recallKnowledgeFromBases(await readKnowledgeRaw(), {
        query: [
          input.title,
          input.body,
          input.sourceTitle,
          input.sourceText,
          input.tags.join(" "),
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, 2200),
        limit: clampNumber(request.body?.knowledgeRecallLimit, 3, 1, 8),
        minScore: 1,
      });
      input.knowledgeContext = knowledgeRecall.contextBlock;
    }
    const settings = await aiRuntimeSettingsForSlot(
      "creator",
      cleanString(request.body?.aiProfileId, 120),
    );
    if (!settings) {
      response.status(409).json({ error: "请先配置创建文章用途的 AI API key。" });
      return;
    }
    const skill = await getPromptSkill(request.body?.promptSkillId);
    const modelText = await callChatCompletion(
      settings,
      creatorMessages(input, skill),
      0.45,
      {
        operation: "ai_create_article",
        label: "AI 创建文章",
        itemTitle: input.title || input.sourceTitle,
      },
    );
    const result = cleanAiResult(parseModelJson(modelText));
    if (!result.title || !result.body) {
      response.status(502).json({ error: "AI 返回缺少 title 或 body" });
      return;
    }
    const updated = contentId
      ? await updateContentWithAiResult(contentId, result, "rewriting")
      : null;
    response.json({
      item: updated,
      result,
      knowledgeRecall: knowledgeRecall
        ? {
            generatedAt: knowledgeRecall.generatedAt,
            summary: knowledgeRecall.summary,
            matches: knowledgeRecall.matches.map((match) => ({
              id: match.id,
              baseTitle: match.baseTitle,
              chunkTitle: match.chunkTitle,
              score: match.score,
              scoreLabel: match.scoreLabel,
              matchedTerms: match.matchedTerms,
            })),
          }
        : null,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/publish-plan", async (request, response, next) => {
  try {
    const input = {
      title: cleanString(request.body?.title, 240),
      body: normalizeWhitespace(request.body?.body),
      tags: cleanTags(request.body?.tags),
      spaceSlug: cleanString(request.body?.spaceSlug, 120),
      status: VALID_POST_STATUSES.has(request.body?.status)
        ? request.body.status
        : "draft",
    };
    if (!input.title || !input.body) {
      response.status(400).json({ error: "Title and body are required" });
      return;
    }
    const settings = await aiRuntimeSettingsForSlot(
      "publisher",
      cleanString(request.body?.aiProfileId, 120),
    );
    if (!settings) {
      response.status(409).json({ error: "请先配置发布排队用途的 AI API key。" });
      return;
    }
    const skill = await getPromptSkill(request.body?.promptSkillId);
    const modelText = await callChatCompletion(
      settings,
      publisherPlanMessages(input, skill),
      0.25,
      {
        operation: "ai_publish_plan",
        label: "AI 发布建议",
        itemTitle: input.title,
      },
    );
    const result = cleanAiResult(parseModelJson(modelText));
    if (!result.title || !result.body) {
      response.status(502).json({ error: "AI 返回缺少 title 或 body" });
      return;
    }
    response.json({ result });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/image-prompt", async (request, response, next) => {
  try {
    const contentId = cleanString(request.body?.contentId, 120);
    const input = {
      title: cleanString(request.body?.title, 240),
      body: normalizeWhitespace(request.body?.body),
      tags: cleanTags(request.body?.tags),
    };
    if (!input.title || !input.body) {
      response.status(400).json({ error: "Title and body are required" });
      return;
    }
    const settings = await aiRuntimeSettingsForSlot(
      "image",
      cleanString(request.body?.aiProfileId, 120),
    );
    if (!settings) {
      response.status(409).json({ error: "请先配置图片/封面用途的 AI API key。" });
      return;
    }
    const modelText = await callChatCompletion(
      settings,
      imagePromptMessages(input, await getPromptSkill(request.body?.promptSkillId)),
      0.55,
      {
        operation: "ai_image_prompt",
        label: "AI 封面提示词",
        itemTitle: input.title,
      },
    );
    const result = cleanAiResult(parseModelJson(modelText));
    if (!result.body) {
      response.status(502).json({ error: "AI 返回缺少图片提示词" });
      return;
    }
    const item = contentId
      ? await updateContentImagePrompt(contentId, result.body)
      : null;
    response.json({ item, result });
  } catch (error) {
    next(error);
  }
});

app.post("/api/ai/generate-cover", async (request, response, next) => {
  try {
    const prompt = cleanString(request.body?.prompt, 12000);
    if (!prompt) {
      response.status(400).json({ error: "Prompt is required" });
      return;
    }
    const settings = await aiRuntimeSettingsForSlot(
      "image",
      cleanString(request.body?.aiProfileId, 120),
    );
    if (!settings) {
      response.status(409).json({ error: "请先配置图片/封面用途的 AI API key。" });
      return;
    }
    const image = await callImageGeneration(settings, prompt, {
      size: request.body?.size,
      quality: request.body?.quality,
      outputFormat: request.body?.outputFormat,
    });
    response.json({ image });
  } catch (error) {
    next(error);
  }
});

app.get("/api/content", async (_request, response, next) => {
  try {
    const items = await readContentRaw();
    response.json({ items: contentItemsWithReports(items) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/content", async (request, response, next) => {
  try {
    const patch = contentPatchFromBody(request.body ?? {});
    if (!patch.sourceTitle || !patch.sourceText) {
      response.status(400).json({ error: "Source title and text are required" });
      return;
    }
    const items = await readContentRaw();
    const item = contentItemWithReports(buildContentItem(patch), items);
    items.unshift(item);
    await writeContentRaw(items);
    response.status(201).json({ item });
  } catch (error) {
    next(error);
  }
});

app.post("/api/content/reports/refresh", async (request, response, next) => {
  try {
    const requestedIds = new Set(
      (Array.isArray(request.body?.ids) ? request.body.ids : [])
        .map((id) => cleanString(id, 120))
        .filter(Boolean),
    );
    const items = await readContentRaw();
    if (requestedIds.size === 0 && request.body?.all !== true) {
      response.json({
        items: contentItemsWithReports(items),
        summary: {
          updated: 0,
          highPriority: 0,
          duplicateRisk: 0,
        },
      });
      return;
    }
    const now = new Date().toISOString();
    const touchedItems =
      requestedIds.size > 0
        ? items.map((item) =>
            requestedIds.has(item.id) ? { ...item, updatedAt: now } : item,
          )
        : items.map((item) => ({ ...item, updatedAt: now }));
    const nextItems = contentItemsWithReports(touchedItems);
    await writeContentRaw(nextItems);
    const scopedItems =
      requestedIds.size > 0
        ? nextItems.filter((item) => requestedIds.has(item.id))
        : nextItems;
    response.json({
      items: nextItems,
      summary: {
        updated: scopedItems.length,
        highPriority: scopedItems.filter((item) => item.priorityReport?.status === "high")
          .length,
        duplicateRisk: scopedItems.filter(
          (item) =>
            item.duplicateReport?.status === "duplicate" ||
            item.duplicateReport?.status === "possible",
        ).length,
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/collect/url", async (request, response, next) => {
  const startedAt = Date.now();
  const label = cleanString(request.body?.url, 1000);
  try {
    const result = await collectUrlToContent({
      url: request.body?.url,
      tags: cleanTags(request.body?.tags),
      sourceType: cleanString(request.body?.sourceType, 120) || "网页采集",
    });
    await safeAppendApiCostLog({
      operation: "collect_source",
      label,
      itemTitle: result.item?.sourceTitle,
      status: "success",
      durationMs: Date.now() - startedAt,
      message: `网页采集新增 ${result.items.length} 条，跳过 ${result.skipped} 条。`,
    });
    response.status(result.items.length > 0 ? 201 : 200).json({
      item: result.item,
      skipped: result.skipped,
      extracted: result.extracted,
    });
  } catch (error) {
    await safeAppendApiCostLog({
      operation: "collect_source",
      label,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    next(error);
  }
});

app.post("/api/collect/rss", async (request, response, next) => {
  const startedAt = Date.now();
  const label = cleanString(request.body?.url, 1000);
  try {
    const result = await collectRssToContent({
      url: request.body?.url,
      limit: Math.min(Math.max(Number(request.body?.limit) || 5, 1), 20),
      tags: cleanTags(request.body?.tags),
      sourceType: cleanString(request.body?.sourceType, 120) || "RSS",
    });
    await safeAppendApiCostLog({
      operation: "collect_source",
      label,
      itemTitle: result.items[0]?.sourceTitle,
      status: "success",
      durationMs: Date.now() - startedAt,
      message: `RSS 采集新增 ${result.items.length} 条，跳过 ${result.skipped} 条。`,
    });
    response.status(result.items.length > 0 ? 201 : 200).json({
      items: result.items,
      skipped: result.skipped,
      extracted: result.extracted,
    });
  } catch (error) {
    await safeAppendApiCostLog({
      operation: "collect_source",
      label,
      status: "failed",
      costUsd: 0,
      durationMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : String(error),
    });
    next(error);
  }
});

app.patch("/api/content/:id", async (request, response, next) => {
  try {
    const patch = contentPatchFromBody(request.body ?? {});
    const items = await readContentRaw();
    const index = items.findIndex((item) => item.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Content item not found" });
      return;
    }
    const refreshReports = [
      "sourceTitle",
      "sourceText",
      "sourceUrl",
      "sourceType",
      "tags",
      "draftTitle",
      "draftBody",
      "imagePrompt",
      "coverUrl",
    ].some((field) => Object.prototype.hasOwnProperty.call(patch, field));
    const item = {
      ...items[index],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    items[index] = item;
    const nextItems = refreshReports ? contentItemsWithReports(items) : items;
    await writeContentRaw(nextItems);
    response.json({ item: nextItems[index] });
  } catch (error) {
    next(error);
  }
});

app.post("/api/content/:id/priority", async (request, response, next) => {
  try {
    const items = await readContentRaw();
    const index = items.findIndex((item) => item.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Content item not found" });
      return;
    }
    items[index] = {
      ...items[index],
      updatedAt: new Date().toISOString(),
    };
    const nextItems = contentItemsWithReports(items);
    await writeContentRaw(nextItems);
    response.json({ item: nextItems[index], report: nextItems[index].priorityReport });
  } catch (error) {
    next(error);
  }
});

app.post("/api/content/:id/quality", async (request, response, next) => {
  try {
    const items = await readContentRaw();
    const index = items.findIndex((item) => item.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Content item not found" });
      return;
    }
    if (!normalizeWhitespace(items[index].draftBody || "")) {
      response.status(409).json({ error: "Content item does not have a draft body" });
      return;
    }
    items[index] = {
      ...items[index],
      updatedAt: new Date().toISOString(),
    };
    const nextItems = contentItemsWithReports(items);
    await writeContentRaw(nextItems);
    response.json({ item: nextItems[index], report: nextItems[index].qualityReport });
  } catch (error) {
    next(error);
  }
});

app.post("/api/content/:id/geo-repair", async (request, response, next) => {
  try {
    const items = await readContentRaw();
    const index = items.findIndex((item) => item.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Content item not found" });
      return;
    }
    const current = items[index];
    const repaired = repairGeoDraft({
      title: current.draftTitle || current.sourceTitle,
      body: current.draftBody || current.sourceText,
      sourceText: current.sourceText,
      tags: current.tags,
      sourceUrl: current.sourceUrl,
      knowledgeCitations: sanitizeKnowledgeCitations(current.knowledgeCitations),
    });
    items[index] = {
      ...current,
      draftTitle: repaired.title,
      draftBody: repaired.body,
      tags: cleanTags(repaired.tags),
      stage: current.stage === "collected" ? "rewriting" : current.stage,
      updatedAt: new Date().toISOString(),
    };
    const nextItems = contentItemsWithReports(items);
    await writeContentRaw(nextItems);
    response.json({
      item: nextItems[index],
      report: nextItems[index].qualityReport,
      changes: repaired.changes,
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/content/:id", async (request, response, next) => {
  try {
    const items = await readContentRaw();
    const nextItems = items.filter((item) => item.id !== request.params.id);
    const jobs = await readQueueRaw();
    const nextJobs = jobs.filter((job) => job.contentId !== request.params.id);
    await Promise.all([writeContentRaw(nextItems), writeQueueRaw(nextJobs)]);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/queue", async (_request, response, next) => {
  try {
    const jobs = await readQueueRaw();
    response.json({ jobs });
  } catch (error) {
    next(error);
  }
});

app.get("/api/queue/preview", async (request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    const limit = clampNumber(
      request.query.limit,
      settings.publishBatchSize ?? DEFAULT_AUTOMATION_SETTINGS.publishBatchSize,
      1,
      20,
    );
    response.json({
      limit,
      plan: publishPlanPreview(jobs, accounts, logs, limit, Date.now(), {
        ...settings,
        knowledgeBases,
        channels,
      }),
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/queue/validate", async (_request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    response.json({
      ...validateQueueJobs(jobs, accounts, logs, settings, Date.now(), knowledgeBases, channels),
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/queue/distribution-matrix", async (_request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    response.json(
      queueDistributionMatrixBody(
        jobs,
        accounts,
        logs,
        settings,
        knowledgeBases,
        channels,
        Date.now(),
      ),
    );
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/repair-spaces", async (_request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    const repaired = repairQueueSpaces(jobs, accounts, logs, settings);
    if (repaired.repaired.length > 0) {
      await writeQueueRaw(repaired.jobs);
    }
    response.json({
      repaired: repaired.repaired,
      skipped: repaired.skipped,
      jobs: repaired.jobs,
      validation: {
        ...validateQueueJobs(repaired.jobs, accounts, logs, settings, Date.now(), knowledgeBases, channels),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/repair-attempts", async (_request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    const repaired = repairQueueAttempts(jobs, settings);
    if (repaired.repaired.length > 0) {
      await writeQueueRaw(repaired.jobs);
    }
    response.json({
      repaired: repaired.repaired,
      jobs: repaired.jobs,
      validation: {
        ...validateQueueJobs(repaired.jobs, accounts, logs, settings, Date.now(), knowledgeBases, channels),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue", async (request, response, next) => {
  try {
    const draft = queueJobFromBody(request.body ?? {});
    if (!draft.title || !draft.body || !draft.spaceSlug) {
      response
        .status(400)
        .json({ error: "Title, body and space are required" });
      return;
    }
    const [accounts, settings, channels] = await Promise.all([
      readAccountsRaw(),
      readAutomationSettingsRaw(),
      readDistributionChannelsRaw(),
    ]);
    const { channel, issue: channelIssue } = resolveQueueChannel(draft, channels);
    if (channelIssue) {
      response.status(400).json({ error: channelIssue.message, code: channelIssue.code });
      return;
    }
    if (
      channel?.type === "gainbrief" &&
      draft.accountId &&
      !accounts.some((account) => account.id === draft.accountId)
    ) {
      response.status(404).json({ error: "Account not found" });
      return;
    }
    if (channel?.type === "gainbrief" && !draft.autoAssign && !draft.accountId) {
      response.status(400).json({ error: "Account is required unless autoAssign is true" });
      return;
    }
    if (
      channel?.type === "gainbrief" &&
      draft.autoAssign &&
      draft.accountGroup &&
      !accounts.some((account) => (account.group ?? "") === draft.accountGroup)
    ) {
      response.status(404).json({ error: `Account group not found: ${draft.accountGroup}` });
      return;
    }
    const job = await addQueueJob(queueJobWithChannelSnapshot(draft, channels), new Date().toISOString(), {
      spacingMinutes: settings.publishSpacingMinutes,
      channels,
    });
    response.status(201).json({ job });
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/batch", async (request, response, next) => {
  try {
    const strategyId = cleanString(request.body?.strategyId, 120);
    if (!strategyId) {
      response.status(400).json({ error: "Distribution strategy is required" });
      return;
    }
    const [strategies, channels, accounts, logs, settings, knowledgeBases] =
      await Promise.all([
        readDistributionStrategiesRaw(),
        readDistributionChannelsRaw(),
        readAccountsRaw(),
        readPublishLogRaw(),
        readAutomationSettingsRaw(),
        readKnowledgeRaw(),
      ]);
    const strategy = strategies.find((item) => item.id === strategyId);
    if (!strategy) {
      response.status(404).json({ error: "Distribution strategy not found" });
      return;
    }
    if (strategy.status !== "active") {
      response.status(409).json({ error: "Distribution strategy is not active" });
      return;
    }
    const { result } = await addQueueJobsFromStrategy(request.body ?? {}, {
      strategy,
      channels,
      accounts,
      logs,
      settings,
      knowledgeBases,
      now: new Date().toISOString(),
    });
    response.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/batch-preview", async (request, response, next) => {
  try {
    const strategyId = cleanString(request.body?.strategyId, 120);
    if (!strategyId) {
      response.status(400).json({ error: "Distribution strategy is required" });
      return;
    }
    const [strategies, channels, accounts, logs, settings, knowledgeBases, jobs] =
      await Promise.all([
        readDistributionStrategiesRaw(),
        readDistributionChannelsRaw(),
        readAccountsRaw(),
        readPublishLogRaw(),
        readAutomationSettingsRaw(),
        readKnowledgeRaw(),
        readQueueRaw(),
      ]);
    const strategy = strategies.find((item) => item.id === strategyId);
    if (!strategy) {
      response.status(404).json({ error: "Distribution strategy not found" });
      return;
    }
    if (strategy.status !== "active") {
      response.status(409).json({ error: "Distribution strategy is not active" });
      return;
    }
    const plan = queueBatchPlanFromStrategy(request.body ?? {}, {
      strategy,
      channels,
      accounts,
      logs,
      settings,
      knowledgeBases,
      existingJobs: jobs,
      now: new Date().toISOString(),
    });
    if (plan.error) {
      response.status(plan.error.statusCode).json(plan.error.body);
      return;
    }
    response.json(plan);
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/reflow", async (request, response, next) => {
  try {
    const [jobs, settings] = await Promise.all([
      readQueueRaw(),
      readAutomationSettingsRaw(),
    ]);
    const result = reflowQueueSchedule(jobs, settings, request.body ?? {});
    await writeQueueRaw(result.jobs);
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.patch("/api/queue/:id", async (request, response, next) => {
  try {
    const jobs = await readQueueRaw();
    const index = jobs.findIndex((job) => job.id === request.params.id);
    if (index === -1) {
      response.status(404).json({ error: "Queue job not found" });
      return;
    }
    if (jobs[index].queueStatus === "publishing") {
      response.status(409).json({ error: "Publishing job cannot be edited" });
      return;
    }
    const patch = queueJobPatchFromBody(request.body ?? {}, jobs[index]);
    const job = {
      ...jobs[index],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    if (!job.title || !job.body || !job.spaceSlug) {
      response.status(400).json({ error: "Title, body and space are required" });
      return;
    }
    const [accounts, channels] = await Promise.all([
      readAccountsRaw(),
      readDistributionChannelsRaw(),
    ]);
    const { channel, issue: channelIssue } = resolveQueueChannel(job, channels);
    if (channelIssue) {
      response.status(400).json({ error: channelIssue.message, code: channelIssue.code });
      return;
    }
    if (channel?.type === "gainbrief" && !job.autoAssign && !job.accountId) {
      response.status(400).json({ error: "Account is required unless autoAssign is true" });
      return;
    }
    if (
      channel?.type === "gainbrief" &&
      job.accountId &&
      !accounts.some((account) => account.id === job.accountId)
    ) {
      response.status(404).json({ error: "Account not found" });
      return;
    }
    if (
      channel?.type === "gainbrief" &&
      job.autoAssign &&
      job.accountGroup &&
      !accounts.some((account) => (account.group ?? "") === job.accountGroup)
    ) {
      response.status(404).json({ error: `Account group not found: ${job.accountGroup}` });
      return;
    }
    jobs[index] = queueJobWithChannelSnapshot(job, channels);
    await writeQueueRaw(jobs);
    response.json({ job: jobs[index] });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/queue/:id", async (request, response, next) => {
  try {
    const jobs = await readQueueRaw();
    await writeQueueRaw(jobs.filter((job) => job.id !== request.params.id));
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/repair-accounts", async (_request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    const repaired = repairQueueAccounts(jobs, accounts, logs, settings);
    if (repaired.repaired.length > 0) {
      await writeQueueRaw(repaired.jobs);
    }
    response.json({
      repaired: repaired.repaired,
      skipped: repaired.skipped,
      jobs: repaired.jobs,
      validation: {
        ...validateQueueJobs(repaired.jobs, accounts, logs, settings, Date.now(), knowledgeBases, channels),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/repair-covers", async (_request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    const repaired = repairQueueCovers(jobs);
    if (repaired.repaired.length > 0) {
      await writeQueueRaw(repaired.jobs);
    }
    response.json({
      repaired: repaired.repaired,
      jobs: repaired.jobs,
      validation: {
        ...validateQueueJobs(repaired.jobs, accounts, logs, settings, Date.now(), knowledgeBases, channels),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/repair-citations", async (request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    const repaired = repairQueueCitations(jobs, knowledgeBases, {
      ...settings,
      jobId: request.body?.jobId,
    });
    if (repaired.repaired.length > 0) {
      await writeQueueRaw(repaired.jobs);
    }
    response.json({
      repaired: repaired.repaired,
      skipped: repaired.skipped,
      jobs: repaired.jobs,
      validation: {
        ...validateQueueJobs(repaired.jobs, accounts, logs, settings, Date.now(), knowledgeBases, channels),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/repair-batch", async (_request, response, next) => {
  try {
    const [jobs, accounts, logs, settings, knowledgeBases, channels] = await Promise.all([
      readQueueRaw(),
      readAccountsRaw(),
      readPublishLogRaw(),
      readAutomationSettingsRaw(),
      readKnowledgeRaw(),
      readDistributionChannelsRaw(),
    ]);
    const attempts = repairQueueAttempts(jobs, settings);
    const accountsRepair = repairQueueAccounts(attempts.jobs, accounts, logs, settings);
    const spaces = repairQueueSpaces(accountsRepair.jobs, accounts, logs, settings);
    const covers = repairQueueCovers(spaces.jobs);
    const citations = repairQueueCitations(covers.jobs, knowledgeBases, settings);
    const changed =
      attempts.repaired.length +
      accountsRepair.repaired.length +
      spaces.repaired.length +
      covers.repaired.length +
      citations.repaired.length;
    if (changed > 0) {
      await writeQueueRaw(citations.jobs);
    }
    response.json({
      repaired: {
        attempts: attempts.repaired,
        accounts: accountsRepair.repaired,
        spaces: spaces.repaired,
        covers: covers.repaired,
        citations: citations.repaired,
      },
      skipped: {
        accounts: accountsRepair.skipped,
        spaces: spaces.skipped,
        citations: citations.skipped,
      },
      jobs: citations.jobs,
      validation: {
        ...validateQueueJobs(citations.jobs, accounts, logs, settings, Date.now(), knowledgeBases, channels),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/:id/publish", async (request, response, next) => {
  try {
    const result = await publishQueueJobInternal(request.params.id);
    response.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
});

app.post("/api/queue/:id/sync-remote", async (request, response, next) => {
  try {
    const result = await syncQueueJobToRemote(request.params.id);
    response.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/queue/:id/remote", async (request, response, next) => {
  try {
    const result = await deleteQueueJobRemote(request.params.id);
    response.status(result.statusCode).json(result.body);
  } catch (error) {
    next(error);
  }
});

app.get("/api/gainbrief/spaces", async (request, response, next) => {
  try {
    await gainbriefFetch(request, response, "/spaces");
  } catch (error) {
    next(error);
  }
});

app.get("/api/gainbrief/posts", async (request, response, next) => {
  try {
    const params = new URLSearchParams();
    for (const key of ["status", "limit", "before"]) {
      if (typeof request.query[key] === "string") {
        params.set(key, request.query[key]);
      }
    }
    const query = params.toString();
    await gainbriefFetch(request, response, `/posts${query ? `?${query}` : ""}`);
  } catch (error) {
    next(error);
  }
});

app.get("/api/gainbrief/posts/:id", async (request, response, next) => {
  try {
    await gainbriefFetch(request, response, `/posts/${request.params.id}`);
  } catch (error) {
    next(error);
  }
});

app.post("/api/gainbrief/posts", async (request, response, next) => {
  try {
    const { accountId: _accountId, ...rawBody } = request.body ?? {};
    const body = sanitizeGainbriefPostPayload(rawBody);
    await gainbriefFetch(request, response, "/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, {
      operation: "publish_post",
      label: "手动发布到 Gainbrief",
      itemTitle: cleanString(body.title, 240),
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/gainbrief/posts/:id", async (request, response, next) => {
  try {
    const { accountId: _accountId, ...rawBody } = request.body ?? {};
    const body = sanitizeGainbriefPostPayload(rawBody);
    await gainbriefFetch(request, response, `/posts/${request.params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, {
      operation: "publish_post_update",
      label: "编辑 Gainbrief 文章",
      itemTitle: cleanString(body.title, 240),
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/gainbrief/posts/:id", async (request, response, next) => {
  try {
    await gainbriefFetch(request, response, `/posts/${request.params.id}`, {
      method: "DELETE",
    }, {
      operation: "publish_post_delete",
      label: "删除 Gainbrief 文章",
      itemTitle: request.params.id,
    });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/gainbrief/uploads/post-cover",
  upload.single("file"),
  async (request, response, next) => {
    const startedAt = Date.now();
    try {
      if (!request.file) {
        response.status(400).json({ error: "Missing file" });
        return;
      }
      const token = await requireToken(request, response);
      if (!token) return;
      const form = new FormData();
      form.append(
        "file",
        new Blob([request.file.buffer], { type: request.file.mimetype }),
        request.file.originalname,
      );
      const upstream = await fetch(`${GAINBRIEF_BASE}/uploads/post-cover`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      await safeAppendApiCostLog({
        operation: "upload_cover",
        label: "手动封面上传 Gainbrief",
        itemTitle: request.file.originalname,
        status: upstream.ok ? "success" : "failed",
        costUsd: upstream.ok ? undefined : 0,
        durationMs: Date.now() - startedAt,
        message: `${upstream.status} ${upstream.statusText}`,
      });
      await relayJson(response, upstream);
    } catch (error) {
      await safeAppendApiCostLog({
        operation: "upload_cover",
        label: "手动封面上传 Gainbrief",
        itemTitle: request.file?.originalname,
        status: "failed",
        costUsd: 0,
        durationMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : String(error),
      });
      next(error);
    }
  },
);

app.delete("/api/gainbrief/uploads/post-cover", async (request, response, next) => {
  try {
    const url = String(request.query.url ?? "");
    const query = new URLSearchParams({ url }).toString();
    await gainbriefFetch(request, response, `/uploads/post-cover?${query}`, {
      method: "DELETE",
    }, {
      operation: "upload_cover_delete",
      label: "删除 Gainbrief 封面",
      message: cleanString(url, 500),
    });
  } catch (error) {
    next(error);
  }
});

app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(500).json({ error: error.message ?? "Internal error" });
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Gainbrief Publisher backend listening on http://127.0.0.1:${PORT}`);
  void readAutomationSettingsRaw()
    .then(scheduleAutomation)
    .catch((error) => {
      console.error("Failed to start automation scheduler", error);
    });
});
