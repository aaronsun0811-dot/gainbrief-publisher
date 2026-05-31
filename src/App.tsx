import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  CalendarClock,
  CheckCircle2,
  Clipboard,
  Copy,
  Database,
  Edit3,
  ExternalLink,
  FileText,
  Globe2,
  Image,
  KeyRound,
  Languages,
  Library,
  ListFilter,
  Loader2,
  Plus,
  RefreshCw,
  Rss,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import {
  filterContentItems,
  type ContentFilterDuplicate,
  type ContentFilterPriority,
  type ContentFilterStage,
} from "./lib/content-filter";
import {
  filterQueueJobs,
  type QueueFilterAssignment,
  type QueueFilterStatus,
} from "./lib/queue-filter";
import {
  knowledgeCitationHealth,
  summarizeKnowledgeCitationHealth,
} from "./lib/knowledge-citation-health";
import { filterPosts } from "./lib/post-filter";
import { DEFAULT_API_BASE, normalizeBase, safeExternalUrl } from "./lib/url";

type Status = "draft" | "published";
type PostFilter = "draft" | "published" | "scheduled" | "all";
type LogTone = "ok" | "warn" | "error" | "info";
type ContentStage = "collected" | "rewriting" | "translated" | "image" | "queued";
type QueueStatus = "ready" | "publishing" | "published" | "failed";
type WorkspacePage =
  | "dashboard"
  | "pipeline"
  | "automation"
  | "tasks"
  | "channels"
  | "knowledge"
  | "publish"
  | "settings";
type AutomationSection = "worker" | "budget" | "alerts" | "webhook";
type KnowledgeStatus = "active" | "archived";
type KnowledgeSourceType = "manual" | "content";
type DistributionChannelType =
  | "gainbrief"
  | "wordpress_rest"
  | "webhook"
  | "static_site"
  | "x"
  | "wechat_official"
  | "toutiao"
  | "weibo"
  | "xiaohongshu"
  | "substack"
  | "reddit";
const CORE_DISTRIBUTION_CHANNEL_TYPES: DistributionChannelType[] = [
  "gainbrief",
  "wordpress_rest",
  "webhook",
  "static_site",
];
const PLATFORM_DISTRIBUTION_CHANNEL_TYPES: DistributionChannelType[] = [
  "x",
  "wechat_official",
  "toutiao",
  "weibo",
  "xiaohongshu",
  "substack",
  "reddit",
];
const SOCIAL_DISTRIBUTION_CHANNEL_LABELS: Partial<
  Record<DistributionChannelType, string>
> = {
  x: "X",
  wechat_official: "微信公众号",
  toutiao: "今日头条",
  weibo: "微博",
  xiaohongshu: "小红书",
  substack: "Substack",
  reddit: "Reddit",
};
const SOCIAL_DISTRIBUTION_CHANNEL_DESCRIPTIONS: Partial<
  Record<DistributionChannelType, string>
> = {
  x: "通过 X API Worker/桥接服务发布，凭据、媒体和限流放在桥接端。",
  wechat_official: "通过公众号桥接服务转成草稿/发布流程，适合先保留人工复核。",
  toutiao: "今日头条图文先走外部桥接/人工复核，队列负责内容 payload 和日志。",
  weibo: "通过微博桥接服务发布，桥接端处理开放平台凭据和图片。",
  xiaohongshu: "小红书笔记先走外部桥接/人工复核，避免误标成直连 API。",
  substack: "Substack 先通过桥接或人工复核导入草稿，发布动作留痕。",
  reddit: "通过 Reddit API Worker 发布，桥接端处理 OAuth、subreddit 和限流。",
};
const GEO_STANDARD_ITEMS = [
  {
    label: "答案优先",
    detail: "开头 2-3 句直接给结论，能被 AI 摘取成独立答案。",
  },
  {
    label: "实体清晰",
    detail: "稳定出现产品、平台、人物、公司、概念和标签，避免代词漂移。",
  },
  {
    label: "来源可追溯",
    detail: "保留来源链接和知识引用，让判断链路可验证。",
  },
  {
    label: "结构可抽取",
    detail: "使用二级标题、列表、FAQ、步骤和对比项组织正文。",
  },
  {
    label: "事实可复述",
    detail: "补齐数字、时间、范围、对象和条件，减少空泛表达。",
  },
  {
    label: "Schema 就绪",
    detail: "标题、摘要、标签、封面、FAQ 和引用能转为 Article/FAQ 数据。",
  },
];
type DistributionChannelStatus = "draft" | "active" | "paused";
type DistributionChannelHealth = "untested" | "success" | "warning" | "failed";
type PublisherTaskStatus = "draft" | "active" | "paused";
type PublisherTaskKind = "task" | "template";
type PublisherTaskPublishScope = "draft_only" | "gainbrief" | "manual_review";
type TaskRepairStatus = "open" | "in_progress" | "resolved" | "ignored";
type TaskListFilter =
  | "all"
  | "repair"
  | "open_repair"
  | "overdue_repair"
  | "snoozed_repair";
type TaskRepairAuditFilter = "all" | "status" | "note" | "snooze" | "create";
type TaskRepairBatchMode = "start_open" | "snooze_overdue" | "ignore_repeated";
type AiSlot =
  | "collector"
  | "rewriter"
  | "translator"
  | "image"
  | "creator"
  | "publisher";
type BudgetDowngradeActionId =
  | "autoCoverImageEnabled"
  | "autoImagePromptEnabled"
  | "publishBatchSize"
  | "createBatchSize"
  | "publishEnabled"
  | "createEnabled"
  | "collectEnabled";

type AiSettings = {
  id: string;
  configured: boolean;
  source: string;
  provider: string;
  slot: AiSlot;
  label: string;
  baseUrl: string;
  model: string;
  keyPrefix: string;
  updatedAt?: string;
  lastTestAt?: string;
  lastTestStatus?: "success" | "failed" | "warning";
  lastTestMessage?: string;
  lastTestLatencyMs?: number;
};

type AiProfileTest = {
  ok: boolean;
  status: "success" | "failed" | "warning";
  latencyMs: number;
  message: string;
};

type AccountTestResult = {
  account: Account;
  usage?: AccountUsage[];
  test: {
    ok: boolean;
    status: number;
    spacesCount?: number | null;
    spaces?: Space[] | null;
    message: string;
  };
};

type AiProfileTestResult = {
  profile: AiSettings;
  profiles: AiSettings[];
  activeProfileIds: Record<string, string>;
  test: AiProfileTest;
};

type AiResult = {
  title: string;
  body: string;
  tags: string[];
  notes: string[];
};

type TranslationRound = {
  round: number;
  direction:
    | "zh_to_en"
    | "en_to_zh"
    | "zh_to_en_check"
    | "en_to_zh_check"
    | "en_refine"
    | "zh_refine";
  label: string;
  title: string;
  body: string;
  bodyPreview: string;
  tags: string[];
  notes: string[];
};

type TranslationMode = "bilingual" | "zh_to_en" | "en_to_zh";

type TranslationRunMeta = {
  mode: TranslationMode;
  roundCount: number;
  generatedAt: string;
};

type QualityStatus = "pass" | "review" | "fail";
type PriorityStatus = "high" | "medium" | "low";

type QualityCheck = {
  id: string;
  label: string;
  value: number;
  target: string;
  status: QualityStatus;
  detail: string;
};

type TranslationQualityMetric = {
  id: string;
  label: string;
  value: number;
  status: QualityStatus;
  detail: string;
};

type TranslationQualityCandidate = {
  id: string;
  label: string;
  title: string;
  score: number;
  status: QualityStatus;
  recommended: boolean;
  reason: string;
  metrics: TranslationQualityMetric[];
  candidate: Pick<AiResult, "title" | "body" | "tags">;
};

type PrePublishCheck = {
  id: string;
  label: string;
  status: QualityStatus;
  detail: string;
  actionLabel?: string;
};

type PrePublishReport = {
  status: QualityStatus;
  score: number;
  blockers: number;
  warnings: number;
  checks: PrePublishCheck[];
};

type QualityReport = {
  status: QualityStatus;
  surfaceSimilarity: number;
  semanticSimilarity: number;
  completeness: number;
  checks: QualityCheck[];
  geo?: GeoReport;
  facts?: {
    covered: number;
    total: number;
    missing: string[];
  };
  method: string;
  updatedAt: string;
};

type GeoReport = {
  status: QualityStatus;
  score: number;
  checks: QualityCheck[];
  suggestions: string[];
  entities: string[];
  answerSummary: string;
  faqCandidates: string[];
  structuredData: {
    articleReady: boolean;
    faqReady: boolean;
    citationCount: number;
    uniqueSourceCount: number;
    keywordCount: number;
  };
  method: string;
  updatedAt: string;
};

type PriorityCheck = {
  id: string;
  label: string;
  value: number;
  detail: string;
};

type PriorityReport = {
  score: number;
  status: PriorityStatus;
  checks: PriorityCheck[];
  reasons: string[];
  method: string;
  updatedAt: string;
};

type DuplicateStatus = "unique" | "possible" | "duplicate";

type DuplicateMatch = {
  id: string;
  title: string;
  sourceUrl?: string;
  stage?: ContentStage;
  createdAt?: string;
  score: number;
};

type DuplicateReport = {
  status: DuplicateStatus;
  score: number;
  matches: DuplicateMatch[];
  method: string;
  updatedAt: string;
};

type PromptSkill = {
  id: string;
  name: string;
  description?: string;
  content: string;
  source: string;
  sourceUrl?: string;
  slots: AiSlot[];
  createdAt: string;
};

type Account = {
  id: string;
  label: string;
  createdAt: string;
  dailyLimit?: number;
  cooldownMinutes?: number;
  enabled?: boolean;
  group?: string;
  tokenPrefix?: string;
  lastTestAt?: string;
  lastTestStatus?: "success" | "failed";
  lastTestMessage?: string;
  lastTestSpacesCount?: number;
  spaces?: Space[];
  spacesSyncedAt?: string;
};

type AccountHealth = {
  status: "ok" | "warn" | "tripped";
  failureStreak: number;
  failureTripCount: number;
  tripped: boolean;
  slowedDown?: boolean;
  autoPaused?: boolean;
  backoffUntil?: string | null;
  pauseUntil?: string | null;
  lastFailureAt?: string | null;
  lastFailureMessage?: string | null;
  lastSuccessAt?: string | null;
};

type AccountUsage = {
  account: Account;
  dailyLimit: number;
  cooldownMinutes?: number;
  usedToday: number;
  remainingToday: number;
  lastPublishedAt?: string | null;
  cooldownUntil?: string | null;
  coolingDown?: boolean;
  enabled?: boolean;
  health?: AccountHealth;
  rotationRound?: number;
  available: boolean;
};

type PublishLogEntry = {
  id: string;
  type: "publish_success" | "publish_failed";
  createdAt: string;
  jobId?: string;
  accountId?: string | null;
  accountLabel?: string;
  channelId?: string;
  channelName?: string;
  channelType?: DistributionChannelType;
  title?: string;
  status?: string;
  postId?: string;
  url?: string | null;
  message?: string;
  knowledgeCitations?: KnowledgeCitation[];
};

type CollectSource = {
  id: string;
  type: "rss" | "url";
  label: string;
  url: string;
  category: string;
  tags: string[];
  enabled: boolean;
  limit: number;
  createdAt?: string;
  lastRunAt?: string;
  lastRunStatus?: "success" | "failed" | "reset" | "";
  lastRunMessage?: string;
  lastCollected?: number;
  lastSkipped?: number;
  failureStreak?: number;
  trippedAt?: string;
  lastSuccessAt?: string;
};

type CollectSourceRunStatus = "success" | "failed" | "reset";

type CollectSourceRunEntry = {
  id: string;
  createdAt: string;
  sourceId: string;
  sourceLabel: string;
  sourceUrl: string;
  sourceType: CollectSource["type"];
  status: CollectSourceRunStatus;
  reason: string;
  reasonLabel: string;
  collected: number;
  skipped: number;
  durationMs?: number | null;
  failureStreak: number;
  tripped: boolean;
  message: string;
  itemTitles: string[];
};

type CollectSourceRunSummary = {
  sourceId: string;
  sourceLabel: string;
  sourceUrl: string;
  sourceType: CollectSource["type"];
  totalRuns: number;
  successRuns: number;
  failedRuns: number;
  resetRuns: number;
  collected: number;
  skipped: number;
  duplicateOnlyRuns: number;
  emptyRuns: number;
  reasonCounts: Record<string, number>;
  lastRunAt: string;
  lastStatus: CollectSourceRunStatus;
  lastReason: string;
  lastReasonLabel: string;
  lastMessage: string;
  successRate: number;
};

type CollectSourceTrendPoint = {
  day: string;
  totalRuns: number;
  successRuns: number;
  failedRuns: number;
  resetRuns: number;
  collected: number;
  skipped: number;
  duplicateOnlyRuns: number;
  emptyRuns: number;
  successRate: number;
};

type CollectSourceReasonSummary = {
  reason: string;
  label: string;
  count: number;
  sourceCount: number;
};

type CollectSourceRecommendation = {
  id: string;
  severity: "error" | "warn" | "info";
  kind: "pause_source" | "reduce_limit" | "increase_limit" | "inspect_source";
  sourceId: string;
  sourceLabel: string;
  title: string;
  detail: string;
  action: string;
  actionLabel: string;
  sourcePatch?: Partial<Pick<CollectSource, "enabled" | "limit">>;
};

type CollectSourceRunHistory = {
  entries: CollectSourceRunEntry[];
  summary: CollectSourceRunSummary[];
  trend: CollectSourceTrendPoint[];
  reasons: CollectSourceReasonSummary[];
  recommendations: CollectSourceRecommendation[];
};

type SourceTemplateCategory = "ai" | "tech" | "startup" | "finance" | "zh";

type SourceTemplate = {
  id: string;
  type: CollectSource["type"];
  category: SourceTemplateCategory;
  label: string;
  url: string;
  description: string;
  tags: string[];
  limit: number;
};

type AutomationSettings = {
  enabled: boolean;
  collectEnabled: boolean;
  createEnabled: boolean;
  enqueueCreated: boolean;
  publishEnabled: boolean;
  intervalMinutes: number;
  collectSources: CollectSource[];
  rssSources: string[];
  rssLimit: number;
  collectTags: string[];
  createBatchSize: number;
  minPriorityScore: number;
  minCitationSources: number;
  autoImagePromptEnabled: boolean;
  autoCoverImageEnabled: boolean;
  defaultSpaceSlug: string;
  defaultPostStatus: Status;
  defaultAccountGroup: string;
  activeTaskId: string;
  activeTaskName: string;
  creatorPromptSkillId: string;
  imagePromptSkillId: string;
  publishBatchSize: number;
  publishSpacingMinutes: number;
  sourceFailureTripCount: number;
  accountFailureTripCount: number;
  accountFailureBackoffMinutes: number;
  accountFailurePauseMinutes: number;
  budgetMonthlyLimitUsd: number;
  budgetAlertThresholdPercent: number;
  budgetAlertsEnabled: boolean;
  budgetAlertMonthlyEnabled: boolean;
  budgetAlertDisabledBudgetEnabled: boolean;
  budgetAlertNextRunEnabled: boolean;
  budgetAlertDominantCostEnabled: boolean;
  budgetAlertDominantCostPercent: number;
  budgetAlertFailedCallsEnabled: boolean;
  budgetAlertFailedCallsThreshold: number;
  budgetAlertAutoResolve: boolean;
  budgetAlertWebhookEnabled: boolean;
  budgetAlertWebhookUrl: string;
  budgetAlertWebhookSecret: string;
  budgetAlertWebhookMinSeverity: BudgetAlertSeverity;
  budgetAlertWebhookOnResolved: boolean;
  budgetAlertWebhookPayloadTemplate: BudgetWebhookPayloadTemplate;
  budgetAlertWebhookFieldEvent: string;
  budgetAlertWebhookFieldTitle: string;
  budgetAlertWebhookFieldMessage: string;
  budgetAlertWebhookFieldSeverity: string;
  budgetAlertWebhookFieldTime: string;
  budgetDowngradeOrder: BudgetDowngradeActionId[];
  costCollectSourceUsd: number;
  costCreateArticleUsd: number;
  costImagePromptUsd: number;
  costCoverImageUsd: number;
  costPublishCallUsd: number;
  maxAttempts: number;
  updatedAt?: string;
};

type PublisherTask = {
  id: string;
  kind: PublisherTaskKind;
  status: PublisherTaskStatus;
  name: string;
  description: string;
  repairSource: TaskRepairSource | null;
  publishScope: PublisherTaskPublishScope;
  reviewRequired: boolean;
  targetArticles: number;
  createdCount: number;
  publishedCount: number;
  failedCount: number;
  modelSlots: AiSlot[];
  sourceCount: number;
  idempotencyPrefix: string;
  settings: AutomationSettings;
  lastAppliedAt?: string;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
};

type TaskRepairSource = {
  reportId: string;
  reportTitle: string;
  sourceTaskId: string;
  sourceTaskName: string;
  trendLevel: string;
  strategyMode: string;
  status: TaskRepairStatus;
  note: string;
  slaHours: number;
  createdAt: string;
  reportCreatedAt: string;
  updatedAt: string;
  resolvedAt: string;
  snoozedAt: string;
  snoozeCount: number;
  events: TaskRepairEvent[];
};

type TaskRepairEvent = {
  id: string;
  type: string;
  label: string;
  detail: string;
  status: string;
  note: string;
  createdAt: string;
};

type TaskRepairEventInput = {
  type: string;
  label: string;
  detail?: string;
};

type TaskRepairAuditEntry = {
  id: string;
  taskId: string;
  taskName: string;
  repairStatus: TaskRepairStatus;
  reportTitle: string;
  sourceTaskName: string;
  event: TaskRepairEvent;
};

type TaskRepairBatchPreview = {
  mode: TaskRepairBatchMode;
  title: string;
  detail: string;
  tasks: PublisherTask[];
};

type TaskRepairRecommendation = {
  tone: "ok" | "info" | "warn" | "danger";
  title: string;
  detail: string;
};

type TaskWorkflowStepStatus = "on" | "manual" | "off";

type TaskWorkflowStep = {
  id: string;
  label: string;
  status: TaskWorkflowStepStatus;
  detail: string;
};

type TaskHealthCheck = {
  id: string;
  severity: "error" | "warn" | "ok";
  label: string;
  detail: string;
};

type TaskApplicationChange = {
  id: string;
  label: string;
  before: string;
  after: string;
  detail: string;
};

type TaskApplicationEntry = {
  id: string;
  type: "apply" | "rollback";
  taskId: string;
  taskName: string;
  rollbackOf: string;
  createdAt: string;
  summary: string;
  changes: TaskApplicationChange[];
};

type TaskApplicationHistory = {
  entries: TaskApplicationEntry[];
};

type TaskApplyPreview = {
  task: PublisherTask;
  changes: TaskApplicationChange[];
  changed: boolean;
  summary: string;
};

type TaskExportBundle = {
  schema: string;
  version: number;
  exportedAt: string;
  sourceTaskId: string;
  task: Partial<PublisherTask> & { settings?: AutomationSettings };
  warnings: string[];
};

type TaskImportResult = TaskLibrary & {
  task: PublisherTask;
  warnings: string[];
  versions?: TaskVersionHistory;
};

type TaskVersionChange = {
  id: string;
  label: string;
  before: string;
  after: string;
  detail: string;
};

type TaskVersionEntry = {
  id: string;
  taskId: string;
  taskName: string;
  event: "create" | "import" | "duplicate" | "update" | "restore" | string;
  eventLabel: string;
  createdAt: string;
  summary: string;
  changes: TaskVersionChange[];
};

type TaskVersionHistory = {
  entries: TaskVersionEntry[];
};

type TaskMetric = {
  taskId: string;
  taskName: string;
  taskStatus: PublisherTaskStatus;
  taskKind: PublisherTaskKind;
  tone: "ok" | "warn" | "idle";
  runs: number;
  completedRuns: number;
  partialRuns: number;
  failedRuns: number;
  successRate: number;
  collected: number;
  created: number;
  queued: number;
  published: number;
  failures: number;
  applyCount: number;
  rollbackCount: number;
  versionCount: number;
  lastAppliedAt: string;
  lastRunAt: string;
  lastVersionAt: string;
  healthWarnings: string[];
  failureBreakdown: TaskMetricFailureBreakdown;
  recentRuns: TaskMetricRun[];
  retryStrategy: TaskRetryStrategy;
  runReport: TaskRunReport;
  summary: string;
};

type TaskMetricFailureBreakdown = {
  collect: number;
  create: number;
  imagePrompt: number;
  cover: number;
  publish: number;
};

type TaskMetricRun = {
  id: string;
  type: string;
  tone: "ok" | "warn";
  createdAt: string;
  trigger: string;
  message: string;
  collected: number;
  created: number;
  queued: number;
  published: number;
  failures: number;
  failedBreakdown: TaskMetricFailureBreakdown;
};

type TaskRetrySuggestion = {
  id: string;
  label: string;
  detail: string;
  severity: "ok" | "info" | "warn" | "action";
};

type TaskFailureTrend = {
  level: "idle" | "stable" | "recovered" | "watch" | "slow_down" | "pause";
  title: string;
  summary: string;
  windowSize: number;
  problemRuns: number;
  problemStreak: number;
  failedStreak: number;
  successStreak: number;
  failureActions: number;
  dominantFailure: {
    key: string;
    label: string;
    count: number;
  };
  nextEscalation: string;
};

type TaskReportTrendFilter = TaskFailureTrend["level"] | "all";

type TaskRetryStrategy = {
  state: "idle" | "ok" | "warn" | "critical";
  mode: "monitor" | "normal" | "slow_down" | "pause_worker" | "manual_fix";
  title: string;
  summary: string;
  trend: TaskFailureTrend;
  suggestions: TaskRetrySuggestion[];
  settingsPatch: Partial<AutomationSettings>;
  changes: TaskApplicationChange[];
  changeCount: number;
  nextRunAfterMinutes: number;
};

type TaskRunReport = {
  title: string;
  generatedAt: string;
  summary: string;
  highlights: string[];
  markdown: string;
};

type TaskRunReportArchiveEntry = {
  id: string;
  taskId: string;
  taskName: string;
  createdAt: string;
  latestRunAt: string;
  title: string;
  summary: string;
  trendLevel: string;
  strategyMode: string;
  runs: number;
  published: number;
  failures: number;
  highlights: string[];
  markdown: string;
};

type TaskRunReportHistory = {
  summary: {
    total: number;
    returned?: number;
    tasks: number;
    withFailures: number;
  };
  filters?: {
    taskId: string;
    query: string;
    trendLevel: string;
    strategyMode: string;
    failureOnly: boolean;
    limit: number;
  };
  entries: TaskRunReportArchiveEntry[];
};

type TaskRunReportArchiveResult = {
  entry: TaskRunReportArchiveEntry;
  history: TaskRunReportHistory;
};

type TaskMetricsReport = {
  generatedAt: string;
  summary: {
    total: number;
    applied: number;
    withRuns: number;
    runs: number;
    created: number;
    published: number;
    failures: number;
  };
  metrics: TaskMetric[];
};

type TaskSummary = {
  total: number;
  active: number;
  paused: number;
  templates: number;
  repairTasks: number;
  unresolvedRepairTasks: number;
  overdueRepairTasks: number;
  repeatedSnoozeRepairTasks: number;
  resolvedRepairTasks: number;
  withSources: number;
};

type TaskLibrary = {
  tasks: PublisherTask[];
  summary: TaskSummary;
};

type TaskRetryStrategyApplyResult = TaskLibrary & {
  changed: boolean;
  message: string;
  task: PublisherTask;
  strategy: TaskRetryStrategy;
  versions: TaskVersionHistory;
  metrics: TaskMetricsReport;
};

type DistributionChannel = {
  id: string;
  type: DistributionChannelType;
  status: DistributionChannelStatus;
  name: string;
  description: string;
  endpointUrl: string;
  authMode: string;
  secretHint: string;
  hasSecret?: boolean;
  wordpressUsername?: string;
  defaultSpaceSlug: string;
  defaultPostStatus: Status;
  staticOutputPath: string;
  routeMode: string;
  maxAttempts: number;
  rateLimitPerHour: number;
  lastTestStatus: DistributionChannelHealth;
  lastTestMessage: string;
  lastTestAt?: string;
  lastDeliveredAt?: string;
  createdAt: string;
  updatedAt: string;
};

type DistributionChannelSummary = {
  total: number;
  active: number;
  gainbrief: number;
  wordpress: number;
  webhook: number;
  staticSite: number;
  social: number;
  x: number;
  wechatOfficial: number;
  toutiao: number;
  weibo: number;
  xiaohongshu: number;
  substack: number;
  reddit: number;
  healthy: number;
  warnings: number;
};

type DistributionChannelLibrary = {
  channels: DistributionChannel[];
  summary: DistributionChannelSummary;
};

type DistributionStrategyStatus = "draft" | "active" | "paused";

type DistributionCapability = {
  type: DistributionChannelType;
  create: boolean;
  update: boolean;
  delete: boolean;
  cover: boolean;
  tags: boolean;
  accountRotation: boolean;
  credentials: boolean;
  payloadOnly: boolean;
  localOutput: boolean;
  notes: string;
};

type ChannelReadiness = {
  ready: boolean;
  blockers: string[];
  warnings: string[];
};

type ChannelCapabilityRow = {
  channel: DistributionChannel;
  capability: DistributionCapability;
  readiness: ChannelReadiness;
  implicit?: boolean;
};

type ChannelCapabilityMatrix = {
  generatedAt: string;
  rows: ChannelCapabilityRow[];
  summary: {
    channels: number;
    ready: number;
    blocked: number;
    create: number;
    update: number;
    delete: number;
    cover: number;
    tags: number;
  };
};

type DistributionStrategyTarget = {
  channelId: string;
  channel: DistributionChannel | null;
  capability: DistributionCapability;
  readiness: ChannelReadiness;
  issue?: {
    code: string;
    message: string;
  } | null;
};

type DistributionStrategy = {
  id: string;
  status: DistributionStrategyStatus;
  name: string;
  description: string;
  channelIds: string[];
  defaultSpaceSlug: string;
  defaultPostStatus: Status;
  accountGroup: string;
  startDelayMinutes: number;
  perChannelSpacingMinutes: number;
  createdAt: string;
  updatedAt: string;
  targets: DistributionStrategyTarget[];
};

type DistributionStrategyLibrary = {
  strategies: DistributionStrategy[];
  summary: {
    total: number;
    active: number;
    paused: number;
    draft: number;
    uniqueChannels: number;
  };
};

type DistributionDeliveryStatus = "success" | "failed";

type DistributionDelivery = {
  id: string;
  createdAt: string;
  updatedAt: string;
  jobId: string;
  queueStatus: string;
  title: string;
  channelId: string;
  channelName: string;
  channelType: DistributionChannelType;
  endpointUrl: string;
  status: DistributionDeliveryStatus;
  attempts: number;
  maxAttempts: number;
  retryable: boolean;
  nextRetryAt?: string;
  responseStatus?: number | null;
  message?: string;
  responsePreview?: string;
};

type DistributionDeliveryLedger = {
  entries: DistributionDelivery[];
  summary: {
    total: number;
    success: number;
    failed: number;
    retryable: number;
    channels: number;
  };
  result?: {
    statusCode: number;
    body?: {
      error?: string;
    };
  };
};

type QueueDistributionRow = {
  key: string;
  channel: DistributionChannel;
  capability: DistributionCapability;
  readiness: ChannelReadiness;
  implicit?: boolean;
  counts: {
    total: number;
    ready: number;
    due: number;
    scheduled: number;
    failed: number;
    publishing: number;
    published: number;
    blocked: number;
  };
  blockers: string[];
  jobs: Array<
    Pick<
      QueueJob,
      "id" | "title" | "spaceSlug" | "status" | "queueStatus" | "scheduledAt"
    > & {
      due: boolean;
      issueCount: number;
      errorCount: number;
    }
  >;
};

type QueueDistributionMatrix = {
  generatedAt: string;
  rows: QueueDistributionRow[];
  summary: {
    channels: number;
    activeChannels: number;
    totalJobs: number;
    dueJobs: number;
    blockedJobs: number;
    publishedJobs: number;
  };
  validation: QueueValidation;
};

type QueueBatchResult = {
  jobs: QueueJob[];
  planned: QueueBatchPreviewJob[];
  skipped: {
    channelId: string;
    channelName: string;
    code: string;
    message: string;
  }[];
  summary: QueueBatchPreviewSummary;
  validation: QueueValidation;
  strategy: DistributionStrategy;
  matrix: QueueDistributionMatrix;
};

type QueueBatchPreviewIssue = {
  severity: "error" | "warn";
  code: string;
  label: string;
  message: string;
};

type QueueBatchPreviewJob = {
  job: Pick<
    QueueJob,
    | "id"
    | "title"
    | "spaceSlug"
    | "status"
    | "queueStatus"
    | "scheduledAt"
    | "accountGroup"
    | "autoAssign"
    | "accountId"
    | "channelId"
    | "channelName"
    | "channelType"
  >;
  due: boolean;
  plannedAt: string;
  errorCount: number;
  warningCount: number;
  issues: QueueBatchPreviewIssue[];
};

type QueueBatchPreviewSummary = {
  targets: number;
  planned: number;
  skipped: number;
  errors: number;
  warnings: number;
  status: "pass" | "warn" | "fail";
  earliestAt: string;
  latestAt: string;
};

type QueueBatchPreviewResult = {
  generatedAt: string;
  strategy: DistributionStrategy;
  jobs: QueueJob[];
  planned: QueueBatchPreviewJob[];
  skipped: QueueBatchResult["skipped"];
  validation: QueueValidation;
  summary: QueueBatchPreviewSummary;
};

type StrategyPreviewFixAction =
  | "settings"
  | "channels"
  | "draft"
  | "space"
  | "knowledge"
  | "schedule";

type StrategyPreviewFix = {
  action: StrategyPreviewFixAction;
  label: string;
  detail: string;
  codes: string[];
};

type KnowledgeChunk = {
  id: string;
  index: number;
  title: string;
  content: string;
  contentHash: string;
  tokenCount: number;
  charCount: number;
};

type KnowledgeBase = {
  id: string;
  title: string;
  description: string;
  sourceType: KnowledgeSourceType;
  sourceContentId: string;
  sourceUrl: string;
  category: string;
  tags: string[];
  status: KnowledgeStatus;
  content: string;
  contentHash: string;
  chunkStrategy: string;
  chunks: KnowledgeChunk[];
  chunkCount: number;
  tokenCount: number;
  charCount: number;
  createdAt: string;
  updatedAt: string;
};

type KnowledgeSummary = {
  total: number;
  active: number;
  archived: number;
  chunks: number;
  tokens: number;
  linkedContent: number;
};

type KnowledgeLibrary = {
  bases: KnowledgeBase[];
  summary: KnowledgeSummary;
};

type KnowledgeDuplicate = {
  id: string;
  title: string;
  reason: string;
  sourceContentId: string;
  contentHash: string;
};

type KnowledgeBatchResult = KnowledgeLibrary & {
  created: KnowledgeBase[];
  duplicates: {
    contentId: string;
    title: string;
    duplicate: KnowledgeDuplicate;
  }[];
  skipped: {
    contentId: string;
    title: string;
    reason: string;
  }[];
};

type KnowledgeRecallMatch = {
  id: string;
  baseId: string;
  chunkId: string;
  baseTitle: string;
  chunkTitle: string;
  sourceType: KnowledgeSourceType;
  sourceUrl: string;
  category: string;
  tags: string[];
  status: KnowledgeStatus;
  score: number;
  scoreLabel: string;
  reasons: string[];
  matchedTerms: string[];
  tokenCount: number;
  charCount: number;
  content: string;
  updatedAt: string;
};

type KnowledgeRecallResult = {
  query: string;
  generatedAt: string;
  mode: string;
  matches: KnowledgeRecallMatch[];
  contextBlock: string;
  summary: {
    activeBases: number;
    searchedChunks: number;
    returned: number;
    uniqueBases?: number;
    perBaseLimit?: number;
    topScore: number;
    tokenCount: number;
    queryTokens: string[];
  };
};

type KnowledgeCitation = {
  id: string;
  baseId: string;
  chunkId: string;
  baseTitle: string;
  chunkTitle: string;
  sourceUrl: string;
  category: string;
  tags: string[];
  score: number;
  scoreLabel: string;
  matchedTerms: string[];
  tokenCount: number;
  contentPreview: string;
};

type CitationDrawerState = {
  title: string;
  subtitle: string;
  sourceLabel: string;
  citations: KnowledgeCitation[];
};

type KnowledgeFocusState = {
  baseId: string;
  chunkId: string;
  baseTitle: string;
  chunkTitle: string;
  createdAt: number;
};

type AutomationRuntime = {
  running: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
};

type AutomationQueueStats = {
  ready: number;
  retryable: number;
  scheduled?: number;
  failed: number;
};

type AutomationTimelineStep = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail" | "skipped";
  detail: string;
  input: string;
  nextAction: string;
};

type ApiBudgetStatus = {
  status: "disabled" | "ok" | "warn" | "over";
  shouldPause: boolean;
  monthlyCostUsd: number;
  monthlyLimitUsd: number;
  remainingUsd: number | null;
  usedPercent: number;
  alertThresholdPercent: number;
  message: string;
  generatedAt?: string;
};

type AutomationLogEntry = {
  id: string;
  type:
    | "run_completed"
    | "run_partial"
    | "run_failed"
    | "source_run_success"
    | "source_run_failed"
    | "source_health_reset"
    | "budget_paused";
  trigger: "manual" | "timer" | string;
  createdAt: string;
  message: string;
  summary?: {
    collected?: number;
    skipped?: number;
    collectFailed?: number;
    prioritySkipped?: number;
    created?: number;
    imagePrompted?: number;
    imagePromptFailed?: number;
    coverGenerated?: number;
    coverFailed?: number;
    duplicateSkipped?: number;
    queued?: number;
    createFailed?: number;
    publishTried?: number;
    published?: number;
    publishFailed?: number;
    sourceId?: string;
    failureStreak?: number;
    tripped?: boolean;
    messages?: string[];
    timeline?: AutomationTimelineStep[];
    budget?: ApiBudgetStatus;
  };
};

type AutomationStatus = {
  settings: AutomationSettings;
  runtime: AutomationRuntime;
  queue: AutomationQueueStats;
  logs: AutomationLogEntry[];
  budget?: ApiBudgetStatus;
};

type ApiCostLogEntry = {
  id: string;
  createdAt: string;
  operation: string;
  operationLabel: string;
  label: string;
  status: "success" | "failed";
  provider?: string;
  model?: string;
  slot?: AiSlot | "";
  profileLabel?: string;
  units: number;
  costUsd: number;
  durationMs?: number | null;
  itemTitle?: string;
  accountLabel?: string;
  message?: string;
};

type ApiCostOperationSummary = {
  operation: string;
  label: string;
  calls: number;
  costUsd: number;
  failedCalls: number;
};

type ApiCostSummary = {
  todayCostUsd: number;
  monthCostUsd: number;
  totalCostUsd: number;
  todayCalls: number;
  monthCalls: number;
  totalCalls: number;
  failedCalls: number;
  byOperation: ApiCostOperationSummary[];
};

type ApiCostLedger = {
  generatedAt: string;
  summary: ApiCostSummary;
  budget: ApiBudgetStatus;
  entries: ApiCostLogEntry[];
};

type BudgetAlertSeverity = "info" | "warn" | "critical";
type BudgetAlertStatus = "unread" | "read" | "resolved";
type BudgetWebhookPayloadTemplate = "default" | "slack" | "feishu" | "custom";
type BudgetWebhookSampleEvent =
  | "budget_alert.created"
  | "budget_alert.resolved"
  | "budget_alert.test"
  | "task_repair.overdue"
  | "task_repair.repeated_snooze"
  | "task_repair.batch_ignored";

const BUDGET_WEBHOOK_SAMPLE_EVENTS: BudgetWebhookSampleEvent[] = [
  "budget_alert.created",
  "budget_alert.resolved",
  "budget_alert.test",
  "task_repair.overdue",
  "task_repair.repeated_snooze",
  "task_repair.batch_ignored",
];

type BudgetAlert = {
  id: string;
  key: string;
  type: string;
  severity: BudgetAlertSeverity;
  status: BudgetAlertStatus;
  title: string;
  message: string;
  actionLabel?: string;
  source: string;
  createdAt: string;
  updatedAt: string;
  readAt?: string;
  resolvedAt?: string;
  summary?: {
    budget?: ApiBudgetStatus;
    cost?: Partial<ApiCostSummary>;
    estimatedRun?: Partial<AutomationRunEstimate>;
    operation?: ApiCostOperationSummary;
    repair?: {
      count?: number;
      taskIds?: string[];
      taskNames?: string[];
    };
  };
};

type BudgetAlertInbox = {
  generatedAt: string;
  summary: {
    total: number;
    active: number;
    unread: number;
    critical: number;
    warn: number;
    resolved: number;
  };
  entries: BudgetAlert[];
};

type BudgetAlertWebhookTestResult = {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  durationMs?: number;
  message: string;
  testedAt: string;
};

type BudgetWebhookPayloadPreview = {
  ok: boolean;
  previewedAt: string;
  template: BudgetWebhookPayloadTemplate;
  event: string;
  generatedAt: string;
  destination: string;
  wouldSend: boolean;
  blockedReason?: string;
  hasSignature: boolean;
  headers: Record<string, string>;
  payload: unknown;
  body: string;
  bodyBytes: number;
  message?: string;
};

type BudgetWebhookDebugEntry = {
  id: string;
  receivedAt: string;
  method: string;
  event: string;
  deliveryId: string;
  contentType: string;
  userAgent: string;
  hasSignature: boolean;
  bodyBytes: number;
  bodyPreview: string;
  headers: Record<string, string>;
  remoteAddress: string;
};

type BudgetWebhookDebugLog = {
  generatedAt: string;
  receiverUrl: string;
  receiverPath: string;
  summary: {
    total: number;
    signed: number;
    lastReceivedAt?: string;
  };
  entries: BudgetWebhookDebugEntry[];
};

type BudgetWebhookDeliveryStatus = "pending" | "success" | "failed" | "skipped";
type BudgetWebhookDeliverySourceFilter = "all" | "budget" | "task_repair" | "test";

type BudgetWebhookDelivery = {
  id: string;
  event: string;
  alertId: string;
  alertKey: string;
  alertTitle: string;
  alertType?: string;
  alertSource?: string;
  source: Exclude<BudgetWebhookDeliverySourceFilter, "all">;
  severity: BudgetAlertSeverity;
  status: BudgetWebhookDeliveryStatus;
  attempts: number;
  maxAttempts: number;
  retryable: boolean;
  nextRetryAt?: string;
  url: string;
  responseStatus?: number | null;
  durationMs?: number | null;
  message: string;
  failureKind: string;
  failureLabel: string;
  failureHint: string;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt?: string;
};

type BudgetWebhookFailureReason = {
  kind: string;
  label: string;
  hint: string;
  count: number;
  retryable: number;
};

type BudgetWebhookQualitySeverity = "pass" | "warn" | "fail";

type BudgetWebhookQualityCheck = {
  id: string;
  severity: BudgetWebhookQualitySeverity;
  label: string;
  detail: string;
  target?: string;
};

type BudgetWebhookUnsavedChange = {
  id: string;
  label: string;
  before: string;
  after: string;
  target?: string;
};

type BudgetWebhookEventMatrixRow = {
  event: BudgetWebhookSampleEvent;
  severity: BudgetAlertSeverity;
  blockedReason: string;
};

type BudgetWebhookDeliveryLedger = {
  generatedAt: string;
  summary: {
    total: number;
    success: number;
    failed: number;
    retryable: number;
    skipped: number;
    pending: number;
    budget?: number;
    taskRepair?: number;
    test?: number;
    failureReasons?: BudgetWebhookFailureReason[];
  };
  entries: BudgetWebhookDelivery[];
};

type PreflightStatus = "pass" | "warn" | "fail";

type AutomationPreflightCheck = {
  id: string;
  label: string;
  status: PreflightStatus;
  detail: string;
};

type AutomationRunCostRow = {
  id: string;
  operation: string;
  label: string;
  calls: number;
  unitCostUsd: number;
  costUsd: number;
  detail: string;
};

type AutomationRunEstimate = {
  callCount: number;
  estimatedCostUsd: number;
  currentMonthlyCostUsd: number;
  projectedMonthlyCostUsd: number;
  projectedBudget: ApiBudgetStatus;
  willPauseWorker: boolean;
  actions: {
    collectSources: number;
    createArticles: number;
    imagePrompts: number;
    coverImages: number;
    coverUploads: number;
    existingDuePublishes: number;
    newDuePublishes: number;
    publishPosts: number;
  };
  rows: AutomationRunCostRow[];
  warnings: string[];
  assumptions: string[];
};

type BudgetDowngradeChange = {
  id: string;
  label: string;
  before: string | number | boolean;
  after: string | number | boolean;
  detail: string;
};

type BudgetDowngradeResult = {
  changed: boolean;
  changes: BudgetDowngradeChange[];
  before: AutomationRunEstimate;
  after: AutomationRunEstimate;
  preflight: AutomationPreflight;
  status: AutomationStatus;
  applied?: boolean;
  message: string;
};

type BudgetStrategyHistoryEntry = {
  id: string;
  createdAt: string;
  reason: string;
  reasonLabel: string;
  summary: string;
  snapshot: Partial<AutomationSettings>;
  afterSnapshot?: Partial<AutomationSettings> | null;
  changes: BudgetDowngradeChange[];
};

type AutomationPreflight = {
  status: PreflightStatus;
  checks: AutomationPreflightCheck[];
  counts: {
    activeSources: number;
    candidatePool: number;
    eligibleContent: number;
    selectedForCreate: number;
    lowPrioritySkipped: number;
    duplicateSkipped: number;
    possibleDuplicates: number;
    readyQueue: number;
    retryableQueue: number;
    scheduledQueue?: number;
    availableAccounts: number;
    trippedSources?: number;
    accountFailed?: number;
    accountUntested?: number;
    accountStale?: number;
    aiFailed?: number;
    aiWarnings?: number;
    aiUntested?: number;
    budgetUsedPercent?: number;
    budgetMonthlyCostUsd?: number;
    budgetMonthlyLimitUsd?: number;
  };
  budget?: ApiBudgetStatus;
  estimatedRun?: AutomationRunEstimate;
  generatedAt: string;
};

type Space = {
  id: string;
  slug: string;
  name: string;
};

type ApiPost = {
  id: string;
  title: string;
  body?: string;
  status: string;
  slug: string;
  url: string | null;
  cover_url: string | null;
  tags: string[];
  created_at: string;
};

type LogEntry = {
  id: string;
  time: string;
  tone: LogTone;
  message: string;
};

type ContentItem = {
  id: string;
  sourceTitle: string;
  sourceUrl: string;
  sourceText: string;
  sourceType: string;
  stage: ContentStage;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  draftTitle?: string;
  draftBody?: string;
  imagePrompt?: string;
  coverUrl?: string | null;
  priorityReport?: PriorityReport;
  duplicateReport?: DuplicateReport;
  qualityReport?: QualityReport;
  knowledgeCitations?: KnowledgeCitation[];
};

type QueueJob = {
  id: string;
  contentId: string | null;
  accountId: string;
  accountLabel?: string;
  autoAssign?: boolean;
  autoAssigned?: boolean;
  accountGroup?: string;
  channelId?: string;
  channelName?: string;
  channelType?: DistributionChannelType;
  title: string;
  body: string;
  spaceSlug: string;
  coverUrl: string | null;
  tags: string[];
  status: Status;
  queueStatus: QueueStatus;
  createdAt: string;
  attempts?: number;
  lastAttemptAt?: string;
  lastResult?: string;
  postId?: string;
  scheduledAt?: string;
  updatedAt?: string;
  knowledgeCitations?: KnowledgeCitation[];
};

type QueuePreviewItem = {
  job: Pick<
    QueueJob,
    | "id"
    | "title"
    | "spaceSlug"
    | "status"
    | "queueStatus"
    | "scheduledAt"
    | "accountGroup"
    | "autoAssign"
    | "accountId"
    | "channelId"
    | "channelName"
    | "channelType"
  >;
  account: Account | null;
  usage: AccountUsage | null;
  round: number | null;
  status: "ready" | "blocked";
  message: string;
};

type QueuePreview = {
  limit: number;
  plan: QueuePreviewItem[];
  generatedAt: string;
};

type QueuePacingStatus = "ready" | "scheduled" | "blocked";

type QueuePacingPlanItem = {
  job: QueueJob;
  status: QueuePacingStatus;
  plannedAt: string | null;
  accountId: string | null;
  accountLabel: string;
  accountRound: number | null;
  executionRound: number | null;
  slot: number | null;
  message: string;
};

type QueuePacingPlan = {
  batchSize: number;
  spacingMinutes: number;
  candidates: number;
  dueNow: number;
  planned: number;
  blocked: number;
  availableAccounts: number;
  remainingQuota: number;
  finishAt: string | null;
  items: QueuePacingPlanItem[];
};

type AccountCalendarSlot = {
  id: string;
  type: "published" | "planned";
  accountId: string;
  accountLabel: string;
  title: string;
  at: string;
  meta: string;
  tone: "done" | "ready" | "scheduled";
};

type AccountCalendarRow = {
  account: Account;
  usage: AccountUsage | null;
  slots: AccountCalendarSlot[];
};

type QueueConflict = {
  id: string;
  severity: "error" | "warn";
  title: string;
  detail: string;
};

type AccountPublishCalendar = {
  rows: AccountCalendarRow[];
  conflicts: QueueConflict[];
  nextAt: string | null;
  totalSlots: number;
};

type PublishSimulationEvent = {
  id: string;
  at: string;
  status: "published" | "retry" | "failed";
  accountLabel: string;
  title: string;
  attempt: number;
  message: string;
};

type PublishSimulationAccountStat = {
  accountId: string;
  label: string;
  attempts: number;
  published: number;
  failed: number;
};

type PublishSimulationRecommendation = {
  id: string;
  severity: "error" | "warn" | "info";
  title: string;
  detail: string;
  action: string;
  settingsPatch?: Partial<
    Pick<
      AutomationSettings,
      | "publishBatchSize"
      | "publishSpacingMinutes"
      | "accountFailureBackoffMinutes"
      | "accountFailurePauseMinutes"
    >
  >;
  simulationPatch?: Partial<{
    accountCount: number;
    jobCount: number;
    dailyLimit: number;
    accountCooldownMinutes: number;
    failureRate: number;
  }>;
};

type PendingSimulationTune = {
  id: string;
  title: string;
  detail: string;
  source: "recommendation" | "history";
};

type PublishSimulationResult = {
  id?: string;
  createdAt?: string;
  generatedAt: string;
  options: {
    accountCount: number;
    jobCount: number;
    dailyLimit: number;
    accountCooldownMinutes: number;
    publishSpacingMinutes: number;
    publishBatchSize: number;
    failureRate: number;
    maxAttempts: number;
    seed: string;
  };
  summary: {
    published: number;
    terminalFailed: number;
    failedAttempts: number;
    pending: number;
    attempts: number;
    totalMinutes: number;
    rateLimitedMinutes: number;
    blockedTicks: number;
    pausedAccounts: number;
    slowedAccounts: number;
    throughputPerHour: number;
    finishedAt: string;
  };
  recommendations: PublishSimulationRecommendation[];
  accountStats: PublishSimulationAccountStat[];
  events: PublishSimulationEvent[];
  blockedReasons: { at: string; reason: string }[];
};

type PublishSimulationOptions = PublishSimulationResult["options"];

function publishSimulationEntryId(entry: PublishSimulationResult): string {
  return entry.id || entry.createdAt || entry.generatedAt;
}

function publishSimulationRunTime(entry: PublishSimulationResult): number {
  const value = new Date(entry.createdAt || entry.generatedAt).getTime();
  return Number.isFinite(value) ? value : 0;
}

function formatPublishSimulationDelta(value: number, suffix = ""): string {
  const rounded = Math.round(value * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const label = Number.isInteger(normalized) ? String(normalized) : normalized.toFixed(1);
  return `${normalized > 0 ? "+" : ""}${label}${suffix}`;
}

function publishSimulationDeltaTone(
  value: number,
  positiveIsGood: boolean,
): "good" | "warn" | "flat" {
  if (Math.abs(value) < 0.01) return "flat";
  return value > 0 === positiveIsGood ? "good" : "warn";
}

function compareStablePublishSimulation(
  first: PublishSimulationResult,
  second: PublishSimulationResult,
): number {
  const firstScore =
    first.summary.terminalFailed * 1000 +
    first.summary.pending * 1000 +
    first.summary.failedAttempts * 20 +
    first.summary.pausedAccounts * 10 +
    first.summary.slowedAccounts * 5 +
    first.summary.rateLimitedMinutes;
  const secondScore =
    second.summary.terminalFailed * 1000 +
    second.summary.pending * 1000 +
    second.summary.failedAttempts * 20 +
    second.summary.pausedAccounts * 10 +
    second.summary.slowedAccounts * 5 +
    second.summary.rateLimitedMinutes;
  if (firstScore !== secondScore) return firstScore - secondScore;
  return second.summary.throughputPerHour - first.summary.throughputPerHour;
}

function compareFastPublishSimulation(
  first: PublishSimulationResult,
  second: PublishSimulationResult,
): number {
  if (second.summary.throughputPerHour !== first.summary.throughputPerHour) {
    return second.summary.throughputPerHour - first.summary.throughputPerHour;
  }
  return compareStablePublishSimulation(first, second);
}

type BudgetCostRow = {
  id: string;
  label: string;
  callsPerRun: number;
  unitCost: number;
  runCost: number;
};

type BudgetEstimate = {
  runsPerDay: number;
  callsPerRun: number;
  callsPerDay: number;
  callsPerMonth: number;
  articlesPerMonth: number;
  perRunCost: number;
  dailyCost: number;
  monthlyCost: number;
  budgetLimit: number;
  budgetUsedPercent: number;
  remainingBudget: number;
  status: "ok" | "warn" | "over";
  rows: BudgetCostRow[];
  warnings: string[];
};

type QueueReflowResult = {
  jobs: QueueJob[];
  updated: number;
  spacingMinutes: number;
  startAt: string;
};

type QueueValidationIssue = {
  severity: "error" | "warn";
  code: string;
  label: string;
  message: string;
  job: Pick<
    QueueJob,
    "id" | "title" | "spaceSlug" | "status" | "queueStatus" | "scheduledAt"
  >;
  account: Account | null;
};

type QueueValidation = {
  status: "pass" | "warn" | "fail";
  counts: {
    total: number;
    checked: number;
    scheduled: number;
    errors: number;
    warnings: number;
  };
  issues: QueueValidationIssue[];
  generatedAt: string;
};

type QueueSpaceRepair = {
  repaired: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    account: Account;
    from: string;
    to: string;
    message: string;
  }[];
  skipped: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    account?: Account;
    reason: string;
  }[];
  jobs: QueueJob[];
  validation: QueueValidation;
};

type QueueAttemptsRepair = {
  repaired: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    from: number;
    to: number;
    message: string;
  }[];
  jobs: QueueJob[];
  validation: QueueValidation;
};

type QueueAccountRepair = {
  repaired: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    from: string;
    to: string;
    message: string;
  }[];
  skipped: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    reason: string;
  }[];
  jobs: QueueJob[];
  validation: QueueValidation;
};

type QueueCoverRepair = {
  repaired: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    from: Status;
    to: Status;
    message: string;
  }[];
  jobs: QueueJob[];
  validation: QueueValidation;
};

type QueueCitationSummaryItem = {
  baseTitle: string;
  chunkTitle: string;
  score: number;
  health: string;
  label: string;
};

type QueueCitationRepair = {
  repaired: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    from: number;
    to: number;
    before?: QueueCitationSummaryItem[];
    after?: QueueCitationSummaryItem[];
    message: string;
  }[];
  skipped: {
    job: Pick<QueueJob, "id" | "title" | "spaceSlug" | "status" | "queueStatus">;
    reason: string;
  }[];
  jobs: QueueJob[];
  validation: QueueValidation;
};

type QueueBatchRepair = {
  repaired: {
    attempts: QueueAttemptsRepair["repaired"];
    accounts: QueueAccountRepair["repaired"];
    spaces: QueueSpaceRepair["repaired"];
    covers: QueueCoverRepair["repaired"];
    citations: QueueCitationRepair["repaired"];
  };
  skipped: {
    accounts: QueueAccountRepair["skipped"];
    spaces: QueueSpaceRepair["skipped"];
    citations: QueueCitationRepair["skipped"];
  };
  jobs: QueueJob[];
  validation: QueueValidation;
};

type QueueRepairAudit = {
  kind: "spaces" | "attempts" | "accounts" | "covers" | "citations" | "batch";
  label: string;
  generatedAt: string;
  repaired: {
    group: string;
    title: string;
    message: string;
    before?: QueueCitationSummaryItem[];
    after?: QueueCitationSummaryItem[];
  }[];
  skipped: {
    group: string;
    title: string;
    reason: string;
  }[];
};

type DiagnosticType =
  | "all"
  | "preflight"
  | "account"
  | "ai"
  | "source"
  | "queue"
  | "log";

type DiagnosticSeverity = "fail" | "warn";

type DiagnosticItem = {
  id: string;
  type: Exclude<DiagnosticType, "all">;
  severity: DiagnosticSeverity;
  title: string;
  detail: string;
  createdAt?: string;
  accountId?: string;
  aiProfileId?: string;
  aiSlot?: AiSlot;
  sourceId?: string;
  queueJobId?: string;
};

type DiagnosticsClearResult = {
  clearedPublishLog: number;
  clearedAutomationLog: number;
  publishLog: PublishLogEntry[];
  automationLog: AutomationLogEntry[];
  status: AutomationStatus;
};

type DashboardMetricTone = "ok" | "warn" | "error" | "info";

type DashboardMetricProps = {
  icon: ReactNode;
  label: string;
  value: string | number;
  detail: string;
  tone?: DashboardMetricTone;
};

type DashboardRisk = {
  id: string;
  tone: DashboardMetricTone;
  title: string;
  detail: string;
};

const STATUS_LABELS: Record<string, string> = {
  draft: "草稿",
  published: "已发布",
  scheduled: "已定时",
};

const STAGE_LABELS: Record<ContentStage, string> = {
  collected: "已采集",
  rewriting: "改写中",
  translated: "已翻译",
  image: "配图中",
  queued: "已入队",
};

const QUEUE_LABELS: Record<QueueStatus, string> = {
  ready: "待发布",
  publishing: "发布中",
  published: "已发布",
  failed: "失败",
};

const QUALITY_LABELS: Record<QualityStatus, string> = {
  pass: "质检通过",
  review: "建议复核",
  fail: "不达标",
};

const PREFLIGHT_LABELS: Record<PreflightStatus, string> = {
  pass: "通过",
  warn: "注意",
  fail: "阻塞",
};

const DIAGNOSTIC_TYPE_LABELS: Record<DiagnosticType, string> = {
  all: "全部",
  preflight: "预检",
  account: "账号",
  ai: "AI",
  source: "采集",
  queue: "队列",
  log: "日志",
};

const DIAGNOSTIC_FILTERS: DiagnosticType[] = [
  "all",
  "preflight",
  "account",
  "ai",
  "source",
  "queue",
  "log",
];

const TIMELINE_STATUS_LABELS: Record<AutomationTimelineStep["status"], string> = {
  pass: "完成",
  warn: "注意",
  fail: "失败",
  skipped: "跳过",
};

const TRANSLATION_MODE_LABELS: Record<TranslationMode, string> = {
  bilingual: "中英双语发布",
  zh_to_en: "中文 → 英文终稿",
  en_to_zh: "英文 → 中文终稿",
};

const SOURCE_TEMPLATE_CATEGORY_LABELS: Record<SourceTemplateCategory | "all", string> = {
  all: "全部模板",
  ai: "AI",
  tech: "科技",
  startup: "创业",
  finance: "财经",
  zh: "中文",
};

const SOURCE_TEMPLATE_CATEGORIES: Array<SourceTemplateCategory | "all"> = [
  "all",
  "ai",
  "tech",
  "startup",
  "finance",
  "zh",
];

const SOURCE_TEMPLATES: SourceTemplate[] = [
  {
    id: "openai-news",
    type: "rss",
    category: "ai",
    label: "OpenAI News",
    url: "https://openai.com/news/rss.xml",
    description: "OpenAI 官方新闻与产品动态。",
    tags: ["ai", "openai"],
    limit: 5,
  },
  {
    id: "openai-developers",
    type: "rss",
    category: "ai",
    label: "OpenAI Developers",
    url: "https://developers.openai.com/rss.xml",
    description: "OpenAI API、开发者工具和工程内容。",
    tags: ["ai", "openai", "developer"],
    limit: 5,
  },
  {
    id: "google-ai-blog",
    type: "rss",
    category: "ai",
    label: "Google AI Blog",
    url: "https://blog.google/technology/ai/rss/",
    description: "Google AI 产品、研究和行业观点。",
    tags: ["ai", "google"],
    limit: 5,
  },
  {
    id: "microsoft-research",
    type: "rss",
    category: "ai",
    label: "Microsoft Research",
    url: "https://www.microsoft.com/en-us/research/feed/",
    description: "微软研究院论文、产品研究和技术趋势。",
    tags: ["ai", "research", "microsoft"],
    limit: 5,
  },
  {
    id: "techcrunch-ai",
    type: "rss",
    category: "ai",
    label: "TechCrunch AI",
    url: "https://techcrunch.com/category/artificial-intelligence/feed/",
    description: "AI 公司、融资、产品和监管新闻。",
    tags: ["ai", "startup", "techcrunch"],
    limit: 5,
  },
  {
    id: "anthropic-news",
    type: "url",
    category: "ai",
    label: "Anthropic News",
    url: "https://www.anthropic.com/news",
    description: "Anthropic 官方新闻页；当前作为网页源采集。",
    tags: ["ai", "anthropic", "claude"],
    limit: 1,
  },
  {
    id: "hacker-news",
    type: "rss",
    category: "tech",
    label: "Hacker News",
    url: "https://news.ycombinator.com/rss",
    description: "技术社区高热链接，适合趋势扫描。",
    tags: ["tech", "hn", "trend"],
    limit: 8,
  },
  {
    id: "techcrunch",
    type: "rss",
    category: "tech",
    label: "TechCrunch",
    url: "https://techcrunch.com/feed/",
    description: "全球科技、创业、融资和产品新闻。",
    tags: ["tech", "startup", "business"],
    limit: 5,
  },
  {
    id: "the-verge",
    type: "rss",
    category: "tech",
    label: "The Verge",
    url: "https://www.theverge.com/rss/index.xml",
    description: "消费科技、平台和产品体验新闻。",
    tags: ["tech", "consumer"],
    limit: 5,
  },
  {
    id: "ars-technica",
    type: "rss",
    category: "tech",
    label: "Ars Technica",
    url: "https://feeds.arstechnica.com/arstechnica/index",
    description: "深度科技、科学和安全报道。",
    tags: ["tech", "science", "security"],
    limit: 5,
  },
  {
    id: "wired",
    type: "rss",
    category: "tech",
    label: "WIRED",
    url: "https://www.wired.com/feed/rss",
    description: "科技、商业、文化和前沿趋势。",
    tags: ["tech", "culture"],
    limit: 5,
  },
  {
    id: "yc-blog",
    type: "rss",
    category: "startup",
    label: "Y Combinator Blog",
    url: "https://www.ycombinator.com/blog/rss",
    description: "创业方法论、YC 公司和产品建设内容。",
    tags: ["startup", "yc"],
    limit: 5,
  },
  {
    id: "techcrunch-startups",
    type: "rss",
    category: "startup",
    label: "TechCrunch Startups",
    url: "https://techcrunch.com/category/startups/feed/",
    description: "创业公司、融资和早期市场动态。",
    tags: ["startup", "funding"],
    limit: 5,
  },
  {
    id: "cb-insights",
    type: "rss",
    category: "startup",
    label: "CB Insights Research",
    url: "https://www.cbinsights.com/research/feed/",
    description: "市场地图、行业研究和投融资观察。",
    tags: ["startup", "market", "research"],
    limit: 5,
  },
  {
    id: "fed-press",
    type: "rss",
    category: "finance",
    label: "Federal Reserve",
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
    description: "美联储官方新闻和政策发布。",
    tags: ["finance", "fed", "macro"],
    limit: 5,
  },
  {
    id: "sec-press",
    type: "rss",
    category: "finance",
    label: "SEC Press Releases",
    url: "https://www.sec.gov/news/pressreleases.rss",
    description: "美国 SEC 官方新闻稿和监管动作。",
    tags: ["finance", "sec", "regulation"],
    limit: 5,
  },
  {
    id: "cnbc-business",
    type: "rss",
    category: "finance",
    label: "CNBC Business",
    url: "https://www.cnbc.com/id/10001147/device/rss/rss.html",
    description: "商业新闻、公司和市场动态。",
    tags: ["finance", "business", "market"],
    limit: 5,
  },
  {
    id: "cnbc-markets",
    type: "rss",
    category: "finance",
    label: "CNBC Markets",
    url: "https://www.cnbc.com/id/10000664/device/rss/rss.html",
    description: "市场新闻、宏观和交易动态。",
    tags: ["finance", "market"],
    limit: 5,
  },
  {
    id: "wsj-markets",
    type: "rss",
    category: "finance",
    label: "WSJ Markets",
    url: "https://feeds.a.dj.com/rss/RSSMarketsMain.xml",
    description: "华尔街日报市场主线 RSS。",
    tags: ["finance", "market", "wsj"],
    limit: 5,
  },
  {
    id: "sspai",
    type: "rss",
    category: "zh",
    label: "少数派",
    url: "https://sspai.com/feed",
    description: "中文效率工具、消费科技和数字生活。",
    tags: ["中文", "tech", "productivity"],
    limit: 5,
  },
  {
    id: "tmtpost",
    type: "rss",
    category: "zh",
    label: "钛媒体",
    url: "https://www.tmtpost.com/rss.xml",
    description: "中文科技商业、产业和资本报道。",
    tags: ["中文", "tech", "business"],
    limit: 5,
  },
];

const DUPLICATE_LABELS: Record<DuplicateStatus, string> = {
  unique: "未重复",
  possible: "疑似重复",
  duplicate: "高相似重复",
};

const PRIORITY_LABELS: Record<PriorityStatus, string> = {
  high: "高优先级",
  medium: "可观察",
  low: "低优先级",
};

const AI_SLOT_LABELS: Record<AiSlot, string> = {
  collector: "采集筛选",
  rewriter: "改写",
  translator: "翻译",
  image: "图片封面",
  creator: "创建文章",
  publisher: "发布排队",
};

const API_COST_OPERATION_LABELS: Record<string, string> = {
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

const BUDGET_DOWNGRADE_ACTIONS: {
  id: BudgetDowngradeActionId;
  label: string;
  description: string;
}[] = [
  {
    id: "autoCoverImageEnabled",
    label: "关闭封面图",
    description: "先停图片生成，保留文字生产。",
  },
  {
    id: "autoImagePromptEnabled",
    label: "关闭封面提示",
    description: "不再调用图片提示词模型。",
  },
  {
    id: "publishBatchSize",
    label: "降低发布数",
    description: "减少本轮发布 API 调用。",
  },
  {
    id: "createBatchSize",
    label: "降低成稿数",
    description: "压低 AI 成稿和后续配套调用。",
  },
  {
    id: "publishEnabled",
    label: "暂停自动发布",
    description: "队列保留，先不继续发。",
  },
  {
    id: "createEnabled",
    label: "暂停自动成稿",
    description: "停止新增 AI 草稿。",
  },
  {
    id: "collectEnabled",
    label: "暂停定时采集",
    description: "停止读取采集源。",
  },
];

const DEFAULT_BUDGET_DOWNGRADE_ORDER = BUDGET_DOWNGRADE_ACTIONS.map(
  (action) => action.id,
);

const BUDGET_DOWNGRADE_PRESETS = [
  {
    id: "media_first",
    label: "先降封面",
    order: DEFAULT_BUDGET_DOWNGRADE_ORDER,
  },
  {
    id: "draft_first",
    label: "先降成稿",
    order: [
      "createBatchSize",
      "autoCoverImageEnabled",
      "autoImagePromptEnabled",
      "createEnabled",
      "publishBatchSize",
      "publishEnabled",
      "collectEnabled",
    ] satisfies BudgetDowngradeActionId[],
  },
  {
    id: "publish_first",
    label: "先停发布",
    order: [
      "publishBatchSize",
      "publishEnabled",
      "autoCoverImageEnabled",
      "autoImagePromptEnabled",
      "createBatchSize",
      "createEnabled",
      "collectEnabled",
    ] satisfies BudgetDowngradeActionId[],
  },
];

const AI_SLOT_ORDER: AiSlot[] = [
  "collector",
  "rewriter",
  "translator",
  "image",
  "creator",
  "publisher",
];

const ACTIVE_ACCOUNT_KEY = "gainbrief.publisher.activeAccount";
const API_BASE_KEY = "gainbrief.publisher.apiBase";
const LEGACY_ACCOUNTS_KEY = "gainbrief.publisher.accounts";
const LEGACY_CONTENT_KEY = "gainbrief.publisher.contentItems";
const LEGACY_QUEUE_KEY = "gainbrief.publisher.queueJobs";
const WORKSPACE_PAGE_KEY = "gainbrief.publisher.workspacePage";
const AUTOMATION_SECTION_KEY = "gainbrief.publisher.automationSection";
const PUBLISH_SIMULATION_BASELINE_KEY =
  "gainbrief.publisher.publishSimulationBaseline";
const WORKSPACE_PAGES = [
  "dashboard",
  "pipeline",
  "automation",
  "tasks",
  "channels",
  "knowledge",
  "publish",
  "settings",
] as const satisfies readonly WorkspacePage[];
const AUTOMATION_SECTIONS = [
  "worker",
  "budget",
  "alerts",
  "webhook",
] as const satisfies readonly AutomationSection[];
const WORKSPACE_PAGE_META: Record<
  WorkspacePage,
  { title: string; description: string; nav: string; detail: string; path: string }
> = {
  dashboard: {
    title: "中控看板",
    description: "集中看采集、成稿、队列、账号额度和风险提醒。",
    nav: "中控",
    detail: "状态 / 体检 / 诊断",
    path: "/dashboard",
  },
  pipeline: {
    title: "内容生产",
    description: "从采集素材到改写、翻译、封面、审核和发布队列。",
    nav: "生产",
    detail: "采集 / 改写 / 队列",
    path: "/pipeline",
  },
  automation: {
    title: "自动化策略",
    description: "配置 Worker、预算、节奏、降档、告警和 Webhook。",
    nav: "自动化",
    detail: "Worker / 预算 / Webhook",
    path: "/automation",
  },
  tasks: {
    title: "任务工程",
    description: "把采集、模型、提示词、审核和发布节奏保存成可复用任务。",
    nav: "任务",
    detail: "模板 / 实例 / 应用",
    path: "/tasks",
  },
  channels: {
    title: "分发渠道",
    description: "统一管理站点、Webhook、静态站和平台桥接出口。",
    nav: "渠道",
    detail: "站点 / 平台 / 静态",
    path: "/channels",
  },
  knowledge: {
    title: "知识库",
    description: "把采集素材沉淀为可复用知识资产和结构化切片。",
    nav: "知识",
    detail: "素材 / 切片 / RAG",
    path: "/knowledge",
  },
  publish: {
    title: "手动发布",
    description: "编辑文章、上传封面、同步文章列表和查看操作日志。",
    nav: "发布",
    detail: "编辑器 / 文章 / 日志",
    path: "/publish",
  },
  settings: {
    title: "连接配置",
    description: "管理 Gainbrief token、账号池和 6 个独立 AI API。",
    nav: "配置",
    detail: "账号 / AI / 空间",
    path: "/settings",
  },
};
const AUTOMATION_SECTION_META: Record<
  AutomationSection,
  { title: string; description: string; path: string }
> = {
  worker: {
    title: "Worker",
    description: "开关、节奏、采集源、预检和运行日志",
    path: "/automation/worker",
  },
  budget: {
    title: "预算",
    description: "成本估算、真实流水、降档和策略回滚",
    path: "/automation/budget",
  },
  alerts: {
    title: "告警",
    description: "规则阈值、异常收件箱和处理状态",
    path: "/automation/alerts",
  },
  webhook: {
    title: "Webhook",
    description: "通知渠道、Payload 模板、样例和投递历史",
    path: "/automation/webhook",
  },
};
const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";
const DEFAULT_OPENAI_MODEL = "gpt-5.5";
const DEFAULT_IMAGE_MODEL = "gpt-image-2";
const DEFAULT_CLAUDE_BASE = "https://api.anthropic.com/v1";
const DEFAULT_CLAUDE_MODEL = "claude-opus-4-7";
const CLAUDE_MODEL_PRESETS = [
  { label: "Opus 4.7", model: "claude-opus-4-7" },
  { label: "Sonnet 4.6", model: "claude-sonnet-4-6" },
  { label: "Haiku 4.5", model: "claude-haiku-4-5" },
];
const OPENAI_TEXT_MODEL_PRESETS = [
  { label: "GPT-5.5", model: "gpt-5.5" },
  { label: "GPT-5.4", model: "gpt-5.4" },
];
const OPENAI_IMAGE_MODEL_PRESETS = [
  { label: "GPT Image 2", model: "gpt-image-2" },
  { label: "GPT Image 1.5", model: "gpt-image-1.5" },
  { label: "GPT Image 1 mini", model: "gpt-image-1-mini" },
];
const DEFAULT_AUTOMATION_SETTINGS: AutomationSettings = {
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
  budgetAlertWebhookFieldEvent: "event",
  budgetAlertWebhookFieldTitle: "title",
  budgetAlertWebhookFieldMessage: "message",
  budgetAlertWebhookFieldSeverity: "severity",
  budgetAlertWebhookFieldTime: "generatedAt",
  budgetDowngradeOrder: DEFAULT_BUDGET_DOWNGRADE_ORDER,
  costCollectSourceUsd: 0,
  costCreateArticleUsd: 0.03,
  costImagePromptUsd: 0.01,
  costCoverImageUsd: 0.04,
  costPublishCallUsd: 0,
  maxAttempts: 3,
};

const initialBody =
  "写入正文，支持 Markdown。建议先发布 draft，确认封面、标签和 space 后再发布。";

function citationCoverageMinimum(settings: Pick<AutomationSettings, "minCitationSources">): number {
  return Math.min(
    6,
    Math.max(
      1,
      Math.round(
        Number(settings.minCitationSources) ||
          DEFAULT_AUTOMATION_SETTINGS.minCitationSources,
      ),
    ),
  );
}

function editorBodyValue(value: string): string {
  const trimmed = value.trim();
  return trimmed === initialBody ? "" : trimmed;
}

function contentTitleValue(item: ContentItem | null | undefined): string {
  return item?.draftTitle || item?.sourceTitle || "";
}

function contentBodyValue(item: ContentItem | null | undefined): string {
  return item?.draftBody || item?.sourceText || "";
}

function safeId(): string {
  if ("randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function splitTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,\n]/)
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  );
}

function joinTags(tags: string[] | undefined): string {
  return (tags ?? []).join(", ");
}

function normalizedSourceUrl(value: string): string {
  return value.trim().replace(/\/$/, "").toLowerCase();
}

function cssAttributeValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function accountHealthText(health?: AccountHealth): string {
  if (!health || health.failureStreak <= 0) return "";
  if (health.autoPaused && health.pauseUntil) {
    return `暂停到 ${formatTime(health.pauseUntil)}`;
  }
  if (health.tripped) {
    return `熔断 ${health.failureStreak}/${health.failureTripCount}`;
  }
  if (health.slowedDown && health.backoffUntil) {
    return `降速到 ${formatTime(health.backoffUntil)}`;
  }
  return `连续失败 ${health.failureStreak}/${health.failureTripCount}`;
}

function accountTestText(account: Account): string {
  if (!account.lastTestAt || !account.lastTestStatus) return "";
  const state = account.lastTestStatus === "success" ? "测试通过" : "测试失败";
  const spaces =
    account.lastTestStatus === "success" &&
    typeof account.lastTestSpacesCount === "number"
      ? ` · ${account.lastTestSpacesCount} spaces`
      : "";
  return `${state}${spaces} · ${formatTime(account.lastTestAt)}`;
}

function connectionStatusLabel(status?: string): string {
  if (status === "success") return "可用";
  if (status === "failed") return "失败";
  if (status === "warning") return "注意";
  if (status === "missing") return "未配置";
  return "未检测";
}

function connectionStatusTone(status?: string): string {
  if (status === "success") return "success";
  if (status === "failed") return "failed";
  if (status === "warning") return "warning";
  if (status === "missing") return "missing";
  return "idle";
}

function aiTestText(profile: AiSettings): string {
  if (!profile.lastTestAt || !profile.lastTestStatus) return "尚未检测";
  const latency =
    typeof profile.lastTestLatencyMs === "number"
      ? ` · ${profile.lastTestLatencyMs}ms`
      : "";
  return `${connectionStatusLabel(profile.lastTestStatus)} · ${formatTime(
    profile.lastTestAt,
  )}${latency}`;
}

function pickSpaceSlug(spaceList: Space[], current = ""): string {
  if (spaceList.length === 0) return current;
  if (current && spaceList.some((space) => space.slug === current)) return current;
  return spaceList.find((space) => space.slug === "general")?.slug ?? spaceList[0].slug;
}

function collectSourceHealthText(
  source: CollectSource,
  failureTripCount: number,
): string {
  const failureStreak = source.failureStreak ?? 0;
  if (failureStreak <= 0) return "";
  if (failureStreak >= failureTripCount) {
    return `熔断 ${failureStreak}/${failureTripCount}`;
  }
  return `连续失败 ${failureStreak}/${failureTripCount}`;
}

function toDatetimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return offsetDate.toISOString().slice(0, 16);
}

function datetimeLocalToIso(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

function isSameLocalDay(iso: string): boolean {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function isQueueJobDue(job: QueueJob, now = Date.now()): boolean {
  if (!job.scheduledAt) return true;
  const scheduledAt = new Date(job.scheduledAt).getTime();
  if (!Number.isFinite(scheduledAt)) return true;
  return scheduledAt <= now;
}

function isoMs(value?: string | null): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function msToIso(value: number): string {
  return new Date(value).toISOString();
}

function durationLabel(fromMs: number, toMs: number): string {
  const minutes = Math.max(0, Math.round((toMs - fromMs) / 60_000));
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

function moneyLabel(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  if (value >= 100) return `$${Math.round(value).toLocaleString()}`;
  return `$${value.toFixed(value >= 10 ? 1 : 2)}`;
}

function apiCostOperationLabel(operation: string): string {
  return API_COST_OPERATION_LABELS[operation] ?? operation.replace(/_/g, " ");
}

function apiCostStatusLabel(status: ApiCostLogEntry["status"]): string {
  return status === "failed" ? "失败" : "成功";
}

function normalizeBudgetDowngradeOrder(
  order?: readonly string[],
): BudgetDowngradeActionId[] {
  const valid = new Set(BUDGET_DOWNGRADE_ACTIONS.map((action) => action.id));
  const normalized: BudgetDowngradeActionId[] = [];
  for (const item of order ?? []) {
    if (!valid.has(item as BudgetDowngradeActionId)) continue;
    const actionId = item as BudgetDowngradeActionId;
    if (!normalized.includes(actionId)) normalized.push(actionId);
  }
  for (const actionId of DEFAULT_BUDGET_DOWNGRADE_ORDER) {
    if (!normalized.includes(actionId)) normalized.push(actionId);
  }
  return normalized;
}

function budgetDowngradeActionMeta(actionId: BudgetDowngradeActionId) {
  return (
    BUDGET_DOWNGRADE_ACTIONS.find((action) => action.id === actionId) ??
    BUDGET_DOWNGRADE_ACTIONS[0]
  );
}

function matchingBudgetDowngradePreset(order: readonly BudgetDowngradeActionId[]) {
  return (
    BUDGET_DOWNGRADE_PRESETS.find(
      (preset) =>
        preset.order.length === order.length &&
        preset.order.every((actionId, index) => actionId === order[index]),
    )?.id ?? "custom"
  );
}

function durationMsLabel(value?: number | null): string {
  if (!Number.isFinite(Number(value))) return "";
  const ms = Math.max(0, Math.round(Number(value)));
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1)}s`;
}

function budgetStatusLabel(status?: ApiBudgetStatus["status"]): string {
  if (status === "over") return "已超限";
  if (status === "warn") return "接近预算";
  if (status === "disabled") return "未设预算";
  return "预算正常";
}

function budgetAlertSeverityLabel(severity: BudgetAlertSeverity): string {
  if (severity === "critical") return "严重";
  if (severity === "warn") return "提醒";
  return "提示";
}

function budgetAlertSeverityRank(severity: BudgetAlertSeverity): number {
  if (severity === "critical") return 3;
  if (severity === "warn") return 2;
  return 1;
}

function budgetAlertStatusLabel(status: BudgetAlertStatus): string {
  if (status === "resolved") return "已处理";
  if (status === "read") return "已读";
  return "未读";
}

function budgetAlertSourceLabel(source: string): string {
  if (source === "task-repair-monitor") return "修复任务";
  if (source === "budget-monitor") return "预算监控";
  return source || "告警";
}

function budgetWebhookDeliveryStatusLabel(status: BudgetWebhookDeliveryStatus): string {
  if (status === "success") return "成功";
  if (status === "failed") return "失败";
  if (status === "skipped") return "跳过";
  return "等待";
}

function budgetWebhookDeliverySourceLabel(
  source: BudgetWebhookDeliverySourceFilter,
): string {
  if (source === "task_repair") return "修复任务";
  if (source === "test") return "测试";
  if (source === "budget") return "预算";
  return "全部";
}

function budgetWebhookDeliveryEventLabel(event: string): string {
  if (event === "budget_alert.created") return "新告警";
  if (event === "budget_alert.resolved") return "处理完成";
  if (event === "budget_alert.test") return "测试事件";
  if (event === "task_repair.overdue") return "修复逾期";
  if (event === "task_repair.repeated_snooze") return "反复延期";
  if (event === "task_repair.batch_ignored") return "批量忽略";
  return event;
}

function budgetWebhookFailureActionLabel(kind: string): string {
  if (kind === "missing_url") return "定位 URL";
  if (kind === "http_4xx") return "检查鉴权/字段";
  if (kind === "skipped") return "检查规则";
  if (["http_5xx", "timeout", "network", "unknown"].includes(kind)) {
    return "重试当前失败";
  }
  return "查看配置";
}

function budgetWebhookQualitySeverityLabel(severity: BudgetWebhookQualitySeverity): string {
  if (severity === "fail") return "需修复";
  if (severity === "warn") return "提醒";
  return "通过";
}

function budgetWebhookQualityTone(
  checks: BudgetWebhookQualityCheck[],
): BudgetWebhookQualitySeverity {
  if (checks.some((check) => check.severity === "fail")) return "fail";
  if (checks.some((check) => check.severity === "warn")) return "warn";
  return "pass";
}

function compactWebhookValue(value: string, fallback = "未设置"): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.length > 46 ? `${trimmed.slice(0, 43)}...` : trimmed;
}

function booleanSettingLabel(value: boolean): string {
  return value ? "开启" : "关闭";
}

function secretSettingLabel(value: string): string {
  return value.trim() ? "已设置" : "未设置";
}

function isValidWebhookUrl(value: string): boolean {
  const raw = value.trim();
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return Boolean(url.hostname) && ["http:", "https:"].includes(url.protocol);
  } catch {
    return false;
  }
}

function isValidWebhookFieldPath(value: string): boolean {
  const unsafeParts = new Set(["__proto__", "prototype", "constructor"]);
  const parts = value
    .trim()
    .split(".")
    .map((part) => part.trim());
  return (
    parts.length > 0 &&
    parts.length <= 5 &&
    parts.every(
      (part) =>
        part.length > 0 &&
        !unsafeParts.has(part) &&
        /^[\p{L}\p{N}_-]+$/u.test(part),
    )
  );
}

function budgetWebhookEventBlockedReason(
  settings: AutomationSettings,
  event: BudgetWebhookSampleEvent,
  severity: BudgetAlertSeverity,
): string {
  const webhookUrl = (settings.budgetAlertWebhookUrl ?? "").trim();
  const minSeverity =
    settings.budgetAlertWebhookMinSeverity ??
    DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookMinSeverity;
  if (!settings.budgetAlertWebhookEnabled) return "Webhook 未启用";
  if (!webhookUrl) return "未填写 URL";
  if (!isValidWebhookUrl(webhookUrl)) return "URL 格式异常";
  if (event === "budget_alert.resolved" && !settings.budgetAlertWebhookOnResolved) {
    return "处理完成推送未启用";
  }
  if (
    (event === "budget_alert.created" || event.startsWith("task_repair.")) &&
    budgetAlertSeverityRank(severity) < budgetAlertSeverityRank(minSeverity)
  ) {
    return `低于最小级别 ${budgetAlertSeverityLabel(minSeverity)}`;
  }
  return "";
}

function budgetWebhookPayloadTemplateLabel(
  template: BudgetWebhookPayloadTemplate,
): string {
  if (template === "slack") return "Slack";
  if (template === "feishu") return "飞书";
  if (template === "custom") return "自定义";
  return "默认 JSON";
}

function budgetWebhookSampleEventLabel(event: BudgetWebhookSampleEvent): string {
  if (event === "budget_alert.resolved") return "处理完成";
  if (event === "budget_alert.test") return "测试事件";
  if (event === "task_repair.overdue") return "修复逾期";
  if (event === "task_repair.repeated_snooze") return "反复延期";
  if (event === "task_repair.batch_ignored") return "批量忽略";
  return "新告警";
}

function budgetWebhookSamplePreset(event: BudgetWebhookSampleEvent) {
  if (event === "budget_alert.resolved") {
    return {
      severity: "info" as BudgetAlertSeverity,
      title: "Webhook 告警已处理",
      message: "成本异常已经处理完成，预算告警从收件箱归档。",
    };
  }
  if (event === "budget_alert.test") {
    return {
      severity: "warn" as BudgetAlertSeverity,
      title: "Webhook 测试告警",
      message: "这是一条手动测试推送，用于验证通知渠道、模板和字段映射。",
    };
  }
  if (event === "task_repair.overdue") {
    return {
      severity: "warn" as BudgetAlertSeverity,
      title: "修复任务已逾期",
      message: "2 个修复任务已超过 SLA，建议先批量接手或延期，并补充处理备注。",
    };
  }
  if (event === "task_repair.repeated_snooze") {
    return {
      severity: "critical" as BudgetAlertSeverity,
      title: "修复任务反复延期",
      message: "1 个修复任务已延期 2 次以上，建议升级处理、暂停相关策略或拆分问题。",
    };
  }
  if (event === "task_repair.batch_ignored") {
    return {
      severity: "info" as BudgetAlertSeverity,
      title: "修复任务已批量忽略",
      message: "今天有 3 个反复延期修复任务被批量忽略，建议确认备注里保留关闭依据。",
    };
  }
  return {
    severity: "warn" as BudgetAlertSeverity,
    title: "Webhook 新告警",
    message: "本月预算接近上限，建议检查 API 调用成本或执行降档策略。",
  };
}

function normalizeWorkspacePage(value: string | null): WorkspacePage {
  return WORKSPACE_PAGES.includes(value as WorkspacePage)
    ? (value as WorkspacePage)
    : "dashboard";
}

function normalizeAutomationSection(value: string | null): AutomationSection {
  return AUTOMATION_SECTIONS.includes(value as AutomationSection)
    ? (value as AutomationSection)
    : "worker";
}

function automationSectionFromPath(pathname: string): AutomationSection | null {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  if (normalizedPath === "/automation") return "worker";
  const section = AUTOMATION_SECTIONS.find(
    (candidate) => AUTOMATION_SECTION_META[candidate].path === normalizedPath,
  );
  return section ?? null;
}

function workspacePageFromPath(pathname: string): WorkspacePage | null {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";
  if (normalizedPath === "/") return "dashboard";
  if (
    normalizedPath === WORKSPACE_PAGE_META.automation.path ||
    normalizedPath.startsWith(`${WORKSPACE_PAGE_META.automation.path}/`)
  ) {
    return "automation";
  }
  const page = WORKSPACE_PAGES.find(
    (candidate) => WORKSPACE_PAGE_META[candidate].path === normalizedPath,
  );
  return page ?? null;
}

function initialWorkspacePage(): WorkspacePage {
  return (
    workspacePageFromPath(window.location.pathname) ??
    normalizeWorkspacePage(localStorage.getItem(WORKSPACE_PAGE_KEY))
  );
}

function initialAutomationSection(): AutomationSection {
  return (
    automationSectionFromPath(window.location.pathname) ??
    normalizeAutomationSection(localStorage.getItem(AUTOMATION_SECTION_KEY))
  );
}

function statusLabel(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

function publisherTaskStatusLabel(status: PublisherTaskStatus): string {
  if (status === "active") return "运行中";
  if (status === "paused") return "已暂停";
  return "草稿";
}

function publisherTaskKindLabel(kind: PublisherTaskKind): string {
  return kind === "template" ? "任务模板" : "任务实例";
}

function publisherTaskScopeLabel(scope: PublisherTaskPublishScope): string {
  if (scope === "draft_only") return "只产草稿";
  if (scope === "manual_review") return "审核后发布";
  return "发布到 Gainbrief";
}

function taskRepairStatusLabel(status?: TaskRepairStatus | string): string {
  if (status === "in_progress") return "处理中";
  if (status === "resolved") return "已解决";
  if (status === "ignored") return "已忽略";
  return "待处理";
}

function taskRepairBatchModeTitle(mode: TaskRepairBatchMode): string {
  if (mode === "start_open") return "批量接手待处理";
  if (mode === "snooze_overdue") return "批量延期逾期项";
  return "批量忽略反复延期";
}

function taskRepairBatchModeDetail(mode: TaskRepairBatchMode): string {
  if (mode === "start_open") return "把待处理修复任务标记为处理中，并留下批量接手记录。";
  if (mode === "snooze_overdue") return "给已逾期修复任务延长 24 小时 SLA，并累计延期次数。";
  return "把已反复延期的修复任务标记为忽略，避免继续占据未解决队列。";
}

function taskRepairRecommendation(task: PublisherTask): TaskRepairRecommendation {
  if (!task.repairSource) {
    return {
      tone: "info",
      title: "无需修复",
      detail: "这个任务没有复盘修复来源。",
    };
  }
  if (task.repairSource.status === "resolved") {
    return {
      tone: "ok",
      title: "建议复查归档",
      detail: "任务已解决，下一步可观察一轮 Worker 结果，再归档报告。",
    };
  }
  if (task.repairSource.status === "ignored") {
    return {
      tone: "info",
      title: "建议保留原因",
      detail: "任务已忽略，确保备注里说明忽略依据，便于后续审计。",
    };
  }
  if (isRepeatedSnoozeRepairTask(task)) {
    return {
      tone: "danger",
      title: "建议升级处理",
      detail: "该任务已反复延期，优先暂停相关策略、拆分问题或批量忽略。",
    };
  }
  if (isOverdueRepairTask(task)) {
    return {
      tone: "warn",
      title: "建议立即处理",
      detail: "该任务已超过 SLA，可先延期 24 小时并补充处理备注。",
    };
  }
  if (task.repairSource.status === "open") {
    return {
      tone: "info",
      title: "建议先接手",
      detail: "把任务标记为处理中，明确当前有人负责跟进。",
    };
  }
  return {
    tone: "ok",
    title: "建议补充复查",
    detail: "处理中任务建议补充本次动作和下次复查条件。",
  };
}

function isOpenRepairTask(task: PublisherTask): boolean {
  return Boolean(
    task.repairSource &&
      task.repairSource.status !== "resolved" &&
      task.repairSource.status !== "ignored",
  );
}

function taskRepairAgeHours(task: PublisherTask): number {
  const createdAt = Date.parse(task.repairSource?.createdAt || task.createdAt);
  if (!Number.isFinite(createdAt)) return 0;
  return Math.max(0, Math.floor((Date.now() - createdAt) / (60 * 60 * 1000)));
}

function taskRepairSlaHours(task: PublisherTask): number {
  return Math.max(1, Number(task.repairSource?.slaHours) || 24);
}

function isOverdueRepairTask(task: PublisherTask): boolean {
  return isOpenRepairTask(task) && taskRepairAgeHours(task) >= taskRepairSlaHours(task);
}

function isRepeatedSnoozeRepairTask(task: PublisherTask): boolean {
  return isOpenRepairTask(task) && (Number(task.repairSource?.snoozeCount) || 0) >= 2;
}

function taskRepairSlaLabel(task: PublisherTask): string {
  const ageHours = taskRepairAgeHours(task);
  const slaHours = taskRepairSlaHours(task);
  if (isOverdueRepairTask(task)) {
    return `SLA ${slaHours} 小时 · 已逾期 ${Math.max(1, ageHours - slaHours + 1)} 小时`;
  }
  return `SLA ${slaHours} 小时 · 剩余 ${Math.max(0, slaHours - ageHours)} 小时`;
}

function taskWorkflowSteps(task: PublisherTask): TaskWorkflowStep[] {
  const settings = task.settings;
  const enabledSources = settings.collectSources.filter((source) => source.enabled).length;
  const hasSlot = (slot: AiSlot) => task.modelSlots.includes(slot);
  return [
    {
      id: "collect",
      label: "采集",
      status: settings.collectEnabled && enabledSources > 0 ? "on" : "off",
      detail: `${enabledSources} 源 · 每源 ${settings.rssLimit}`,
    },
    {
      id: "screen",
      label: "筛选",
      status: hasSlot("collector") ? "on" : "manual",
      detail: `素材分 ≥ ${settings.minPriorityScore}`,
    },
    {
      id: "rewrite",
      label: "改写",
      status: hasSlot("rewriter") ? "on" : "manual",
      detail: "降相似度 / 保语义",
    },
    {
      id: "translate",
      label: "翻译",
      status: hasSlot("translator") ? "on" : "manual",
      detail: "中英 2-3 轮回译",
    },
    {
      id: "cover",
      label: "封面",
      status:
        settings.autoImagePromptEnabled || settings.autoCoverImageEnabled
          ? hasSlot("image")
            ? "on"
            : "manual"
          : "off",
      detail: settings.autoCoverImageEnabled ? "生成并上传" : "提示词",
    },
    {
      id: "create",
      label: "成稿",
      status: settings.createEnabled && hasSlot("creator") ? "on" : "manual",
      detail: `${settings.createBatchSize} 篇/轮 · ${STATUS_LABELS[settings.defaultPostStatus]}`,
    },
    {
      id: "queue",
      label: "入队",
      status: settings.enqueueCreated ? "on" : "manual",
      detail: publisherTaskScopeLabel(task.publishScope),
    },
    {
      id: "publish",
      label: "发布",
      status:
        settings.publishEnabled && task.publishScope !== "draft_only" && hasSlot("publisher")
          ? "on"
          : task.publishScope === "draft_only"
            ? "off"
            : "manual",
      detail: `${settings.publishBatchSize} 篇/轮 · ${settings.publishSpacingMinutes} 分`,
    },
  ];
}

function taskHealthChecks(task: PublisherTask): TaskHealthCheck[] {
  const settings = task.settings;
  const checks: TaskHealthCheck[] = [];
  const hasSlot = (slot: AiSlot) => task.modelSlots.includes(slot);
  const enabledSources = settings.collectSources.filter((source) => source.enabled).length;

  if (settings.collectEnabled && enabledSources === 0) {
    checks.push({
      id: "no-source",
      severity: "error",
      label: "缺采集源",
      detail: "启用采集但没有可用源，Worker 不会产生新素材。",
    });
  }
  if (!settings.collectEnabled) {
    checks.push({
      id: "collect-off",
      severity: "warn",
      label: "采集关闭",
      detail: "这个任务只能消费已有素材或手动导入内容。",
    });
  }
  if (settings.createEnabled && !hasSlot("creator")) {
    checks.push({
      id: "no-creator",
      severity: "error",
      label: "缺创建模型",
      detail: "自动成稿开启时必须保留“创建文章”模型槽。",
    });
  }
  if (!hasSlot("rewriter")) {
    checks.push({
      id: "no-rewriter",
      severity: "warn",
      label: "缺改写模型",
      detail: "任务不会自动做深度改写和相似度降低。",
    });
  }
  if (!hasSlot("translator")) {
    checks.push({
      id: "no-translator",
      severity: "warn",
      label: "缺翻译模型",
      detail: "中英 2-3 轮翻译需要手动处理。",
    });
  }
  if ((settings.autoImagePromptEnabled || settings.autoCoverImageEnabled) && !hasSlot("image")) {
    checks.push({
      id: "no-image",
      severity: "warn",
      label: "缺图片模型",
      detail: "封面提示词或封面图生成会变成人工步骤。",
    });
  }
  if (settings.publishEnabled && task.publishScope !== "draft_only" && !hasSlot("publisher")) {
    checks.push({
      id: "no-publisher",
      severity: "error",
      label: "缺发布模型",
      detail: "发布排队启用时建议保留发布策略模型槽。",
    });
  }
  if (
    !task.reviewRequired &&
    settings.publishEnabled &&
    settings.defaultPostStatus === "published"
  ) {
    checks.push({
      id: "no-review-published",
      severity: "warn",
      label: "无审核直发",
      detail: "已配置自动发布到 published，建议先压测或改为草稿。",
    });
  }

  return checks.length > 0
    ? checks.slice(0, 4)
    : [
        {
          id: "healthy",
          severity: "ok",
          label: "链路完整",
          detail: "关键模型槽、采集和发布节奏没有明显阻塞。",
        },
      ];
}

function distributionChannelTypeLabel(type: DistributionChannelType): string {
  if (type === "wordpress_rest") return "WordPress REST";
  if (type === "webhook") return "Webhook";
  if (type === "static_site") return "静态站";
  if (SOCIAL_DISTRIBUTION_CHANNEL_LABELS[type]) {
    return SOCIAL_DISTRIBUTION_CHANNEL_LABELS[type] ?? type;
  }
  return "Gainbrief";
}

function isSocialDistributionChannel(type: DistributionChannelType): boolean {
  return PLATFORM_DISTRIBUTION_CHANNEL_TYPES.includes(type);
}

function distributionChannelCreateName(type: DistributionChannelType): string {
  const label = distributionChannelTypeLabel(type);
  if (isSocialDistributionChannel(type)) return `${label} 发布桥接`;
  return label;
}

function distributionChannelEndpointLabel(type: DistributionChannelType): string {
  if (type === "wordpress_rest") return "wp-json Endpoint";
  if (type === "webhook") return "Webhook Endpoint";
  if (isSocialDistributionChannel(type)) return "桥接 Endpoint";
  return "Endpoint";
}

function distributionChannelDescription(type: DistributionChannelType): string {
  if (type === "gainbrief") return "默认通过 Gainbrief Publish API 发布文章。";
  if (type === "wordpress_rest") return "通过 WordPress REST API 和应用密码发布文章。";
  if (type === "webhook") return "把标准文章 payload 投递到自建 Worker 或自动化平台。";
  if (type === "static_site") return "生成静态页面、sitemap、llms.txt 和站点资源。";
  return (
    SOCIAL_DISTRIBUTION_CHANNEL_DESCRIPTIONS[type] ??
    "把平台化文章 payload 投递到外部桥接服务，桥接端负责平台凭据和发布限制。"
  );
}

function distributionChannelStatusLabel(status: DistributionChannelStatus): string {
  if (status === "active") return "启用";
  if (status === "paused") return "暂停";
  return "草稿";
}

function distributionStrategyStatusLabel(status: DistributionStrategyStatus): string {
  if (status === "active") return "启用";
  if (status === "paused") return "暂停";
  return "草稿";
}

function distributionChannelHealthLabel(status: DistributionChannelHealth): string {
  if (status === "success") return "健康";
  if (status === "warning") return "注意";
  if (status === "failed") return "失败";
  return "未检测";
}

function distributionDeliveryStatusLabel(status: DistributionDeliveryStatus): string {
  return status === "success" ? "成功" : "失败";
}

function capabilityFlag(value: boolean): string {
  return value ? "支持" : "不支持";
}

function distributionCapabilityItems(
  capability: DistributionCapability,
): Array<{ label: string; enabled: boolean }> {
  return [
    { label: "创建", enabled: capability.create },
    { label: "更新", enabled: capability.update },
    { label: "删除", enabled: capability.delete },
    { label: "封面", enabled: capability.cover },
    { label: "标签", enabled: capability.tags },
    { label: "账号轮换", enabled: capability.accountRotation },
    { label: "凭据", enabled: capability.credentials },
    { label: "Payload", enabled: capability.payloadOnly },
    { label: "本地导出", enabled: capability.localOutput },
  ];
}

function readinessLabel(readiness: ChannelReadiness): string {
  return readiness.ready ? "可用" : "阻塞";
}

function queueChannelLabel(job: Pick<QueueJob, "channelName" | "channelType">): string {
  return job.channelName || distributionChannelTypeLabel(job.channelType ?? "gainbrief");
}

function channelNeedsGainbriefAccount(channel?: Pick<DistributionChannel, "type"> | null): boolean {
  return !channel || channel.type === "gainbrief";
}

function knowledgeStatusLabel(status: KnowledgeStatus): string {
  return status === "archived" ? "已归档" : "可用";
}

function knowledgeSourceLabel(sourceType: KnowledgeSourceType): string {
  return sourceType === "content" ? "来自素材" : "手动资料";
}

function knowledgeRecallContextBlock(matches: KnowledgeRecallMatch[]): string {
  if (matches.length === 0) return "";
  return [
    "## 知识库召回上下文",
    ...matches.map((match, index) =>
      [
        `### ${index + 1}. ${match.baseTitle} / ${match.chunkTitle}`,
        `- 分类：${match.category || "未分类"}`,
        `- 标签：${match.tags.length > 0 ? match.tags.join(", ") : "无"}`,
        `- 相关度：${match.score} / 100（${match.scoreLabel}）`,
        `- 命中：${
          match.matchedTerms.length > 0 ? match.matchedTerms.join(", ") : "按最近资料兜底"
        }`,
        "",
        match.content.slice(0, 1200),
      ].join("\n"),
    ),
  ].join("\n\n");
}

function knowledgeCitationFromMatch(match: KnowledgeRecallMatch): KnowledgeCitation {
  return {
    id: match.id,
    baseId: match.baseId,
    chunkId: match.chunkId,
    baseTitle: match.baseTitle,
    chunkTitle: match.chunkTitle,
    sourceUrl: match.sourceUrl,
    category: match.category,
    tags: match.tags,
    score: match.score,
    scoreLabel: match.scoreLabel,
    matchedTerms: match.matchedTerms,
    tokenCount: match.tokenCount,
    contentPreview: match.content.slice(0, 180),
  };
}

function knowledgeReferenceMarkdown(citations: KnowledgeCitation[]): string {
  if (citations.length === 0) return "";
  return [
    "## 知识引用清单",
    ...citations.map((citation, index) =>
      [
        `${index + 1}. ${citation.baseTitle} / ${citation.chunkTitle}`,
        `   - 分类：${citation.category || "未分类"}`,
        `   - 相关度：${citation.score} / 100（${citation.scoreLabel}）`,
        `   - 命中：${
          citation.matchedTerms.length > 0 ? citation.matchedTerms.join(", ") : "无"
        }`,
        citation.sourceUrl ? `   - 来源：${citation.sourceUrl}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ].join("\n");
}

function knowledgeCitationDigest(citations: KnowledgeCitation[] = []): string {
  if (citations.length === 0) return "无知识引用";
  const names = Array.from(new Set(citations.map((item) => item.baseTitle).filter(Boolean)));
  const visible = names.slice(0, 2).join("、");
  const extra = citations.length > 2 ? ` 等 ${citations.length} 个切片` : "";
  return `${citations.length} 个引用：${visible || "未命名知识"}${extra}`;
}

function payloadKnowledgeCitations(citations: KnowledgeCitation[]): KnowledgeCitation[] {
  return citations.map((citation) => ({
    ...citation,
    tags: [...citation.tags],
    matchedTerms: [...citation.matchedTerms],
  }));
}

function stripKnowledgeContextFromBody(value: string): string {
  return value
    .replace(/\n*## 知识库召回上下文[\s\S]*$/u, "")
    .trim();
}

function hasKnowledgeContextLeak(value: string): boolean {
  return /##\s*知识库召回上下文|相关度：\d+\s*\/\s*100|命中：.+知识|structured_rule|hash\s+[a-f0-9]{8}/iu.test(
    value,
  );
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function defaultChannelEndpoint(type: DistributionChannelType): string {
  if (type === "gainbrief") return "https://gainbrief.com/api/v1";
  if (type === "wordpress_rest") return "https://example.com/wp-json";
  if (type === "webhook") return "https://example.com/webhook";
  return "";
}

function translationModeHelp(mode: TranslationMode, rounds: number): string {
  if (mode === "zh_to_en") {
    if (rounds === 1) return "第 1 轮：中文 → 英文。";
    if (rounds === 2) return "第 1 轮中文 → 英文，第 2 轮英文 → 中文回译校验。";
    return "第 1 轮中文 → 英文，第 2 轮英文 → 中文回译，第 3 轮中文 → 英文终稿。";
  }
  if (mode === "en_to_zh") {
    if (rounds === 1) return "第 1 轮：英文 → 中文。";
    if (rounds === 2) return "第 1 轮英文 → 中文，第 2 轮中文 → 英文回译校验。";
    return "第 1 轮英文 → 中文，第 2 轮中文 → 英文回译，第 3 轮英文 → 中文终稿。";
  }
  if (rounds === 1) return "生成中英双语发布版。";
  if (rounds === 2) return "中文 → 英文，再英文 → 中文回译校验，最后合成双语版。";
  return "中文 → 英文，英文 → 中文回译，再做英文自然化，最后合成双语版。";
}

function previewText(value: string, limit = 520): string {
  const text = value.trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).trim()}...`;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function qualityStatus(value: number): QualityStatus {
  if (value >= 78) return "pass";
  if (value >= 58) return "review";
  return "fail";
}

function prePublishStatusLabel(status: QualityStatus): string {
  if (status === "pass") return "通过";
  if (status === "review") return "复核";
  return "阻塞";
}

function prePublishStatusScore(status: QualityStatus): number {
  if (status === "pass") return 100;
  if (status === "review") return 62;
  return 18;
}

function cjkCount(value: string): number {
  return value.match(/[\u3400-\u9fff]/g)?.length ?? 0;
}

function latinWordCount(value: string): number {
  return value.match(/[A-Za-z][A-Za-z'-]*/g)?.length ?? 0;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function protectedTranslationTokens(value: string): string[] {
  const numbers = value.match(/\b\d+(?:[.,:/-]\d+)*(?:%|[a-z]{1,4})?\b/gi) ?? [];
  const acronyms = value.match(/\b[A-Z]{2,}\b/g) ?? [];
  const money = value.match(/[$€£¥]\s?\d+(?:[.,]\d+)*(?:\s?[A-Za-z]+)?/g) ?? [];
  return uniqueStrings([...numbers, ...acronyms, ...money]).slice(0, 18);
}

function keywordTagsFromText(value: string): string[] {
  const lower = value.toLowerCase();
  const rules: Array<[string, string[]]> = [
    ["ai", ["ai", "artificial intelligence", "model", "llm", "openai", "claude"]],
    ["tech", ["technology", "software", "developer", "platform", "product"]],
    ["startup", ["startup", "founder", "funding", "yc", "venture"]],
    ["finance", ["revenue", "market", "fed", "stock", "price", "inflation"]],
    ["business", ["business", "company", "growth", "strategy", "customer"]],
    ["policy", ["policy", "regulation", "government", "sec", "law"]],
    ["china", ["china", "chinese", "中文", "中国"]],
  ];
  return rules
    .filter(([, needles]) => needles.some((needle) => lower.includes(needle)))
    .map(([tag]) => tag)
    .slice(0, 4);
}

function titleFromText(value: string): string {
  const markdownHeading = value.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim();
  if (markdownHeading) return markdownHeading.slice(0, 88);
  const firstLine = value
    .split(/\n|。|！|？|\. /)
    .map((item) => item.trim())
    .find(Boolean);
  if (!firstLine) return "";
  return firstLine.length > 88 ? `${firstLine.slice(0, 85)}...` : firstLine;
}

function tokenCoverageScore(source: string, body: string): TranslationQualityMetric {
  const tokens = protectedTranslationTokens(source);
  if (tokens.length === 0) {
    return {
      id: "facts",
      label: "事实保留",
      value: 86,
      status: "pass",
      detail: "原文没有明显数字、金额或缩写锚点。",
    };
  }
  const lowerBody = body.toLowerCase();
  const hits = tokens.filter((token) => lowerBody.includes(token.toLowerCase())).length;
  const value = clampPercent(35 + (hits / tokens.length) * 65);
  return {
    id: "facts",
    label: "事实保留",
    value,
    status: qualityStatus(value),
    detail: `${hits}/${tokens.length} 个数字、金额或缩写锚点保留。`,
  };
}

function expectedTranslationLanguage(
  mode: TranslationMode,
  direction?: TranslationRound["direction"],
): "zh" | "en" | "bilingual" {
  if (!direction) {
    if (mode === "zh_to_en") return "en";
    if (mode === "en_to_zh") return "zh";
    return "bilingual";
  }
  if (
    direction === "zh_to_en" ||
    direction === "zh_to_en_check" ||
    direction === "en_refine"
  ) {
    return "en";
  }
  return "zh";
}

function languageMatchScore(
  body: string,
  expected: "zh" | "en" | "bilingual",
): TranslationQualityMetric {
  const compactLength = Math.max(1, body.replace(/\s/g, "").length);
  const cjkRatio = cjkCount(body) / compactLength;
  const latinWords = latinWordCount(body);
  const englishSignal = Math.min(1, latinWords / 18);
  const zhScore = clampPercent(cjkRatio >= 0.22 ? 94 : 38 + cjkRatio * 235);
  const enScore = clampPercent(englishSignal * 82 + (cjkRatio < 0.08 ? 14 : 0));
  const value =
    expected === "bilingual"
      ? clampPercent(Math.min(zhScore, enScore) + 6)
      : expected === "zh"
        ? zhScore
        : enScore;
  const targetText =
    expected === "bilingual" ? "中英双语" : expected === "zh" ? "中文" : "英文";
  return {
    id: "language",
    label: "语言匹配",
    value,
    status: qualityStatus(value),
    detail: `目标 ${targetText}，中文占比 ${Math.round(cjkRatio * 100)}%。`,
  };
}

function driftRiskScore(notes: string[]): TranslationQualityMetric {
  const text = notes.join(" ");
  const severeMatches = text.match(/漂移|缺失|错误|新增|不一致|确认|风险|口径/g)?.length ?? 0;
  const value = clampPercent(96 - notes.length * 9 - severeMatches * 7);
  return {
    id: "drift",
    label: "漂移风险",
    value,
    status: qualityStatus(value),
    detail:
      notes.length > 0
        ? `${notes.length} 条风险提示，${severeMatches} 个高风险词。`
        : "未返回语义漂移提示。",
  };
}

function completenessScore(
  source: string,
  body: string,
  expected: "zh" | "en" | "bilingual",
): TranslationQualityMetric {
  const sourceLength = Math.max(1, source.trim().length);
  const bodyLength = body.trim().length;
  const ratio = bodyLength / sourceLength;
  const ideal = expected === "bilingual" ? 1.6 : 0.9;
  const value = clampPercent(94 - Math.abs(Math.log(Math.max(0.08, ratio) / ideal)) * 36);
  return {
    id: "complete",
    label: "完整度",
    value,
    status: qualityStatus(value),
    detail: `正文长度约为原文 ${Math.round(ratio * 100)}%。`,
  };
}

function naturalnessScore(body: string, notes: string[]): TranslationQualityMetric {
  const sentences = body.split(/[。！？.!?\n]+/).map((item) => item.trim()).filter(Boolean);
  const longest = sentences.reduce((max, item) => Math.max(max, item.length), 0);
  const noteText = notes.join(" ");
  const awkwardPenalty = (noteText.match(/翻译腔|直译|生硬|不自然|冗长/g)?.length ?? 0) * 12;
  const lengthPenalty = body.trim().length < 80 ? 14 : 0;
  const longSentencePenalty = longest > 260 ? 12 : longest > 180 ? 6 : 0;
  const value = clampPercent(88 - awkwardPenalty - lengthPenalty - longSentencePenalty);
  return {
    id: "natural",
    label: "自然度",
    value,
    status: qualityStatus(value),
    detail:
      longest > 0
        ? `最长句约 ${longest} 字，${awkwardPenalty > 0 ? "有翻译腔提示。" : "未见明显翻译腔提示。"}`
        : "正文太短，需人工确认。",
  };
}

function evaluateTranslationCandidateQuality({
  label,
  title,
  body,
  tags,
  notes,
  source,
  mode,
  direction,
}: {
  label: string;
  title: string;
  body: string;
  tags: string[];
  notes: string[];
  source: string;
  mode: TranslationMode;
  direction?: TranslationRound["direction"];
}): Omit<TranslationQualityCandidate, "id" | "recommended"> {
  const expected = expectedTranslationLanguage(mode, direction);
  const metrics = [
    driftRiskScore(notes),
    tokenCoverageScore(source, body),
    languageMatchScore(body, expected),
    completenessScore(source, body, expected),
    naturalnessScore(body, notes),
  ];
  const score = clampPercent(
    metrics.find((metric) => metric.id === "drift")!.value * 0.28 +
      metrics.find((metric) => metric.id === "facts")!.value * 0.24 +
      metrics.find((metric) => metric.id === "language")!.value * 0.18 +
      metrics.find((metric) => metric.id === "complete")!.value * 0.16 +
      metrics.find((metric) => metric.id === "natural")!.value * 0.14,
  );
  const weakest = [...metrics].sort((a, b) => a.value - b.value)[0];
  return {
    label,
    title,
    score,
    status: qualityStatus(score),
    reason:
      weakest.status === "pass"
        ? "各项指标稳定，可优先采纳。"
        : `主要短板：${weakest.label} ${percentLabel(weakest.value)}。`,
    metrics,
    candidate: { title, body, tags },
  };
}

function stageLabel(value: ContentStage): string {
  return STAGE_LABELS[value] ?? value;
}

function percentLabel(value: number | undefined): string {
  return `${Math.round(value ?? 0)}%`;
}

function providerLabel(value: string): string {
  return value === "anthropic" ? "Claude" : "OpenAI 兼容";
}

function aiModelPresets(provider: string, slot: AiSlot): { label: string; model: string }[] {
  if (provider === "anthropic") return CLAUDE_MODEL_PRESETS;
  return slot === "image" ? OPENAI_IMAGE_MODEL_PRESETS : OPENAI_TEXT_MODEL_PRESETS;
}

function labelFromUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.hostname.replace(/^www\./, "");
  } catch {
    return "采集源";
  }
}

function collectSourcesFromSettings(settings: AutomationSettings): CollectSource[] {
  if (settings.collectSources.length > 0) {
    return settings.collectSources.map((source) => ({
      id: source.id || safeId(),
      type: source.type === "url" ? "url" : "rss",
      label: source.label || labelFromUrl(source.url),
      url: source.url,
      category: source.category || "",
      tags: source.tags ?? [],
      enabled: source.enabled !== false,
      limit: Number(source.limit) || settings.rssLimit || 5,
      createdAt: source.createdAt,
      lastRunAt: source.lastRunAt,
      lastRunStatus: source.lastRunStatus,
      lastRunMessage: source.lastRunMessage,
      lastCollected: source.lastCollected,
      lastSkipped: source.lastSkipped,
      failureStreak: source.failureStreak ?? 0,
      trippedAt: source.trippedAt ?? "",
      lastSuccessAt: source.lastSuccessAt ?? "",
    }));
  }
  return settings.rssSources.map((url) => ({
    id: safeId(),
    type: "rss",
    label: labelFromUrl(url),
    url,
    category: "",
    tags: settings.collectTags,
    enabled: true,
    limit: settings.rssLimit,
  }));
}

function activeProfileForSlot(
  profiles: AiSettings[],
  activeIds: Record<string, string>,
  slot: AiSlot,
): AiSettings | null {
  return (
    profiles.find((profile) => profile.id === activeIds[slot]) ??
    profiles.find((profile) => profile.slot === slot) ??
    null
  );
}

async function dataUrlToFile(dataUrl: string, filename: string): Promise<File> {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  return new File([blob], filename, { type: blob.type || "image/png" });
}

async function parseError(response: Response): Promise<string> {
  const text = await response.text();
  if (!text) return `${response.status} ${response.statusText}`;
  try {
    const json = JSON.parse(text) as { error?: string; message?: string };
    return json.error ?? json.message ?? text;
  } catch {
    return text;
  }
}

function QualityGate({ report }: { report?: QualityReport }) {
  if (!report) {
    return (
      <div className="quality-gate empty">
        <span>未质检</span>
        <small>刷新后会计算相似度、语义保真和发布完整度。</small>
      </div>
    );
  }
  return (
    <div className={`quality-gate ${report.status}`}>
      <div className="quality-head">
        <span>{QUALITY_LABELS[report.status]}</span>
        <small>{formatTime(report.updatedAt)}</small>
      </div>
      <div className="quality-meters" aria-label="内容质检评分">
        {report.checks.map((check) => (
          <div className={`quality-meter ${check.status}`} key={check.id}>
            <div>
              <span>{check.label}</span>
              <strong>{percentLabel(check.value)}</strong>
            </div>
            <div className="meter-track">
              <i style={{ width: `${Math.max(4, Math.min(100, check.value))}%` }} />
            </div>
            <small>
              目标 {check.target} · {check.detail}
            </small>
          </div>
        ))}
      </div>
      {report.geo ? (
        <div className={`geo-quality ${report.geo.status}`} aria-label="GEO 内容质检">
          <div className="geo-quality-head">
            <div>
              <strong>GEO 标准</strong>
              <span>
                {QUALITY_LABELS[report.geo.status]} · {report.geo.score}/100
              </span>
            </div>
            <small>
              Article {report.geo.structuredData.articleReady ? "ready" : "待补"} · FAQ{" "}
              {report.geo.structuredData.faqReady ? "ready" : "待补"}
            </small>
          </div>
          {report.geo.answerSummary ? (
            <p className="geo-answer-summary">{report.geo.answerSummary}</p>
          ) : null}
          <div className="geo-quality-grid">
            {report.geo.checks.slice(0, 6).map((check) => (
              <span className={check.status} key={check.id}>
                {check.label} {check.value}
              </span>
            ))}
          </div>
          {report.geo.entities.length > 0 ? (
            <div className="geo-entity-row">
              {report.geo.entities.slice(0, 6).map((entity) => (
                <span key={entity}>{entity}</span>
              ))}
            </div>
          ) : null}
          {report.geo.suggestions.length > 0 ? (
            <ul className="geo-suggestion-list">
              {report.geo.suggestions.slice(0, 3).map((suggestion) => (
                <li key={suggestion}>{suggestion}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PrePublishPanel({
  report,
  onFix,
}: {
  report: PrePublishReport;
  onFix: (checkId: string) => void;
}) {
  return (
    <div className={`prepublish-panel ${report.status}`} aria-label="发布前总质检">
      <div className="prepublish-head">
        <div>
          <strong>发布前总质检</strong>
          <span>
            {report.blockers} 阻塞 · {report.warnings} 复核 · {report.checks.length} 项检查
          </span>
        </div>
        <div className="prepublish-score">
          <strong>{report.score}</strong>
          <span>{prePublishStatusLabel(report.status)}</span>
        </div>
      </div>
      <div className="prepublish-grid">
        {report.checks.map((check) => (
          <div className={`prepublish-check ${check.status}`} key={check.id}>
            {check.status === "pass" ? (
              <CheckCircle2 size={16} />
            ) : check.status === "review" ? (
              <AlertTriangle size={16} />
            ) : (
              <ShieldCheck size={16} />
            )}
            <div>
              <span>{check.label}</span>
              <small>{check.detail}</small>
              {check.actionLabel ? (
                <button
                  className="prepublish-fix"
                  type="button"
                  onClick={() => onFix(check.id)}
                >
                  <Wand2 size={13} />
                  {check.actionLabel}
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const STRATEGY_PREVIEW_FIX_RULES: StrategyPreviewFix[] = [
  {
    action: "settings",
    label: "去账号配置",
    detail: "补 Gainbrief token、重置账号健康，或先同步账号 spaces。",
    codes: ["account_blocked", "space_cache_missing", "invalid_space"],
  },
  {
    action: "channels",
    label: "去渠道管理",
    detail: "补 endpoint、凭据、静态目录，或启用被暂停的分发渠道。",
    codes: [
      "channel_missing",
      "channel_inactive",
      "channel_endpoint_missing",
      "channel_static_path_missing",
      "channel_wordpress_auth_missing",
      "channel_delivery_unsupported",
      "preview_blocked",
    ],
  },
  {
    action: "draft",
    label: "改为草稿",
    detail: "缺封面时先转 draft 入队，补图后再切 published。",
    codes: ["missing_cover"],
  },
  {
    action: "space",
    label: "补默认空间",
    detail: "用默认 space slug 回填当前文章，再重新预演。",
    codes: ["missing_space"],
  },
  {
    action: "knowledge",
    label: "去知识库",
    detail: "重新召回或补齐多来源引用，避免引用失效。",
    codes: ["knowledge_citations_invalid", "knowledge_citations_narrow"],
  },
  {
    action: "schedule",
    label: "改为立即",
    detail: "清空排期时间，下一次预演按立即可发计算。",
    codes: ["scheduled"],
  },
];

function strategyPreviewFixes(preview: QueueBatchPreviewResult): StrategyPreviewFix[] {
  const issueCodes = new Set<string>();
  preview.skipped.forEach((item) => issueCodes.add(item.code));
  preview.planned.forEach((item) =>
    item.issues.forEach((issue) => issueCodes.add(issue.code)),
  );
  return STRATEGY_PREVIEW_FIX_RULES.map((rule) => ({
    ...rule,
    codes: rule.codes.filter((code) => issueCodes.has(code)),
  })).filter((rule) => rule.codes.length > 0);
}

function DistributionStrategyPreviewPanel({
  preview,
  onEnqueueUsable,
  onFix,
  busy,
}: {
  preview: QueueBatchPreviewResult | null;
  onEnqueueUsable?: () => void;
  onFix?: (action: StrategyPreviewFixAction) => void;
  busy?: boolean;
}) {
  if (!preview) return null;
  const usableCount = preview.planned.filter((item) => item.errorCount === 0).length;
  const blockedCount =
    preview.skipped.length + preview.planned.filter((item) => item.errorCount > 0).length;
  const fixes = strategyPreviewFixes(preview);
  return (
    <div className={`strategy-preview-panel ${preview.summary.status}`}>
      <div className="strategy-preview-head">
        <div>
          <strong>策略执行预演</strong>
          <span>
            {preview.strategy.name} · {formatTime(preview.generatedAt)}
          </span>
        </div>
        <div className="strategy-preview-actions">
          <div className="strategy-preview-status">
            {preview.summary.status === "pass"
              ? "可入队"
              : preview.summary.status === "warn"
                ? "需复核"
                : "有阻塞"}
          </div>
          {blockedCount > 0 && usableCount > 0 && onEnqueueUsable ? (
            <button
              className="button compact-button publish"
              type="button"
              onClick={onEnqueueUsable}
              disabled={busy}
            >
              {busy ? <Loader2 className="spin" size={14} /> : <Send size={14} />}
              只入队可用渠道
            </button>
          ) : null}
        </div>
      </div>
      <div className="strategy-preview-summary">
        <div>
          <span>目标</span>
          <strong>{preview.summary.targets}</strong>
        </div>
        <div>
          <span>将入队</span>
          <strong>{preview.summary.planned}</strong>
        </div>
        <div>
          <span>跳过</span>
          <strong>{preview.summary.skipped}</strong>
        </div>
        <div>
          <span>错误/提醒</span>
          <strong>
            {preview.summary.errors}/{preview.summary.warnings}
          </strong>
        </div>
        <div>
          <span>最早</span>
          <strong>
            {preview.summary.earliestAt ? formatTime(preview.summary.earliestAt) : "-"}
          </strong>
        </div>
        <div>
          <span>最晚</span>
          <strong>
            {preview.summary.latestAt ? formatTime(preview.summary.latestAt) : "-"}
          </strong>
        </div>
      </div>
      {preview.skipped.length > 0 ? (
        <div className="strategy-preview-skipped">
          {preview.skipped.map((item) => (
            <span key={`${item.channelId}-${item.code}`}>
              {item.channelName || item.channelId || "Gainbrief API"}：{item.message}
            </span>
          ))}
        </div>
      ) : null}
      {fixes.length > 0 && onFix ? (
        <div className="strategy-preview-fixes">
          {fixes.map((fix) => (
            <button
              className="strategy-preview-fix"
              type="button"
              key={fix.action}
              onClick={() => onFix(fix.action)}
            >
              <Wand2 size={13} />
              <span>{fix.label}</span>
              <small>{fix.detail}</small>
            </button>
          ))}
        </div>
      ) : null}
      <div className="strategy-preview-list">
        {preview.planned.length === 0 ? (
          <div className="empty-mini">没有可入队的渠道。</div>
        ) : (
          preview.planned.map((item) => (
            <article
              className={`strategy-preview-row ${
                item.errorCount > 0 ? "fail" : item.warningCount > 0 ? "warn" : "pass"
              }`}
              key={item.job.id}
            >
              <div>
                <strong>{item.job.channelName || "Gainbrief API"}</strong>
                <span>
                  {distributionChannelTypeLabel(item.job.channelType ?? "gainbrief")} ·{" "}
                  #{item.job.spaceSlug} · {statusLabel(item.job.status)}
                </span>
              </div>
              <small>
                {item.due ? "立即可发" : formatTime(item.plannedAt)}
                {item.errorCount > 0 || item.warningCount > 0
                  ? ` · ${item.errorCount} 错误 / ${item.warningCount} 提醒`
                  : ""}
              </small>
              {item.issues.length > 0 ? (
                <p>{item.issues.map((issue) => issue.message).join("；")}</p>
              ) : null}
            </article>
          ))
        )}
      </div>
    </div>
  );
}

function PriorityBadge({ report }: { report?: PriorityReport }) {
  if (!report) {
    return (
      <div className="priority-badge empty">
        <span>未评分</span>
      </div>
    );
  }
  const topReason =
    report.reasons[0] ?? report.checks.find((check) => check.value >= 60)?.detail ?? "等待人工判断。";
  return (
    <div className={`priority-badge ${report.status}`}>
      <span>{PRIORITY_LABELS[report.status]}</span>
      <strong>{report.score}</strong>
      <small>{topReason}</small>
    </div>
  );
}

function DuplicateBadge({ report }: { report?: DuplicateReport }) {
  if (!report || report.status === "unique") return null;
  const match = report.matches[0];
  return (
    <div className={`duplicate-badge ${report.status}`}>
      <span>{DUPLICATE_LABELS[report.status]}</span>
      <strong>{percentLabel(report.score)}</strong>
      <small>{match ? `近似：${match.title}` : "建议人工确认。"}</small>
    </div>
  );
}

function DashboardMetric({
  icon,
  label,
  value,
  detail,
  tone = "info",
}: DashboardMetricProps) {
  return (
    <div className={`dashboard-metric ${tone}`}>
      <div className="metric-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
    </div>
  );
}

export function App() {
  const [activePage, setActivePage] = useState<WorkspacePage>(() =>
    initialWorkspacePage(),
  );
  const [automationSection, setAutomationSection] = useState<AutomationSection>(() =>
    initialAutomationSection(),
  );
  const [apiBase, setApiBase] = useState(() =>
    localStorage.getItem(API_BASE_KEY) ?? DEFAULT_API_BASE,
  );
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountUsage, setAccountUsage] = useState<AccountUsage[]>([]);
  const [activeAccountId, setActiveAccountId] = useState(
    () => localStorage.getItem(ACTIVE_ACCOUNT_KEY) ?? "",
  );
  const [newAccountLabel, setNewAccountLabel] = useState("");
  const [newAccountToken, setNewAccountToken] = useState("");
  const [newAccountGroup, setNewAccountGroup] = useState("");
  const [newAccountDailyLimit, setNewAccountDailyLimit] = useState("20");
  const [newAccountCooldown, setNewAccountCooldown] = useState("0");
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [aiProfiles, setAiProfiles] = useState<AiSettings[]>([]);
  const [activeAiProfileIds, setActiveAiProfileIds] = useState<Record<string, string>>({});
  const [newAiLabel, setNewAiLabel] = useState("默认 AI");
  const [newAiSlot, setNewAiSlot] = useState<AiSlot>("rewriter");
  const [newAiProvider, setNewAiProvider] = useState("anthropic");
  const [newAiBaseUrl, setNewAiBaseUrl] = useState(DEFAULT_CLAUDE_BASE);
  const [newAiModel, setNewAiModel] = useState(DEFAULT_CLAUDE_MODEL);
  const [newAiKey, setNewAiKey] = useState("");
  const newAiModelPresetOptions = aiModelPresets(newAiProvider, newAiSlot);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [posts, setPosts] = useState<ApiPost[]>([]);
  const [contentItems, setContentItems] = useState<ContentItem[]>([]);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);
  const [publishLog, setPublishLog] = useState<PublishLogEntry[]>([]);
  const [publisherTasks, setPublisherTasks] = useState<PublisherTask[]>([]);
  const [taskApplications, setTaskApplications] = useState<TaskApplicationEntry[]>([]);
  const [taskApplyPreview, setTaskApplyPreview] = useState<TaskApplyPreview | null>(
    null,
  );
  const [taskExportJson, setTaskExportJson] = useState("");
  const [taskExportName, setTaskExportName] = useState("");
  const [taskImportJson, setTaskImportJson] = useState("");
  const [taskImportWarnings, setTaskImportWarnings] = useState<string[]>([]);
  const [taskVersions, setTaskVersions] = useState<TaskVersionEntry[]>([]);
  const [expandedTaskVersionId, setExpandedTaskVersionId] = useState("");
  const [expandedTaskMetricId, setExpandedTaskMetricId] = useState("");
  const [taskMetricsReport, setTaskMetricsReport] = useState<TaskMetricsReport | null>(
    null,
  );
  const [taskRunReports, setTaskRunReports] = useState<TaskRunReportArchiveEntry[]>([]);
  const [taskReportQuery, setTaskReportQuery] = useState("");
  const [taskReportTrend, setTaskReportTrend] = useState<TaskReportTrendFilter>("all");
  const [taskReportFailureOnly, setTaskReportFailureOnly] = useState(false);
  const [expandedTaskReportId, setExpandedTaskReportId] = useState("");
  const [taskListFilter, setTaskListFilter] = useState<TaskListFilter>("all");
  const [taskRepairAuditFilter, setTaskRepairAuditFilter] =
    useState<TaskRepairAuditFilter>("all");
  const [taskRepairBatchPreview, setTaskRepairBatchPreview] =
    useState<TaskRepairBatchPreview | null>(null);
  const [focusedTaskId, setFocusedTaskId] = useState("");
  const [repairNotesByTaskId, setRepairNotesByTaskId] = useState<Record<string, string>>(
    {},
  );
  const [taskSummary, setTaskSummary] = useState<TaskSummary>({
    total: 0,
    active: 0,
    paused: 0,
    templates: 0,
    repairTasks: 0,
    unresolvedRepairTasks: 0,
    overdueRepairTasks: 0,
    repeatedSnoozeRepairTasks: 0,
    resolvedRepairTasks: 0,
    withSources: 0,
  });
  const [newTaskName, setNewTaskName] = useState("Gainbrief 日更任务");
  const [newTaskDescription, setNewTaskDescription] = useState(
    "复用当前自动化策略：采集、成稿、封面、预算和发布节奏。",
  );
  const [newTaskKind, setNewTaskKind] = useState<PublisherTaskKind>("task");
  const [newTaskStatus, setNewTaskStatus] = useState<PublisherTaskStatus>("draft");
  const [newTaskTargetArticles, setNewTaskTargetArticles] = useState("30");
  const [newTaskPublishScope, setNewTaskPublishScope] =
    useState<PublisherTaskPublishScope>("gainbrief");
  const [newTaskReviewRequired, setNewTaskReviewRequired] = useState(true);
  const [newTaskModelSlots, setNewTaskModelSlots] = useState<AiSlot[]>([
    ...AI_SLOT_ORDER,
  ]);
  const [distributionChannels, setDistributionChannels] = useState<DistributionChannel[]>([]);
  const [channelSummary, setChannelSummary] = useState<DistributionChannelSummary>({
    total: 0,
    active: 0,
    gainbrief: 0,
    wordpress: 0,
    webhook: 0,
    staticSite: 0,
    social: 0,
    x: 0,
    wechatOfficial: 0,
    toutiao: 0,
    weibo: 0,
    xiaohongshu: 0,
    substack: 0,
    reddit: 0,
    healthy: 0,
    warnings: 0,
  });
  const [distributionDeliveries, setDistributionDeliveries] =
    useState<DistributionDeliveryLedger | null>(null);
  const [channelCapabilityMatrix, setChannelCapabilityMatrix] =
    useState<ChannelCapabilityMatrix | null>(null);
  const [queueDistributionMatrix, setQueueDistributionMatrix] =
    useState<QueueDistributionMatrix | null>(null);
  const [queueBatchPreview, setQueueBatchPreview] =
    useState<QueueBatchPreviewResult | null>(null);
  const [distributionStrategies, setDistributionStrategies] = useState<
    DistributionStrategy[]
  >([]);
  const [distributionStrategySummary, setDistributionStrategySummary] = useState<
    DistributionStrategyLibrary["summary"]
  >({
    total: 0,
    active: 0,
    paused: 0,
    draft: 0,
    uniqueChannels: 0,
  });
  const [selectedDistributionStrategyId, setSelectedDistributionStrategyId] =
    useState("");
  const [newStrategyName, setNewStrategyName] = useState("全渠道草稿分发");
  const [newStrategyDescription, setNewStrategyDescription] = useState(
    "把当前文章复制到选中的分发渠道，每个渠道生成一个队列任务。",
  );
  const [newStrategyStatus, setNewStrategyStatus] =
    useState<DistributionStrategyStatus>("active");
  const [newStrategyChannelIds, setNewStrategyChannelIds] = useState<string[]>([""]);
  const [newStrategySpace, setNewStrategySpace] = useState("general");
  const [newStrategyPostStatus, setNewStrategyPostStatus] = useState<Status>("draft");
  const [newStrategyAccountGroup, setNewStrategyAccountGroup] = useState("");
  const [newStrategyStartDelay, setNewStrategyStartDelay] = useState("0");
  const [newStrategySpacing, setNewStrategySpacing] = useState("10");
  const [newChannelType, setNewChannelType] =
    useState<DistributionChannelType>("gainbrief");
  const [newChannelName, setNewChannelName] = useState("Gainbrief 主站");
  const [newChannelDescription, setNewChannelDescription] =
    useState("默认通过 Gainbrief Publish API 发布文章。");
  const [newChannelEndpoint, setNewChannelEndpoint] = useState(
    defaultChannelEndpoint("gainbrief"),
  );
  const [newChannelStatus, setNewChannelStatus] =
    useState<DistributionChannelStatus>("draft");
  const [newChannelSpace, setNewChannelSpace] = useState("general");
  const [newChannelStaticPath, setNewChannelStaticPath] =
    useState("data/static-sites/main");
  const [newChannelWordpressUsername, setNewChannelWordpressUsername] =
    useState("");
  const [newChannelWordpressPassword, setNewChannelWordpressPassword] =
    useState("");
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [knowledgeSummary, setKnowledgeSummary] = useState<KnowledgeSummary>({
    total: 0,
    active: 0,
    archived: 0,
    chunks: 0,
    tokens: 0,
    linkedContent: 0,
  });
  const [newKnowledgeTitle, setNewKnowledgeTitle] = useState("市场观察知识");
  const [newKnowledgeDescription, setNewKnowledgeDescription] = useState(
    "沉淀可复用素材，供后续改写、翻译和成稿引用。",
  );
  const [newKnowledgeSourceId, setNewKnowledgeSourceId] = useState("");
  const [newKnowledgeContent, setNewKnowledgeContent] = useState(
    "粘贴一段可验证的资料、FAQ、产品说明或行业观察。保存后系统会自动切片，后续可以接 embedding/RAG 召回。",
  );
  const [newKnowledgeCategory, setNewKnowledgeCategory] = useState("素材库");
  const [newKnowledgeTags, setNewKnowledgeTags] = useState("knowledge, reusable");
  const [knowledgeQuery, setKnowledgeQuery] = useState("");
  const [knowledgeRecallQuery, setKnowledgeRecallQuery] = useState(
    "知识库 RAG 任务 分发 成稿",
  );
  const [knowledgeRecallLimit, setKnowledgeRecallLimit] = useState("5");
  const [knowledgeRecallPerBaseLimit, setKnowledgeRecallPerBaseLimit] = useState("1");
  const [knowledgeRecallResult, setKnowledgeRecallResult] =
    useState<KnowledgeRecallResult | null>(null);
  const [selectedKnowledgeMatchIds, setSelectedKnowledgeMatchIds] = useState<string[]>(
    [],
  );
  const [knowledgeAutoCreateEnabled, setKnowledgeAutoCreateEnabled] = useState(true);
  const [composerKnowledgeCitations, setComposerKnowledgeCitations] = useState<
    KnowledgeCitation[]
  >([]);
  const [citationDrawer, setCitationDrawer] = useState<CitationDrawerState | null>(null);
  const [knowledgeFocus, setKnowledgeFocus] = useState<KnowledgeFocusState | null>(null);
  const [automationSettings, setAutomationSettings] = useState<AutomationSettings>(
    DEFAULT_AUTOMATION_SETTINGS,
  );
  const [savedAutomationSettings, setSavedAutomationSettings] =
    useState<AutomationSettings>(DEFAULT_AUTOMATION_SETTINGS);
  const minCitationSources = citationCoverageMinimum(automationSettings);
  const [automationRuntime, setAutomationRuntime] = useState<AutomationRuntime>({
    running: false,
    lastRunAt: null,
    nextRunAt: null,
  });
  const [automationQueue, setAutomationQueue] = useState<AutomationQueueStats>({
    ready: 0,
    retryable: 0,
    failed: 0,
  });
  const [automationLog, setAutomationLog] = useState<AutomationLogEntry[]>([]);
  const [collectSourceRunHistory, setCollectSourceRunHistory] =
    useState<CollectSourceRunHistory>({
      entries: [],
      summary: [],
      trend: [],
      reasons: [],
      recommendations: [],
    });
  const [automationPreflight, setAutomationPreflight] = useState<AutomationPreflight | null>(
    null,
  );
  const [budgetDowngrade, setBudgetDowngrade] = useState<BudgetDowngradeResult | null>(
    null,
  );
  const [budgetDowngradePreview, setBudgetDowngradePreview] =
    useState<BudgetDowngradeResult | null>(null);
  const [budgetStrategyHistory, setBudgetStrategyHistory] = useState<
    BudgetStrategyHistoryEntry[]
  >([]);
  const [expandedBudgetStrategyId, setExpandedBudgetStrategyId] = useState("");
  const [apiCostLedger, setApiCostLedger] = useState<ApiCostLedger | null>(null);
  const [budgetAlertInbox, setBudgetAlertInbox] = useState<BudgetAlertInbox | null>(null);
  const [budgetWebhookDeliveries, setBudgetWebhookDeliveries] =
    useState<BudgetWebhookDeliveryLedger | null>(null);
  const [budgetWebhookDebug, setBudgetWebhookDebug] =
    useState<BudgetWebhookDebugLog | null>(null);
  const [budgetWebhookDeliveryFilter, setBudgetWebhookDeliveryFilter] =
    useState<BudgetWebhookDeliverySourceFilter>("all");
  const [budgetWebhookPreview, setBudgetWebhookPreview] =
    useState<BudgetWebhookPayloadPreview | null>(null);
  const [budgetWebhookSampleEvent, setBudgetWebhookSampleEvent] =
    useState<BudgetWebhookSampleEvent>("budget_alert.created");
  const [budgetWebhookSampleSeverity, setBudgetWebhookSampleSeverity] =
    useState<BudgetAlertSeverity>(() => budgetWebhookSamplePreset("budget_alert.created").severity);
  const [budgetWebhookSampleTitle, setBudgetWebhookSampleTitle] = useState(
    () => budgetWebhookSamplePreset("budget_alert.created").title,
  );
  const [budgetWebhookSampleMessage, setBudgetWebhookSampleMessage] = useState(
    () => budgetWebhookSamplePreset("budget_alert.created").message,
  );
  const [automationBudget, setAutomationBudget] = useState<ApiBudgetStatus | null>(null);
  const [simulationAccountCount, setSimulationAccountCount] = useState("6");
  const [simulationJobCount, setSimulationJobCount] = useState("48");
  const [simulationDailyLimit, setSimulationDailyLimit] = useState("12");
  const [simulationCooldownMinutes, setSimulationCooldownMinutes] = useState("15");
  const [simulationFailureRate, setSimulationFailureRate] = useState("12");
  const [simulationSeed, setSimulationSeed] = useState("gainbrief-sim");
  const [publishSimulation, setPublishSimulation] =
    useState<PublishSimulationResult | null>(null);
  const [publishSimulationHistory, setPublishSimulationHistory] = useState<
    PublishSimulationResult[]
  >([]);
  const [publishSimulationBaselineId, setPublishSimulationBaselineId] = useState(
    () => localStorage.getItem(PUBLISH_SIMULATION_BASELINE_KEY) ?? "",
  );
  const [pendingSimulationTune, setPendingSimulationTune] =
    useState<PendingSimulationTune | null>(null);
  const [automationTags, setAutomationTags] = useState("auto");
  const [newSourceType, setNewSourceType] = useState<CollectSource["type"]>("rss");
  const [newSourceLabel, setNewSourceLabel] = useState("");
  const [newSourceUrl, setNewSourceUrl] = useState("");
  const [newSourceCategory, setNewSourceCategory] = useState("");
  const [newSourceTags, setNewSourceTags] = useState("auto");
  const [newSourceLimit, setNewSourceLimit] = useState("5");
  const [sourceTemplateCategory, setSourceTemplateCategory] =
    useState<SourceTemplateCategory | "all">("all");
  const [queueChannelId, setQueueChannelId] = useState("");
  const [autoAssignAccount, setAutoAssignAccount] = useState(true);
  const [queueAccountGroup, setQueueAccountGroup] = useState("");
  const [queueScheduledAt, setQueueScheduledAt] = useState("");
  const [queueSearch, setQueueSearch] = useState("");
  const [queueStatusFilter, setQueueStatusFilter] = useState<QueueFilterStatus>("all");
  const [queueAssignmentFilter, setQueueAssignmentFilter] =
    useState<QueueFilterAssignment>("all");
  const [diagnosticFilter, setDiagnosticFilter] = useState<DiagnosticType>("all");
  const [editingQueueJobId, setEditingQueueJobId] = useState<string | null>(null);
  const [queueEditTitle, setQueueEditTitle] = useState("");
  const [queueEditBody, setQueueEditBody] = useState("");
  const [queueEditSpaceSlug, setQueueEditSpaceSlug] = useState("general");
  const [queueEditTags, setQueueEditTags] = useState("");
  const [queueEditStatus, setQueueEditStatus] = useState<Status>("draft");
  const [queueEditAutoAssign, setQueueEditAutoAssign] = useState(true);
  const [queueEditAccountId, setQueueEditAccountId] = useState("");
  const [queueEditAccountGroup, setQueueEditAccountGroup] = useState("");
  const [queueEditChannelId, setQueueEditChannelId] = useState("");
  const [queueEditScheduledAt, setQueueEditScheduledAt] = useState("");
  const [queuePreview, setQueuePreview] = useState<QueuePreview | null>(null);
  const [queueValidation, setQueueValidation] = useState<QueueValidation | null>(null);
  const [queueRepairAudit, setQueueRepairAudit] = useState<QueueRepairAudit | null>(
    null,
  );
  const [promptSkills, setPromptSkills] = useState<PromptSkill[]>([]);
  const [selectedPromptSkillId, setSelectedPromptSkillId] = useState("");
  const [skillImportUrl, setSkillImportUrl] = useState("");
  const [selectedContentId, setSelectedContentId] = useState<string | null>(
    null,
  );
  const [sourceTitle, setSourceTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [sourceType, setSourceType] = useState("热点/链接");
  const [sourceTags, setSourceTags] = useState("industry, trend");
  const [collectUrl, setCollectUrl] = useState("");
  const [rssLimit, setRssLimit] = useState("5");
  const [materialSearch, setMaterialSearch] = useState("");
  const [materialStageFilter, setMaterialStageFilter] =
    useState<ContentFilterStage>("all");
  const [materialPriorityFilter, setMaterialPriorityFilter] =
    useState<ContentFilterPriority>("all");
  const [materialDuplicateFilter, setMaterialDuplicateFilter] =
    useState<ContentFilterDuplicate>("all");
  const [rewritePrompt, setRewritePrompt] = useState("");
  const [translationPrompt, setTranslationPrompt] = useState("");
  const [translationRounds, setTranslationRounds] = useState(2);
  const [translationMode, setTranslationMode] = useState<TranslationMode>("bilingual");
  const [translationRoundResults, setTranslationRoundResults] = useState<
    TranslationRound[]
  >([]);
  const [translationFinalResult, setTranslationFinalResult] = useState<AiResult | null>(
    null,
  );
  const [translationRunMeta, setTranslationRunMeta] = useState<TranslationRunMeta | null>(
    null,
  );
  const [imagePrompt, setImagePrompt] = useState("");
  const [postFilter, setPostFilter] = useState<PostFilter>("draft");
  const [postSearch, setPostSearch] = useState("");
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(initialBody);
  const [spaceSlug, setSpaceSlug] = useState("general");
  const [status, setStatus] = useState<Status>("draft");
  const [tags, setTags] = useState("api-test");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [scheduleNow, setScheduleNow] = useState(() => Date.now());
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: safeId(),
      time: new Date().toISOString(),
      tone: "info",
      message: "就绪。添加 Gainbrief token，加载空间后即可发布。",
    },
  ]);

  const activeAccount = useMemo(
    () => accounts.find((account) => account.id === activeAccountId) ?? null,
    [accounts, activeAccountId],
  );
  const activeSpaces = useMemo(
    () => (spaces.length > 0 ? spaces : activeAccount?.spaces ?? []),
    [activeAccount?.spaces, spaces],
  );
  const publishSimulationHistorySummary = useMemo(() => {
    const entries = publishSimulationHistory.filter((entry) => entry.summary && entry.options);
    return {
      fastest: entries.length > 0 ? [...entries].sort(compareFastPublishSimulation)[0] : null,
      latest:
        entries.length > 0
          ? [...entries].sort(
              (first, second) =>
                publishSimulationRunTime(second) - publishSimulationRunTime(first),
            )[0]
          : null,
      stable: entries.length > 0 ? [...entries].sort(compareStablePublishSimulation)[0] : null,
    };
  }, [publishSimulationHistory]);
  const publishSimulationBaseline = useMemo(
    () =>
      publishSimulationHistory.find(
        (entry) => publishSimulationEntryId(entry) === publishSimulationBaselineId,
      ) ?? null,
    [publishSimulationBaselineId, publishSimulationHistory],
  );
  const publishSimulationBaselineMetrics = useMemo(() => {
    if (!publishSimulation || !publishSimulationBaseline) return [];
    const throughputDelta =
      publishSimulation.summary.throughputPerHour -
      publishSimulationBaseline.summary.throughputPerHour;
    const failedDelta =
      publishSimulation.summary.terminalFailed -
      publishSimulationBaseline.summary.terminalFailed;
    const minutesDelta =
      publishSimulation.summary.totalMinutes -
      publishSimulationBaseline.summary.totalMinutes;
    const pendingDelta =
      publishSimulation.summary.pending - publishSimulationBaseline.summary.pending;
    return [
      {
        id: "throughput",
        label: "吞吐变化",
        value: formatPublishSimulationDelta(throughputDelta, " 条/小时"),
        detail: `${publishSimulationBaseline.summary.throughputPerHour} → ${publishSimulation.summary.throughputPerHour}`,
        tone: publishSimulationDeltaTone(throughputDelta, true),
      },
      {
        id: "failed",
        label: "终态失败",
        value: formatPublishSimulationDelta(failedDelta, " 条"),
        detail: `${publishSimulationBaseline.summary.terminalFailed} → ${publishSimulation.summary.terminalFailed}`,
        tone: publishSimulationDeltaTone(failedDelta, false),
      },
      {
        id: "minutes",
        label: "总耗时",
        value: formatPublishSimulationDelta(minutesDelta, " 分"),
        detail: `${publishSimulationBaseline.summary.totalMinutes} → ${publishSimulation.summary.totalMinutes}`,
        tone: publishSimulationDeltaTone(minutesDelta, false),
      },
      {
        id: "pending",
        label: "剩余待发",
        value: formatPublishSimulationDelta(pendingDelta, " 条"),
        detail: `${publishSimulationBaseline.summary.pending} → ${publishSimulation.summary.pending}`,
        tone: publishSimulationDeltaTone(pendingDelta, false),
      },
    ];
  }, [publishSimulation, publishSimulationBaseline]);
  const publishSimulationBaselineVerdict = useMemo(() => {
    if (!publishSimulation || !publishSimulationBaseline) return null;
    const throughputDelta =
      publishSimulation.summary.throughputPerHour -
      publishSimulationBaseline.summary.throughputPerHour;
    const failedDelta =
      publishSimulation.summary.terminalFailed -
      publishSimulationBaseline.summary.terminalFailed;
    const pendingDelta =
      publishSimulation.summary.pending - publishSimulationBaseline.summary.pending;
    const minutesDelta =
      publishSimulation.summary.totalMinutes -
      publishSimulationBaseline.summary.totalMinutes;
    if (
      failedDelta > 0 ||
      pendingDelta > 0 ||
      throughputDelta <= -5 ||
      minutesDelta >= 30
    ) {
      return {
        tone: "warn",
        title: "当前策略弱于基线",
        detail: "失败、积压、吞吐或耗时已经退化，建议先载入基线参数复跑确认。",
      };
    }
    if (
      failedDelta < 0 ||
      pendingDelta < 0 ||
      throughputDelta > 0 ||
      minutesDelta < 0
    ) {
      return {
        tone: "good",
        title: "当前策略优于基线",
        detail: "可以把当前结果设为新基线，后续继续用它做发布节奏回归检查。",
      };
    }
    return {
      tone: "flat",
      title: "当前策略与基线持平",
      detail: "没有明显退化，可以继续提高任务量或失败率做压力测试。",
    };
  }, [publishSimulation, publishSimulationBaseline]);
  const queueChannelOptions = useMemo(
    () => [
      {
        id: "",
        type: "gainbrief" as DistributionChannelType,
        status: "active" as DistributionChannelStatus,
        name: "Gainbrief API",
      },
      ...distributionChannels.filter((channel) => channel.status === "active"),
    ],
    [distributionChannels],
  );
  const selectedQueueChannel = useMemo(
    () =>
      queueChannelOptions.find((channel) => channel.id === queueChannelId) ??
      queueChannelOptions[0],
    [queueChannelId, queueChannelOptions],
  );
  const selectedQueueChannelNeedsAccount = channelNeedsGainbriefAccount(selectedQueueChannel);
  const activeDistributionStrategies = useMemo(
    () =>
      distributionStrategies.filter(
        (strategy) =>
          strategy.status === "active" &&
          strategy.channelIds.some((channelId) =>
            queueChannelOptions.some((channel) => channel.id === channelId),
          ),
      ),
    [distributionStrategies, queueChannelOptions],
  );
  const selectedDistributionStrategy = useMemo(
    () =>
      activeDistributionStrategies.find(
        (strategy) => strategy.id === selectedDistributionStrategyId,
      ) ??
      activeDistributionStrategies[0] ??
      null,
    [activeDistributionStrategies, selectedDistributionStrategyId],
  );
  const usageByAccountId = useMemo(
    () => new Map(accountUsage.map((item) => [item.account.id, item])),
    [accountUsage],
  );
  const accountGroups = useMemo(
    () =>
      Array.from(
        new Set(accounts.map((account) => account.group?.trim()).filter(Boolean)),
      ) as string[],
    [accounts],
  );
  const nextRotationUsage = useMemo(() => {
    const group = queueAccountGroup.trim();
    const scoped = group
      ? accountUsage.filter((item) => item.account.group === group)
      : accountUsage;
    const roundPool = scoped.filter(
      (item) => item.enabled !== false && item.remainingToday > 0,
    );
    if (roundPool.length === 0) return null;
    const currentRoundUse = Math.min(...roundPool.map((item) => item.usedToday));
    const available = roundPool
      .filter((item) => item.usedToday === currentRoundUse && item.available)
      .sort((a, b) => {
        const lastA = a.lastPublishedAt ? new Date(a.lastPublishedAt).getTime() : 0;
        const lastB = b.lastPublishedAt ? new Date(b.lastPublishedAt).getTime() : 0;
        return lastA - lastB || a.account.createdAt.localeCompare(b.account.createdAt);
      });
    return available[0] ?? null;
  }, [accountUsage, queueAccountGroup]);
  const queueRotationOverview = useMemo(() => {
    const group = queueAccountGroup.trim();
    const scoped = group
      ? accountUsage.filter((item) => item.account.group === group)
      : accountUsage;
    if (scoped.length === 0) {
      return {
        group,
        currentRound: 1,
        completed: 0,
        total: 0,
        nextLabel: "",
        rows: [],
      };
    }
    const roundMembers = scoped.filter(
      (item) => item.enabled !== false && item.remainingToday > 0 && !item.health?.tripped,
    );
    const currentRoundUse =
      roundMembers.length > 0
        ? Math.min(...roundMembers.map((item) => item.usedToday))
        : Math.min(...scoped.map((item) => item.usedToday));
    const rows = scoped.map((item) => {
      let state: "done" | "next" | "wait" | "blocked" = "wait";
      let detail = `今日 ${item.usedToday}/${item.dailyLimit}`;
      if (item.enabled === false) {
        state = "blocked";
        detail = "已停用";
      } else if (item.health?.tripped) {
        state = "blocked";
        detail = accountHealthText(item.health) || "已熔断";
      } else if (item.remainingToday <= 0) {
        state = "blocked";
        detail = "今日额度已满";
      } else if (item.coolingDown && item.cooldownUntil) {
        state = "wait";
        detail = `冷却到 ${formatTime(item.cooldownUntil)}`;
      } else if (nextRotationUsage?.account.id === item.account.id) {
        state = "next";
        detail = "下一位发布账号";
      } else if (item.usedToday > currentRoundUse) {
        state = "done";
        detail = "本轮已完成";
      } else {
        detail = "本轮待发布";
      }
      return {
        id: item.account.id,
        label: item.account.label,
        group: item.account.group ?? "",
        state,
        detail,
        usedToday: item.usedToday,
        dailyLimit: item.dailyLimit,
      };
    });
    return {
      group,
      currentRound: currentRoundUse + 1,
      completed: rows.filter((item) => item.state === "done").length,
      total: roundMembers.length,
      nextLabel: nextRotationUsage?.account.label ?? "",
      rows,
    };
  }, [accountUsage, nextRotationUsage, queueAccountGroup]);
  const hasAccount = Boolean(activeAccount);
  const normalizedBase = normalizeBase(apiBase);
  const selectedContent = useMemo(
    () => contentItems.find((item) => item.id === selectedContentId) ?? null,
    [contentItems, selectedContentId],
  );
  const newKnowledgeSource = useMemo(
    () => contentItems.find((item) => item.id === newKnowledgeSourceId) ?? null,
    [contentItems, newKnowledgeSourceId],
  );
  const selectedKnowledgeMatches = useMemo(() => {
    if (!knowledgeRecallResult) return [];
    const selected = new Set(selectedKnowledgeMatchIds);
    return knowledgeRecallResult.matches.filter((match) => selected.has(match.id));
  }, [knowledgeRecallResult, selectedKnowledgeMatchIds]);
  const selectedKnowledgeContext = useMemo(
    () => knowledgeRecallContextBlock(selectedKnowledgeMatches),
    [selectedKnowledgeMatches],
  );
  const selectedKnowledgeCitations = useMemo(
    () => selectedKnowledgeMatches.map(knowledgeCitationFromMatch),
    [selectedKnowledgeMatches],
  );
  const activeKnowledgeCitations =
    composerKnowledgeCitations.length > 0
      ? composerKnowledgeCitations
      : selectedKnowledgeCitations;
  const translationQualityCandidates = useMemo<TranslationQualityCandidate[]>(() => {
    if (!translationRunMeta || !translationFinalResult) return [];
    const source = [selectedContent?.sourceTitle, selectedContent?.sourceText]
      .filter(Boolean)
      .join("\n\n")
      .trim();
    const sourceText =
      source || [translationFinalResult.title, translationFinalResult.body].join("\n\n");
    const candidates: TranslationQualityCandidate[] = [
      {
        id: "final",
        recommended: false,
        ...evaluateTranslationCandidateQuality({
          label: "终稿",
          title: translationFinalResult.title,
          body: translationFinalResult.body,
          tags: translationFinalResult.tags,
          notes: translationFinalResult.notes,
          source: sourceText,
          mode: translationRunMeta.mode,
        }),
      },
      ...translationRoundResults.map((round) => ({
        id: `round-${round.round}`,
        recommended: false,
        ...evaluateTranslationCandidateQuality({
          label: `第 ${round.round} 轮`,
          title: round.title,
          body: round.body,
          tags: round.tags,
          notes: round.notes,
          source: sourceText,
          mode: translationRunMeta.mode,
          direction: round.direction,
        }),
      })),
    ];
    const best = [...candidates].sort((a, b) => {
      const finalBiasA = a.id === "final" ? 2 : 0;
      const finalBiasB = b.id === "final" ? 2 : 0;
      return b.score + finalBiasB - (a.score + finalBiasA);
    })[0];
    return candidates.map((candidate) => ({
      ...candidate,
      recommended: candidate.id === best?.id,
    }));
  }, [
    selectedContent,
    translationFinalResult,
    translationRoundResults,
    translationRunMeta,
  ]);
  const activeKnowledgeCitationHealth = useMemo(
    () => summarizeKnowledgeCitationHealth(activeKnowledgeCitations, knowledgeBases),
    [activeKnowledgeCitations, knowledgeBases],
  );
  const prePublishReport = useMemo<PrePublishReport>(() => {
    const checks: PrePublishCheck[] = [];
    const currentTitle = title.trim();
    const currentBody = editorBodyValue(body);
    const currentTags = splitTags(tags);
    const activeUsage = activeAccount ? usageByAccountId.get(activeAccount.id) : null;
    const bestTranslation = translationQualityCandidates.find((item) => item.recommended);
    const duplicateReport = selectedContent?.duplicateReport;
    const knowledgeLeak = hasKnowledgeContextLeak(currentBody);

    checks.push(
      !currentTitle
        ? {
            id: "title",
            label: "标题",
            status: "fail",
            detail: "标题为空，无法发布。",
            actionLabel: "自动标题",
          }
        : currentTitle.length < 8
          ? {
              id: "title",
              label: "标题",
              status: "review",
              detail: `标题偏短（${currentTitle.length} 字），建议补足信息量。`,
              actionLabel: "自动标题",
            }
          : currentTitle.length > 90
            ? {
                id: "title",
                label: "标题",
                status: "review",
                detail: `标题偏长（${currentTitle.length} 字），可能影响展示。`,
                actionLabel: "压缩标题",
              }
            : {
                id: "title",
                label: "标题",
                status: "pass",
                detail: `标题长度 ${currentTitle.length} 字，适合发布。`,
              },
    );

    checks.push(
      !currentBody
        ? {
            id: "body",
            label: "正文",
            status: "fail",
            detail: "正文为空或仍是占位文案。",
            actionLabel: selectedContent ? "填入素材正文" : undefined,
          }
        : currentBody.length < 120
          ? {
              id: "body",
              label: "正文",
              status: "review",
              detail: `正文约 ${currentBody.length} 字，建议确认是否足够完整。`,
              actionLabel: "AI 扩写",
            }
          : {
              id: "body",
              label: "正文",
              status: "pass",
              detail: `正文约 ${currentBody.length} 字。`,
            },
    );

    checks.push(
      coverUrl.trim()
        ? {
            id: "cover",
            label: "封面",
            status: "pass",
            detail: "已绑定封面 URL。",
          }
        : coverFile
          ? {
              id: "cover",
              label: "封面",
              status: "review",
              detail: "已选择封面文件，但还没有上传生成 URL。",
              actionLabel: "上传封面",
            }
          : {
              id: "cover",
              label: "封面",
              status: status === "published" ? "review" : "pass",
              detail:
                status === "published"
                  ? "准备直接发布但未设置封面，建议补一张。"
                  : "草稿可先不带封面。",
              actionLabel:
                status === "published"
                  ? imagePrompt.trim()
                    ? "生成封面图"
                    : "生成封面提示词"
                  : undefined,
            },
    );

    checks.push(
      currentTags.length === 0
        ? {
            id: "tags",
            label: "标签",
            status: "review",
            detail: "未设置标签，后续搜索和归档会弱一些。",
            actionLabel: "自动补标签",
          }
        : currentTags.length === 1
          ? {
              id: "tags",
              label: "标签",
              status: "review",
              detail: "只有 1 个标签，建议补到 2-4 个。",
              actionLabel: "自动补标签",
            }
          : {
              id: "tags",
              label: "标签",
              status: "pass",
              detail: `${currentTags.length} 个标签。`,
            },
    );

    checks.push(
      !spaceSlug.trim()
        ? {
            id: "space",
            label: "Space",
            status: "fail",
            detail: "未选择发布空间。",
            actionLabel: activeSpaces.length > 0 ? "切换空间" : undefined,
          }
        : activeSpaces.length === 0
          ? {
              id: "space",
              label: "Space",
              status: "review",
              detail: `当前为 #${spaceSlug}，但还没有同步账号 spaces。`,
              actionLabel: activeAccount ? "账号体检" : undefined,
            }
          : activeSpaces.some((space) => space.slug === spaceSlug)
            ? {
                id: "space",
                label: "Space",
                status: "pass",
                detail: `#${spaceSlug} 在当前账号 spaces 中。`,
              }
            : {
                id: "space",
                label: "Space",
                status: "fail",
                detail: `当前账号 spaces 不包含 #${spaceSlug}。`,
                actionLabel: "切换空间",
              },
    );

    checks.push(
      !activeAccount
        ? {
            id: "account",
            label: "账号",
            status: "fail",
            detail: "还没有选择发布账号。",
            actionLabel: accounts.length > 0 ? "选择账号" : undefined,
          }
        : activeAccount.enabled === false
          ? {
              id: "account",
              label: "账号",
              status: "fail",
              detail: `账号「${activeAccount.label}」已停用。`,
              actionLabel: "启用账号",
            }
          : activeAccount.lastTestStatus === "failed"
            ? {
                id: "account",
                label: "账号",
                status: "fail",
                detail: `账号「${activeAccount.label}」最近体检失败。`,
                actionLabel: "账号体检",
              }
            : activeUsage && activeUsage.remainingToday <= 0
              ? {
                  id: "account",
                  label: "账号",
                  status: "fail",
                  detail: `账号「${activeAccount.label}」今日额度已用完。`,
                  actionLabel: "切换账号",
                }
              : activeUsage?.coolingDown
                ? {
                    id: "account",
                    label: "账号",
                    status: "review",
                    detail: `账号「${activeAccount.label}」仍在冷却中。`,
                    actionLabel: "切换账号",
                  }
                : activeAccount.lastTestStatus !== "success"
                  ? {
                      id: "account",
                      label: "账号",
                      status: "review",
                      detail: `账号「${activeAccount.label}」还没有通过本轮体检。`,
                      actionLabel: "账号体检",
                    }
                  : {
                      id: "account",
                      label: "账号",
                      status: "pass",
                      detail: activeUsage
                        ? `账号可用，今日剩余 ${activeUsage.remainingToday}/${activeUsage.dailyLimit}。`
                        : "账号最近体检通过。",
                    },
    );

    checks.push(
      !bestTranslation
        ? {
            id: "translation",
            label: "翻译质量",
            status: "review",
            detail: "还没有本次翻译质量对比结果。",
            actionLabel: currentTitle && currentBody ? "生成提示词" : undefined,
          }
        : {
            id: "translation",
            label: "翻译质量",
            status: bestTranslation.status,
            detail: `推荐 ${bestTranslation.label}，质量 ${percentLabel(bestTranslation.score)}。${bestTranslation.reason}`,
            actionLabel: bestTranslation.status === "pass" ? undefined : "采纳推荐",
          },
    );

    checks.push(
      !duplicateReport
        ? {
            id: "duplicate",
            label: "重复度",
            status: "review",
            detail: "未关联素材或还没有重复检测结果。",
            actionLabel: selectedContent ? "刷新检测" : undefined,
          }
        : duplicateReport.status === "duplicate"
          ? {
              id: "duplicate",
              label: "重复度",
              status: "fail",
              detail: `高相似重复 ${percentLabel(duplicateReport.score)}，建议改写后再发。`,
              actionLabel: "AI 改写",
            }
          : duplicateReport.status === "possible"
            ? {
                id: "duplicate",
                label: "重复度",
                status: "review",
                detail: `疑似重复 ${percentLabel(duplicateReport.score)}，建议人工确认。`,
                actionLabel: "AI 改写",
              }
            : {
                id: "duplicate",
                label: "重复度",
                status: "pass",
                detail: "未发现明显重复。",
              },
    );

    checks.push(
      knowledgeLeak
        ? {
            id: "knowledge",
            label: "知识引用",
            status: "fail",
            detail: "正文包含内部 RAG 上下文或召回元信息，发布前需要清理。",
            actionLabel: "清理上下文",
          }
        : activeKnowledgeCitations.length > 0
          ? activeKnowledgeCitationHealth.invalid > 0
            ? {
                id: "knowledge",
                label: "知识引用",
                status: "fail",
                detail: `${activeKnowledgeCitationHealth.valid}/${activeKnowledgeCitationHealth.total} 个引用可定位，${activeKnowledgeCitationHealth.invalid} 个已失效。`,
                actionLabel: "重召回引用",
              }
            : {
                id: "knowledge",
                label: "知识引用",
                status:
                  activeKnowledgeCitationHealth.uniqueBases >= minCitationSources
                    ? "pass"
                    : "review",
                detail:
                  activeKnowledgeCitationHealth.uniqueBases >= minCitationSources
                    ? `已记录 ${activeKnowledgeCitationHealth.valid} 个可定位引用，覆盖 ${activeKnowledgeCitationHealth.uniqueBases} 份资料。`
                    : `来源覆盖偏窄：${activeKnowledgeCitationHealth.valid} 个可定位引用只覆盖 ${activeKnowledgeCitationHealth.uniqueBases}/${minCitationSources} 份资料。`,
                actionLabel:
                  activeKnowledgeCitationHealth.uniqueBases >= minCitationSources
                    ? "复制引用"
                    : "补齐来源",
              }
          : knowledgeAutoCreateEnabled
            ? {
                id: "knowledge",
                label: "知识引用",
                status: "review",
                detail: "尚未记录知识切片来源；AI 创建时可自动召回。",
                actionLabel: "预检知识",
              }
            : {
                id: "knowledge",
                label: "知识引用",
                status: "review",
                detail: "未使用知识库上下文，建议确认是否需要引用资料。",
                actionLabel: "去召回",
              },
    );

    const blockers = checks.filter((check) => check.status === "fail").length;
    const warnings = checks.filter((check) => check.status === "review").length;
    const score = Math.round(
      checks.reduce((sum, check) => sum + prePublishStatusScore(check.status), 0) /
        checks.length,
    );
    return {
      status: blockers > 0 ? "fail" : warnings > 0 ? "review" : "pass",
      score,
      blockers,
      warnings,
      checks,
    };
  }, [
    activeAccount,
    activeKnowledgeCitationHealth,
    activeSpaces,
    activeKnowledgeCitations,
    accounts,
    body,
    coverFile,
    coverUrl,
    imagePrompt,
    selectedContent,
    spaceSlug,
    status,
    tags,
    title,
    knowledgeAutoCreateEnabled,
    minCitationSources,
    translationQualityCandidates,
    usageByAccountId,
  ]);
  const filteredContentItems = useMemo(
    () =>
      filterContentItems(contentItems, {
        search: materialSearch,
        stage: materialStageFilter,
        priority: materialPriorityFilter,
        duplicate: materialDuplicateFilter,
      }),
    [
      contentItems,
      materialDuplicateFilter,
      materialPriorityFilter,
      materialSearch,
      materialStageFilter,
    ],
  );
  const filteredKnowledgeBases = useMemo(() => {
    const query = knowledgeQuery.trim().toLowerCase();
    if (!query) return knowledgeBases;
    return knowledgeBases.filter((base) =>
      [
        base.title,
        base.description,
        base.category,
        base.sourceUrl,
        base.tags.join(" "),
        knowledgeSourceLabel(base.sourceType),
        knowledgeStatusLabel(base.status),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [knowledgeBases, knowledgeQuery]);
  const knowledgeByContentId = useMemo(() => {
    const map = new Map<string, KnowledgeBase>();
    for (const base of knowledgeBases) {
      if (base.sourceContentId) map.set(base.sourceContentId, base);
    }
    return map;
  }, [knowledgeBases]);
  const selectedContentKnowledge = selectedContent
    ? knowledgeByContentId.get(selectedContent.id) ?? null
    : null;
  const filteredMaterialKnowledgeStats = useMemo(() => {
    const existing = filteredContentItems.filter((item) => knowledgeByContentId.has(item.id));
    return {
      total: filteredContentItems.length,
      existing: existing.length,
      pending: filteredContentItems.length - existing.length,
    };
  }, [filteredContentItems, knowledgeByContentId]);
  const hasMaterialFilters =
    Boolean(materialSearch.trim()) ||
    materialStageFilter !== "all" ||
    materialPriorityFilter !== "all" ||
    materialDuplicateFilter !== "all";
  const filteredQueueJobs = useMemo(
    () =>
      filterQueueJobs(
        queueJobs,
        {
          search: queueSearch,
          status: queueStatusFilter,
          assignment: queueAssignmentFilter,
        },
        scheduleNow,
      ),
    [queueAssignmentFilter, queueJobs, queueSearch, queueStatusFilter, scheduleNow],
  );
  const hasQueueFilters =
    Boolean(queueSearch.trim()) ||
    queueStatusFilter !== "all" ||
    queueAssignmentFilter !== "all";
  const materialRadar = useMemo(() => {
    const items = filteredContentItems;
    const scored = items.filter((item) => item.priorityReport);
    const high = items.filter((item) => item.priorityReport?.status === "high").length;
    const medium = items.filter((item) => item.priorityReport?.status === "medium").length;
    const low = items.filter((item) => item.priorityReport?.status === "low").length;
    const unscored = items.length - scored.length;
    const duplicate = items.filter(
      (item) => item.duplicateReport?.status === "duplicate",
    ).length;
    const possible = items.filter(
      (item) => item.duplicateReport?.status === "possible",
    ).length;
    const uncheckedDuplicate = items.filter((item) => !item.duplicateReport).length;
    const ready = items.filter((item) => {
      const score = item.priorityReport?.score ?? 0;
      return (
        score >= automationSettings.minPriorityScore &&
        item.duplicateReport?.status !== "duplicate"
      );
    }).length;
    const stageCounts = new Map<ContentStage, number>();
    for (const item of items) {
      stageCounts.set(item.stage, (stageCounts.get(item.stage) ?? 0) + 1);
    }
    const topDuplicate =
      [...items]
        .filter((item) => item.duplicateReport?.status !== "unique")
        .sort(
          (first, second) =>
            (second.duplicateReport?.score ?? 0) - (first.duplicateReport?.score ?? 0),
        )[0] ?? null;
    return {
      total: items.length,
      high,
      medium,
      low,
      unscored,
      duplicateRisk: duplicate + possible,
      duplicate,
      possible,
      uncheckedDuplicate,
      ready,
      stageCounts: Array.from(stageCounts.entries()).map(([stage, count]) => ({
        stage,
        count,
      })),
      topDuplicate,
    };
  }, [automationSettings.minPriorityScore, filteredContentItems]);
  const queueRepairStats = useMemo(() => {
    const issues = queueValidation?.issues ?? [];
    const count = (codes: string[]) =>
      issues.filter((issue) => codes.includes(issue.code)).length;
    const stats = {
      attempts: count(["attempts_exhausted"]),
      accounts: count(["account_blocked"]),
      spaces: count(["missing_space", "invalid_space"]),
      covers: count(["missing_cover"]),
      citations: count(["knowledge_citations_invalid", "knowledge_citations_narrow"]),
      structural: count(["missing_title", "missing_body"]),
    };
    return {
      ...stats,
      repairable:
        stats.attempts + stats.accounts + stats.spaces + stats.covers + stats.citations,
    };
  }, [queueValidation]);
  const queuePacingPlan = useMemo<QueuePacingPlan>(() => {
    type SimulatedUsage = {
      account: Account;
      dailyLimit: number;
      cooldownMinutes: number;
      usedToday: number;
      remainingToday: number;
      lastPublishedAtMs: number;
      cooldownUntilMs: number | null;
      enabled: boolean;
      tripped: boolean;
    };

    const batchSize = Math.min(
      Math.max(1, Math.round(Number(automationSettings.publishBatchSize) || 1)),
      20,
    );
    const spacingMinutes = Math.min(
      Math.max(0, Math.round(Number(automationSettings.publishSpacingMinutes) || 0)),
      1440,
    );
    const maxAttempts = Math.max(
      1,
      Math.round(Number(automationSettings.maxAttempts) || 1),
    );
    const spacingMs = spacingMinutes * 60_000;
    const usageSource: AccountUsage[] =
      accountUsage.length > 0
        ? accountUsage
        : accounts.map((account) => {
            const dailyLimit = Number(account.dailyLimit) || 20;
            const enabled = account.enabled !== false;
            return {
              account,
              dailyLimit,
              cooldownMinutes: Math.max(0, Number(account.cooldownMinutes) || 0),
              usedToday: 0,
              remainingToday: dailyLimit,
              lastPublishedAt: null,
              cooldownUntil: null,
              coolingDown: false,
              enabled,
              available: enabled && dailyLimit > 0,
            };
          });
    const usageItems: SimulatedUsage[] = usageSource.map((item) => ({
      account: item.account,
      dailyLimit: item.dailyLimit,
      cooldownMinutes: Math.max(0, Number(item.cooldownMinutes) || 0),
      usedToday: item.usedToday,
      remainingToday: Math.max(0, item.remainingToday),
      lastPublishedAtMs: isoMs(item.lastPublishedAt) ?? 0,
      cooldownUntilMs: isoMs(item.cooldownUntil),
      enabled: item.enabled !== false,
      tripped: Boolean(item.health?.tripped),
    }));
    const usageById = new Map(usageItems.map((item) => [item.account.id, item]));
    const candidates = queueJobs.filter(
      (job) =>
        ["ready", "failed"].includes(job.queueStatus) &&
        (job.attempts ?? 0) < maxAttempts,
    );
    const dueNow = candidates.filter((job) => isQueueJobDue(job, scheduleNow)).length;
    const availableAccounts = usageItems.filter(
      (item) =>
        item.enabled &&
        !item.tripped &&
        item.remainingToday > 0 &&
        (item.cooldownUntilMs ?? 0) <= scheduleNow,
    ).length;
    const remainingQuota = usageItems.reduce(
      (sum, item) => sum + Math.max(0, item.remainingToday),
      0,
    );

    let nextSlotMs = scheduleNow;
    let plannedCount = 0;
    let blockedCount = 0;
    const items: QueuePacingPlanItem[] = [];

    const pushBlocked = (job: QueueJob, message: string) => {
      blockedCount += 1;
      items.push({
        job,
        status: "blocked",
        plannedAt: null,
        accountId: null,
        accountLabel: "未分配",
        accountRound: null,
        executionRound: null,
        slot: null,
        message,
      });
    };

    const pushPlanned = (
      job: QueueJob,
      usage: SimulatedUsage,
      plannedMs: number,
      message: string,
    ) => {
      const accountRound = usage.usedToday + 1;
      const executionRound = Math.floor(plannedCount / batchSize) + 1;
      const slot = (plannedCount % batchSize) + 1;
      usage.usedToday += 1;
      usage.remainingToday = Math.max(0, usage.remainingToday - 1);
      usage.lastPublishedAtMs = plannedMs;
      usage.cooldownUntilMs =
        usage.cooldownMinutes > 0
          ? plannedMs + usage.cooldownMinutes * 60_000
          : null;
      plannedCount += 1;
      nextSlotMs = spacingMs > 0 ? plannedMs + spacingMs : plannedMs;
      items.push({
        job,
        status: plannedMs <= scheduleNow ? "ready" : "scheduled",
        plannedAt: msToIso(plannedMs),
        accountId: usage.account.id,
        accountLabel: usage.account.label,
        accountRound,
        executionRound,
        slot,
        message,
      });
    };

    const pushChannelPlanned = (job: QueueJob, plannedMs: number, message: string) => {
      const executionRound = Math.floor(plannedCount / batchSize) + 1;
      const slot = (plannedCount % batchSize) + 1;
      plannedCount += 1;
      nextSlotMs = spacingMs > 0 ? plannedMs + spacingMs : plannedMs;
      items.push({
        job,
        status: plannedMs <= scheduleNow ? "ready" : "scheduled",
        plannedAt: msToIso(plannedMs),
        accountId: null,
        accountLabel: queueChannelLabel(job),
        accountRound: null,
        executionRound,
        slot,
        message,
      });
    };

    for (const job of candidates.slice(0, 12)) {
      const scheduledMs = isoMs(job.scheduledAt);
      let plannedMs = Math.max(nextSlotMs, scheduledMs ?? scheduleNow);

      if (job.channelType && job.channelType !== "gainbrief") {
        const channelLabel = queueChannelLabel(job);
        const channelMessage =
          job.channelType === "webhook"
            ? `Webhook 渠道「${channelLabel}」按队列节奏直接投递。`
            : job.channelType === "wordpress_rest"
              ? `WordPress 渠道「${channelLabel}」按队列节奏发布。`
              : job.channelType === "static_site"
                ? `静态站渠道「${channelLabel}」按队列节奏导出。`
                : isSocialDistributionChannel(job.channelType)
                  ? `${distributionChannelTypeLabel(job.channelType)}渠道「${channelLabel}」按队列节奏投递到桥接服务。`
                  : `渠道「${channelLabel}」按队列节奏投递。`;
        pushChannelPlanned(
          job,
          plannedMs,
          channelMessage,
        );
        continue;
      }

      if (!job.autoAssign && job.accountId) {
        const usage = usageById.get(job.accountId);
        if (!usage) {
          pushBlocked(job, "指定账号不存在，请重新编辑队列任务。");
          continue;
        }
        if (!usage.enabled) {
          pushBlocked(job, `账号「${usage.account.label}」已停用。`);
          continue;
        }
        if (usage.tripped) {
          pushBlocked(job, `账号「${usage.account.label}」已熔断，需要先重置或更换账号。`);
          continue;
        }
        if (usage.remainingToday <= 0) {
          pushBlocked(job, `账号「${usage.account.label}」今日额度已用完。`);
          continue;
        }
        if ((usage.cooldownUntilMs ?? 0) > plannedMs) {
          plannedMs = usage.cooldownUntilMs ?? plannedMs;
        }
        pushPlanned(
          job,
          usage,
          plannedMs,
          job.scheduledAt
            ? "指定账号发布，遵守任务最早发布时间。"
            : "指定账号发布，遵守账号冷却和全局发布间隔。",
        );
        continue;
      }

      const group = job.accountGroup?.trim() ?? "";
      const pool = group
        ? usageItems.filter((item) => (item.account.group ?? "") === group)
        : usageItems;
      if (pool.length === 0) {
        pushBlocked(job, group ? `账号分组「${group}」暂无账号。` : "暂无发布账号。");
        continue;
      }
      const roundPool = pool.filter(
        (item) => item.enabled && item.remainingToday > 0 && !item.tripped,
      );
      if (roundPool.length === 0) {
        pushBlocked(job, group ? `分组「${group}」无可用额度。` : "账号池无可用额度。");
        continue;
      }
      const currentRoundUse = Math.min(...roundPool.map((item) => item.usedToday));
      const currentRound = roundPool.filter((item) => item.usedToday === currentRoundUse);
      const earliestReadyMs = Math.min(
        ...currentRound.map((item) => item.cooldownUntilMs ?? plannedMs),
      );
      plannedMs = Math.max(plannedMs, earliestReadyMs);
      const available = currentRound
        .filter((item) => (item.cooldownUntilMs ?? 0) <= plannedMs)
        .sort((a, b) => {
          return (
            a.lastPublishedAtMs - b.lastPublishedAtMs ||
            a.account.createdAt.localeCompare(b.account.createdAt)
          );
        });
      const selected = available[0];
      if (!selected) {
        pushBlocked(job, `第 ${currentRoundUse + 1} 轮账号仍在冷却中。`);
        continue;
      }
      pushPlanned(
        job,
        selected,
        plannedMs,
        group
          ? `账号池分组「${group}」轮换，当前第 ${currentRoundUse + 1} 轮。`
          : `账号池全局轮换，当前第 ${currentRoundUse + 1} 轮。`,
      );
    }

    const finishAt =
      [...items].reverse().find((item) => item.plannedAt)?.plannedAt ?? null;
    return {
      batchSize,
      spacingMinutes,
      candidates: candidates.length,
      dueNow,
      planned: plannedCount,
      blocked: blockedCount,
      availableAccounts,
      remainingQuota,
      finishAt,
      items,
    };
  }, [
    accountUsage,
    accounts,
    automationSettings.maxAttempts,
    automationSettings.publishBatchSize,
    automationSettings.publishSpacingMinutes,
    queueJobs,
      scheduleNow,
    ]);
  const accountPublishCalendar = useMemo<AccountPublishCalendar>(() => {
    const conflicts: QueueConflict[] = [];
    const usageByIdForCalendar = new Map(
      accountUsage.map((item) => [item.account.id, item]),
    );
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const slots: AccountCalendarSlot[] = [];

    for (const entry of publishLog) {
      if (
        entry.type !== "publish_success" ||
        !entry.accountId ||
        !entry.createdAt ||
        !isSameLocalDay(entry.createdAt)
      ) {
        continue;
      }
      const account = accountById.get(entry.accountId);
      slots.push({
        id: `published-${entry.id}`,
        type: "published",
        accountId: entry.accountId,
        accountLabel: account?.label ?? entry.accountLabel ?? "未知账号",
        title: entry.title ?? "已发布文章",
        at: entry.createdAt,
        meta: entry.url ? "已发布 · 有 URL" : "已发布",
        tone: "done",
      });
    }

    for (const item of queuePacingPlan.items) {
      if (!item.plannedAt || !item.accountId) {
        conflicts.push({
          id: `blocked-${item.job.id}`,
          severity: "error",
          title: item.job.title || "未命名任务",
          detail: item.message,
        });
        continue;
      }
      slots.push({
        id: `planned-${item.job.id}`,
        type: "planned",
        accountId: item.accountId,
        accountLabel: item.accountLabel,
        title: item.job.title || "未命名任务",
        at: item.plannedAt,
        meta: `预计发布 · 账号第 ${item.accountRound ?? "-"} 轮 · 执行第 ${
          item.executionRound ?? "-"
        } 轮`,
        tone: item.status === "ready" ? "ready" : "scheduled",
      });
      const scheduledMs = isoMs(item.job.scheduledAt);
      const plannedMs = isoMs(item.plannedAt);
      if (scheduledMs && plannedMs && plannedMs - scheduledMs > 60_000) {
        conflicts.push({
          id: `delay-${item.job.id}`,
          severity: "warn",
          title: item.job.title || "未命名任务",
          detail: `原排期 ${formatTime(item.job.scheduledAt ?? "")}，受账号冷却或间隔影响，预计延后 ${durationLabel(
            scheduledMs,
            plannedMs,
          )}。`,
        });
      }
    }

    if (queuePacingPlan.candidates > queuePacingPlan.remainingQuota) {
      conflicts.push({
        id: "quota-shortage",
        severity: "error",
        title: "账号额度不足",
        detail: `候选任务 ${queuePacingPlan.candidates} 条，今日剩余额度只有 ${queuePacingPlan.remainingQuota}。`,
      });
    }
    if (queuePacingPlan.candidates > 0 && queuePacingPlan.availableAccounts === 0) {
      conflicts.push({
        id: "no-account",
        severity: "error",
        title: "当前没有可立即发布的账号",
        detail: "账号可能在冷却、停用、熔断，或今日额度已用完。",
      });
    }
    for (const usage of accountUsage) {
      if (usage.health?.autoPaused && usage.health.pauseUntil) {
        conflicts.push({
          id: `paused-${usage.account.id}`,
          severity: "warn",
          title: `${usage.account.label} 已自动暂停`,
          detail: `连续失败 ${usage.health.failureStreak}/${usage.health.failureTripCount}，预计 ${formatTime(
            usage.health.pauseUntil,
          )} 后回到轮换。`,
        });
      } else if (usage.health?.slowedDown && usage.health.backoffUntil) {
        conflicts.push({
          id: `slowdown-${usage.account.id}`,
          severity: "warn",
          title: `${usage.account.label} 正在失败降速`,
          detail: `最近发布失败，预计 ${formatTime(usage.health.backoffUntil)} 后恢复可用。`,
        });
      }
    }
    if (
      queuePacingPlan.spacingMinutes === 0 &&
      queuePacingPlan.planned > 1 &&
      queuePacingPlan.availableAccounts <= 1
    ) {
      conflicts.push({
        id: "zero-spacing",
        severity: "warn",
        title: "发布间隔为 0",
        detail: "多条任务可能在同一分钟连续发布，建议设置 10-30 分钟间隔。",
      });
    }

    const maxAttempts = Math.max(
      1,
      Math.round(Number(automationSettings.maxAttempts) || 1),
    );
    const exhaustedJobs = queueJobs.filter(
      (job) =>
        ["ready", "failed"].includes(job.queueStatus) &&
        (job.attempts ?? 0) >= maxAttempts,
    );
    if (exhaustedJobs.length > 0) {
      conflicts.push({
        id: "attempts-exhausted",
        severity: "warn",
        title: `${exhaustedJobs.length} 条任务已达重试上限`,
        detail: "这些任务不会进入自动发布节奏，先用队列体检里的重置重试修复。",
      });
    }

    const plannedByAccount = new Map<string, AccountCalendarSlot[]>();
    for (const slot of slots.filter((slot) => slot.type === "planned")) {
      const list = plannedByAccount.get(slot.accountId) ?? [];
      list.push(slot);
      plannedByAccount.set(slot.accountId, list);
    }
    for (const [accountId, accountSlots] of plannedByAccount) {
      const account = accountById.get(accountId);
      const accountCooldown = Math.max(0, Number(account?.cooldownMinutes) || 0);
      const minGapMinutes = Math.max(
        accountCooldown,
        queuePacingPlan.spacingMinutes > 0 ? queuePacingPlan.spacingMinutes : 0,
      );
      if (minGapMinutes <= 0) continue;
      const sorted = [...accountSlots].sort(
        (a, b) => (isoMs(a.at) ?? 0) - (isoMs(b.at) ?? 0),
      );
      for (let index = 1; index < sorted.length; index += 1) {
        const previousMs = isoMs(sorted[index - 1].at);
        const currentMs = isoMs(sorted[index].at);
        if (!previousMs || !currentMs) continue;
        const gapMinutes = Math.round((currentMs - previousMs) / 60_000);
        if (gapMinutes < minGapMinutes) {
          conflicts.push({
            id: `gap-${accountId}-${sorted[index].id}`,
            severity: "warn",
            title: `${sorted[index].accountLabel} 发布过密`,
            detail: `两条预计任务只间隔 ${gapMinutes} 分钟，低于 ${minGapMinutes} 分钟节奏。`,
          });
        }
      }
    }

    const slotsByAccount = new Map<string, AccountCalendarSlot[]>();
    for (const slot of slots) {
      const list = slotsByAccount.get(slot.accountId) ?? [];
      list.push(slot);
      slotsByAccount.set(slot.accountId, list);
    }
    const calendarAccounts = accounts.length > 0 ? accounts : accountUsage.map((item) => item.account);
    const rows = calendarAccounts.map((account) => ({
      account,
      usage: usageByIdForCalendar.get(account.id) ?? null,
      slots: (slotsByAccount.get(account.id) ?? [])
        .sort((a, b) => (isoMs(a.at) ?? 0) - (isoMs(b.at) ?? 0))
        .slice(0, 8),
    }));
    const nextAt =
      slots
        .filter((slot) => slot.type === "planned")
        .sort((a, b) => (isoMs(a.at) ?? 0) - (isoMs(b.at) ?? 0))[0]?.at ?? null;

    return {
      rows,
      conflicts: conflicts.slice(0, 8),
      nextAt,
      totalSlots: slots.length,
    };
  }, [
    accountUsage,
    accounts,
    automationSettings.maxAttempts,
    publishLog,
    queueJobs,
      queuePacingPlan,
    ]);
  const budgetEstimate = useMemo<BudgetEstimate>(() => {
    const valueOrDefault = (value: number | undefined, fallback: number) =>
      Number.isFinite(Number(value)) ? Number(value) : fallback;
    const runsPerDay = Math.max(
      1,
      Math.floor(1440 / Math.max(1, automationSettings.intervalMinutes || 1)),
    );
    const activeSourceCount = automationSettings.collectSources.filter(
      (source) => source.enabled,
    ).length;
    const createCount = automationSettings.createEnabled
      ? automationSettings.createBatchSize
      : 0;
    const rows: BudgetCostRow[] = [
      {
        id: "collect",
        label: "采集源读取",
        callsPerRun: automationSettings.collectEnabled ? activeSourceCount : 0,
        unitCost: valueOrDefault(
          automationSettings.costCollectSourceUsd,
          DEFAULT_AUTOMATION_SETTINGS.costCollectSourceUsd,
        ),
        runCost: 0,
      },
      {
        id: "create",
        label: "成稿/改写 AI",
        callsPerRun: createCount,
        unitCost: valueOrDefault(
          automationSettings.costCreateArticleUsd,
          DEFAULT_AUTOMATION_SETTINGS.costCreateArticleUsd,
        ),
        runCost: 0,
      },
      {
        id: "image-prompt",
        label: "封面提示词 AI",
        callsPerRun:
          automationSettings.createEnabled && automationSettings.autoImagePromptEnabled
            ? automationSettings.createBatchSize
            : 0,
        unitCost: valueOrDefault(
          automationSettings.costImagePromptUsd,
          DEFAULT_AUTOMATION_SETTINGS.costImagePromptUsd,
        ),
        runCost: 0,
      },
      {
        id: "cover",
        label: "封面图生成",
        callsPerRun:
          automationSettings.createEnabled && automationSettings.autoCoverImageEnabled
            ? automationSettings.createBatchSize
            : 0,
        unitCost: valueOrDefault(
          automationSettings.costCoverImageUsd,
          DEFAULT_AUTOMATION_SETTINGS.costCoverImageUsd,
        ),
        runCost: 0,
      },
      {
        id: "publish",
        label: "发布 API",
        callsPerRun: automationSettings.publishEnabled
          ? automationSettings.publishBatchSize
          : 0,
        unitCost: valueOrDefault(
          automationSettings.costPublishCallUsd,
          DEFAULT_AUTOMATION_SETTINGS.costPublishCallUsd,
        ),
        runCost: 0,
      },
    ].map((row) => ({
      ...row,
      runCost: row.callsPerRun * row.unitCost,
    }));
    const callsPerRun = rows.reduce((sum, row) => sum + row.callsPerRun, 0);
    const perRunCost = rows.reduce((sum, row) => sum + row.runCost, 0);
    const dailyCost = perRunCost * runsPerDay;
    const monthlyCost = dailyCost * 30;
    const budgetLimit = valueOrDefault(
      automationSettings.budgetMonthlyLimitUsd,
      DEFAULT_AUTOMATION_SETTINGS.budgetMonthlyLimitUsd,
    );
    const alertThreshold = valueOrDefault(
      automationSettings.budgetAlertThresholdPercent,
      DEFAULT_AUTOMATION_SETTINGS.budgetAlertThresholdPercent,
    );
    const budgetUsedPercent =
      budgetLimit > 0 ? Math.round((monthlyCost / budgetLimit) * 100) : 0;
    const status =
      budgetLimit > 0 && monthlyCost > budgetLimit
        ? "over"
        : budgetLimit > 0 && budgetUsedPercent >= alertThreshold
          ? "warn"
          : "ok";
    const warnings: string[] = [];
    if (!automationSettings.enabled) {
      warnings.push("Worker 未启用，预算按启用后的排期估算。");
    }
    if (budgetLimit <= 0) {
      warnings.push("未设置月预算上限，无法判断是否超支。");
    }
    if (status === "over") {
      warnings.push(`预计月成本超过预算 ${moneyLabel(monthlyCost - budgetLimit)}。`);
    } else if (status === "warn") {
      warnings.push(`预计成本已达到预算的 ${budgetUsedPercent}%。`);
    }
    if (automationSettings.autoCoverImageEnabled && createCount > 0) {
      warnings.push("封面图生成通常是成本大头，建议先用少量任务压测单价。");
    }
    return {
      runsPerDay,
      callsPerRun,
      callsPerDay: callsPerRun * runsPerDay,
      callsPerMonth: callsPerRun * runsPerDay * 30,
      articlesPerMonth: createCount * runsPerDay * 30,
      perRunCost,
      dailyCost,
      monthlyCost,
      budgetLimit,
      budgetUsedPercent,
      remainingBudget: budgetLimit - monthlyCost,
      status,
      rows,
      warnings,
    };
  }, [
    automationSettings.autoCoverImageEnabled,
    automationSettings.autoImagePromptEnabled,
    automationSettings.budgetAlertThresholdPercent,
    automationSettings.budgetMonthlyLimitUsd,
    automationSettings.collectEnabled,
    automationSettings.collectSources,
    automationSettings.costCollectSourceUsd,
    automationSettings.costCoverImageUsd,
    automationSettings.costCreateArticleUsd,
    automationSettings.costImagePromptUsd,
    automationSettings.costPublishCallUsd,
    automationSettings.createBatchSize,
    automationSettings.createEnabled,
    automationSettings.enabled,
    automationSettings.intervalMinutes,
    automationSettings.publishBatchSize,
    automationSettings.publishEnabled,
  ]);
  const budgetDowngradeOrder = useMemo(
    () => normalizeBudgetDowngradeOrder(automationSettings.budgetDowngradeOrder),
    [automationSettings.budgetDowngradeOrder],
  );
  const budgetDowngradePreset = useMemo(
    () => matchingBudgetDowngradePreset(budgetDowngradeOrder),
    [budgetDowngradeOrder],
  );
  const filteredPosts = useMemo(
    () => filterPosts(posts, { search: postSearch }),
    [postSearch, posts],
  );
  const reviewItems = useMemo(() => {
    const queuedContentIds = new Set(queueJobs.map((job) => job.contentId).filter(Boolean));
    return contentItems.filter(
      (item) =>
        Boolean(item.draftBody) &&
        item.stage !== "queued" &&
        !queuedContentIds.has(item.id),
    );
  }, [contentItems, queueJobs]);
  const collectorAiProfile = useMemo(
    () => activeProfileForSlot(aiProfiles, activeAiProfileIds, "collector"),
    [aiProfiles, activeAiProfileIds],
  );
  const rewriteAiProfile = useMemo(
    () => activeProfileForSlot(aiProfiles, activeAiProfileIds, "rewriter"),
    [aiProfiles, activeAiProfileIds],
  );
  const translateAiProfile = useMemo(
    () => activeProfileForSlot(aiProfiles, activeAiProfileIds, "translator"),
    [aiProfiles, activeAiProfileIds],
  );
  const imageAiProfile = useMemo(
    () => activeProfileForSlot(aiProfiles, activeAiProfileIds, "image"),
    [aiProfiles, activeAiProfileIds],
  );
  const creatorAiProfile = useMemo(
    () => activeProfileForSlot(aiProfiles, activeAiProfileIds, "creator"),
    [aiProfiles, activeAiProfileIds],
  );
  const publisherAiProfile = useMemo(
    () => activeProfileForSlot(aiProfiles, activeAiProfileIds, "publisher"),
    [aiProfiles, activeAiProfileIds],
  );
  const activeAiProfiles = useMemo(
    () =>
      AI_SLOT_ORDER.map((slot) =>
        activeProfileForSlot(aiProfiles, activeAiProfileIds, slot),
      ).filter(Boolean),
    [aiProfiles, activeAiProfileIds],
  );
  const dashboardStats = useMemo(() => {
    const now = scheduleNow;
    const readyQueue = queueJobs.filter(
      (job) => job.queueStatus === "ready" && isQueueJobDue(job, now),
    ).length;
    const scheduledQueue = queueJobs.filter(
      (job) =>
        ["ready", "failed"].includes(job.queueStatus) && !isQueueJobDue(job, now),
    ).length;
    const failedQueue = queueJobs.filter((job) => job.queueStatus === "failed").length;
    const publishingQueue = queueJobs.filter(
      (job) => job.queueStatus === "publishing",
    ).length;
    const activeSources = automationSettings.collectSources.filter(
      (source) => source.enabled,
    ).length;
    const duplicateBlocks = contentItems.filter(
      (item) => item.duplicateReport?.status === "duplicate",
    ).length;
    const possibleDuplicates = contentItems.filter(
      (item) => item.duplicateReport?.status === "possible",
    ).length;
    const qualityRisks = reviewItems.filter(
      (item) =>
        !item.qualityReport ||
        item.qualityReport.status === "review" ||
        item.qualityReport.status === "fail",
    ).length;
    const highPriorityMaterials = contentItems.filter(
      (item) => (item.priorityReport?.score ?? 0) >= automationSettings.minPriorityScore,
    ).length;
    const availableAccounts = accountUsage.filter((item) => item.available).length;
    const remainingQuota = accountUsage.reduce(
      (sum, item) => sum + Math.max(0, item.remainingToday),
      0,
    );
    const publishedToday = publishLog.filter(
      (entry) => entry.type === "publish_success" && isSameLocalDay(entry.createdAt),
    ).length;
    const failedToday = publishLog.filter(
      (entry) => entry.type === "publish_failed" && isSameLocalDay(entry.createdAt),
    ).length;
    return {
      readyQueue,
      scheduledQueue,
      failedQueue,
      publishingQueue,
      activeSources,
      totalSources: automationSettings.collectSources.length,
      duplicateBlocks,
      possibleDuplicates,
      qualityRisks,
      highPriorityMaterials,
      availableAccounts,
      remainingQuota,
      publishedToday,
      failedToday,
    };
  }, [
    accountUsage,
    automationSettings.collectSources,
    automationSettings.minPriorityScore,
    contentItems,
    publishLog,
    queueJobs,
    reviewItems,
    scheduleNow,
  ]);
  const dashboardRisks = useMemo<DashboardRisk[]>(() => {
    const risks: DashboardRisk[] = [];
    if (accounts.length === 0) {
      risks.push({
        id: "accounts",
        tone: "error",
        title: "还没有发布账号",
        detail: "添加 Gainbrief API token 后，队列和封面上传才能真正执行。",
      });
    } else if (
      (automationSettings.publishEnabled || automationSettings.autoCoverImageEnabled) &&
      dashboardStats.availableAccounts === 0
    ) {
      risks.push({
        id: "account-quota",
        tone: "error",
        title: "账号池今天没有可用额度",
        detail: "提高日上限、增加账号或等到明天再自动发布。",
      });
    }
    if (automationSettings.collectEnabled && dashboardStats.activeSources === 0) {
      risks.push({
        id: "collect-sources",
        tone: "error",
        title: "采集已开启但没有启用源",
        detail: "启用至少一个 RSS 或网页采集源，自动任务才有新素材。",
      });
    }
    if (automationSettings.createEnabled && !creatorAiProfile) {
      risks.push({
        id: "creator-ai",
        tone: "error",
        title: "缺少创建文章模型",
        detail: "给“创建文章”用途单独配置 API，自动成稿才能运行。",
      });
    }
    if (
      (automationSettings.autoImagePromptEnabled ||
        automationSettings.autoCoverImageEnabled) &&
      !imageAiProfile
    ) {
      risks.push({
        id: "image-ai",
        tone: "warn",
        title: "封面流程缺少图片模型",
        detail: "开启自动封面后，需要给“图片封面”用途配置可用模型。",
      });
    }
    if (dashboardStats.failedQueue > 0) {
      risks.push({
        id: "failed-queue",
        tone: "warn",
        title: `${dashboardStats.failedQueue} 个队列任务失败`,
        detail: "检查 token scope、space slug、封面链接或接口返回，再重试发布。",
      });
    }
    if (dashboardStats.duplicateBlocks > 0) {
      risks.push({
        id: "duplicates",
        tone: "warn",
        title: `${dashboardStats.duplicateBlocks} 条高相似素材会被跳过`,
        detail: "内容库已标出近似来源，可删除或人工改角度后再进入生产。",
      });
    }
    if (dashboardStats.qualityRisks > 0) {
      risks.push({
        id: "quality",
        tone: "warn",
        title: `${dashboardStats.qualityRisks} 条审核稿需要质检`,
        detail: "先跑相似度、语义保真和完整度检查，再入队发布。",
      });
    }
    if (automationPreflight?.status === "fail") {
      risks.push({
        id: "preflight-fail",
        tone: "error",
        title: "最近一次预检有阻塞项",
        detail: "看预检卡片中的失败项，修复后再启动自动任务。",
      });
    }
    if (risks.length === 0) {
      return [
        {
          id: "ready",
          tone: "ok",
          title: "当前没有阻塞项",
          detail: "可以继续采集、审核或运行一次自动任务。",
        },
      ];
    }
    return risks;
  }, [
    accounts.length,
    automationPreflight?.status,
    automationSettings.autoCoverImageEnabled,
    automationSettings.autoImagePromptEnabled,
    automationSettings.collectEnabled,
    automationSettings.createEnabled,
    automationSettings.publishEnabled,
    creatorAiProfile,
    dashboardStats.activeSources,
    dashboardStats.availableAccounts,
    dashboardStats.duplicateBlocks,
    dashboardStats.failedQueue,
    dashboardStats.qualityRisks,
    imageAiProfile,
  ]);
  const diagnosticItems = useMemo<DiagnosticItem[]>(() => {
    const items: DiagnosticItem[] = [];
    automationPreflight?.checks
      .filter((check) => check.status !== "pass")
      .forEach((check) => {
        items.push({
          id: `preflight-${check.id}`,
          type: "preflight",
          severity: check.status === "fail" ? "fail" : "warn",
          title: check.label,
          detail: check.detail,
          createdAt: automationPreflight.generatedAt,
        });
      });

    accounts.forEach((account) => {
      if (account.lastTestStatus === "failed") {
        items.push({
          id: `account-${account.id}`,
          type: "account",
          severity: "fail",
          title: `账号失败：${account.label}`,
          detail: account.lastTestMessage || "最近一次 token 体检失败。",
          createdAt: account.lastTestAt,
          accountId: account.id,
        });
      } else if (!account.lastTestStatus) {
        items.push({
          id: `account-untested-${account.id}`,
          type: "account",
          severity: "warn",
          title: `账号未检测：${account.label}`,
          detail: "自动发布前建议先跑一次 token 体检。",
          accountId: account.id,
        });
      }
    });

    AI_SLOT_ORDER.forEach((slot) => {
      const profile = activeProfileForSlot(aiProfiles, activeAiProfileIds, slot);
      if (!profile) {
        items.push({
          id: `ai-missing-${slot}`,
          type: "ai",
          severity: "warn",
          title: `${AI_SLOT_LABELS[slot]}未配置`,
          detail: "这个用途还没有独立 API，自动化到对应步骤时会被拦住。",
          aiSlot: slot,
        });
        return;
      }
      if (profile.lastTestStatus === "failed") {
        items.push({
          id: `ai-${profile.id}`,
          type: "ai",
          severity: "fail",
          title: `${AI_SLOT_LABELS[slot]}模型失败`,
          detail: profile.lastTestMessage || `${profile.label} 最近一次体检失败。`,
          createdAt: profile.lastTestAt,
          aiProfileId: profile.id,
          aiSlot: slot,
        });
      } else if (profile.lastTestStatus === "warning" || !profile.lastTestStatus) {
        items.push({
          id: `ai-warn-${profile.id}`,
          type: "ai",
          severity: "warn",
          title: `${AI_SLOT_LABELS[slot]}需要确认`,
          detail:
            profile.lastTestMessage ||
            `${profile.label} 尚未体检，自动化前建议检测一次。`,
          createdAt: profile.lastTestAt,
          aiProfileId: profile.id,
          aiSlot: slot,
        });
      }
    });

    automationSettings.collectSources.forEach((source) => {
      const healthText = collectSourceHealthText(
        source,
        automationSettings.sourceFailureTripCount,
      );
      if (source.lastRunStatus === "failed" || healthText) {
        items.push({
          id: `source-${source.id}`,
          type: "source",
          severity: source.trippedAt ? "fail" : "warn",
          title: `采集源异常：${source.label || source.url}`,
          detail: source.lastRunMessage || healthText || "最近一次采集失败。",
          createdAt: source.lastRunAt,
          sourceId: source.id,
        });
      }
    });

    queueJobs
      .filter((job) => job.queueStatus === "failed")
      .forEach((job) => {
        items.push({
          id: `queue-${job.id}`,
          type: "queue",
          severity: "fail",
          title: `发布失败：${job.title}`,
          detail: job.lastResult || "队列任务发布失败。",
          createdAt: job.lastAttemptAt,
          queueJobId: job.id,
        });
      });

    queueValidation?.issues.forEach((issue) => {
      items.push({
        id: `queue-validation-${issue.code}-${issue.job.id}`,
        type: "queue",
        severity: issue.severity === "error" ? "fail" : "warn",
        title: `队列体检：${issue.label}`,
        detail: `${issue.job.title} · ${issue.message}`,
        createdAt: queueValidation.generatedAt,
        queueJobId: issue.job.id,
      });
    });

    automationLog
      .filter((entry) =>
        ["run_failed", "run_partial", "source_run_failed"].includes(entry.type),
      )
      .slice(0, 8)
      .forEach((entry) => {
        items.push({
          id: `automation-log-${entry.id}`,
          type: "log",
          severity: entry.type === "run_failed" ? "fail" : "warn",
          title: entry.type === "source_run_failed" ? "采集日志" : "Worker 日志",
          detail: entry.message,
          createdAt: entry.createdAt,
          sourceId: entry.summary?.sourceId,
        });
      });

    publishLog
      .filter((entry) => entry.type === "publish_failed")
      .slice(0, 8)
      .forEach((entry) => {
        items.push({
          id: `publish-log-${entry.id}`,
          type: "log",
          severity: "fail",
          title: `发布日志：${entry.title ?? "未命名文章"}`,
          detail: entry.message || entry.accountLabel || "发布失败。",
          createdAt: entry.createdAt,
          queueJobId: entry.jobId,
        });
      });

    return items.sort((a, b) => {
      const severityOrder =
        (a.severity === "fail" ? 0 : 1) - (b.severity === "fail" ? 0 : 1);
      if (severityOrder !== 0) return severityOrder;
      return (
        new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
      );
    });
  }, [
    accounts,
    activeAiProfileIds,
    aiProfiles,
    automationLog,
    automationPreflight,
    automationSettings.collectSources,
    automationSettings.sourceFailureTripCount,
    publishLog,
    queueJobs,
    queueValidation,
  ]);
  const filteredDiagnostics = useMemo(
    () =>
      diagnosticFilter === "all"
        ? diagnosticItems
        : diagnosticItems.filter((item) => item.type === diagnosticFilter),
    [diagnosticFilter, diagnosticItems],
  );
  const diagnosticCounts = useMemo(
    () => ({
      total: diagnosticItems.length,
      fail: diagnosticItems.filter((item) => item.severity === "fail").length,
      warn: diagnosticItems.filter((item) => item.severity === "warn").length,
    }),
    [diagnosticItems],
  );
  const latestAutomationRun = useMemo(
    () =>
      automationLog.find((entry) =>
        ["run_completed", "run_partial", "run_failed"].includes(entry.type),
      ) ?? null,
    [automationLog],
  );
  const automationTimeline = latestAutomationRun?.summary?.timeline ?? [];
  const timelineStats = useMemo(
    () => ({
      failed: automationTimeline.filter((step) => step.status === "fail").length,
      warned: automationTimeline.filter((step) => step.status === "warn").length,
      completed: automationTimeline.filter((step) => step.status === "pass").length,
    }),
    [automationTimeline],
  );
  const currentBudgetStatus = apiCostLedger?.budget ?? automationBudget;
  const apiCostSummary = apiCostLedger?.summary;
  const recentApiCostEntries = apiCostLedger?.entries.slice(0, 8) ?? [];
  const topApiCostOperations = apiCostSummary?.byOperation.slice(0, 6) ?? [];
  const budgetAlertSummary = budgetAlertInbox?.summary ?? {
    total: 0,
    active: 0,
    unread: 0,
    critical: 0,
    warn: 0,
    resolved: 0,
  };
  const visibleBudgetAlerts = budgetAlertInbox?.entries.slice(0, 6) ?? [];
  const budgetWebhookSummary = budgetWebhookDeliveries?.summary ?? {
    total: 0,
    success: 0,
    failed: 0,
    retryable: 0,
    skipped: 0,
    pending: 0,
    budget: 0,
    taskRepair: 0,
    test: 0,
    failureReasons: [],
  };
  const budgetWebhookDebugSummary = budgetWebhookDebug?.summary ?? {
    total: 0,
    signed: 0,
    lastReceivedAt: "",
  };
  const visibleBudgetWebhookDebugEntries = budgetWebhookDebug?.entries.slice(0, 4) ?? [];
  const budgetWebhookDebugByDeliveryId = useMemo(() => {
    const entries = budgetWebhookDebug?.entries ?? [];
    return new Map(
      entries
        .filter((entry) => entry.deliveryId)
        .map((entry) => [entry.deliveryId, entry]),
    );
  }, [budgetWebhookDebug]);
  const budgetWebhookDeliverySourceCounts = useMemo(() => {
    const entries = budgetWebhookDeliveries?.entries ?? [];
    return {
      all: entries.length,
      budget: entries.filter((entry) => entry.source === "budget").length,
      task_repair: entries.filter((entry) => entry.source === "task_repair").length,
      test: entries.filter((entry) => entry.source === "test").length,
    };
  }, [budgetWebhookDeliveries]);
  const filteredBudgetWebhookDeliveries = useMemo(() => {
    const entries = budgetWebhookDeliveries?.entries ?? [];
    return budgetWebhookDeliveryFilter === "all"
      ? entries
      : entries.filter((entry) => entry.source === budgetWebhookDeliveryFilter);
  }, [budgetWebhookDeliveries, budgetWebhookDeliveryFilter]);
  const visibleBudgetWebhookDeliveries = filteredBudgetWebhookDeliveries.slice(0, 6);
  const filteredBudgetWebhookRetryable = filteredBudgetWebhookDeliveries.filter(
    (entry) => entry.retryable,
  ).length;
  const filteredBudgetWebhookStats = useMemo(
    () => ({
      total: filteredBudgetWebhookDeliveries.length,
      success: filteredBudgetWebhookDeliveries.filter((entry) => entry.status === "success")
        .length,
      failed: filteredBudgetWebhookDeliveries.filter((entry) => entry.status === "failed")
        .length,
      retryable: filteredBudgetWebhookRetryable,
    }),
    [filteredBudgetWebhookDeliveries, filteredBudgetWebhookRetryable],
  );
  const filteredBudgetWebhookFailureReasons = useMemo(() => {
    const reasons = new Map<string, BudgetWebhookFailureReason>();
    for (const entry of filteredBudgetWebhookDeliveries) {
      if (!entry.failureKind || ["none", "pending"].includes(entry.failureKind)) continue;
      const current = reasons.get(entry.failureKind) ?? {
        kind: entry.failureKind,
        label: entry.failureLabel,
        hint: entry.failureHint,
        count: 0,
        retryable: 0,
      };
      current.count += 1;
      if (entry.retryable) current.retryable += 1;
      reasons.set(entry.failureKind, current);
    }
    return Array.from(reasons.values()).sort(
      (first, second) => second.count - first.count || second.retryable - first.retryable,
    );
  }, [filteredBudgetWebhookDeliveries]);
  const budgetWebhookQualityChecks = useMemo(() => {
    const checks: BudgetWebhookQualityCheck[] = [];
    const addCheck = (check: BudgetWebhookQualityCheck) => checks.push(check);
    const webhookEnabled = automationSettings.budgetAlertWebhookEnabled;
    const webhookUrl = (automationSettings.budgetAlertWebhookUrl ?? "").trim();
    const webhookSecret = (automationSettings.budgetAlertWebhookSecret ?? "").trim();
    const minSeverity =
      automationSettings.budgetAlertWebhookMinSeverity ??
      DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookMinSeverity;

    if (!webhookEnabled) {
      addCheck({
        id: "disabled",
        severity: "warn",
        label: "Webhook 未启用",
        detail: "保存后不会真实推送预算或修复任务告警。",
        target: "[data-budget-webhook-enabled]",
      });
    }

    if (webhookEnabled && !webhookUrl) {
      addCheck({
        id: "missing-url",
        severity: "fail",
        label: "Webhook URL 未填写",
        detail: "启用后必须填写可访问的 http/https 地址。",
        target: "[data-budget-webhook-url]",
      });
    } else if (webhookUrl && !isValidWebhookUrl(webhookUrl)) {
      addCheck({
        id: "invalid-url",
        severity: "fail",
        label: "Webhook URL 格式异常",
        detail: "只支持 http 或 https 地址，保存前先修正目标 URL。",
        target: "[data-budget-webhook-url]",
      });
    }

    if (webhookEnabled && webhookUrl && !webhookSecret) {
      addCheck({
        id: "missing-secret",
        severity: "warn",
        label: "签名密钥为空",
        detail: "请求可以发送，但接收端无法校验 X-Gainbrief-Signature。",
        target: "[data-budget-webhook-secret]",
      });
    }

    if (minSeverity === "critical") {
      addCheck({
        id: "critical-only",
        severity: "warn",
        label: "只推严重告警",
        detail: "提醒级预算告警和多数修复任务提醒会被过滤。",
        target: "[data-budget-webhook-min-severity]",
      });
    }

    if (
      budgetAlertSeverityRank(budgetWebhookSampleSeverity) <
      budgetAlertSeverityRank(minSeverity)
    ) {
      addCheck({
        id: "sample-severity-blocked",
        severity: "warn",
        label: "当前样例会被级别拦截",
        detail: `${budgetAlertSeverityLabel(budgetWebhookSampleSeverity)}低于最小级别 ${budgetAlertSeverityLabel(minSeverity)}。`,
        target: "[data-budget-webhook-min-severity]",
      });
    }

    if (
      budgetWebhookSampleEvent === "budget_alert.resolved" &&
      !automationSettings.budgetAlertWebhookOnResolved
    ) {
      addCheck({
        id: "resolved-disabled",
        severity: "warn",
        label: "处理完成事件未开启",
        detail: "当前样例是处理完成事件，但保存后不会推送 resolved。",
      });
    }

    if (automationSettings.budgetAlertWebhookPayloadTemplate === "custom") {
      const fields = [
        {
          id: "event",
          label: "event 字段",
          value: automationSettings.budgetAlertWebhookFieldEvent ?? "",
        },
        {
          id: "title",
          label: "title 字段",
          value: automationSettings.budgetAlertWebhookFieldTitle ?? "",
        },
        {
          id: "message",
          label: "message 字段",
          value: automationSettings.budgetAlertWebhookFieldMessage ?? "",
        },
        {
          id: "severity",
          label: "severity 字段",
          value: automationSettings.budgetAlertWebhookFieldSeverity ?? "",
        },
        {
          id: "time",
          label: "time 字段",
          value: automationSettings.budgetAlertWebhookFieldTime ?? "",
        },
      ];
      const seenFields = new Map<string, string>();
      for (const field of fields) {
        const value = field.value.trim();
        const target = `[data-budget-webhook-field="${field.id}"]`;
        if (!value) {
          addCheck({
            id: `missing-field-${field.id}`,
            severity: "fail",
            label: `${field.label}为空`,
            detail: "自定义模板需要完整字段映射，否则接收端会丢关键字段。",
            target,
          });
          continue;
        }
        if (!isValidWebhookFieldPath(value)) {
          addCheck({
            id: `invalid-field-${field.id}`,
            severity: "fail",
            label: `${field.label}路径异常`,
            detail: "字段路径最多 5 段，只支持字母、数字、下划线和连字符。",
            target,
          });
        }
        const normalizedValue = value.toLowerCase();
        const previous = seenFields.get(normalizedValue);
        if (previous) {
          addCheck({
            id: `duplicate-field-${field.id}`,
            severity: "warn",
            label: `${field.label}与 ${previous} 重复`,
            detail: "重复路径会让后写入的字段覆盖前一个字段。",
            target,
          });
        } else {
          seenFields.set(normalizedValue, field.label);
        }
      }
    }

    if (!budgetWebhookPreview) {
      addCheck({
        id: "missing-preview",
        severity: "warn",
        label: "尚未生成发送前模拟",
        detail: "保存前建议点一次预览，确认最终 body、headers 和规则判断。",
      });
    } else if (!budgetWebhookPreview.wouldSend) {
      addCheck({
        id: "preview-blocked",
        severity: webhookEnabled ? "fail" : "warn",
        label: "模拟结果会被拦截",
        detail: budgetWebhookPreview.blockedReason || "当前规则判断不会发送。",
      });
    }

    if (!checks.some((check) => check.severity !== "pass")) {
      addCheck({
        id: "ready",
        severity: "pass",
        label: "Webhook 配置可保存",
        detail: "URL、模板、字段映射和当前样例模拟都已通过。",
      });
    }

    return checks;
  }, [
    automationSettings.budgetAlertWebhookEnabled,
    automationSettings.budgetAlertWebhookFieldEvent,
    automationSettings.budgetAlertWebhookFieldMessage,
    automationSettings.budgetAlertWebhookFieldSeverity,
    automationSettings.budgetAlertWebhookFieldTime,
    automationSettings.budgetAlertWebhookFieldTitle,
    automationSettings.budgetAlertWebhookMinSeverity,
    automationSettings.budgetAlertWebhookOnResolved,
    automationSettings.budgetAlertWebhookPayloadTemplate,
    automationSettings.budgetAlertWebhookSecret,
    automationSettings.budgetAlertWebhookUrl,
    budgetWebhookPreview,
    budgetWebhookSampleEvent,
    budgetWebhookSampleSeverity,
  ]);
  const budgetWebhookQualityStatus = budgetWebhookQualityTone(budgetWebhookQualityChecks);
  const budgetWebhookBlockingCheck = budgetWebhookQualityChecks.find(
    (check) => check.severity === "fail",
  );
  const budgetWebhookUnsavedChanges = useMemo(() => {
    const changes: BudgetWebhookUnsavedChange[] = [];
    const addChange = (
      id: string,
      label: string,
      before: string,
      after: string,
      target?: string,
    ) => {
      if (before === after) return;
      changes.push({ id, label, before, after, target });
    };
    addChange(
      "enabled",
      "启用状态",
      booleanSettingLabel(savedAutomationSettings.budgetAlertWebhookEnabled),
      booleanSettingLabel(automationSettings.budgetAlertWebhookEnabled),
      "[data-budget-webhook-enabled]",
    );
    addChange(
      "url",
      "Webhook URL",
      compactWebhookValue(savedAutomationSettings.budgetAlertWebhookUrl ?? ""),
      compactWebhookValue(automationSettings.budgetAlertWebhookUrl ?? ""),
      "[data-budget-webhook-url]",
    );
    addChange(
      "secret",
      "签名密钥",
      secretSettingLabel(savedAutomationSettings.budgetAlertWebhookSecret ?? ""),
      secretSettingLabel(automationSettings.budgetAlertWebhookSecret ?? ""),
      "[data-budget-webhook-secret]",
    );
    addChange(
      "severity",
      "最小级别",
      budgetAlertSeverityLabel(
        savedAutomationSettings.budgetAlertWebhookMinSeverity ??
          DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookMinSeverity,
      ),
      budgetAlertSeverityLabel(
        automationSettings.budgetAlertWebhookMinSeverity ??
          DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookMinSeverity,
      ),
      "[data-budget-webhook-min-severity]",
    );
    addChange(
      "resolved",
      "处理完成推送",
      booleanSettingLabel(savedAutomationSettings.budgetAlertWebhookOnResolved),
      booleanSettingLabel(automationSettings.budgetAlertWebhookOnResolved),
      "[data-budget-webhook-resolved]",
    );
    addChange(
      "template",
      "Payload 模板",
      budgetWebhookPayloadTemplateLabel(
        savedAutomationSettings.budgetAlertWebhookPayloadTemplate ??
          DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookPayloadTemplate,
      ),
      budgetWebhookPayloadTemplateLabel(
        automationSettings.budgetAlertWebhookPayloadTemplate ??
          DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookPayloadTemplate,
      ),
      "[data-budget-webhook-template]",
    );
    (
      [
        ["event", "event 字段", "budgetAlertWebhookFieldEvent"],
        ["title", "title 字段", "budgetAlertWebhookFieldTitle"],
        ["message", "message 字段", "budgetAlertWebhookFieldMessage"],
        ["severity-field", "severity 字段", "budgetAlertWebhookFieldSeverity"],
        ["time", "time 字段", "budgetAlertWebhookFieldTime"],
      ] as Array<[string, string, keyof AutomationSettings]>
    ).forEach(([id, label, key]) => {
      addChange(
        id,
        label,
        compactWebhookValue(String(savedAutomationSettings[key] ?? "")),
        compactWebhookValue(String(automationSettings[key] ?? "")),
        `[data-budget-webhook-field="${id === "severity-field" ? "severity" : id}"]`,
      );
    });
    return changes;
  }, [
    automationSettings.budgetAlertWebhookEnabled,
    automationSettings.budgetAlertWebhookFieldEvent,
    automationSettings.budgetAlertWebhookFieldMessage,
    automationSettings.budgetAlertWebhookFieldSeverity,
    automationSettings.budgetAlertWebhookFieldTime,
    automationSettings.budgetAlertWebhookFieldTitle,
    automationSettings.budgetAlertWebhookMinSeverity,
    automationSettings.budgetAlertWebhookOnResolved,
    automationSettings.budgetAlertWebhookPayloadTemplate,
    automationSettings.budgetAlertWebhookSecret,
    automationSettings.budgetAlertWebhookUrl,
    savedAutomationSettings.budgetAlertWebhookEnabled,
    savedAutomationSettings.budgetAlertWebhookFieldEvent,
    savedAutomationSettings.budgetAlertWebhookFieldMessage,
    savedAutomationSettings.budgetAlertWebhookFieldSeverity,
    savedAutomationSettings.budgetAlertWebhookFieldTime,
    savedAutomationSettings.budgetAlertWebhookFieldTitle,
    savedAutomationSettings.budgetAlertWebhookMinSeverity,
    savedAutomationSettings.budgetAlertWebhookOnResolved,
    savedAutomationSettings.budgetAlertWebhookPayloadTemplate,
    savedAutomationSettings.budgetAlertWebhookSecret,
    savedAutomationSettings.budgetAlertWebhookUrl,
  ]);
  const budgetWebhookEventMatrix = useMemo<BudgetWebhookEventMatrixRow[]>(
    () =>
      BUDGET_WEBHOOK_SAMPLE_EVENTS.map((event) => {
        const severity = budgetWebhookSamplePreset(event).severity;
        return {
          event,
          severity,
          blockedReason: budgetWebhookEventBlockedReason(
            automationSettings,
            event,
            severity,
          ),
        };
      }),
    [
      automationSettings.budgetAlertWebhookEnabled,
      automationSettings.budgetAlertWebhookMinSeverity,
      automationSettings.budgetAlertWebhookOnResolved,
      automationSettings.budgetAlertWebhookUrl,
    ],
  );
  const distributionDeliverySummary = distributionDeliveries?.summary ?? {
    total: 0,
    success: 0,
    failed: 0,
    retryable: 0,
    channels: 0,
  };
  const visibleDistributionDeliveries =
    distributionDeliveries?.entries.slice(0, 6) ?? [];
  const channelCapabilitySummary = channelCapabilityMatrix?.summary ?? {
    channels: 0,
    ready: 0,
    blocked: 0,
    create: 0,
    update: 0,
    delete: 0,
    cover: 0,
    tags: 0,
  };
  const visibleChannelCapabilityRows = channelCapabilityMatrix?.rows ?? [];
  const queueDistributionSummary = queueDistributionMatrix?.summary ?? {
    channels: 0,
    activeChannels: 0,
    totalJobs: 0,
    dueJobs: 0,
    blockedJobs: 0,
    publishedJobs: 0,
  };
  const visibleQueueDistributionRows =
    queueDistributionMatrix?.rows
      .filter((row) => row.counts.total > 0 || !row.implicit)
      .slice(0, 8) ?? [];
  const filteredSourceTemplates = useMemo(
    () =>
      sourceTemplateCategory === "all"
        ? SOURCE_TEMPLATES
        : SOURCE_TEMPLATES.filter(
            (template) => template.category === sourceTemplateCategory,
          ),
    [sourceTemplateCategory],
  );
  const sourceTemplateExistingUrls = useMemo(
    () =>
      new Set(
        automationSettings.collectSources.map((source) =>
          normalizedSourceUrl(source.url),
        ),
      ),
    [automationSettings.collectSources],
  );
  const collectSourceRunSummaryById = useMemo(
    () => new Map(collectSourceRunHistory.summary.map((item) => [item.sourceId, item])),
    [collectSourceRunHistory.summary],
  );
  const collectSourceQuality = useMemo(() => {
    const entries = collectSourceRunHistory.entries;
    const totalRuns = entries.length;
    const successRuns = entries.filter((entry) => entry.status === "success").length;
    const failedRuns = entries.filter((entry) => entry.status === "failed").length;
    const measuredRuns = successRuns + failedRuns;
    const collected = entries.reduce((sum, entry) => sum + entry.collected, 0);
    const skipped = entries.reduce((sum, entry) => sum + entry.skipped, 0);
    const successRate =
      measuredRuns > 0 ? Math.round((successRuns / measuredRuns) * 100) : 0;
    const topReason = collectSourceRunHistory.reasons[0] ?? null;
    const worstTrend =
      [...collectSourceRunHistory.trend]
        .filter((item) => item.failedRuns > 0 || item.duplicateOnlyRuns > 0 || item.emptyRuns > 0)
        .sort(
          (first, second) =>
            second.failedRuns +
              second.duplicateOnlyRuns +
              second.emptyRuns -
              (first.failedRuns + first.duplicateOnlyRuns + first.emptyRuns),
        )[0] ?? null;
    const noisySources = collectSourceRunHistory.summary
      .filter((item) => item.failedRuns > 0 || item.successRate < 80)
      .sort((first, second) => second.failedRuns - first.failedRuns)
      .slice(0, 3);
    const bestSource =
      [...collectSourceRunHistory.summary].sort(
        (first, second) =>
          second.collected - first.collected || second.successRate - first.successRate,
      )[0] ?? null;
    return {
      totalRuns,
      successRuns,
      failedRuns,
      collected,
      skipped,
      successRate,
      topReason,
      worstTrend,
      noisySources,
      bestSource,
      trend: collectSourceRunHistory.trend.slice(-7),
      reasons: collectSourceRunHistory.reasons.slice(0, 6),
      recommendations: collectSourceRunHistory.recommendations ?? [],
      recent: entries.slice(0, 8),
    };
  }, [collectSourceRunHistory]);
  useEffect(() => {
    localStorage.setItem(WORKSPACE_PAGE_KEY, activePage);
    localStorage.setItem(AUTOMATION_SECTION_KEY, automationSection);
    const targetPath =
      activePage === "automation"
        ? AUTOMATION_SECTION_META[automationSection].path
        : WORKSPACE_PAGE_META[activePage].path;
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, "", targetPath);
    }
  }, [activePage, automationSection]);

  useEffect(() => {
    if (activePage !== "knowledge" || !knowledgeFocus) return;
    const chunkSelector = `[data-knowledge-chunk-id="${cssAttributeValue(
      knowledgeFocus.chunkId,
    )}"]`;
    const baseSelector = `[data-knowledge-base-id="${cssAttributeValue(
      knowledgeFocus.baseId,
    )}"]`;
    const target =
      document.querySelector<HTMLElement>(chunkSelector) ??
      document.querySelector<HTMLElement>(baseSelector);
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activePage, knowledgeBases, knowledgeFocus]);

  useEffect(() => {
    function syncPageFromHistory() {
      const page = workspacePageFromPath(window.location.pathname) ?? "dashboard";
      setActivePage(page);
      if (page === "automation") {
        setAutomationSection(automationSectionFromPath(window.location.pathname) ?? "worker");
      }
    }

    window.addEventListener("popstate", syncPageFromHistory);
    return () => window.removeEventListener("popstate", syncPageFromHistory);
  }, []);

  useEffect(() => {
    localStorage.setItem(ACTIVE_ACCOUNT_KEY, activeAccountId);
  }, [activeAccountId]);

  useEffect(() => {
    if (publishSimulationBaselineId) {
      localStorage.setItem(PUBLISH_SIMULATION_BASELINE_KEY, publishSimulationBaselineId);
      return;
    }
    localStorage.removeItem(PUBLISH_SIMULATION_BASELINE_KEY);
  }, [publishSimulationBaselineId]);

  useEffect(() => {
    const cachedSpaces = activeAccount?.spaces ?? [];
    setSpaces(cachedSpaces);
    if (cachedSpaces.length > 0) {
      setSpaceSlug((current) => pickSpaceSlug(cachedSpaces, current));
      setAutomationSettings((current) => ({
        ...current,
        defaultSpaceSlug: pickSpaceSlug(cachedSpaces, current.defaultSpaceSlug),
      }));
    }
  }, [activeAccountId, activeAccount?.spacesSyncedAt]);

  useEffect(() => {
    localStorage.setItem(API_BASE_KEY, apiBase);
  }, [apiBase]);

  useEffect(() => {
    localStorage.removeItem(LEGACY_ACCOUNTS_KEY);
    localStorage.removeItem(LEGACY_CONTENT_KEY);
    localStorage.removeItem(LEGACY_QUEUE_KEY);
    void loadAccounts();
    void loadAiSettings();
    void loadPromptSkills();
    void loadWorkflowState();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setScheduleNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (
      activeDistributionStrategies.length > 0 &&
      !activeDistributionStrategies.some(
        (strategy) => strategy.id === selectedDistributionStrategyId,
      )
    ) {
      setSelectedDistributionStrategyId(activeDistributionStrategies[0].id);
    }
  }, [activeDistributionStrategies, selectedDistributionStrategyId]);

  useEffect(() => {
    setQueueBatchPreview(null);
  }, [
    selectedDistributionStrategyId,
    title,
    body,
    spaceSlug,
    tags,
    status,
    coverUrl,
    queueScheduledAt,
    queueAccountGroup,
  ]);

  useEffect(() => {
    setBudgetWebhookPreview(null);
  }, [
    automationSettings.budgetAlertWebhookEnabled,
    automationSettings.budgetAlertWebhookUrl,
    automationSettings.budgetAlertWebhookSecret,
    automationSettings.budgetAlertWebhookMinSeverity,
    automationSettings.budgetAlertWebhookPayloadTemplate,
    automationSettings.budgetAlertWebhookFieldEvent,
    automationSettings.budgetAlertWebhookFieldTitle,
    automationSettings.budgetAlertWebhookFieldMessage,
    automationSettings.budgetAlertWebhookFieldSeverity,
    automationSettings.budgetAlertWebhookFieldTime,
    budgetWebhookSampleEvent,
    budgetWebhookSampleSeverity,
    budgetWebhookSampleTitle,
    budgetWebhookSampleMessage,
  ]);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl("");
      return;
    }
    const objectUrl = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [coverFile]);

  function log(message: string, tone: LogTone = "info") {
    setLogs((current) => [
      {
        id: safeId(),
        time: new Date().toISOString(),
        tone,
        message,
      },
      ...current.slice(0, 11),
    ]);
  }

  async function apiRequest<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      formData?: FormData;
      accountId?: string;
    } = {},
  ): Promise<T> {
    const requestAccountId = options.accountId ?? activeAccountId;
    if (!requestAccountId) throw new Error("请先选择或添加 API token。");
    const headers = new Headers({ "x-account-id": requestAccountId });
    let bodyValue: BodyInit | undefined;
    if (options.formData) {
      bodyValue = options.formData;
    } else if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
      bodyValue = JSON.stringify(options.body);
    }

    const response = await fetch(`${normalizedBase}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: bodyValue,
    });
    if (!response.ok) {
      throw new Error(await parseError(response));
    }
    if (response.status === 204) return null as T;
    return (await response.json()) as T;
  }

  async function publisherRequest<T>(
    path: string,
    options: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const headers = new Headers();
    let bodyValue: BodyInit | undefined;
    if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
      bodyValue = JSON.stringify(options.body);
    }
    const response = await fetch(`/publisher-api${path}`, {
      method: options.method ?? "GET",
      headers,
      body: bodyValue,
    });
    if (!response.ok) {
      throw new Error(await parseError(response));
    }
    if (response.status === 204) return null as T;
    return (await response.json()) as T;
  }

  function applyAutomationStatus(status: AutomationStatus) {
    const settings = { ...DEFAULT_AUTOMATION_SETTINGS, ...status.settings };
    const collectSources = collectSourcesFromSettings(settings);
    settings.collectSources = collectSources;
    settings.rssSources = collectSources
      .filter((source) => source.type === "rss")
      .map((source) => source.url);
    settings.budgetDowngradeOrder = normalizeBudgetDowngradeOrder(
      settings.budgetDowngradeOrder,
    );
    setAutomationSettings(settings);
    setSavedAutomationSettings(settings);
    setAutomationRuntime(status.runtime);
    setAutomationQueue(status.queue);
    setAutomationLog(status.logs);
    setAutomationBudget(status.budget ?? null);
    setAutomationTags(joinTags(settings.collectTags));
  }

  function resetComposer() {
    setSelectedPostId(null);
    setTitle("");
    setBody(initialBody);
    setStatus("draft");
    setTags("api-test");
    setCoverUrl("");
    setCoverFile(null);
    setComposerKnowledgeCitations([]);
    if (activeSpaces[0]) setSpaceSlug(activeSpaces[0].slug);
  }

  function saveAccount(event: FormEvent) {
    event.preventDefault();
    void saveAccountToBackend();
  }

  function saveAiSettings(event: FormEvent) {
    event.preventDefault();
    void saveAiSettingsToBackend();
  }

  function changeAiProvider(provider: string) {
    setNewAiProvider(provider);
    if (provider === "anthropic") {
      setNewAiBaseUrl(DEFAULT_CLAUDE_BASE);
      setNewAiModel(DEFAULT_CLAUDE_MODEL);
      return;
    }
    setNewAiBaseUrl(DEFAULT_OPENAI_BASE);
    setNewAiModel(newAiSlot === "image" ? DEFAULT_IMAGE_MODEL : DEFAULT_OPENAI_MODEL);
  }

  function changeAiSlot(slot: AiSlot) {
    setNewAiSlot(slot);
    if (slot === "image" && newAiProvider === "openai-compatible") {
      setNewAiModel(DEFAULT_IMAGE_MODEL);
    }
  }

  async function loadAccounts() {
    await withBusy("accounts", async () => {
      const result = await publisherRequest<{
        accounts: Account[];
        usage?: AccountUsage[];
      }>("/accounts");
      setAccounts(result.accounts);
      setAccountUsage(result.usage ?? []);
      if (result.accounts.length === 0) {
        setActiveAccountId("");
      }
      if (
        result.accounts.length > 0 &&
        !result.accounts.some((account) => account.id === activeAccountId)
      ) {
        setActiveAccountId(result.accounts[0].id);
      }
      log(`已从本地后端加载 ${result.accounts.length} 个 token 配置。`, "ok");
    });
  }

  async function loadAiSettings() {
    try {
      const result = await publisherRequest<{
        settings: AiSettings;
        profiles: AiSettings[];
        activeProfileIds: Record<string, string>;
      }>("/ai/settings");
      setAiProfiles(result.profiles);
      setActiveAiProfileIds(result.activeProfileIds);
      setAiSettings(result.settings);
    } catch (error) {
      log(error instanceof Error ? error.message : String(error), "error");
    }
  }

  async function loadPromptSkills() {
    try {
      const result = await publisherRequest<{ skills: PromptSkill[] }>(
        "/prompt-skills",
      );
      setPromptSkills(result.skills);
      if (
        selectedPromptSkillId &&
        !result.skills.some((skill) => skill.id === selectedPromptSkillId)
      ) {
        setSelectedPromptSkillId("");
      }
    } catch (error) {
      log(error instanceof Error ? error.message : String(error), "error");
    }
  }

  async function uploadPromptSkill(file: File | null) {
    if (!file) return;
    const content = await file.text();
    await withBusy("skill-upload", async () => {
      const result = await publisherRequest<{ skill: PromptSkill }>(
        "/prompt-skills",
        {
          method: "POST",
          body: {
            name: file.name,
            content,
            sourceUrl: "",
            slots: [newAiSlot],
          },
        },
      );
      setPromptSkills((current) => [result.skill, ...current]);
      setSelectedPromptSkillId(result.skill.id);
      log(`已上传 Prompt Skill：「${result.skill.name}」。`, "ok");
    });
  }

  async function importPromptSkillFromUrl() {
    const url = skillImportUrl.trim();
    if (!url) {
      log("请填写 GitHub 仓库、目录、raw/blob 或文本链接。", "warn");
      return;
    }
    await withBusy("skill-import", async () => {
      const result = await publisherRequest<{ skill: PromptSkill }>(
        "/prompt-skills/import-url",
        {
          method: "POST",
          body: {
            url,
            slots: [newAiSlot],
          },
        },
      );
      setPromptSkills((current) => [result.skill, ...current]);
      setSelectedPromptSkillId(result.skill.id);
      setSkillImportUrl("");
      log(`已导入 Prompt Skill：「${result.skill.name}」。`, "ok");
    });
  }

  function removePromptSkill(skillId: string) {
    void withBusy("skill-remove", async () => {
      await publisherRequest<null>(`/prompt-skills/${skillId}`, {
        method: "DELETE",
      });
      setPromptSkills((current) => current.filter((skill) => skill.id !== skillId));
      if (selectedPromptSkillId === skillId) setSelectedPromptSkillId("");
      log("已删除 Prompt Skill。");
    });
  }

  async function loadCostLedger(options: { quiet?: boolean } = {}) {
    const result = await publisherRequest<ApiCostLedger>("/cost-log");
    setApiCostLedger(result);
    setAutomationBudget(result.budget);
    if (!options.quiet) {
      log("已刷新真实 API 调用流水。", "ok");
    }
    return result;
  }

  async function loadBudgetStrategyHistory(options: { quiet?: boolean } = {}) {
    const result = await publisherRequest<{ entries: BudgetStrategyHistoryEntry[] }>(
      "/automation/budget-strategy-history",
    );
    setBudgetStrategyHistory(result.entries);
    if (!options.quiet) {
      log("已刷新预算策略版本历史。", "ok");
    }
    return result.entries;
  }

  async function loadPublishSimulationHistory(options: { quiet?: boolean } = {}) {
    const result = await publisherRequest<{ entries: PublishSimulationResult[] }>(
      "/simulations/publish-policy/history",
    );
    setPublishSimulationHistory(result.entries);
    if (!options.quiet) {
      log("已刷新发布压测历史。", "ok");
    }
    return result.entries;
  }

  async function loadCollectSourceRunHistory(options: { quiet?: boolean } = {}) {
    const result = await publisherRequest<CollectSourceRunHistory>(
      "/automation/sources/history",
    );
    setCollectSourceRunHistory(result);
    if (!options.quiet) {
      log("已刷新采集源运行历史。", "ok");
    }
    return result;
  }

  async function loadBudgetAlerts(options: { quiet?: boolean } = {}) {
    const result = await publisherRequest<BudgetAlertInbox>(
      "/automation/budget-alerts",
    );
    setBudgetAlertInbox(result);
    if (!options.quiet) {
      log("已刷新自动化告警。", "ok");
    }
    return result;
  }

  async function loadBudgetWebhookDeliveries(options: { quiet?: boolean } = {}) {
    const result = await publisherRequest<BudgetWebhookDeliveryLedger>(
      "/automation/budget-webhook-deliveries",
    );
    setBudgetWebhookDeliveries(result);
    if (!options.quiet) {
      log("已刷新 Webhook 投递历史。", "ok");
    }
    return result;
  }

  function applyTaskLibrary(result: TaskLibrary) {
    setPublisherTasks(result.tasks);
    setTaskSummary(result.summary);
  }

  function applyTaskApplicationHistory(result: TaskApplicationHistory) {
    setTaskApplications(result.entries);
  }

  function applyTaskVersionHistory(result: TaskVersionHistory) {
    setTaskVersions(result.entries);
  }

  function applyTaskMetrics(result: TaskMetricsReport) {
    setTaskMetricsReport(result);
  }

  function applyTaskRunReportHistory(result: TaskRunReportHistory) {
    setTaskRunReports(result.entries);
    setExpandedTaskReportId((current) =>
      result.entries.some((entry) => entry.id === current) ? current : "",
    );
  }

  function toggleNewTaskModelSlot(slot: AiSlot) {
    setNewTaskModelSlots((current) => {
      if (current.includes(slot)) {
        return current.length === 1 ? current : current.filter((item) => item !== slot);
      }
      return [...current, slot].sort(
        (first, second) => AI_SLOT_ORDER.indexOf(first) - AI_SLOT_ORDER.indexOf(second),
      );
    });
  }

  async function loadTasks(options: { quiet?: boolean } = {}) {
    const [
      result,
      applicationsResult,
      versionsResult,
      metricsResult,
      reportsResult,
    ] = await Promise.all([
      publisherRequest<TaskLibrary>("/tasks"),
      publisherRequest<TaskApplicationHistory>("/tasks/applications"),
      publisherRequest<TaskVersionHistory>("/tasks/versions"),
      publisherRequest<TaskMetricsReport>("/tasks/metrics"),
      publisherRequest<TaskRunReportHistory>("/tasks/reports"),
    ]);
    applyTaskLibrary(result);
    applyTaskApplicationHistory(applicationsResult);
    applyTaskVersionHistory(versionsResult);
    applyTaskMetrics(metricsResult);
    applyTaskRunReportHistory(reportsResult);
    if (!options.quiet) {
      log(`已刷新 ${result.tasks.length} 个任务模板/实例。`, "ok");
    }
    return result;
  }

  async function loadTaskMetrics(options: { quiet?: boolean } = {}) {
    const refresh = async () => {
      const result = await publisherRequest<TaskMetricsReport>("/tasks/metrics");
      applyTaskMetrics(result);
      if (!options.quiet) {
        log("已刷新任务执行指标。", "ok");
      }
      return result;
    };
    return options.quiet ? refresh() : withBusy("task-metrics", refresh);
  }

  async function loadTaskRunReports(
    options: {
      quiet?: boolean;
      query?: string;
      trend?: TaskReportTrendFilter;
      failureOnly?: boolean;
    } = {},
  ) {
    const refresh = async () => {
      const query = options.query ?? taskReportQuery;
      const trend = options.trend ?? taskReportTrend;
      const failureOnly = options.failureOnly ?? taskReportFailureOnly;
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (trend !== "all") params.set("trend", trend);
      if (failureOnly) params.set("failure_only", "true");
      const queryString = params.toString();
      const result = await publisherRequest<TaskRunReportHistory>(
        `/tasks/reports${queryString ? `?${queryString}` : ""}`,
      );
      applyTaskRunReportHistory(result);
      if (!options.quiet) {
        const filterCount = [query.trim(), trend !== "all" ? trend : "", failureOnly ? "fail" : ""]
          .filter(Boolean)
          .length;
        log(
          filterCount > 0
            ? `已筛出 ${result.summary.total} 条复盘报告。`
            : `已刷新 ${result.summary.total} 条复盘报告。`,
          "ok",
        );
      }
      return result;
    };
    return options.quiet ? refresh() : withBusy("task-report-filter", refresh);
  }

  async function createTaskFromCurrentAutomation(event: FormEvent) {
    event.preventDefault();
    await withBusy("task-create", async () => {
      const result = await publisherRequest<
        TaskLibrary & { task: PublisherTask; versions?: TaskVersionHistory }
      >(
        "/tasks",
        {
          method: "POST",
          body: {
            name: newTaskName,
            description: newTaskDescription,
            kind: newTaskKind,
            status: newTaskStatus,
            publishScope: newTaskPublishScope,
            reviewRequired: newTaskReviewRequired,
            targetArticles: Number(newTaskTargetArticles) || 30,
            modelSlots: newTaskModelSlots,
            settings: automationSettingsPayload(),
          },
        },
      );
      applyTaskLibrary(result);
      if (result.versions) applyTaskVersionHistory(result.versions);
      await loadTaskMetrics({ quiet: true });
      log(`已创建${publisherTaskKindLabel(result.task.kind)}：「${result.task.name}」。`, "ok");
    });
  }

  function applyChannelLibrary(result: DistributionChannelLibrary) {
    setDistributionChannels(result.channels);
    setChannelSummary(result.summary);
  }

  function applyDistributionStrategyLibrary(result: DistributionStrategyLibrary) {
    setDistributionStrategies(result.strategies);
    setDistributionStrategySummary(result.summary);
    const active = result.strategies.find((strategy) => strategy.status === "active");
    if (
      active &&
      !result.strategies.some(
        (strategy) => strategy.id === selectedDistributionStrategyId,
      )
    ) {
      setSelectedDistributionStrategyId(active.id);
    }
  }

  async function loadDistributionStrategies(options: { quiet?: boolean } = {}) {
    const refresh = async () => {
      const result = await publisherRequest<DistributionStrategyLibrary>(
        "/distribution-strategies",
      );
      applyDistributionStrategyLibrary(result);
      if (!options.quiet) {
        log(`已刷新 ${result.strategies.length} 个分发策略。`, "ok");
      }
      return result;
    };
    return options.quiet
      ? refresh()
      : withBusy("distribution-strategies-load", refresh);
  }

  function toggleNewStrategyChannel(channelId: string, checked: boolean) {
    setNewStrategyChannelIds((current) => {
      if (checked) {
        return Array.from(new Set([...current, channelId]));
      }
      const next = current.filter((id) => id !== channelId);
      return next.length > 0 ? next : [""];
    });
  }

  async function createDistributionStrategy(event: FormEvent) {
    event.preventDefault();
    const channelIds = newStrategyChannelIds.filter((id) =>
      queueChannelOptions.some((channel) => channel.id === id),
    );
    if (channelIds.length === 0) {
      log("请至少选择一个分发渠道。", "warn");
      return;
    }
    await withBusy("distribution-strategy-create", async () => {
      const result = await publisherRequest<
        DistributionStrategyLibrary & { strategy: DistributionStrategy }
      >("/distribution-strategies", {
        method: "POST",
        body: {
          name: newStrategyName,
          description: newStrategyDescription,
          status: newStrategyStatus,
          channelIds,
          defaultSpaceSlug: newStrategySpace,
          defaultPostStatus: newStrategyPostStatus,
          accountGroup: newStrategyAccountGroup,
          startDelayMinutes: Number(newStrategyStartDelay) || 0,
          perChannelSpacingMinutes: Number(newStrategySpacing) || 0,
        },
      });
      applyDistributionStrategyLibrary(result);
      setSelectedDistributionStrategyId(result.strategy.id);
      log(`已创建分发策略：「${result.strategy.name}」。`, "ok");
    });
  }

  async function updateDistributionStrategy(
    strategy: DistributionStrategy,
    patch: Partial<DistributionStrategy>,
  ) {
    await withBusy(`distribution-strategy-${strategy.id}`, async () => {
      const result = await publisherRequest<
        DistributionStrategyLibrary & { strategy: DistributionStrategy }
      >(`/distribution-strategies/${strategy.id}`, {
        method: "PATCH",
        body: patch,
      });
      applyDistributionStrategyLibrary(result);
      log(`已更新分发策略：「${result.strategy.name}」。`, "ok");
    });
  }

  async function deleteDistributionStrategy(strategy: DistributionStrategy) {
    if (!window.confirm(`删除分发策略「${strategy.name}」？`)) return;
    await withBusy(`distribution-strategy-delete-${strategy.id}`, async () => {
      await publisherRequest<null>(`/distribution-strategies/${strategy.id}`, {
        method: "DELETE",
      });
      setDistributionStrategies((current) =>
        current.filter((item) => item.id !== strategy.id),
      );
      if (selectedDistributionStrategyId === strategy.id) {
        setSelectedDistributionStrategyId("");
      }
      await loadDistributionStrategies({ quiet: true });
      log("已删除分发策略。", "ok");
    });
  }

  async function loadDistributionDeliveries(options: { quiet?: boolean } = {}) {
    const refresh = async () => {
      const result = await publisherRequest<DistributionDeliveryLedger>(
        "/channels/deliveries",
      );
      setDistributionDeliveries(result);
      if (!options.quiet) {
        log("已刷新渠道投递历史。", "ok");
      }
      return result;
    };
    return options.quiet
      ? refresh()
      : withBusy("channel-deliveries-load", refresh);
  }

  async function loadQueueDistributionMatrix(options: { quiet?: boolean } = {}) {
    const refresh = async () => {
      const result = await publisherRequest<QueueDistributionMatrix>(
        "/queue/distribution-matrix",
      );
      setQueueDistributionMatrix(result);
      if (!options.quiet) {
        log("已刷新批量分发视图。", "ok");
      }
      return result;
    };
    return options.quiet ? refresh() : withBusy("queue-distribution-load", refresh);
  }

  function changeNewChannelType(type: DistributionChannelType) {
    setNewChannelType(type);
    setNewChannelEndpoint(defaultChannelEndpoint(type));
    setNewChannelName(distributionChannelCreateName(type));
    setNewChannelWordpressUsername("");
    setNewChannelWordpressPassword("");
    setNewChannelDescription(distributionChannelDescription(type));
  }

  async function loadChannels(options: { quiet?: boolean } = {}) {
    const [result, deliveries, capabilities, strategies] = await Promise.all([
      publisherRequest<DistributionChannelLibrary>("/channels"),
      publisherRequest<DistributionDeliveryLedger>("/channels/deliveries"),
      publisherRequest<ChannelCapabilityMatrix>("/channels/capabilities"),
      publisherRequest<DistributionStrategyLibrary>("/distribution-strategies"),
    ]);
    applyChannelLibrary(result);
    setDistributionDeliveries(deliveries);
    setChannelCapabilityMatrix(capabilities);
    applyDistributionStrategyLibrary(strategies);
    if (!options.quiet) {
      log(`已刷新 ${result.channels.length} 个分发渠道。`, "ok");
    }
    return result;
  }

  async function retryDistributionDelivery(delivery: DistributionDelivery) {
    await withBusy(`channel-delivery-retry-${delivery.id}`, async () => {
      const result = await publisherRequest<DistributionDeliveryLedger>(
        `/channels/deliveries/${delivery.id}/retry`,
        { method: "POST" },
      );
      setDistributionDeliveries(result);
      await loadPublishingState();
      log(
        result.result?.statusCode && result.result.statusCode >= 400
          ? `渠道投递重试仍失败：${result.result.body?.error ?? delivery.title}`
          : `渠道投递已重试：${delivery.title}`,
        result.result?.statusCode && result.result.statusCode >= 400 ? "warn" : "ok",
      );
    });
  }

  async function retryFailedDistributionDeliveries() {
    await withBusy("channel-delivery-retry-failed", async () => {
      const result = await publisherRequest<DistributionDeliveryLedger>(
        "/channels/deliveries/retry-failed",
        { method: "POST" },
      );
      setDistributionDeliveries(result);
      await loadPublishingState();
      log("已重试可重试的渠道失败投递。", "ok");
    });
  }

  async function createDistributionChannel(event: FormEvent) {
    event.preventDefault();
    await withBusy("channel-create", async () => {
      const result = await publisherRequest<
        DistributionChannelLibrary & { channel: DistributionChannel }
      >("/channels", {
        method: "POST",
        body: {
          type: newChannelType,
          name: newChannelName,
          description: newChannelDescription,
          endpointUrl: newChannelEndpoint,
          status: newChannelStatus,
          defaultSpaceSlug: newChannelSpace,
          defaultPostStatus: automationSettings.defaultPostStatus,
          staticOutputPath: newChannelStaticPath,
          wordpressUsername: newChannelWordpressUsername,
          wordpressApplicationPassword: newChannelWordpressPassword,
        },
      });
      applyChannelLibrary(result);
      setNewChannelWordpressPassword("");
      log(`已创建分发渠道：「${result.channel.name}」。`, "ok");
    });
  }

  async function updateDistributionChannel(
    channel: DistributionChannel,
    patch: Partial<DistributionChannel>,
  ) {
    await withBusy(`channel-update-${channel.id}`, async () => {
      const result = await publisherRequest<
        DistributionChannelLibrary & { channel: DistributionChannel }
      >(`/channels/${channel.id}`, {
        method: "PATCH",
        body: patch,
      });
      applyChannelLibrary(result);
      log(`渠道「${result.channel.name}」已更新。`, "ok");
    });
  }

  async function testDistributionChannel(channel: DistributionChannel) {
    await withBusy(`channel-test-${channel.id}`, async () => {
      const result = await publisherRequest<
        DistributionChannelLibrary & {
          channel: DistributionChannel;
          test: { status: DistributionChannelHealth; message: string };
        }
      >(`/channels/${channel.id}/test`, { method: "POST" });
      applyChannelLibrary(result);
      log(
        `渠道检测：${result.test.message}`,
        result.test.status === "success"
          ? "ok"
          : result.test.status === "warning"
            ? "warn"
            : "error",
      );
    });
  }

  async function duplicateDistributionChannel(channel: DistributionChannel) {
    await withBusy(`channel-duplicate-${channel.id}`, async () => {
      const result = await publisherRequest<
        DistributionChannelLibrary & { channel: DistributionChannel }
      >(`/channels/${channel.id}/duplicate`, { method: "POST" });
      applyChannelLibrary(result);
      log(`已复制渠道：「${result.channel.name}」。`, "ok");
    });
  }

  async function deleteDistributionChannel(channel: DistributionChannel) {
    if (!window.confirm(`确定删除渠道「${channel.name}」吗？不会删除文章或任务。`)) {
      return;
    }
    await withBusy(`channel-delete-${channel.id}`, async () => {
      await publisherRequest<null>(`/channels/${channel.id}`, { method: "DELETE" });
      await loadChannels({ quiet: true });
      log(`已删除渠道：「${channel.name}」。`, "ok");
    });
  }

  function applyKnowledgeLibrary(result: KnowledgeLibrary) {
    setKnowledgeBases(result.bases);
    setKnowledgeSummary(result.summary);
  }

  async function loadKnowledge(options: { quiet?: boolean } = {}) {
    const result = await publisherRequest<KnowledgeLibrary>("/knowledge");
    applyKnowledgeLibrary(result);
    if (!options.quiet) {
      log(`已刷新 ${result.bases.length} 条知识资料。`, "ok");
    }
    return result;
  }

  async function createKnowledgeBase(event: FormEvent) {
    event.preventDefault();
    await withBusy("knowledge-create", async () => {
      const selectedSource = contentItems.find(
        (item) => item.id === newKnowledgeSourceId,
      );
      const result = await publisherRequest<
        KnowledgeLibrary & { base: KnowledgeBase; duplicate?: KnowledgeDuplicate }
      >("/knowledge", {
        method: "POST",
        body: {
          title:
            newKnowledgeTitle.trim() ||
            contentTitleValue(selectedSource) ||
            "未命名知识资料",
          description: newKnowledgeDescription,
          sourceType: newKnowledgeSourceId ? "content" : "manual",
          sourceContentId: newKnowledgeSourceId || undefined,
          content: newKnowledgeSourceId ? "" : newKnowledgeContent,
          category: newKnowledgeCategory,
          tags: splitTags(newKnowledgeTags),
        },
      });
      applyKnowledgeLibrary(result);
      setKnowledgeQuery(result.base.title);
      if (result.duplicate) {
        log(`已存在知识资料「${result.duplicate.title}」：${result.duplicate.reason}。`, "warn");
        return;
      }
      if (!newKnowledgeSourceId) {
        setNewKnowledgeContent("");
      }
      log(
        `已保存知识资料「${result.base.title}」，生成 ${result.base.chunkCount} 个切片。`,
        "ok",
      );
    });
  }

  async function createKnowledgeFromContent(item: ContentItem) {
    await withBusy(`knowledge-from-content-${item.id}`, async () => {
      const result = await publisherRequest<
        KnowledgeLibrary & { base: KnowledgeBase; duplicate?: KnowledgeDuplicate }
      >("/knowledge", {
        method: "POST",
        body: {
          title: contentTitleValue(item),
          description: `从素材「${contentTitleValue(item)}」沉淀为知识库。`,
          sourceType: "content",
          sourceContentId: item.id,
          category: item.sourceType,
          tags: item.tags,
        },
      });
      applyKnowledgeLibrary(result);
      setKnowledgeQuery(result.base.title);
      setActivePage("knowledge");
      if (result.duplicate) {
        log(`已存在知识资料「${result.duplicate.title}」：${result.duplicate.reason}。`, "warn");
        return;
      }
      log(
        `已把素材沉淀为知识资料「${result.base.title}」，生成 ${result.base.chunkCount} 个切片。`,
        "ok",
      );
    });
  }

  async function batchCreateKnowledgeFromFilteredContent() {
    const pendingItems = filteredContentItems.filter((item) => !knowledgeByContentId.has(item.id));
    if (pendingItems.length === 0) {
      log("当前筛选范围内没有待沉淀的素材。", "info");
      return;
    }
    await withBusy("knowledge-batch-from-content", async () => {
      const result = await publisherRequest<KnowledgeBatchResult>(
        "/knowledge/from-content-batch",
        {
          method: "POST",
          body: {
            contentIds: pendingItems.map((item) => item.id),
          },
        },
      );
      applyKnowledgeLibrary(result);
      if (result.created[0]) {
        setKnowledgeQuery(result.created[0].title);
      }
      log(
        `批量沉淀完成：新增 ${result.created.length}，已有 ${result.duplicates.length}，跳过 ${result.skipped.length}。`,
        result.created.length > 0 ? "ok" : "warn",
      );
    });
  }

  function openKnowledgeForContent(item: ContentItem) {
    const base = knowledgeByContentId.get(item.id);
    setKnowledgeQuery(base?.title || contentTitleValue(item));
    setActivePage("knowledge");
    log(base ? `已定位知识资料：「${base.title}」。` : "这条素材还没有沉淀为知识资料。", base ? "ok" : "info");
  }

  async function updateKnowledgeBase(
    base: KnowledgeBase,
    patch: Partial<KnowledgeBase>,
  ) {
    await withBusy(`knowledge-update-${base.id}`, async () => {
      const result = await publisherRequest<KnowledgeLibrary & { base: KnowledgeBase }>(
        `/knowledge/${base.id}`,
        {
          method: "PATCH",
          body: patch,
        },
      );
      applyKnowledgeLibrary(result);
      log(`知识资料「${result.base.title}」已更新。`, "ok");
    });
  }

  async function rebuildKnowledgeBase(base: KnowledgeBase) {
    await withBusy(`knowledge-rebuild-${base.id}`, async () => {
      const result = await publisherRequest<KnowledgeLibrary & { base: KnowledgeBase }>(
        `/knowledge/${base.id}/rebuild`,
        { method: "POST" },
      );
      applyKnowledgeLibrary(result);
      log(
        `已重建「${result.base.title}」的 ${result.base.chunkCount} 个切片。`,
        "ok",
      );
    });
  }

  async function deleteKnowledgeBase(base: KnowledgeBase) {
    if (!window.confirm(`确定删除知识资料「${base.title}」吗？不会删除原始素材。`)) {
      return;
    }
    await withBusy(`knowledge-delete-${base.id}`, async () => {
      await publisherRequest<null>(`/knowledge/${base.id}`, { method: "DELETE" });
      await loadKnowledge({ quiet: true });
      log(`已删除知识资料：「${base.title}」。`, "ok");
    });
  }

  async function runKnowledgeRecall() {
    const query = knowledgeRecallQuery.trim();
    if (!query) {
      log("请先填写召回查询，例如主题、文章标题或成稿方向。", "warn");
      return;
    }
    await withBusy("knowledge-recall", async () => {
      const result = await publisherRequest<KnowledgeRecallResult>("/knowledge/recall", {
        method: "POST",
        body: {
          query,
          limit: Number(knowledgeRecallLimit) || 5,
          perBaseLimit: Number(knowledgeRecallPerBaseLimit) || 1,
          minScore: 1,
        },
      });
      setKnowledgeRecallResult(result);
      setSelectedKnowledgeMatchIds(result.matches.slice(0, 1).map((match) => match.id));
      log(
        `召回完成：${result.matches.length} 个切片，默认只选 Top 1。`,
        result.matches.length > 0 ? "ok" : "warn",
      );
    });
  }

  function selectKnowledgeMatches(mode: "top1" | "all" | "none") {
    if (!knowledgeRecallResult) {
      log("还没有召回结果。", "warn");
      return;
    }
    const ids =
      mode === "top1"
        ? knowledgeRecallResult.matches.slice(0, 1).map((match) => match.id)
        : mode === "all"
          ? knowledgeRecallResult.matches.map((match) => match.id)
          : [];
    setSelectedKnowledgeMatchIds(ids);
    const label =
      mode === "top1" ? "只选 Top 1" : mode === "all" ? "已全选召回切片" : "已清空召回选择";
    log(label, "ok");
  }

  function toggleKnowledgeMatch(matchId: string, checked: boolean) {
    setSelectedKnowledgeMatchIds((current) => {
      if (checked) return Array.from(new Set([...current, matchId]));
      return current.filter((id) => id !== matchId);
    });
  }

  function useKnowledgeRecallQueryFromComposer() {
    const query = [title, tags, editorBodyValue(body).slice(0, 220)]
      .filter(Boolean)
      .join("\n");
    if (!query.trim()) {
      log("发布编辑器还没有标题或正文，先输入成稿方向再取用。", "warn");
      return;
    }
    setKnowledgeRecallQuery(query);
    log("已用发布编辑器内容填入召回查询。", "ok");
  }

  function useKnowledgeRecallQueryFromSelectedMaterial() {
    const query = [
      newKnowledgeSource ? contentTitleValue(newKnowledgeSource) : selectedContent?.sourceTitle,
      newKnowledgeSource
        ? contentBodyValue(newKnowledgeSource).slice(0, 260)
        : selectedContent?.sourceText.slice(0, 260),
    ]
      .filter(Boolean)
      .join("\n");
    if (!query.trim()) {
      log("还没有可用素材，先选择一条素材或手动输入查询。", "warn");
      return;
    }
    setKnowledgeRecallQuery(query);
    log("已用素材内容填入召回查询。", "ok");
  }

  function applyKnowledgeContextToComposer() {
    const context = selectedKnowledgeContext;
    if (!context) {
      log("请先选择至少一个召回切片。", "warn");
      return;
    }
    setBody((current) => {
      const currentBody = editorBodyValue(current);
      return [currentBody, context].filter(Boolean).join("\n\n");
    });
    if (!title.trim() && knowledgeRecallResult?.query) {
      setTitle(knowledgeRecallResult.query.split("\n")[0].slice(0, 90));
    }
    setComposerKnowledgeCitations(selectedKnowledgeMatches.map(knowledgeCitationFromMatch));
    setActivePage("publish");
    log(`已把 ${selectedKnowledgeMatches.length} 个知识切片注入成稿编辑器。`, "ok");
  }

  function copyKnowledgeRecallContext() {
    const context = selectedKnowledgeContext;
    if (!context) {
      log("请先选择至少一个召回切片。", "warn");
      return;
    }
    void copyText(context, "已复制知识库召回上下文。");
  }

  function copyKnowledgeReferences() {
    const references = knowledgeReferenceMarkdown(activeKnowledgeCitations);
    if (!references) {
      log("当前没有可复制的知识引用。", "warn");
      return;
    }
    void copyText(references, "已复制知识引用清单。");
  }

  function openCitationDrawer(detail: CitationDrawerState) {
    if (detail.citations.length === 0) {
      log("这条记录没有知识引用详情。", "warn");
      return;
    }
    setCitationDrawer(detail);
  }

  function visibleKnowledgeChunks(base: KnowledgeBase): KnowledgeChunk[] {
    const head = base.chunks.slice(0, 2);
    if (!knowledgeFocus || knowledgeFocus.baseId !== base.id) return head;
    const target = base.chunks.find((chunk) => chunk.id === knowledgeFocus.chunkId);
    if (!target || head.some((chunk) => chunk.id === target.id)) return head;
    return [...head, target];
  }

  function citationHealth(citation: KnowledgeCitation) {
    return knowledgeCitationHealth(citation, knowledgeBases);
  }

  function locateCitationInKnowledge(citation: KnowledgeCitation) {
    const health = citationHealth(citation);
    if (!health.canLocate) {
      setCitationDrawer(null);
      setKnowledgeQuery(citation.baseTitle);
      setActivePage("knowledge");
      void loadKnowledge();
      log(
        `${health.label}，无法定位：「${citation.baseTitle} / ${citation.chunkTitle}」。`,
        "warn",
      );
      return;
    }
    setCitationDrawer(null);
    setKnowledgeQuery("");
    setKnowledgeFocus({
      baseId: citation.baseId,
      chunkId: citation.chunkId,
      baseTitle: citation.baseTitle,
      chunkTitle: citation.chunkTitle,
      createdAt: Date.now(),
    });
    setActivePage("knowledge");
    void loadKnowledge();
    log(`已定位知识库引用：「${citation.baseTitle} / ${citation.chunkTitle}」。`, "ok");
  }

  function copyCitationDrawerReferences() {
    const references = knowledgeReferenceMarkdown(citationDrawer?.citations ?? []);
    if (!references) {
      log("当前没有可复制的知识引用。", "warn");
      return;
    }
    void copyText(references, "已复制当前记录的知识引用清单。");
  }

  function clearComposerKnowledgeCitations() {
    setComposerKnowledgeCitations([]);
    log("已清空本稿知识引用记录。", "ok");
  }

  async function updatePublisherTask(task: PublisherTask, patch: Partial<PublisherTask>) {
    await withBusy(`task-update-${task.id}`, async () => {
      const result = await publisherRequest<
        TaskLibrary & { task: PublisherTask; versions?: TaskVersionHistory }
      >(
          `/tasks/${task.id}`,
          {
            method: "PATCH",
            body: patch,
          },
      );
      applyTaskLibrary(result);
      if (result.versions) applyTaskVersionHistory(result.versions);
      await loadTaskMetrics({ quiet: true });
      log(`任务「${result.task.name}」已更新。`, "ok");
    });
  }

  async function duplicatePublisherTask(task: PublisherTask) {
    await withBusy(`task-duplicate-${task.id}`, async () => {
      const result = await publisherRequest<
        TaskLibrary & { task: PublisherTask; versions?: TaskVersionHistory }
      >(
          `/tasks/${task.id}/duplicate`,
          { method: "POST" },
      );
      applyTaskLibrary(result);
      if (result.versions) applyTaskVersionHistory(result.versions);
      await loadTaskMetrics({ quiet: true });
      log(`已复制任务：「${result.task.name}」。`, "ok");
    });
  }

  async function exportPublisherTask(task: PublisherTask) {
    await withBusy(`task-export-${task.id}`, async () => {
      const result = await publisherRequest<TaskExportBundle>(`/tasks/${task.id}/export`);
      const json = JSON.stringify(result, null, 2);
      setTaskExportJson(json);
      setTaskExportName(`${task.name || "task"}-${result.version}.json`);
      await copyText(json, `已导出并复制任务模板：「${task.name}」。`);
      if (result.warnings.length > 0) {
        log(`导出提醒：${result.warnings[0]}`, "warn");
      }
    });
  }

  async function importPublisherTask() {
    if (!taskImportJson.trim()) {
      log("请先粘贴任务模板 JSON。", "warn");
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(taskImportJson);
    } catch {
      log("任务模板 JSON 格式不正确。", "error");
      return;
    }
    await withBusy("task-import", async () => {
      const result = await publisherRequest<TaskImportResult>("/tasks/import", {
        method: "POST",
        body: payload,
      });
      applyTaskLibrary(result);
      if (result.versions) applyTaskVersionHistory(result.versions);
      await loadTaskMetrics({ quiet: true });
      setTaskImportWarnings(result.warnings);
      setTaskImportJson("");
      log(
        `已导入任务模板：「${result.task.name}」${
          result.warnings.length > 0 ? `，有 ${result.warnings.length} 条提醒。` : "。"
        }`,
        result.warnings.length > 0 ? "warn" : "ok",
      );
    });
  }

  async function previewPublisherTaskApply(task: PublisherTask) {
    await withBusy(`task-preview-${task.id}`, async () => {
      const result = await publisherRequest<TaskApplyPreview>(
        `/tasks/${task.id}/apply-preview`,
      );
      setTaskApplyPreview(result);
      log(
        result.changed
          ? `已生成任务应用预览：${result.changes.length} 项配置会变化。`
          : "已生成任务应用预览：Worker 配置没有变化。",
        result.changed ? "warn" : "ok",
      );
    });
  }

  async function applyPublisherTask(task: PublisherTask) {
    await withBusy(`task-apply-${task.id}`, async () => {
      const result = await publisherRequest<
        TaskLibrary & {
          task: PublisherTask;
          status: AutomationStatus;
          application: TaskApplicationEntry;
          history: TaskApplicationHistory;
        }
      >(`/tasks/${task.id}/apply`, { method: "POST" });
      applyTaskLibrary(result);
      applyTaskApplicationHistory(result.history);
      applyAutomationStatus(result.status);
      await loadTaskMetrics({ quiet: true });
      setTaskApplyPreview(null);
      setActivePage("automation");
      setAutomationSection("worker");
      log(
        `已把任务「${task.name}」应用到自动化 Worker，并生成回滚点。`,
        "ok",
      );
    });
  }

  async function applyTaskRetryStrategy(metric: TaskMetric) {
    await withBusy(`task-retry-strategy-${metric.taskId}`, async () => {
      const result = await publisherRequest<TaskRetryStrategyApplyResult>(
        `/tasks/${metric.taskId}/retry-strategy`,
        { method: "POST" },
      );
      applyTaskLibrary(result);
      applyTaskVersionHistory(result.versions);
      applyTaskMetrics(result.metrics);
      setExpandedTaskMetricId(metric.taskId);
      if (result.changed) {
        const preview = await publisherRequest<TaskApplyPreview>(
          `/tasks/${metric.taskId}/apply-preview`,
        );
        setTaskApplyPreview(preview);
      }
      log(
        result.changed
          ? `已写入任务「${result.task.name}」的保守重跑策略，并生成 Worker 应用预览。`
          : result.message || `任务「${result.task.name}」暂无可自动写入的重跑策略。`,
        result.changed ? "ok" : "warn",
      );
    });
  }

  async function archiveTaskRunReport(metric: TaskMetric) {
    await withBusy(`task-run-report-${metric.taskId}`, async () => {
      const result = await publisherRequest<TaskRunReportArchiveResult>(
        `/tasks/${metric.taskId}/reports`,
        { method: "POST" },
      );
      applyTaskRunReportHistory(result.history);
      await loadTaskRunReports({ quiet: true });
      setExpandedTaskMetricId(metric.taskId);
      log(`已归档复盘报告：「${result.entry.taskName}」。`, "ok");
    });
  }

  async function createRepairTaskFromReport(entry: TaskRunReportArchiveEntry) {
    const existingRepairTask = publisherTasks.find(
      (task) => task.repairSource?.reportId === entry.id,
    );
    if (existingRepairTask) {
      setTaskListFilter("repair");
      setFocusedTaskId(existingRepairTask.id);
      log(`这份复盘已经生成过修复任务：「${existingRepairTask.name}」。`, "info");
      return;
    }
    await withBusy(`task-report-repair-${entry.id}`, async () => {
      const description = [
        `来自复盘报告：${entry.title}`,
        entry.summary,
        entry.highlights.length > 0 ? `重点：${entry.highlights.join("；")}` : "",
        `原任务：${entry.taskName}`,
        `趋势：${entry.trendLevel || "-"}；建议策略：${entry.strategyMode || "-"}`,
        `归档时间：${formatTime(entry.createdAt)}`,
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 800);
      const repairCreatedAt = new Date().toISOString();
      const result = await publisherRequest<
        TaskLibrary & { task: PublisherTask; versions?: TaskVersionHistory }
      >("/tasks", {
        method: "POST",
        body: {
          name: `修复：${entry.taskName}`.slice(0, 120),
          description,
          repairSource: {
            reportId: entry.id,
            reportTitle: entry.title,
            sourceTaskId: entry.taskId,
            sourceTaskName: entry.taskName,
            trendLevel: entry.trendLevel,
            strategyMode: entry.strategyMode,
            status: "open",
            note: "",
            slaHours: 24,
            createdAt: repairCreatedAt,
            reportCreatedAt: entry.createdAt,
            updatedAt: repairCreatedAt,
            resolvedAt: "",
            snoozedAt: "",
            snoozeCount: 0,
            events: [
              {
                id: safeId(),
                type: "create",
                label: "创建修复任务",
                detail: `从复盘报告「${entry.title}」生成。`,
                status: "open",
                note: "",
                createdAt: repairCreatedAt,
              },
            ],
          },
          kind: "task",
          status: "draft",
          publishScope: "draft_only",
          reviewRequired: true,
          targetArticles: Math.max(1, entry.failures || 1),
          modelSlots: newTaskModelSlots,
          settings: automationSettingsPayload(),
        },
      });
      applyTaskLibrary(result);
      if (result.versions) applyTaskVersionHistory(result.versions);
      await loadTaskMetrics({ quiet: true });
      setTaskListFilter("repair");
      setFocusedTaskId(result.task.id);
      log(`已从复盘报告生成修复任务草稿：「${result.task.name}」。`, "ok");
    });
  }

  function repairTaskNoteValue(task: PublisherTask) {
    return repairNotesByTaskId[task.id] ?? task.repairSource?.note ?? "";
  }

  async function updateRepairTaskSource(
    task: PublisherTask,
    patch: Partial<TaskRepairSource>,
    event?: TaskRepairEventInput,
    options: { refreshAlerts?: boolean } = {},
  ) {
    if (!task.repairSource) return;
    const now = new Date().toISOString();
    const nextStatus = patch.status ?? task.repairSource.status ?? "open";
    const note = patch.note ?? repairTaskNoteValue(task);
    const currentEvents = Array.isArray(task.repairSource.events)
      ? task.repairSource.events
      : [];
    const nextEvent: TaskRepairEvent | null = event
      ? {
          id: safeId(),
          type: event.type,
          label: event.label,
          detail: event.detail ?? "",
          status: nextStatus,
          note,
          createdAt: now,
        }
      : null;
    const nextSource: TaskRepairSource = {
      ...task.repairSource,
      ...patch,
      status: nextStatus,
      note,
      updatedAt: now,
      resolvedAt:
        nextStatus === "resolved" || nextStatus === "ignored"
          ? patch.resolvedAt || now
          : "",
      events: nextEvent ? [nextEvent, ...currentEvents].slice(0, 40) : currentEvents,
    };
    await updatePublisherTask(task, { repairSource: nextSource });
    if (options.refreshAlerts !== false) {
      await loadBudgetAlerts({ quiet: true }).catch(() => undefined);
    }
    setTaskListFilter(
      nextStatus === "resolved" || nextStatus === "ignored" ? "repair" : "open_repair",
    );
    setFocusedTaskId(task.id);
  }

  async function snoozeRepairTask(task: PublisherTask, hours = 24) {
    if (!task.repairSource) return;
    const nextSlaHours = Math.min(720, taskRepairAgeHours(task) + hours);
    const nextSnoozeCount = (Number(task.repairSource.snoozeCount) || 0) + 1;
    await updateRepairTaskSource(
      task,
      {
        status: task.repairSource.status === "open" ? "open" : "in_progress",
        slaHours: Math.max(taskRepairSlaHours(task), nextSlaHours),
        snoozedAt: new Date().toISOString(),
        snoozeCount: nextSnoozeCount,
      },
      {
        type: "snooze",
        label: `延期 ${hours} 小时`,
        detail: `SLA 延长至 ${Math.max(
          taskRepairSlaHours(task),
          nextSlaHours,
        )} 小时，累计延期 ${nextSnoozeCount} 次。`,
      },
    );
  }

  function taskRepairBatchTargets(mode: TaskRepairBatchMode) {
    if (mode === "start_open") {
      return publisherTasks.filter((task) => task.repairSource?.status === "open");
    }
    if (mode === "snooze_overdue") {
      return publisherTasks.filter(isOverdueRepairTask);
    }
    return publisherTasks.filter(isRepeatedSnoozeRepairTask);
  }

  function previewTaskRepairBatch(mode: TaskRepairBatchMode) {
    const tasks = taskRepairBatchTargets(mode);
    if (tasks.length === 0) {
      log(`${taskRepairBatchModeTitle(mode)}：当前没有可处理任务。`, "warn");
      setTaskRepairBatchPreview(null);
      return;
    }
    setTaskRepairBatchPreview({
      mode,
      title: taskRepairBatchModeTitle(mode),
      detail: taskRepairBatchModeDetail(mode),
      tasks,
    });
  }

  async function applyTaskRepairBatchPreview() {
    if (!taskRepairBatchPreview) return;
    const preview = taskRepairBatchPreview;
    await withBusy("task-repair-batch", async () => {
      const currentTasksById = new Map(publisherTasks.map((task) => [task.id, task]));
      const tasks = preview.tasks
        .map((task) => currentTasksById.get(task.id))
        .filter((task): task is PublisherTask => Boolean(task?.repairSource));
      for (const task of tasks) {
        if (preview.mode === "start_open") {
          await updateRepairTaskSource(
            task,
            { status: "in_progress" },
            {
              type: "status",
              label: "批量标记处理中",
              detail: "从批量处理面板接手该修复任务。",
            },
            { refreshAlerts: false },
          );
        } else if (preview.mode === "snooze_overdue") {
          const nextSlaHours = Math.min(720, taskRepairAgeHours(task) + 24);
          const nextSnoozeCount = (Number(task.repairSource?.snoozeCount) || 0) + 1;
          await updateRepairTaskSource(
            task,
            {
              status: task.repairSource?.status === "open" ? "open" : "in_progress",
              slaHours: Math.max(taskRepairSlaHours(task), nextSlaHours),
              snoozedAt: new Date().toISOString(),
              snoozeCount: nextSnoozeCount,
            },
            {
              type: "snooze",
              label: "批量延期 24 小时",
              detail: `SLA 延长至 ${Math.max(
                taskRepairSlaHours(task),
                nextSlaHours,
              )} 小时，累计延期 ${nextSnoozeCount} 次。`,
            },
            { refreshAlerts: false },
          );
        } else {
          await updateRepairTaskSource(
            task,
            { status: "ignored" },
            {
              type: "status",
              label: "批量忽略反复延期",
              detail: "反复延期项批量关闭为忽略。",
            },
            { refreshAlerts: false },
          );
        }
      }
      setTaskRepairBatchPreview(null);
      await loadTasks({ quiet: true });
      await loadBudgetAlerts({ quiet: true });
      log(`${preview.title}完成：处理 ${tasks.length} 个修复任务。`, "ok");
    });
  }

  async function rollbackTaskApplication(entry: TaskApplicationEntry) {
    await withBusy(`task-rollback-${entry.id}`, async () => {
      const result = await publisherRequest<{
        application: TaskApplicationEntry;
        rollback: TaskApplicationEntry;
        history: TaskApplicationHistory;
        status: AutomationStatus;
      }>(`/tasks/applications/${entry.id}/rollback`, { method: "POST" });
      applyTaskApplicationHistory(result.history);
      applyAutomationStatus(result.status);
      await loadTaskMetrics({ quiet: true });
      setTaskApplyPreview(null);
      setActivePage("automation");
      setAutomationSection("worker");
      log(`已回滚任务应用：「${entry.taskName}」。`, "ok");
    });
  }

  async function restoreTaskVersion(entry: TaskVersionEntry) {
    await withBusy(`task-version-restore-${entry.id}`, async () => {
      const result = await publisherRequest<
        TaskLibrary & {
          task: PublisherTask;
          restoredVersion: TaskVersionEntry;
          versions: TaskVersionHistory;
        }
      >(`/tasks/${entry.taskId}/versions/${entry.id}/restore`, { method: "POST" });
      applyTaskLibrary(result);
      applyTaskVersionHistory(result.versions);
      await loadTaskMetrics({ quiet: true });
      setExpandedTaskVersionId(result.versions.entries[0]?.id ?? "");
      log(`已把任务「${result.task.name}」恢复到选中版本。`, "ok");
    });
  }

  async function deletePublisherTask(task: PublisherTask) {
    if (!window.confirm(`确定删除任务「${task.name}」吗？不会删除素材、队列或文章。`)) {
      return;
    }
    await withBusy(`task-delete-${task.id}`, async () => {
      await publisherRequest<null>(`/tasks/${task.id}`, { method: "DELETE" });
      await loadTasks({ quiet: true });
      log(`已删除任务：「${task.name}」。`, "ok");
    });
  }

  function reloadCostLedgerQuiet() {
    void loadCostLedger({ quiet: true }).then(() => loadBudgetAlerts({ quiet: true })).catch(() => {
      // 成本流水刷新失败不阻断主操作；手动刷新按钮会显示错误。
    });
  }

  function reloadBudgetStrategyHistoryQuiet() {
    void loadBudgetStrategyHistory({ quiet: true }).catch(() => {
      // 历史刷新失败不阻断主操作；下一次进入面板会重新加载。
    });
  }

  async function refreshCostLedger() {
    await withBusy("cost-ledger-refresh", async () => {
      await loadCostLedger();
      await loadBudgetAlerts({ quiet: true });
    });
  }

  async function clearCostLedger() {
    if (!window.confirm("确定清空本地 API 成本流水吗？不会影响文章、队列或账号配置。")) {
      return;
    }
    await withBusy("cost-ledger-clear", async () => {
      const result = await publisherRequest<ApiCostLedger>("/cost-log", {
        method: "DELETE",
      });
      setApiCostLedger(result);
      setAutomationBudget(result.budget);
      await loadBudgetAlerts({ quiet: true });
      log("真实 API 调用流水已清空。", "ok");
    });
  }

  async function refreshBudgetAlerts() {
    await withBusy("budget-alert-refresh", async () => {
      await publisherRequest<BudgetAlertInbox>("/automation/budget-alerts/refresh", {
        method: "POST",
      }).then(setBudgetAlertInbox);
      log("自动化告警已刷新。", "ok");
    });
  }

  async function updateBudgetAlertStatus(alert: BudgetAlert, status: BudgetAlertStatus) {
    await withBusy(`budget-alert-${alert.id}`, async () => {
      const result = await publisherRequest<BudgetAlertInbox>(
        `/automation/budget-alerts/${alert.id}`,
        {
          method: "PATCH",
          body: { status },
        },
      );
      setBudgetAlertInbox(result);
      log(`告警「${alert.title}」已${budgetAlertStatusLabel(status)}。`, "ok");
    });
  }

  async function clearResolvedBudgetAlerts() {
    await withBusy("budget-alert-clear", async () => {
      const result = await publisherRequest<BudgetAlertInbox>(
        "/automation/budget-alerts/resolved",
        { method: "DELETE" },
      );
      setBudgetAlertInbox(result);
      log("已清空处理完成的告警。", "ok");
    });
  }

  function openBudgetAlertAction(alert: BudgetAlert) {
    if (alert.source === "task-repair-monitor" || alert.type.startsWith("task_repair")) {
      setActivePage("tasks");
      if (alert.type === "task_repair_repeated_snooze") {
        setTaskListFilter("snoozed_repair");
      } else if (alert.type === "task_repair_overdue") {
        setTaskListFilter("overdue_repair");
      } else {
        setTaskListFilter("repair");
      }
      const firstTaskId = alert.summary?.repair?.taskIds?.[0] ?? "";
      if (firstTaskId) setFocusedTaskId(firstTaskId);
      return;
    }
    setActivePage("automation");
    setAutomationSection("budget");
  }

  function focusBudgetWebhookControl(selector: string, message: string) {
    setActivePage("automation");
    setAutomationSection("webhook");
    window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(selector);
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
      target?.focus();
    }, 80);
    log(message, "ok");
  }

  async function handleBudgetWebhookFailureAction(reason: BudgetWebhookFailureReason) {
    if (reason.kind === "missing_url") {
      focusBudgetWebhookControl(
        "[data-budget-webhook-url]",
        "已定位到 Webhook URL，补上目标地址后再测试。",
      );
      return;
    }
    if (reason.kind === "http_4xx") {
      focusBudgetWebhookControl(
        "[data-budget-webhook-secret]",
        "已定位到签名密钥；也可以检查 Payload 字段映射和目标端 token。",
      );
      return;
    }
    if (reason.kind === "skipped") {
      focusBudgetWebhookControl(
        "[data-budget-webhook-enabled]",
        "已定位到 Webhook 规则，检查启用状态、最小级别和处理完成推送开关。",
      );
      return;
    }
    if (["http_5xx", "timeout", "network", "unknown"].includes(reason.kind)) {
      await retryFailedBudgetWebhookDeliveries();
      return;
    }
    focusBudgetWebhookControl(
      "[data-budget-webhook-template]",
      "已定位到 Webhook 模板配置。",
    );
  }

  function updateBudgetWebhookSampleEvent(event: BudgetWebhookSampleEvent) {
    const preset = budgetWebhookSamplePreset(event);
    setBudgetWebhookSampleEvent(event);
    setBudgetWebhookSampleSeverity(preset.severity);
    setBudgetWebhookSampleTitle(preset.title);
    setBudgetWebhookSampleMessage(preset.message);
  }

  function budgetWebhookSamplePayload() {
    return {
      event: budgetWebhookSampleEvent,
      severity: budgetWebhookSampleSeverity,
      alert: {
        severity: budgetWebhookSampleSeverity,
        title: budgetWebhookSampleTitle,
        message: budgetWebhookSampleMessage,
      },
    };
  }

  async function previewBudgetAlertWebhook() {
    await withBusy("budget-webhook-preview", async () => {
      const result = await publisherRequest<BudgetWebhookPayloadPreview>(
        "/automation/budget-alert-webhook/preview",
        {
          method: "POST",
          body: {
            ...budgetWebhookSamplePayload(),
            settings: automationSettingsPayload(),
          },
        },
      );
      setBudgetWebhookPreview(result);
      log(
        result.wouldSend
          ? "Webhook Payload 预览已生成；按当前规则会发送。"
          : `Webhook Payload 预览已生成；当前会被拦截：${result.blockedReason || "规则未通过"}`,
        result.wouldSend ? "ok" : "warn",
      );
    });
  }

  async function loadBudgetWebhookDebug(options: { quiet?: boolean } = {}) {
    const refresh = async () => {
      const result = await publisherRequest<BudgetWebhookDebugLog>(
        "/automation/webhook-debug",
      );
      setBudgetWebhookDebug(result);
      if (!options.quiet) {
        log("已刷新 Webhook 接收端回显日志。", "ok");
      }
    };
    return options.quiet ? refresh() : withBusy("budget-webhook-debug-refresh", refresh);
  }

  async function clearBudgetWebhookDebugLogs() {
    await withBusy("budget-webhook-debug-clear", async () => {
      const result = await publisherRequest<BudgetWebhookDebugLog>(
        "/automation/webhook-debug",
        { method: "DELETE" },
      );
      setBudgetWebhookDebug(result);
      log("已清空 Webhook 接收端回显日志。", "ok");
    });
  }

  function useBudgetWebhookDebugReceiver() {
    const receiverUrl = budgetWebhookDebug?.receiverUrl;
    if (!receiverUrl) {
      log("本地接收端地址尚未加载，先刷新 Webhook 状态。", "warn");
      return;
    }
    setAutomationSettings((current) => ({
      ...current,
      budgetAlertWebhookEnabled: true,
      budgetAlertWebhookUrl: receiverUrl,
    }));
    focusBudgetWebhookControl(
      "[data-budget-webhook-url]",
      "已填入本地 Webhook 接收端，可直接点“测试”查看回显日志。",
    );
  }

  function focusBudgetWebhookDebugEntry(deliveryId: string) {
    setActivePage("automation");
    setAutomationSection("webhook");
    window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(
        `[data-budget-webhook-debug-delivery-id="${cssAttributeValue(deliveryId)}"]`,
      );
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
      target?.focus();
    }, 80);
    log("已定位到 receiver 回显日志。", "ok");
  }

  async function testBudgetAlertWebhook() {
    await withBusy("budget-webhook-test", async () => {
      const result = await publisherRequest<BudgetAlertWebhookTestResult>(
        "/automation/budget-alert-webhook/test",
        {
          method: "POST",
            body: {
              ...budgetWebhookSamplePayload(),
              settings: automationSettingsPayload(),
            },
          },
      );
      log(
        result.ok
          ? `Webhook 测试成功：${result.message}`
          : `Webhook 测试失败：${result.message}`,
        result.ok ? "ok" : "error",
      );
      await loadBudgetWebhookDeliveries({ quiet: true });
      await loadBudgetWebhookDebug({ quiet: true });
    });
  }

  async function refreshBudgetWebhookDeliveries() {
    await withBusy("budget-webhook-refresh", async () => {
      await loadBudgetWebhookDeliveries();
    });
  }

  async function retryBudgetWebhookDelivery(delivery: BudgetWebhookDelivery) {
    await withBusy(`budget-webhook-retry-${delivery.id}`, async () => {
      const result = await publisherRequest<BudgetWebhookDeliveryLedger>(
        `/automation/budget-webhook-deliveries/${delivery.id}/retry`,
        { method: "POST" },
      );
	      setBudgetWebhookDeliveries(result);
	      await loadBudgetWebhookDebug({ quiet: true });
	      const next = result.entries.find((entry) => entry.id === delivery.id);
      log(
        next?.status === "success"
          ? `Webhook 已重试成功：${delivery.alertTitle}`
          : `Webhook 已重试：${next?.message ?? delivery.alertTitle}`,
        next?.status === "success" ? "ok" : "warn",
      );
    });
  }

  async function retryFailedBudgetWebhookDeliveries() {
    await withBusy("budget-webhook-retry-failed", async () => {
      const result = await publisherRequest<BudgetWebhookDeliveryLedger>(
        "/automation/budget-webhook-deliveries/retry-failed",
        {
          method: "POST",
          body: { source: budgetWebhookDeliveryFilter },
        },
	      );
	      setBudgetWebhookDeliveries(result);
	      await loadBudgetWebhookDebug({ quiet: true });
	      log(
        `已重试${budgetWebhookDeliverySourceLabel(
          budgetWebhookDeliveryFilter,
        )}范围内可重试的 Webhook 失败投递。`,
        "ok",
      );
    });
  }

  async function loadWorkflowState() {
    await withBusy("workflow", async () => {
      const [
        contentResult,
        queueResult,
        usageResult,
        logResult,
        automationResult,
        costResult,
        sourceHistoryResult,
        historyResult,
        simulationHistoryResult,
	        alertResult,
	        webhookResult,
	        webhookDebugResult,
	        tasksResult,
        taskApplicationsResult,
        taskVersionsResult,
        taskMetricsResult,
        taskReportsResult,
        channelsResult,
        channelDeliveriesResult,
        channelCapabilitiesResult,
        distributionStrategiesResult,
        queueDistributionResult,
        knowledgeResult,
      ] = await Promise.all([
        publisherRequest<{ items: ContentItem[] }>("/content"),
        publisherRequest<{ jobs: QueueJob[] }>("/queue"),
        publisherRequest<{ usage: AccountUsage[] }>("/account-usage"),
        publisherRequest<{ entries: PublishLogEntry[] }>("/publish-log"),
        publisherRequest<AutomationStatus>("/automation"),
        publisherRequest<ApiCostLedger>("/cost-log"),
        publisherRequest<CollectSourceRunHistory>("/automation/sources/history"),
        publisherRequest<{ entries: BudgetStrategyHistoryEntry[] }>(
          "/automation/budget-strategy-history",
        ),
        publisherRequest<{ entries: PublishSimulationResult[] }>(
          "/simulations/publish-policy/history",
        ),
        publisherRequest<BudgetAlertInbox>("/automation/budget-alerts"),
	        publisherRequest<BudgetWebhookDeliveryLedger>(
	          "/automation/budget-webhook-deliveries",
	        ),
	        publisherRequest<BudgetWebhookDebugLog>("/automation/webhook-debug"),
	        publisherRequest<TaskLibrary>("/tasks"),
        publisherRequest<TaskApplicationHistory>("/tasks/applications"),
        publisherRequest<TaskVersionHistory>("/tasks/versions"),
        publisherRequest<TaskMetricsReport>("/tasks/metrics"),
        publisherRequest<TaskRunReportHistory>("/tasks/reports"),
        publisherRequest<DistributionChannelLibrary>("/channels"),
        publisherRequest<DistributionDeliveryLedger>("/channels/deliveries"),
        publisherRequest<ChannelCapabilityMatrix>("/channels/capabilities"),
        publisherRequest<DistributionStrategyLibrary>("/distribution-strategies"),
        publisherRequest<QueueDistributionMatrix>("/queue/distribution-matrix"),
        publisherRequest<KnowledgeLibrary>("/knowledge"),
      ]);
      setContentItems(contentResult.items);
      setQueueJobs(queueResult.jobs);
      setAccountUsage(usageResult.usage);
      setPublishLog(logResult.entries);
      applyAutomationStatus(automationResult);
      setApiCostLedger(costResult);
      setAutomationBudget(costResult.budget);
      setCollectSourceRunHistory(sourceHistoryResult);
      setBudgetStrategyHistory(historyResult.entries);
      setPublishSimulationHistory(simulationHistoryResult.entries);
	      setBudgetAlertInbox(alertResult);
	      setBudgetWebhookDeliveries(webhookResult);
	      setBudgetWebhookDebug(webhookDebugResult);
	      applyTaskLibrary(tasksResult);
      applyTaskApplicationHistory(taskApplicationsResult);
      applyTaskVersionHistory(taskVersionsResult);
      applyTaskMetrics(taskMetricsResult);
      applyTaskRunReportHistory(taskReportsResult);
      applyChannelLibrary(channelsResult);
      setDistributionDeliveries(channelDeliveriesResult);
      setChannelCapabilityMatrix(channelCapabilitiesResult);
      applyDistributionStrategyLibrary(distributionStrategiesResult);
      setQueueDistributionMatrix(queueDistributionResult);
      applyKnowledgeLibrary(knowledgeResult);
      if (
        selectedContentId &&
        !contentResult.items.some((item) => item.id === selectedContentId)
      ) {
        setSelectedContentId(null);
      }
      log(
        `已加载 ${contentResult.items.length} 条素材、${queueResult.jobs.length} 个队列任务。`,
        "ok",
      );
    });
  }

  async function loadPublishingState() {
    const [
      queueResult,
      usageResult,
      logResult,
      costResult,
	      alertResult,
	      webhookResult,
	      webhookDebugResult,
	      channelDeliveriesResult,
      distributionStrategiesResult,
      queueDistributionResult,
    ] =
      await Promise.all([
      publisherRequest<{ jobs: QueueJob[] }>("/queue"),
      publisherRequest<{ usage: AccountUsage[] }>("/account-usage"),
      publisherRequest<{ entries: PublishLogEntry[] }>("/publish-log"),
      publisherRequest<ApiCostLedger>("/cost-log"),
      publisherRequest<BudgetAlertInbox>("/automation/budget-alerts"),
	      publisherRequest<BudgetWebhookDeliveryLedger>(
	        "/automation/budget-webhook-deliveries",
	      ),
	      publisherRequest<BudgetWebhookDebugLog>("/automation/webhook-debug"),
	      publisherRequest<DistributionDeliveryLedger>("/channels/deliveries"),
      publisherRequest<DistributionStrategyLibrary>("/distribution-strategies"),
      publisherRequest<QueueDistributionMatrix>("/queue/distribution-matrix"),
    ]);
    setQueueJobs(queueResult.jobs);
    setAccountUsage(usageResult.usage);
    setPublishLog(logResult.entries);
    setApiCostLedger(costResult);
    setAutomationBudget(costResult.budget);
	    setBudgetAlertInbox(alertResult);
	    setBudgetWebhookDeliveries(webhookResult);
	    setBudgetWebhookDebug(webhookDebugResult);
	    setDistributionDeliveries(channelDeliveriesResult);
    applyDistributionStrategyLibrary(distributionStrategiesResult);
    setQueueDistributionMatrix(queueDistributionResult);
  }

  async function loadAutomationState() {
    await withBusy("automation-load", async () => {
      const [
        result,
        sourceHistoryResult,
        historyResult,
	        simulationHistoryResult,
	        alertResult,
	        webhookResult,
	        webhookDebugResult,
	      ] = await Promise.all([
        publisherRequest<AutomationStatus>("/automation"),
        publisherRequest<CollectSourceRunHistory>("/automation/sources/history"),
        publisherRequest<{ entries: BudgetStrategyHistoryEntry[] }>(
          "/automation/budget-strategy-history",
        ),
        publisherRequest<{ entries: PublishSimulationResult[] }>(
          "/simulations/publish-policy/history",
        ),
        publisherRequest<BudgetAlertInbox>("/automation/budget-alerts"),
	        publisherRequest<BudgetWebhookDeliveryLedger>(
	          "/automation/budget-webhook-deliveries",
	        ),
	        publisherRequest<BudgetWebhookDebugLog>("/automation/webhook-debug"),
	      ]);
      applyAutomationStatus(result);
      setCollectSourceRunHistory(sourceHistoryResult);
      setBudgetStrategyHistory(historyResult.entries);
      setPublishSimulationHistory(simulationHistoryResult.entries);
	      setBudgetAlertInbox(alertResult);
	      setBudgetWebhookDeliveries(webhookResult);
	      setBudgetWebhookDebug(webhookDebugResult);
	      log("已刷新自动任务状态。", "ok");
    });
  }

  function addCollectSource() {
    const url = newSourceUrl.trim();
    if (!url) {
      log("请填写采集源 URL。", "warn");
      return;
    }
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("invalid protocol");
      }
    } catch {
      log("采集源 URL 只支持 http/https。", "warn");
      return;
    }
    const source: CollectSource = {
      id: safeId(),
      type: newSourceType,
      label: newSourceLabel.trim() || labelFromUrl(url),
      url,
      category: newSourceCategory.trim(),
      tags: splitTags(newSourceTags),
      enabled: true,
      limit: Number(newSourceLimit) || automationSettings.rssLimit || 5,
      createdAt: new Date().toISOString(),
    };
    setAutomationSettings((current) => ({
      ...current,
      collectSources: [...current.collectSources, source],
      rssSources:
        source.type === "rss" ? [...current.rssSources, source.url] : current.rssSources,
    }));
    setNewSourceLabel("");
    setNewSourceUrl("");
    setNewSourceCategory("");
    setNewSourceTags(joinTags(automationSettings.collectTags) || "auto");
    setNewSourceLimit(String(automationSettings.rssLimit || 5));
    log(`已添加采集源「${source.label}」，保存后生效。`, "ok");
  }

  function sourceFromTemplate(template: SourceTemplate): CollectSource {
    return {
      id: safeId(),
      type: template.type,
      label: template.label,
      url: template.url,
      category: SOURCE_TEMPLATE_CATEGORY_LABELS[template.category],
      tags: template.tags,
      enabled: true,
      limit: template.limit,
      createdAt: new Date().toISOString(),
    };
  }

  function importSourceTemplates(templates: SourceTemplate[]) {
    const existingUrls = new Set(
      automationSettings.collectSources.map((source) =>
        normalizedSourceUrl(source.url),
      ),
    );
    const additions = templates.filter(
      (template) => !existingUrls.has(normalizedSourceUrl(template.url)),
    );
    if (additions.length === 0) {
      log("这些模板已经在采集源里了。", "warn");
      return;
    }
    const sources = additions.map(sourceFromTemplate);
    setAutomationSettings((current) => ({
      ...current,
      collectSources: [...current.collectSources, ...sources],
      rssSources: [
        ...current.rssSources,
        ...sources.filter((source) => source.type === "rss").map((source) => source.url),
      ],
    }));
    log(`已导入 ${additions.length} 个采集源模板，保存后生效，可直接试跑。`, "ok");
  }

  function importSourceTemplate(template: SourceTemplate) {
    importSourceTemplates([template]);
  }

  function pauseNoisyCollectSources() {
    const noisySourceIds = new Set(
      collectSourceQuality.noisySources.map((source) => source.sourceId),
    );
    if (noisySourceIds.size === 0) {
      log("当前没有需要停用的异常采集源。", "info");
      return;
    }
    setAutomationSettings((current) => {
      const collectSources = current.collectSources.map((source) =>
        noisySourceIds.has(source.id) ? { ...source, enabled: false } : source,
      );
      return {
        ...current,
        collectSources,
        rssSources: collectSources
          .filter((source) => source.type === "rss")
          .map((source) => source.url),
      };
    });
    log(`已临时停用 ${noisySourceIds.size} 个异常采集源，保存自动任务后生效。`, "warn");
  }

  function applyCollectSourceRecommendation(item: CollectSourceRecommendation) {
    if (!item.sourcePatch) {
      log(`建议需要人工处理：${item.action}`, "warn");
      return;
    }
    setAutomationSettings((current) => {
      const collectSources = current.collectSources.map((source) =>
        source.id === item.sourceId ? { ...source, ...item.sourcePatch } : source,
      );
      return {
        ...current,
        collectSources,
        rssSources: collectSources
          .filter((source) => source.type === "rss")
          .map((source) => source.url),
      };
    });
    log(
      `已应用采集源建议：「${item.title}」。保存自动任务后生效。`,
      item.severity === "error" ? "warn" : "ok",
    );
  }

  function updateCollectSource(sourceId: string, patch: Partial<CollectSource>) {
    setAutomationSettings((current) => {
      const collectSources = current.collectSources.map((source) =>
        source.id === sourceId ? { ...source, ...patch } : source,
      );
      return {
        ...current,
        collectSources,
        rssSources: collectSources
          .filter((source) => source.type === "rss")
          .map((source) => source.url),
      };
    });
  }

  function removeCollectSource(sourceId: string) {
    setAutomationSettings((current) => {
      const collectSources = current.collectSources.filter((source) => source.id !== sourceId);
      return {
        ...current,
        collectSources,
        rssSources: collectSources
          .filter((source) => source.type === "rss")
          .map((source) => source.url),
      };
    });
    log("已移除采集源，保存后生效。");
  }

  function automationSettingsPayload() {
    const collectSources = automationSettings.collectSources;
    return {
      ...DEFAULT_AUTOMATION_SETTINGS,
      ...automationSettings,
      collectSources,
      rssSources: collectSources
        .filter((source) => source.type === "rss")
        .map((source) => source.url),
      collectTags: splitTags(automationTags),
      defaultPostStatus: automationSettings.defaultPostStatus,
      budgetDowngradeOrder: normalizeBudgetDowngradeOrder(
        automationSettings.budgetDowngradeOrder,
      ),
    };
  }

  async function saveAutomationSettings() {
    if (automationSection === "webhook" && budgetWebhookBlockingCheck) {
      focusBudgetWebhookControl(
        budgetWebhookBlockingCheck.target ?? "[data-budget-webhook-template]",
        `Webhook 保存前质检未通过：${budgetWebhookBlockingCheck.label}`,
      );
      return;
    }
    await withBusy("automation-save", async () => {
      const result = await publisherRequest<AutomationStatus>("/automation/settings", {
        method: "PATCH",
        body: {
          ...automationSettingsPayload(),
          ...(pendingSimulationTune ? { historyReason: "simulation_tune" } : {}),
        },
      });
      applyAutomationStatus(result);
      setPendingSimulationTune(null);
      reloadCostLedgerQuiet();
      reloadBudgetStrategyHistoryQuiet();
      log(
        result.budget?.shouldPause
          ? "自动任务配置已保存，但本月预算已超限，Worker 已自动暂停。"
          : pendingSimulationTune
            ? "压测调参已保存，并写入策略版本历史。"
            : "自动任务配置已保存。",
        result.budget?.shouldPause ? "warn" : "ok",
      );
    });
  }

  async function runAutomationPreflight() {
    await withBusy("automation-preflight", async () => {
      const statusResult = await publisherRequest<AutomationStatus>("/automation/settings", {
        method: "PATCH",
        body: automationSettingsPayload(),
      });
      applyAutomationStatus(statusResult);
      reloadCostLedgerQuiet();
      const result = await publisherRequest<AutomationPreflight>("/automation/preflight");
      setAutomationPreflight(result);
      setBudgetDowngrade(null);
      setBudgetDowngradePreview(null);
      const runCost = result.estimatedRun
        ? `，预计本轮 ${moneyLabel(result.estimatedRun.estimatedCostUsd)} / ${result.estimatedRun.callCount} 次调用`
        : "";
      log(
        `自动任务预检：${PREFLIGHT_LABELS[result.status]}，本轮可成稿 ${result.counts.selectedForCreate} 条${runCost}。`,
        result.status === "pass" ? "ok" : result.status === "warn" ? "warn" : "error",
      );
    });
  }

  async function applyBudgetDowngrade() {
    await withBusy("budget-downgrade", async () => {
      const statusResult = await publisherRequest<AutomationStatus>("/automation/settings", {
        method: "PATCH",
        body: automationSettingsPayload(),
      });
      applyAutomationStatus(statusResult);
      const result = await publisherRequest<BudgetDowngradeResult>(
        "/automation/budget-downgrade",
        { method: "POST" },
      );
      applyAutomationStatus(result.status);
      setAutomationPreflight(result.preflight);
      setBudgetDowngrade(result);
      setBudgetDowngradePreview(null);
      setAutomationBudget(result.status.budget ?? result.preflight.budget ?? null);
      reloadCostLedgerQuiet();
      reloadBudgetStrategyHistoryQuiet();
      log(
        result.message,
        result.changed || result.after.projectedBudget.status === "over" ? "warn" : "ok",
      );
    });
  }

  async function previewBudgetDowngrade() {
    await withBusy("budget-downgrade-preview", async () => {
      const statusResult = await publisherRequest<AutomationStatus>("/automation/settings", {
        method: "PATCH",
        body: automationSettingsPayload(),
      });
      applyAutomationStatus(statusResult);
      const result = await publisherRequest<BudgetDowngradeResult>(
        "/automation/budget-downgrade/preview",
        { method: "POST" },
      );
      setBudgetDowngradePreview(result);
      setBudgetDowngrade(null);
      log(
        result.message,
        result.changed || result.after.projectedBudget.status === "over" ? "warn" : "ok",
      );
    });
  }

  function updateBudgetDowngradeOrder(order: readonly BudgetDowngradeActionId[]) {
    setAutomationSettings((current) => ({
      ...current,
      budgetDowngradeOrder: normalizeBudgetDowngradeOrder(order),
    }));
    setBudgetDowngrade(null);
    setBudgetDowngradePreview(null);
  }

  function applyBudgetDowngradePreset(presetId: string) {
    const preset = BUDGET_DOWNGRADE_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    updateBudgetDowngradeOrder(preset.order);
  }

  function moveBudgetDowngradeAction(actionId: BudgetDowngradeActionId, direction: -1 | 1) {
    const order = normalizeBudgetDowngradeOrder(automationSettings.budgetDowngradeOrder);
    const index = order.indexOf(actionId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= order.length) return;
    const nextOrder = [...order];
    [nextOrder[index], nextOrder[targetIndex]] = [nextOrder[targetIndex], nextOrder[index]];
    updateBudgetDowngradeOrder(nextOrder);
  }

  async function rollbackBudgetStrategy(entry: BudgetStrategyHistoryEntry) {
    await withBusy(`budget-rollback-${entry.id}`, async () => {
      const result = await publisherRequest<{
        entry: BudgetStrategyHistoryEntry;
        status: AutomationStatus;
        history: { entries: BudgetStrategyHistoryEntry[] };
      }>(`/automation/budget-strategy-history/${entry.id}/rollback`, {
        method: "POST",
      });
      applyAutomationStatus(result.status);
      setBudgetStrategyHistory(result.history.entries);
      setBudgetDowngrade(null);
      setBudgetDowngradePreview(null);
      reloadCostLedgerQuiet();
      log(`已回滚预算策略：${result.entry.summary}`, "ok");
    });
  }

  function currentPublishSimulationOptions(): PublishSimulationOptions {
    return {
      accountCount: Number(simulationAccountCount) || 1,
      jobCount: Number(simulationJobCount) || 1,
      dailyLimit: Number(simulationDailyLimit) || 1,
      accountCooldownMinutes: Number(simulationCooldownMinutes) || 0,
      publishSpacingMinutes: automationSettings.publishSpacingMinutes,
      publishBatchSize: automationSettings.publishBatchSize,
      failureRate: Number(simulationFailureRate) || 0,
      maxAttempts: automationSettings.maxAttempts,
      seed: simulationSeed,
    };
  }

  function applyPublishSimulationOptions(options: PublishSimulationOptions) {
    setSimulationAccountCount(String(options.accountCount));
    setSimulationJobCount(String(options.jobCount));
    setSimulationDailyLimit(String(options.dailyLimit));
    setSimulationCooldownMinutes(String(options.accountCooldownMinutes));
    setSimulationFailureRate(String(options.failureRate));
    setSimulationSeed(options.seed || "gainbrief-sim");
    setAutomationSettings((current) => ({
      ...current,
      publishSpacingMinutes: options.publishSpacingMinutes,
      publishBatchSize: options.publishBatchSize,
      maxAttempts: options.maxAttempts,
    }));
  }

  async function runPublishPolicySimulation(options?: PublishSimulationOptions) {
    if (options) applyPublishSimulationOptions(options);
    await withBusy("publish-simulation", async () => {
      const payload = options ?? currentPublishSimulationOptions();
      const result = await publisherRequest<PublishSimulationResult>(
        "/simulations/publish-policy",
        {
          method: "POST",
          body: payload,
        },
      );
      setPublishSimulation(result);
      setPublishSimulationHistory((current) => [
        result,
        ...current.filter(
          (entry) => publishSimulationEntryId(entry) !== publishSimulationEntryId(result),
        ),
      ].slice(0, 40));
      log(
        `发布策略模拟完成：成功 ${result.summary.published} 条，失败 ${result.summary.terminalFailed} 条。`,
        result.summary.terminalFailed > 0 || result.summary.pending > 0 ? "warn" : "ok",
      );
    });
  }

  function loadPublishSimulationRun(entry: PublishSimulationResult) {
    applyPublishSimulationOptions(entry.options);
    setPublishSimulation(entry);
    setPendingSimulationTune({
      id: `history-${entry.id ?? entry.generatedAt}`,
      title: "已载入历史压测参数",
      detail: `${formatTime(entry.createdAt || entry.generatedAt)} · 吞吐 ${entry.summary.throughputPerHour} 条/小时`,
      source: "history",
    });
    log("已载入这次压测参数，保存后会写入策略版本历史。", "ok");
  }

  function setPublishSimulationBaseline(entry: PublishSimulationResult) {
    setPublishSimulationBaselineId(publishSimulationEntryId(entry));
    log(
      `已设为压测基线：${formatTime(entry.createdAt || entry.generatedAt)} · 吞吐 ${entry.summary.throughputPerHour} 条/小时。`,
      "ok",
    );
  }

  function applyPublishSimulationRecommendation(item: PublishSimulationRecommendation) {
    const applied: string[] = [];
    const hasSettingsPatch = Boolean(
      item.settingsPatch && Object.keys(item.settingsPatch).length > 0,
    );
    if (item.settingsPatch && Object.keys(item.settingsPatch).length > 0) {
      setAutomationSettings((current) => ({
        ...current,
        ...item.settingsPatch,
      }));
      if (typeof item.settingsPatch.publishBatchSize === "number") {
        applied.push(`每轮 ${item.settingsPatch.publishBatchSize} 条`);
      }
      if (typeof item.settingsPatch.publishSpacingMinutes === "number") {
        applied.push(`发布间隔 ${item.settingsPatch.publishSpacingMinutes} 分`);
      }
      if (typeof item.settingsPatch.accountFailureBackoffMinutes === "number") {
        applied.push(`失败降速 ${item.settingsPatch.accountFailureBackoffMinutes} 分`);
      }
      if (typeof item.settingsPatch.accountFailurePauseMinutes === "number") {
        applied.push(`失败暂停 ${item.settingsPatch.accountFailurePauseMinutes} 分`);
      }
    }
    if (item.simulationPatch) {
      if (typeof item.simulationPatch.accountCount === "number") {
        setSimulationAccountCount(String(item.simulationPatch.accountCount));
        applied.push(`假账号 ${item.simulationPatch.accountCount}`);
      }
      if (typeof item.simulationPatch.jobCount === "number") {
        setSimulationJobCount(String(item.simulationPatch.jobCount));
        applied.push(`假任务 ${item.simulationPatch.jobCount}`);
      }
      if (typeof item.simulationPatch.dailyLimit === "number") {
        setSimulationDailyLimit(String(item.simulationPatch.dailyLimit));
        applied.push(`日上限 ${item.simulationPatch.dailyLimit}`);
      }
      if (typeof item.simulationPatch.accountCooldownMinutes === "number") {
        setSimulationCooldownMinutes(String(item.simulationPatch.accountCooldownMinutes));
        applied.push(`冷却 ${item.simulationPatch.accountCooldownMinutes} 分`);
      }
      if (typeof item.simulationPatch.failureRate === "number") {
        setSimulationFailureRate(String(item.simulationPatch.failureRate));
        applied.push(`失败率 ${item.simulationPatch.failureRate}%`);
      }
    }
    if (applied.length === 0) {
      log("这条模拟建议不需要改参数。", "info");
      return;
    }
    if (hasSettingsPatch) {
      setPendingSimulationTune({
        id: item.id,
        title: item.title,
        detail: item.detail,
        source: "recommendation",
      });
    }
    log(
      `已应用模拟建议：${applied.join("，")}。${
        hasSettingsPatch ? "保存设置后生效。" : "可直接复跑验证。"
      }`,
      "ok",
    );
  }

  async function runCollectSource(source: CollectSource) {
    if (!source.url.trim()) {
      log("采集源缺少 URL。", "warn");
      return;
    }
    await withBusy(`source-run-${source.id}`, async () => {
      await publisherRequest<AutomationStatus>("/automation/settings", {
        method: "PATCH",
        body: automationSettingsPayload(),
      });
      const response = await fetch(`/publisher-api/automation/sources/${source.id}/run`, {
        method: "POST",
      });
      const result = (await response.json()) as {
        source: CollectSource;
        collected?: number;
        skipped?: number;
        items?: ContentItem[];
        status: AutomationStatus;
        error?: string;
      };
      if (result.status) applyAutomationStatus(result.status);
      await loadCollectSourceRunHistory({ quiet: true });
      if (!response.ok) {
        throw new Error(result.error ?? `${response.status} ${response.statusText}`);
      }
      const collected = result.collected ?? result.source.lastCollected ?? 0;
      const skipped = result.skipped ?? result.source.lastSkipped ?? 0;
      if (result.items && result.items.length > 0) {
        setContentItems((current) => [
          ...result.items!,
          ...current.filter((item) => !result.items!.some((nextItem) => nextItem.id === item.id)),
        ]);
      }
      reloadCostLedgerQuiet();
      log(`采集源「${result.source.label}」试跑完成：新增 ${collected} 条，跳过 ${skipped} 条。`, "ok");
    });
  }

  async function resetCollectSourceHealth(source: CollectSource) {
    await withBusy(`source-reset-${source.id}`, async () => {
      await publisherRequest<AutomationStatus>("/automation/settings", {
        method: "PATCH",
        body: automationSettingsPayload(),
      });
      const result = await publisherRequest<{
        source: CollectSource;
        status: AutomationStatus;
      }>(`/automation/sources/${source.id}/reset-health`, { method: "POST" });
      applyAutomationStatus(result.status);
      await loadCollectSourceRunHistory({ quiet: true });
      log(`已重置采集源「${result.source.label}」的熔断状态。`, "ok");
    });
  }

  async function runAutomationNow() {
    await withBusy("automation-run", async () => {
      const result = await publisherRequest<{
        skipped: boolean;
        reason?: string;
        summary?: AutomationLogEntry["summary"];
        status: AutomationStatus;
        preflight?: AutomationPreflight;
      }>("/automation/run", { method: "POST" });
      applyAutomationStatus(result.status);
      if (result.preflight) setAutomationPreflight(result.preflight);
      await Promise.all([loadPublishingState(), loadWorkflowState()]);
      if (result.skipped) {
        log(result.reason ?? "自动任务已跳过。", "warn");
        return;
      }
      log(
        `自动任务完成：采集 ${result.summary?.collected ?? 0} 条，成稿 ${
          result.summary?.created ?? 0
        } 条，封面提示词 ${result.summary?.imagePrompted ?? 0} 条，封面图 ${
          result.summary?.coverGenerated ?? 0
        } 张，低分跳过 ${
          result.summary?.prioritySkipped ?? 0
        } 条，重复跳过 ${
          result.summary?.duplicateSkipped ?? 0
        } 条，入队 ${
          result.summary?.queued ?? 0
        } 条，发布 ${
          result.summary?.published ?? 0
        }/${result.summary?.publishTried ?? 0}。`,
        result.summary?.publishFailed ||
          result.summary?.collectFailed ||
          result.summary?.createFailed ||
          result.summary?.imagePromptFailed ||
          result.summary?.coverFailed
          ? "warn"
          : "ok",
      );
    });
  }

  async function saveAccountToBackend() {
    const label = newAccountLabel.trim();
    const rawToken = newAccountToken.trim();
    if (!label || !rawToken) {
      log("请填写账号名称和 token。", "warn");
      return;
    }
    await withBusy("save-account", async () => {
      const result = await publisherRequest<{ account: Account }>("/accounts", {
        method: "POST",
        body: {
          label,
          token: rawToken,
          dailyLimit: Number(newAccountDailyLimit) || 20,
          cooldownMinutes: Number(newAccountCooldown) || 0,
          group: newAccountGroup.trim(),
        },
      });
      setAccounts((current) => [result.account, ...current]);
      setActiveAccountId(result.account.id);
      setNewAccountLabel("");
      setNewAccountToken("");
      setNewAccountGroup("");
      setNewAccountDailyLimit("20");
      setNewAccountCooldown("0");
      log(`已加密保存 token 配置「${label}」。`, "ok");
    });
  }

  async function saveAiSettingsToBackend() {
    const apiKey = newAiKey.trim();
    if (!apiKey) {
      log("请填写 AI API key。", "warn");
      return;
    }
    await withBusy("ai-settings", async () => {
      const result = await publisherRequest<{
        settings: AiSettings;
        profiles: AiSettings[];
        activeProfileIds: Record<string, string>;
      }>("/ai/settings", {
        method: "POST",
        body: {
          label: newAiLabel.trim() || AI_SLOT_LABELS[newAiSlot],
          slot: newAiSlot,
          provider: newAiProvider,
          baseUrl: newAiBaseUrl.trim(),
          model: newAiModel.trim(),
          apiKey,
        },
      });
      setAiProfiles(result.profiles);
      setActiveAiProfileIds(result.activeProfileIds);
      setAiSettings(result.settings);
      setNewAiKey("");
      log(
        `已为「${AI_SLOT_LABELS[result.settings.slot]}」保存独立 AI 配置「${result.settings.label}」。`,
        "ok",
      );
    });
  }

  function activateAiProfile(profileId: string) {
    void withBusy("activate-ai-settings", async () => {
      const result = await publisherRequest<{
        settings: AiSettings;
        profiles: AiSettings[];
        activeProfileIds: Record<string, string>;
      }>(`/ai/settings/${profileId}/active`, { method: "PATCH" });
      setAiProfiles(result.profiles);
      setActiveAiProfileIds(result.activeProfileIds);
      setAiSettings(result.settings);
      log(`已切换「${AI_SLOT_LABELS[result.settings.slot]}」模型。`, "ok");
    });
  }

  function removeAiSettings(profileId: string) {
    void withBusy("remove-ai-settings", async () => {
      await publisherRequest<null>(`/ai/settings/${profileId}`, {
        method: "DELETE",
      });
      await loadAiSettings();
      log("已移除本地 AI 配置。");
    });
  }

  function saveMaterial(event: FormEvent) {
    event.preventDefault();
    void saveMaterialToBackend();
  }

  async function saveMaterialToBackend() {
    const cleanTitle = sourceTitle.trim();
    const cleanText = sourceText.trim();
    if (!cleanTitle || cleanText.length < 20) {
      log("素材需要标题，正文至少 20 个字符。", "warn");
      return;
    }
    await withBusy("save-material", async () => {
      const result = await publisherRequest<{ item: ContentItem }>("/content", {
        method: "POST",
        body: {
          sourceTitle: cleanTitle,
          sourceUrl: sourceUrl.trim(),
          sourceText: cleanText,
          sourceType: sourceType.trim() || "手动素材",
          tags: splitTags(sourceTags),
        },
      });
      setContentItems((current) => [result.item, ...current]);
      setSelectedContentId(result.item.id);
      setSourceTitle("");
      setSourceUrl("");
      setSourceText("");
      log(`已保存素材到本地后端：「${cleanTitle}」。`, "ok");
    });
  }

  function collectSingleUrl() {
    void collectSingleUrlToBackend();
  }

  async function collectSingleUrlToBackend() {
    const url = collectUrl.trim();
    if (!url) {
      log("请先填写要采集的网页链接。", "warn");
      return;
    }
    await withBusy("collect-url", async () => {
      const result = await publisherRequest<{
        item: ContentItem | null;
        skipped: number;
        extracted: { title: string; length: number };
      }>("/collect/url", {
        method: "POST",
        body: {
          url,
          sourceType: sourceType.trim() || "网页采集",
          tags: splitTags(sourceTags),
        },
      });
      if (!result.item) {
        reloadCostLedgerQuiet();
        log("这条链接已在素材库里，已跳过重复入库。", "warn");
        return;
      }
      setContentItems((current) => [
        result.item as ContentItem,
        ...current.filter((item) => item.id !== result.item?.id),
      ]);
      setSelectedContentId(result.item.id);
      setCollectUrl("");
      reloadCostLedgerQuiet();
      log(
        `已采集网页：「${result.item.sourceTitle}」(${result.extracted.length} 字)。`,
        "ok",
      );
    });
  }

  function collectRssFeed() {
    void collectRssFeedToBackend();
  }

  async function collectRssFeedToBackend() {
    const url = collectUrl.trim();
    if (!url) {
      log("请先填写 RSS/Atom 链接。", "warn");
      return;
    }
    await withBusy("collect-rss", async () => {
      const result = await publisherRequest<{
        items: ContentItem[];
        skipped: number;
        extracted: number;
      }>("/collect/rss", {
        method: "POST",
        body: {
          url,
          limit: Number(rssLimit) || 5,
          sourceType: "RSS",
          tags: splitTags(sourceTags),
        },
      });
      if (result.items.length === 0) {
        reloadCostLedgerQuiet();
        log(`RSS 中的 ${result.skipped} 条内容已存在，未重复入库。`, "warn");
        return;
      }
      setContentItems((current) => [
        ...result.items,
        ...current.filter(
          (item) => !result.items.some((created) => created.id === item.id),
        ),
      ]);
      setSelectedContentId(result.items[0].id);
      setCollectUrl("");
      reloadCostLedgerQuiet();
      log(
        `已从 RSS 入库 ${result.items.length} 条素材，跳过 ${result.skipped} 条重复内容。`,
        "ok",
      );
    });
  }

  function removeMaterial(id: string) {
    void withBusy("remove-material", async () => {
      const item = contentItems.find((content) => content.id === id);
      await publisherRequest<null>(`/content/${id}`, { method: "DELETE" });
      setContentItems((current) =>
        current.filter((content) => content.id !== id),
      );
      setQueueJobs((current) => current.filter((job) => job.contentId !== id));
      if (selectedContentId === id) setSelectedContentId(null);
      log(`已删除素材${item ? `：「${item.sourceTitle}」` : ""}。`);
    });
  }

  function selectMaterial(item: ContentItem) {
    setSelectedContentId(item.id);
    setRewritePrompt("");
    setTranslationPrompt("");
    setTranslationRoundResults([]);
    setTranslationFinalResult(null);
    setTranslationRunMeta(null);
    setImagePrompt(item.imagePrompt ?? "");
    log(`已选择素材：「${item.sourceTitle}」。`);
  }

  function loadReviewItem(item: ContentItem) {
    setSelectedContentId(item.id);
    setSelectedPostId(null);
    setTitle(item.draftTitle || item.sourceTitle);
    setBody(item.draftBody || item.sourceText);
    setTags(joinTags(item.tags));
    setStatus(automationSettings.defaultPostStatus ?? "draft");
    setSpaceSlug(automationSettings.defaultSpaceSlug || spaceSlug || "general");
    setCoverUrl(item.coverUrl ?? "");
    setCoverFile(null);
    setImagePrompt(item.imagePrompt ?? "");
    log(`已载入待审核稿：「${item.draftTitle || item.sourceTitle}」。`, "ok");
  }

  function updateSelectedContent(patch: Partial<ContentItem>) {
    const id = selectedContentId;
    if (!id) return;
    const updatedAt = new Date().toISOString();
    setContentItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, ...patch, updatedAt } : item,
      ),
    );
    void publisherRequest<{ item: ContentItem }>(`/content/${id}`, {
      method: "PATCH",
      body: patch,
    })
      .then((result) => {
        setContentItems((current) =>
          current.map((item) => (item.id === id ? result.item : item)),
        );
      })
      .catch((error) => {
        log(
          error instanceof Error ? error.message : String(error),
          "error",
        );
        void loadWorkflowState();
      });
  }

  function applyTranslationCandidate(
    candidate: Pick<AiResult, "title" | "body" | "tags">,
    label: string,
  ) {
    const nextTitle = candidate.title.trim();
    const nextBody = candidate.body.trim();
    if (!nextTitle || !nextBody) {
      log("这轮翻译缺少标题或正文，不能采纳。", "warn");
      return;
    }
    const candidateTags = Array.isArray(candidate.tags) ? candidate.tags : [];
    const nextTags = candidateTags.length > 0 ? candidateTags : splitTags(tags);
    setTitle(nextTitle);
    setBody(nextBody);
    setTags(joinTags(nextTags));
    updateSelectedContent({
      draftTitle: nextTitle,
      draftBody: nextBody,
      tags: nextTags,
      stage: "translated",
    });
    log(`已采纳${label}到编辑器。`, "ok");
  }

  function fixPrePublishCheck(checkId: string) {
    if (checkId === "title") {
      const sourceTitle = contentTitleValue(selectedContent);
      const sourceBody = editorBodyValue(body) || contentBodyValue(selectedContent);
      const nextTitle = sourceTitle || titleFromText(sourceBody) || title.trim().slice(0, 88);
      if (!nextTitle) {
        log("没有可用于生成标题的素材或正文。", "warn");
        return;
      }
      setTitle(nextTitle.length > 88 ? `${nextTitle.slice(0, 85)}...` : nextTitle);
      log("已自动补齐标题。", "ok");
      return;
    }

    if (checkId === "body") {
      const sourceBody = contentBodyValue(selectedContent);
      if (!editorBodyValue(body) && sourceBody) {
        setBody(sourceBody);
        log("已把素材正文填入编辑器。", "ok");
        return;
      }
      runAiCreateArticle();
      return;
    }

    if (checkId === "knowledge") {
      const currentBody = editorBodyValue(body);
      if (hasKnowledgeContextLeak(currentBody)) {
        const cleaned = stripKnowledgeContextFromBody(currentBody);
        setBody(cleaned || initialBody);
        log("已清理正文里的内部知识库召回上下文。", "ok");
        return;
      }
      if (activeKnowledgeCitations.length > 0) {
        if (
          activeKnowledgeCitationHealth.invalid > 0 ||
          activeKnowledgeCitationHealth.uniqueBases < minCitationSources
        ) {
          void expandKnowledgeCoverage();
          return;
        }
        copyKnowledgeReferences();
        return;
      }
      if (knowledgeAutoCreateEnabled) {
        void previewKnowledgeForCreate();
        return;
      }
      setActivePage("knowledge");
      return;
    }

    if (checkId === "cover") {
      if (coverFile) {
        void uploadCover();
        return;
      }
      if (!imagePrompt.trim()) {
        generateImagePrompt();
        return;
      }
      if (!imageAiProfile) {
        log("封面提示词已有了；如需一键生成封面，请先配置图片模型。", "warn");
        return;
      }
      runAiGenerateCover();
      return;
    }

    if (checkId === "tags") {
      const bestTranslation = translationQualityCandidates.find((item) => item.recommended);
      const tagPool = uniqueStrings([
        ...splitTags(tags).filter((tag) => tag !== "api-test"),
        ...(selectedContent?.tags ?? []),
        ...(bestTranslation?.candidate.tags ?? []),
        ...keywordTagsFromText(
          [title, editorBodyValue(body), selectedContent?.sourceText ?? ""].join("\n"),
        ),
        "analysis",
        "business",
      ]).slice(0, 5);
      setTags(joinTags(tagPool.length > 0 ? tagPool : ["business", "analysis"]));
      log("已自动补齐标签。", "ok");
      return;
    }

    if (checkId === "space") {
      if (activeSpaces.length > 0) {
        const nextSlug = pickSpaceSlug(activeSpaces, "");
        setSpaceSlug(nextSlug);
        log(`已切换到可用空间 #${nextSlug}。`, "ok");
        return;
      }
      if (activeAccount) {
        testAccountConnection(activeAccount);
        return;
      }
      log("还没有可同步 spaces 的账号。", "warn");
      return;
    }

    if (checkId === "account") {
      if (activeAccount?.enabled === false) {
        toggleAccountEnabled(activeAccount);
        return;
      }
      if (
        activeAccount &&
        (activeAccount.lastTestStatus !== "success" ||
          usageByAccountId.get(activeAccount.id)?.coolingDown)
      ) {
        testAccountConnection(activeAccount);
        return;
      }
      const usageCandidate = accountUsage.find(
        (item) =>
          item.enabled !== false &&
          item.account.enabled !== false &&
          item.remainingToday > 0 &&
          !item.coolingDown &&
          item.account.lastTestStatus !== "failed",
      );
      const accountCandidate =
        usageCandidate?.account ??
        accounts.find(
          (account) => account.enabled !== false && account.lastTestStatus !== "failed",
        );
      if (accountCandidate) {
        setActiveAccountId(accountCandidate.id);
        if (accountCandidate.spaces?.length) {
          setSpaces(accountCandidate.spaces);
          setSpaceSlug((current) => pickSpaceSlug(accountCandidate.spaces ?? [], current));
        }
        log(`已切换到账号「${accountCandidate.label}」。`, "ok");
        return;
      }
      log("没有可自动切换的账号，请先添加或修复 token。", "warn");
      return;
    }

    if (checkId === "translation") {
      const bestTranslation = translationQualityCandidates.find((item) => item.recommended);
      if (bestTranslation) {
        applyTranslationCandidate(bestTranslation.candidate, `推荐项「${bestTranslation.label}」`);
        return;
      }
      generateTranslationPrompt();
      return;
    }

    if (checkId === "duplicate") {
      if (selectedContent?.duplicateReport?.status && selectedContent.duplicateReport.status !== "unique") {
        runAiRewrite();
        return;
      }
      void loadWorkflowState();
      log("已刷新素材库，重复度会随素材报告一起更新。", "ok");
      return;
    }
  }

  async function refreshQualityReport(item: ContentItem) {
    if (!item.draftBody) {
      log("这条内容还没有成稿，暂时不能做发布前质检。", "warn");
      return;
    }
    await withBusy(`quality-${item.id}`, async () => {
      const result = await publisherRequest<{ item: ContentItem; report: QualityReport }>(
        `/content/${item.id}/quality`,
        { method: "POST" },
      );
      setContentItems((current) =>
        current.map((content) => (content.id === item.id ? result.item : content)),
      );
      log(`质检完成：${QUALITY_LABELS[result.report.status]}。`, result.report.status === "pass" ? "ok" : "warn");
    });
  }

  async function repairGeoContent(item: ContentItem) {
    await withBusy(`geo-repair-${item.id}`, async () => {
      const result = await publisherRequest<{
        item: ContentItem;
        report: QualityReport;
        changes: string[];
      }>(`/content/${item.id}/geo-repair`, { method: "POST" });
      setContentItems((current) =>
        current.map((content) => (content.id === item.id ? result.item : content)),
      );
      if (selectedContentId === item.id) {
        setTitle(result.item.draftTitle || result.item.sourceTitle);
        setBody(result.item.draftBody || result.item.sourceText);
        setTags(joinTags(result.item.tags));
      }
      const geoScore = result.report.geo?.score ?? 0;
      log(
        `GEO 自动修复完成：${result.changes.join("、") || "已刷新"}；GEO ${geoScore}/100。`,
        result.report.geo?.status === "pass" ? "ok" : "warn",
      );
    });
  }

  async function refreshPriorityReport(item: ContentItem) {
    await withBusy(`priority-${item.id}`, async () => {
      const result = await publisherRequest<{ item: ContentItem; report: PriorityReport }>(
        `/content/${item.id}/priority`,
        { method: "POST" },
      );
      setContentItems((current) =>
        current.map((content) => (content.id === item.id ? result.item : content)),
      );
      log(
        `素材评分完成：「${result.item.sourceTitle}」${result.report.score} 分，${PRIORITY_LABELS[result.report.status]}。`,
        result.report.status === "low" ? "warn" : "ok",
      );
    });
  }

  async function refreshFilteredMaterialReports() {
    const ids = filteredContentItems.map((item) => item.id);
    if (ids.length === 0) {
      log("当前筛选下没有可检测素材。", "warn");
      return;
    }
    await withBusy("material-reports-refresh", async () => {
      const result = await publisherRequest<{
        items: ContentItem[];
        summary: {
          updated: number;
          highPriority: number;
          duplicateRisk: number;
        };
      }>("/content/reports/refresh", {
        method: "POST",
        body: { ids },
      });
      setContentItems(result.items);
      log(
        `批量检测完成：更新 ${result.summary.updated} 条，高优先 ${result.summary.highPriority} 条，重复风险 ${result.summary.duplicateRisk} 条。`,
        result.summary.duplicateRisk > 0 ? "warn" : "ok",
      );
    });
  }

  async function copyText(value: string, message = "已复制到剪贴板。") {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      log(message, "ok");
    } catch {
      log("浏览器暂时不允许写入剪贴板，内容已显示在页面里。", "warn");
    }
  }

  function downloadTextFile(filename: string, value: string, type = "application/json") {
    const blob = new Blob([value], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function generateRewritePrompt() {
    if (!selectedContent) {
      log("请先选择一条素材。", "warn");
      return;
    }
    const prompt = `你是资深中文财经/商业内容编辑。请基于下面素材写一篇原创文章，要求：
1. 先做事实抽取，再重组逻辑，不逐句同义替换。
2. 保留核心事实、数字、人物、公司和时间，不编造。
3. 增加清晰结构：标题、导语、关键要点、背景、影响、结论。
4. 语气专业、自然，避免模板化表达。
5. 如使用来源信息，请在文末保留来源链接。

素材标题：${selectedContent.sourceTitle}
来源链接：${selectedContent.sourceUrl || "无"}
标签：${selectedContent.tags.join(", ") || "无"}

素材正文：
${selectedContent.sourceText}`;
    setRewritePrompt(prompt);
    updateSelectedContent({ stage: "rewriting" });
    log("已生成原创改写提示词。", "ok");
  }

  function runAiCollectScreen() {
    void runAiCollectScreenToBackend();
  }

  async function runAiCollectScreenToBackend() {
    if (!selectedContent) {
      log("请先选择一条素材。", "warn");
      return;
    }
    await withBusy("ai-collect", async () => {
      const result = await publisherRequest<{ item: ContentItem; result: AiResult }>(
        "/ai/collect-screen",
        {
          method: "POST",
          body: {
            contentId: selectedContent.id,
            aiProfileId: activeAiProfileIds.collector,
            promptSkillId: selectedPromptSkillId,
          },
        },
      );
      setContentItems((current) =>
        current.map((item) => (item.id === result.item.id ? result.item : item)),
      );
      setRewritePrompt(
        result.result.notes.length > 0
          ? `${result.result.body}\n\n## 需要人工确认\n- ${result.result.notes.join("\n- ")}`
          : result.result.body,
      );
      setTitle(result.item.draftTitle ?? result.result.title);
      setTags(joinTags(result.item.tags));
      reloadCostLedgerQuiet();
      log(`AI 已完成采集筛选：「${result.result.title}」。`, "ok");
    });
  }

  function applyOriginalAnalysisTemplate() {
    if (!selectedContent) {
      log("请先选择一条素材。", "warn");
      return;
    }
    const generatedTitle = selectedContent.sourceTitle;
    const generatedBody = `## 核心判断

${selectedContent.sourceText.slice(0, 420)}

## 为什么重要

这条信息值得关注，因为它可能影响行业叙事、用户决策或后续市场预期。建议在发布前补充数据来源、关键背景和你的独立判断。

## 后续观察

- 相关公司或人物是否继续释放新信号
- 数据是否被其他来源交叉验证
- 这个趋势是否会持续，还是一次性事件

${selectedContent.sourceUrl ? `来源：${selectedContent.sourceUrl}` : ""}`;
    updateSelectedContent({
      draftTitle: generatedTitle,
      draftBody: generatedBody,
      stage: "rewriting",
    });
    setTitle(generatedTitle);
    setBody(generatedBody);
    setTags(joinTags(selectedContent.tags));
    log("已把素材生成原创解读模板，并填入编辑器。", "ok");
  }

  function runAiRewrite() {
    void runAiRewriteToBackend();
  }

  async function runAiRewriteToBackend() {
    if (!selectedContent) {
      log("请先选择一条素材。", "warn");
      return;
    }
    await withBusy("ai-rewrite", async () => {
      const result = await publisherRequest<{ item: ContentItem; result: AiResult }>(
        "/ai/rewrite",
        {
          method: "POST",
          body: {
            contentId: selectedContent.id,
            aiProfileId: activeAiProfileIds.rewriter,
            promptSkillId: selectedPromptSkillId,
          },
        },
      );
      setContentItems((current) =>
        current.map((item) => (item.id === result.item.id ? result.item : item)),
      );
      setTitle(result.item.draftTitle ?? result.result.title);
      setBody(result.item.draftBody ?? result.result.body);
      setTags(joinTags(result.item.tags));
      setRewritePrompt(
        result.result.notes.length > 0
          ? `AI 需要人工确认：\n- ${result.result.notes.join("\n- ")}`
          : "AI 已完成原创改写，未返回额外风险提示。",
      );
      reloadCostLedgerQuiet();
      log(`AI 已生成草稿：「${result.result.title}」。`, "ok");
    });
  }

  function generateTranslationPrompt() {
    const baseTitle = title.trim() || contentTitleValue(selectedContent);
    const baseBody = editorBodyValue(body) || contentBodyValue(selectedContent);
    if (!baseTitle || !baseBody) {
      log("请先选择素材或填写正文。", "warn");
      return;
    }
    const prompt = `请对下面文章做 ${translationRounds} 轮多轮翻译。

翻译目标：${TRANSLATION_MODE_LABELS[translationMode]}
轮次路径：${translationModeHelp(translationMode, translationRounds)}

要求：
1. 每一轮都保留事实、数字、人物、公司、时间和因果关系。
2. 回译轮用于检查语义漂移，不要为了润色改变事实。
3. 3 轮时最后一轮必须回到目标语言，做自然终稿优化。
4. 标出任何可能失真的事实点或需要人工确认的数据。

标题：
${baseTitle}

正文：
${baseBody}`;
    setTranslationPrompt(prompt);
    setTranslationRoundResults([]);
    setTranslationFinalResult(null);
    setTranslationRunMeta(null);
    updateSelectedContent({ stage: "translated" });
    log("已生成多轮翻译提示词。", "ok");
  }

  function runAiTranslate() {
    void runAiTranslateToBackend();
  }

  function runAiCreateArticle() {
    void runAiCreateArticleToBackend();
  }

  function knowledgeCreateQuery(baseTitle: string, baseBody: string) {
    return [
      baseTitle,
      tags,
      selectedContent?.sourceTitle,
      selectedContent?.sourceText.slice(0, 500),
      baseBody.slice(0, 1200),
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2200);
  }

  async function recallKnowledgeForCreate(baseTitle: string, baseBody: string) {
    const query = knowledgeCreateQuery(baseTitle, baseBody);
    if (!query.trim()) return "";
    const result = await publisherRequest<KnowledgeRecallResult>("/knowledge/recall", {
      method: "POST",
      body: {
        query,
        limit: 3,
        minScore: 1,
      },
    });
    setKnowledgeRecallResult(result);
    const selectedMatches = result.matches.slice(0, 3);
    setSelectedKnowledgeMatchIds(selectedMatches.map((match) => match.id));
    setComposerKnowledgeCitations(selectedMatches.map(knowledgeCitationFromMatch));
    if (selectedMatches.length > 0) {
      log(`AI 创建文章已自动召回 ${selectedMatches.length} 个知识切片。`, "ok");
    }
    return knowledgeRecallContextBlock(selectedMatches);
  }

  async function previewKnowledgeForCreate() {
    const baseTitle = title.trim() || contentTitleValue(selectedContent);
    const baseBody = editorBodyValue(body) || contentBodyValue(selectedContent);
    if (!baseTitle && !baseBody) {
      log("请先填写标题/正文，或选择素材。", "warn");
      return;
    }
    await withBusy("knowledge-create-preview", async () => {
      const context = await recallKnowledgeForCreate(baseTitle, baseBody);
      if (!context) {
        log("知识库预检未召回可用切片。", "warn");
      }
    });
  }

  async function expandKnowledgeCoverage() {
    const baseTitle = title.trim() || contentTitleValue(selectedContent);
    const baseBody = stripKnowledgeContextFromBody(
      editorBodyValue(body) || contentBodyValue(selectedContent),
    );
    if (!baseTitle && !baseBody) {
      log("请先填写标题/正文，或选择素材。", "warn");
      return;
    }
    await withBusy("knowledge-coverage-expand", async () => {
      const result = await publisherRequest<KnowledgeRecallResult>("/knowledge/recall", {
        method: "POST",
        body: {
          query: knowledgeCreateQuery(baseTitle, baseBody),
          limit: 5,
          perBaseLimit: 1,
          minScore: 1,
        },
      });
      setKnowledgeRecallResult(result);
      const selectedMatches = result.matches.slice(0, 3);
      setSelectedKnowledgeMatchIds(selectedMatches.map((match) => match.id));
      setComposerKnowledgeCitations(selectedMatches.map(knowledgeCitationFromMatch));
      if (selectedMatches.length === 0) {
        log("没有召回到可用于补齐来源的知识切片。", "warn");
        return;
      }
      log(
        `已补齐 ${selectedMatches.length} 个知识引用，覆盖 ${result.summary.uniqueBases ?? 0} 份资料。`,
        (result.summary.uniqueBases ?? 0) >= minCitationSources ? "ok" : "warn",
      );
    });
  }

  async function resolveKnowledgeContextForCreate(baseTitle: string, baseBody: string) {
    if (!knowledgeAutoCreateEnabled || baseBody.includes("知识库召回上下文")) {
      return "";
    }
    if (selectedKnowledgeContext) {
      return selectedKnowledgeContext;
    }
    return recallKnowledgeForCreate(baseTitle, baseBody);
  }

  async function runAiCreateArticleToBackend() {
    const baseTitle = title.trim() || contentTitleValue(selectedContent);
    const baseBody = editorBodyValue(body) || contentBodyValue(selectedContent);
    if (!baseTitle && !baseBody && !selectedContent) {
      log("请先选择素材，或填写标题/正文。", "warn");
      return;
    }
    await withBusy("ai-create", async () => {
      const result = await publisherRequest<{
        item: ContentItem | null;
        result: AiResult;
        knowledgeRecall?: Pick<KnowledgeRecallResult, "generatedAt" | "summary"> & {
          matches: Pick<
            KnowledgeRecallMatch,
            "id" | "baseTitle" | "chunkTitle" | "score" | "scoreLabel" | "matchedTerms"
          >[];
        } | null;
      }>("/ai/create-article", {
        method: "POST",
        body: {
          contentId: selectedContentId,
          aiProfileId: activeAiProfileIds.creator,
          promptSkillId: selectedPromptSkillId,
          title: baseTitle,
          body: baseBody,
          tags: splitTags(tags),
          knowledgeContext: await resolveKnowledgeContextForCreate(baseTitle, baseBody),
          autoKnowledgeRecall: knowledgeAutoCreateEnabled,
          knowledgeRecallLimit: 3,
        },
      });
      if (result.item) {
        setContentItems((current) =>
          current.map((item) => (item.id === result.item?.id ? result.item : item)),
        );
      }
      setTitle(result.result.title);
      setBody(result.result.body);
      setTags(joinTags(result.result.tags.length > 0 ? result.result.tags : splitTags(tags)));
      setRewritePrompt(
        result.result.notes.length > 0
          ? `AI 创建文章需要确认：\n- ${result.result.notes.join("\n- ")}`
          : "AI 已创建完整文章。",
      );
      reloadCostLedgerQuiet();
      log(`AI 已创建文章：「${result.result.title}」。`, "ok");
    });
  }

  async function runAiTranslateToBackend() {
    const baseTitle = title.trim() || contentTitleValue(selectedContent);
    const baseBody = editorBodyValue(body) || contentBodyValue(selectedContent);
    if (!baseTitle || !baseBody) {
      log("请先选择素材或填写正文。", "warn");
      return;
    }
    await withBusy("ai-translate", async () => {
      const result = await publisherRequest<{
        item: ContentItem | null;
        result: AiResult;
        rounds: TranslationRound[];
        roundCount: number;
        mode: TranslationMode;
      }>("/ai/translate", {
        method: "POST",
        body: {
          contentId: selectedContentId,
          aiProfileId: activeAiProfileIds.translator,
          promptSkillId: selectedPromptSkillId,
          title: baseTitle,
          body: baseBody,
          tags: splitTags(tags),
          rounds: translationRounds,
          mode: translationMode,
        },
      });
      if (result.item) {
        setContentItems((current) =>
          current.map((item) => (item.id === result.item?.id ? result.item : item)),
        );
      }
      setTitle(result.result.title);
      setBody(result.result.body);
      setTags(joinTags(result.result.tags.length > 0 ? result.result.tags : splitTags(tags)));
      setTranslationRoundResults(result.rounds);
      setTranslationFinalResult(result.result);
      setTranslationRunMeta({
        mode: result.mode,
        roundCount: result.roundCount,
        generatedAt: new Date().toISOString(),
      });
      const roundSummary =
        result.rounds.length > 0
          ? `\n\n轮次记录：\n${result.rounds
              .map((round) => {
                const noteText =
                  round.notes.length > 0 ? `；提示：${round.notes.join("；")}` : "";
                return `- 第 ${round.round} 轮 ${round.label}：${round.title}${noteText}`;
              })
              .join("\n")}`
          : "";
      setTranslationPrompt(
        result.result.notes.length > 0
          ? `AI 语义校验：\n- ${result.result.notes.join("\n- ")}${roundSummary}`
          : `AI 已完成 ${result.roundCount} 轮「${TRANSLATION_MODE_LABELS[translationMode]}」处理，未返回额外风险提示。${roundSummary}`,
      );
      log(
        `AI 已完成 ${result.roundCount} 轮「${TRANSLATION_MODE_LABELS[translationMode]}」。`,
        "ok",
      );
      reloadCostLedgerQuiet();
    });
  }

  function generateImagePrompt() {
    const baseTitle = title.trim() || contentTitleValue(selectedContent);
    const baseBody = editorBodyValue(body) || contentBodyValue(selectedContent);
    if (!baseTitle || !baseBody) {
      log("请先选择素材或填写正文。", "warn");
      return;
    }
    const prompt = `为一篇商业/财经分析文章生成横版封面图。
标题：${baseTitle}
关键词：${tags || selectedContent?.tags.join(", ") || "business, finance"}
画面要求：16:9，现代编辑部风格，干净、克制、高级；避免文字、Logo、夸张表情和版权人物；适合网站文章封面。
内容摘要：${baseBody.slice(0, 500)}`;
    setImagePrompt(prompt);
    updateSelectedContent({ imagePrompt: prompt, stage: "image" });
    log("已生成封面图提示词。", "ok");
  }

  function runAiImagePrompt() {
    void runAiImagePromptToBackend();
  }

  async function runAiImagePromptToBackend() {
    const baseTitle = title.trim() || contentTitleValue(selectedContent);
    const baseBody = editorBodyValue(body) || contentBodyValue(selectedContent);
    if (!baseTitle || !baseBody) {
      log("请先选择素材或填写正文。", "warn");
      return;
    }
    await withBusy("ai-image", async () => {
      const result = await publisherRequest<{
        item: ContentItem | null;
        result: AiResult;
      }>("/ai/image-prompt", {
        method: "POST",
        body: {
          contentId: selectedContentId,
          aiProfileId: activeAiProfileIds.image,
          promptSkillId: selectedPromptSkillId,
          title: baseTitle,
          body: baseBody,
          tags: splitTags(tags),
        },
      });
      if (result.item) {
        setContentItems((current) =>
          current.map((item) => (item.id === result.item?.id ? result.item : item)),
        );
      }
      setImagePrompt(result.result.body);
      reloadCostLedgerQuiet();
      log("AI 已生成封面提示词。", "ok");
    });
  }

  function runAiGenerateCover() {
    void runAiGenerateCoverToBackend();
  }

  async function runAiGenerateCoverToBackend() {
    const prompt = imagePrompt.trim();
    if (!prompt) {
      log("请先生成或填写封面提示词。", "warn");
      return;
    }
    await withBusy("ai-cover-generate", async () => {
      const result = await publisherRequest<{
        image: {
          dataUrl: string;
          mimeType: string;
          model: string;
          size: string;
          quality: string;
          revisedPrompt?: string;
        };
      }>("/ai/generate-cover", {
        method: "POST",
        body: {
          aiProfileId: activeAiProfileIds.image,
          prompt,
          size: "auto",
          quality: "auto",
          outputFormat: "png",
        },
      });
      const generatedFile = await dataUrlToFile(
        result.image.dataUrl,
        `gainbrief-cover-${Date.now()}.png`,
      );
      setCoverFile(generatedFile);
      setCoverUrl("");
      if (result.image.revisedPrompt) {
        setImagePrompt(result.image.revisedPrompt);
      }
      reloadCostLedgerQuiet();
      log(`AI 已生成封面图，待上传：${result.image.model} / ${result.image.size}。`, "ok");
    });
  }

  function runAiPublishPlan() {
    void runAiPublishPlanToBackend();
  }

  async function runAiPublishPlanToBackend() {
    if (!title.trim() || !body.trim()) {
      log("请先准备标题和正文。", "warn");
      return;
    }
    await withBusy("ai-publish-plan", async () => {
      const result = await publisherRequest<{ result: AiResult }>(
        "/ai/publish-plan",
        {
          method: "POST",
          body: {
            aiProfileId: activeAiProfileIds.publisher,
            promptSkillId: selectedPromptSkillId,
            title: title.trim(),
            body: body.trim(),
            tags: splitTags(tags),
            spaceSlug,
            status,
          },
        },
      );
      setTitle(result.result.title);
      setBody(result.result.body);
      setTags(joinTags(result.result.tags.length > 0 ? result.result.tags : splitTags(tags)));
      setTranslationPrompt(
        result.result.notes.length > 0
          ? `AI 发布排队建议：\n- ${result.result.notes.join("\n- ")}`
          : "AI 发布排队检查完成，未返回额外风险提示。",
      );
      reloadCostLedgerQuiet();
      log("AI 已完成发布排队建议。", "ok");
    });
  }

  function removeAccount(accountId: string) {
    void withBusy("remove-account", async () => {
      const account = accounts.find((item) => item.id === accountId);
      await publisherRequest<null>(`/accounts/${accountId}`, {
        method: "DELETE",
      });
      setAccounts((current) => current.filter((item) => item.id !== accountId));
      if (activeAccountId === accountId) setActiveAccountId("");
      log(`已移除加密 token 配置${account ? `「${account.label}」` : ""}。`);
    });
  }

  function toggleAccountEnabled(account: Account) {
    void withBusy(`account-toggle-${account.id}`, async () => {
      const result = await publisherRequest<{
        account: Account;
        usage?: AccountUsage[];
      }>(`/accounts/${account.id}`, {
        method: "PATCH",
        body: { enabled: account.enabled === false },
      });
      setAccounts((current) =>
        current.map((item) => (item.id === account.id ? result.account : item)),
      );
      if (result.usage) setAccountUsage(result.usage);
      log(
        `${result.account.enabled === false ? "已停用" : "已启用"}账号「${result.account.label}」。`,
        "ok",
      );
    });
  }

  function applyAccountTestResult(result: AccountTestResult) {
    setAccounts((current) =>
      current.map((item) => (item.id === result.account.id ? result.account : item)),
    );
    if (result.usage) setAccountUsage(result.usage);
    if (result.account.id === activeAccountId && result.account.spaces) {
      setSpaces(result.account.spaces);
      if (result.account.spaces.length > 0) {
        setSpaceSlug((current) => pickSpaceSlug(result.account.spaces ?? [], current));
        setAutomationSettings((current) => ({
          ...current,
          defaultSpaceSlug: pickSpaceSlug(
            result.account.spaces ?? [],
            current.defaultSpaceSlug,
          ),
        }));
      }
    }
  }

  function applyAiProfileTestResult(result: AiProfileTestResult) {
    setAiProfiles(result.profiles);
    setActiveAiProfileIds(result.activeProfileIds);
    setAiSettings((current) =>
      current?.id === result.profile.id ? result.profile : current,
    );
  }

  async function requestAccountTest(account: Account): Promise<AccountTestResult> {
    return publisherRequest<AccountTestResult>(`/accounts/${account.id}/test`, {
      method: "POST",
    });
  }

  async function requestAiProfileTest(
    profile: AiSettings,
  ): Promise<AiProfileTestResult> {
    return publisherRequest<AiProfileTestResult>(`/ai/settings/${profile.id}/test`, {
      method: "POST",
    });
  }

  function testAccountConnection(account: Account) {
    void withBusy(`account-test-${account.id}`, async () => {
      const result = await requestAccountTest(account);
      applyAccountTestResult(result);
      log(
        `账号「${result.account.label}」${result.test.ok ? "测试通过" : "测试失败"}：${
          result.test.message
        }`,
        result.test.ok ? "ok" : "warn",
      );
    });
  }

  function testAiProfileConnection(profile: AiSettings) {
    void withBusy(`ai-test-${profile.id}`, async () => {
      const result = await requestAiProfileTest(profile);
      applyAiProfileTestResult(result);
      reloadCostLedgerQuiet();
      log(
        `AI「${AI_SLOT_LABELS[result.profile.slot]} / ${result.profile.label}」${connectionStatusLabel(
          result.test.status,
        )}：${result.test.message}`,
        result.test.status === "success"
          ? "ok"
          : result.test.status === "warning"
            ? "warn"
            : "error",
      );
    });
  }

  async function testAllAccounts() {
    if (accounts.length === 0) {
      log("还没有发布账号，先添加 Gainbrief API token。", "warn");
      return;
    }
    await withBusy("health-accounts", async () => {
      let passed = 0;
      for (const account of accounts) {
        const result = await requestAccountTest(account);
        applyAccountTestResult(result);
        if (result.test.ok) passed += 1;
      }
      log(
        `账号体检完成：${passed}/${accounts.length} 个可用。`,
        passed === accounts.length ? "ok" : "warn",
      );
    });
  }

  async function testAllAiProfiles() {
    const targets = AI_SLOT_ORDER.map((slot) =>
      activeProfileForSlot(aiProfiles, activeAiProfileIds, slot),
    ).filter((profile): profile is AiSettings => Boolean(profile));
    if (targets.length === 0) {
      log("还没有 AI 配置，先为至少一个用途保存 API。", "warn");
      return;
    }
    await withBusy("health-ai", async () => {
      let passed = 0;
      let warnings = 0;
      for (const profile of targets) {
        const result = await requestAiProfileTest(profile);
        applyAiProfileTestResult(result);
        if (result.test.status === "success") passed += 1;
        if (result.test.status === "warning") warnings += 1;
      }
      log(
        `AI 体检完成：${passed}/${targets.length} 个可用，${warnings} 个注意项。`,
        passed + warnings === targets.length ? "ok" : "warn",
      );
    });
  }

  function resetAccountHealth(account: Account) {
    void withBusy(`account-reset-${account.id}`, async () => {
      const result = await publisherRequest<{
        account: Account;
        usage?: AccountUsage[];
      }>(`/accounts/${account.id}/reset-health`, { method: "POST" });
      setAccounts((current) =>
        current.map((item) => (item.id === account.id ? result.account : item)),
      );
      if (result.usage) setAccountUsage(result.usage);
      log(`已重置账号「${result.account.label}」的熔断状态。`, "ok");
    });
  }

  async function withBusy<T>(
    key: string,
    action: () => Promise<T>,
  ): Promise<T | null> {
    setBusy(key);
    try {
      return await action();
    } catch (error) {
      log(error instanceof Error ? error.message : String(error), "error");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function loadSpaces() {
    await withBusy("spaces", async () => {
      const result = await apiRequest<{ spaces: Space[] }>("/spaces");
      setSpaces(result.spaces);
      const syncedAt = new Date().toISOString();
      setAccounts((current) =>
        current.map((account) =>
          account.id === activeAccountId
            ? { ...account, spaces: result.spaces, spacesSyncedAt: syncedAt }
            : account,
        ),
      );
      if (result.spaces.length > 0) {
        setSpaceSlug((current) => pickSpaceSlug(result.spaces, current));
        setAutomationSettings((current) => ({
          ...current,
          defaultSpaceSlug: pickSpaceSlug(result.spaces, current.defaultSpaceSlug),
        }));
      }
      log(`已加载 ${result.spaces.length} 个空间。`, "ok");
    });
  }

  async function loadPosts(filter = postFilter) {
    await withBusy("posts", async () => {
      const query = filter === "all" ? "" : `?status=${filter}`;
      const result = await apiRequest<{ posts: ApiPost[] }>(`/posts${query}`);
      setPosts(result.posts);
      log(`已加载 ${result.posts.length} 篇文章。`, "ok");
    });
  }

  async function uploadCover() {
    if (!coverFile) {
      log("请先选择封面图片。", "warn");
      return;
    }
    await withBusy("upload", async () => {
      const formData = new FormData();
      formData.append("file", coverFile);
      const result = await apiRequest<{ url: string }>("/uploads/post-cover", {
        method: "POST",
        formData,
      });
      setCoverUrl(result.url);
      reloadCostLedgerQuiet();
      log("封面已上传并绑定到编辑器。", "ok");
    });
  }

  async function deleteCover() {
    if (!coverUrl) return;
    await withBusy("delete-cover", async () => {
      await apiRequest<null>(
        `/uploads/post-cover?url=${encodeURIComponent(coverUrl)}`,
        { method: "DELETE" },
      );
      setCoverUrl("");
      setCoverFile(null);
      reloadCostLedgerQuiet();
      log("已删除上传封面。", "ok");
    });
  }

  function currentPayload(nextStatus = status) {
    return {
      title: title.trim(),
      body: publishableBody,
      space_slug: spaceSlug,
      cover_url: coverUrl.trim() || null,
      tags: splitTags(tags),
      status: nextStatus,
    };
  }

  async function createPost(nextStatus: Status) {
    await withBusy("create", async () => {
      const created = await apiRequest<ApiPost>("/posts", {
        method: "POST",
        body: currentPayload(nextStatus),
      });
      setSelectedPostId(created.id);
      setStatus(created.status === "published" ? "published" : "draft");
      setPosts((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      reloadCostLedgerQuiet();
      log(
        `${nextStatus === "published" ? "已发布" : "草稿已创建"}：${created.title}`,
        "ok",
      );
    });
  }

  async function updatePost(nextStatus = status) {
    if (!selectedPostId) {
      log("请先选择一篇文章再更新。", "warn");
      return;
    }
    await withBusy("update", async () => {
      const updated = await apiRequest<ApiPost>(`/posts/${selectedPostId}`, {
        method: "PATCH",
        body: currentPayload(nextStatus),
      });
      setStatus(updated.status === "published" ? "published" : "draft");
      setPosts((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      reloadCostLedgerQuiet();
      log(`已更新：${updated.title}`, "ok");
    });
  }

  async function deletePost(postId = selectedPostId) {
    if (!postId) return;
    await withBusy("delete-post", async () => {
      await apiRequest<null>(`/posts/${postId}`, { method: "DELETE" });
      setPosts((current) => current.filter((item) => item.id !== postId));
      if (selectedPostId === postId) resetComposer();
      reloadCostLedgerQuiet();
      log("草稿已删除。", "ok");
    });
  }

  async function openPost(postId: string) {
    await withBusy(`post-${postId}`, async () => {
      const post = await apiRequest<ApiPost>(`/posts/${postId}`);
      setSelectedPostId(post.id);
      setTitle(post.title);
      setBody(post.body ?? "");
      setSpaceSlug(post.slug);
      setStatus(post.status === "published" ? "published" : "draft");
      setTags(joinTags(post.tags));
      setCoverUrl(post.cover_url ?? "");
      setCoverFile(null);
      setComposerKnowledgeCitations([]);
      setPosts((current) =>
        current.map((item) => (item.id === post.id ? post : item)),
      );
      log(`已载入完整文章数据：「${post.title}」。`, "ok");
    });
  }

  async function copyUrl(value: string | null) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    log("已复制 URL。", "ok");
  }

  async function copyPublishPayloadJson() {
    await navigator.clipboard.writeText(postPayloadPreview.payloadJson);
    log("已复制发布载荷 JSON。", "ok");
  }

  async function copyPublishCurl() {
    await navigator.clipboard.writeText(postPayloadPreview.curl);
    log("已复制脱敏 cURL。", "ok");
  }

  function enqueueCurrentPost() {
    void enqueueCurrentPostToBackend();
  }

  function currentStrategyBatchBody() {
    const nextBody = stripKnowledgeContextFromBody(editorBodyValue(body));
    if (!selectedDistributionStrategy) {
      log("请先创建或选择一个启用的分发策略。", "warn");
      return null;
    }
    if (!title.trim() || !nextBody || !spaceSlug) {
      log("请先准备标题、正文和空间。", "warn");
      return null;
    }
    return {
      strategyId: selectedDistributionStrategy.id,
      contentId: selectedContentId,
      title: title.trim(),
      body: nextBody,
      spaceSlug,
      coverUrl: coverUrl.trim() || null,
      tags: splitTags(tags),
      knowledgeCitations: payloadKnowledgeCitations(activeKnowledgeCitations),
      status,
      scheduledAt: datetimeLocalToIso(queueScheduledAt),
      accountGroup: queueAccountGroup.trim(),
    };
  }

  async function enqueueCurrentPostToBackend() {
    const nextBody = stripKnowledgeContextFromBody(editorBodyValue(body));
    if (!title.trim() || !nextBody || !spaceSlug) {
      log("请先准备标题、正文和空间。", "warn");
      return;
    }
    if (selectedQueueChannelNeedsAccount && accounts.length === 0) {
      log("请先保存至少一个 token 配置。", "warn");
      return;
    }
    const accountId = selectedQueueChannelNeedsAccount
      ? autoAssignAccount
        ? "__auto__"
        : activeAccountId || accounts[0].id
      : "__auto__";
    const scheduledAt = datetimeLocalToIso(queueScheduledAt);
    const knowledgeCitations = payloadKnowledgeCitations(activeKnowledgeCitations);
    await withBusy("enqueue", async () => {
      const result = await publisherRequest<{ job: QueueJob }>("/queue", {
        method: "POST",
        body: {
          contentId: selectedContentId,
          channelId: queueChannelId,
          accountId,
          autoAssign: selectedQueueChannelNeedsAccount ? autoAssignAccount : true,
          accountGroup:
            selectedQueueChannelNeedsAccount && autoAssignAccount
              ? queueAccountGroup.trim()
              : "",
          title: title.trim(),
          body: nextBody,
          spaceSlug,
          coverUrl: coverUrl.trim() || null,
          tags: splitTags(tags),
          knowledgeCitations,
          status,
          scheduledAt,
        },
      });
      setQueueJobs((current) => [result.job, ...current]);
      await loadQueueDistributionMatrix({ quiet: true });
      if (selectedContentId) {
        setContentItems((current) =>
          current.map((item) =>
            item.id === selectedContentId
              ? { ...item, stage: "queued", updatedAt: new Date().toISOString() }
              : item,
          ),
        );
      }
      log(
        `已加入本地发布队列：${result.job.title}${
          result.job.autoAssign ? "（账号池自动分配）" : ""
        }`,
        "ok",
      );
    });
  }

  async function enqueueCurrentPostWithStrategy(
    options: { skipBlocked?: boolean } = {},
  ) {
    const payload = currentStrategyBatchBody();
    if (!payload || !selectedDistributionStrategy) return;
    const busyKey = options.skipBlocked ? "enqueue-batch-skip" : "enqueue-batch";
    await withBusy(busyKey, async () => {
      const result = await publisherRequest<QueueBatchResult>("/queue/batch", {
        method: "POST",
        body: { ...payload, skipBlocked: options.skipBlocked },
      });
      setQueueJobs((current) => [...result.jobs, ...current]);
      setQueueDistributionMatrix(result.matrix);
      setQueueBatchPreview(null);
      if (selectedContentId && result.jobs.length > 0) {
        setContentItems((current) =>
          current.map((item) =>
            item.id === selectedContentId
              ? { ...item, stage: "queued", updatedAt: new Date().toISOString() }
              : item,
          ),
        );
      }
      const skippedText =
        result.skipped.length > 0 ? `，跳过 ${result.skipped.length} 个渠道` : "";
      log(
        `已按策略「${result.strategy.name}」批量入队 ${result.jobs.length} 条${skippedText}。`,
        result.skipped.length > 0 ? "warn" : "ok",
      );
    });
  }

  async function previewCurrentPostWithStrategy() {
    const payload = currentStrategyBatchBody();
    if (!payload) return;
    await withBusy("enqueue-batch-preview", async () => {
      const result = await publisherRequest<QueueBatchPreviewResult>(
        "/queue/batch-preview",
        {
          method: "POST",
          body: payload,
        },
      );
      setQueueBatchPreview(result);
      log(
        `策略预演完成：将入队 ${result.summary.planned} 条，跳过 ${result.summary.skipped} 个渠道。`,
        result.summary.status === "fail"
          ? "warn"
          : result.summary.status === "warn"
            ? "warn"
            : "ok",
      );
    });
  }

  function handleStrategyPreviewFix(action: StrategyPreviewFixAction) {
    if (action === "settings") {
      setActivePage("settings");
      log("已跳到配置页：补 token、测试 spaces，或重置账号健康后再预演。", "info");
      return;
    }
    if (action === "channels") {
      setActivePage("channels");
      log("已跳到渠道页：检查 endpoint、凭据、静态目录和启用状态。", "info");
      return;
    }
    if (action === "knowledge") {
      setActivePage("knowledge");
      log("已跳到知识库：重新召回或补齐引用后再预演。", "info");
      return;
    }
    if (action === "draft") {
      setStatus("draft");
      setQueueBatchPreview(null);
      log("已改为草稿；重新预演后可避开直接发布缺封面的提醒。", "ok");
      return;
    }
    if (action === "space") {
      const fallbackSpace =
        selectedDistributionStrategy?.defaultSpaceSlug ||
        automationSettings.defaultSpaceSlug ||
        "general";
      setSpaceSlug(fallbackSpace);
      setQueueBatchPreview(null);
      log(`已补默认空间 #${fallbackSpace}，请重新预演。`, "ok");
      return;
    }
    if (action === "schedule") {
      setQueueScheduledAt("");
      setQueueBatchPreview(null);
      log("已清空排期时间；重新预演后会按立即可发计算。", "ok");
    }
  }

  async function approveReviewItem(item: ContentItem) {
    const editorBody = editorBodyValue(body);
    const usingEditor = selectedContentId === item.id && title.trim() && editorBody;
    const nextTitle = usingEditor ? title.trim() : item.draftTitle || item.sourceTitle;
    const nextBodyRaw = usingEditor ? editorBody : item.draftBody || item.sourceText;
    const nextBody = stripKnowledgeContextFromBody(nextBodyRaw);
    const nextTags = usingEditor ? splitTags(tags) : item.tags;
    const knowledgeCitations = payloadKnowledgeCitations(
      usingEditor && activeKnowledgeCitations.length > 0
        ? activeKnowledgeCitations
        : item.knowledgeCitations ?? [],
    );
    const scheduledAt = datetimeLocalToIso(queueScheduledAt);
    if (!nextTitle || !nextBody) {
      log("待审核稿缺少标题或正文。", "warn");
      return;
    }
    await withBusy(`review-approve-${item.id}`, async () => {
      let qualitySource = item;
      if (usingEditor) {
        const patched = await publisherRequest<{ item: ContentItem }>(`/content/${item.id}`, {
          method: "PATCH",
          body: {
            draftTitle: nextTitle,
            draftBody: nextBody,
            tags: nextTags,
            stage: "rewriting",
          },
        });
        setContentItems((current) =>
          current.map((content) => (content.id === item.id ? patched.item : content)),
        );
        qualitySource = patched.item;
      }
      if (qualitySource.qualityReport && qualitySource.qualityReport.status !== "pass") {
        log(`这条内容质检结果是「${QUALITY_LABELS[qualitySource.qualityReport.status]}」，已继续入队，发布前建议再看一眼。`, "warn");
      }
      const result = await publisherRequest<{ job: QueueJob }>("/queue", {
        method: "POST",
        body: {
          contentId: item.id,
          channelId: queueChannelId,
          accountId: "__auto__",
          autoAssign: true,
          accountGroup: selectedQueueChannelNeedsAccount ? queueAccountGroup.trim() : "",
          title: nextTitle,
          body: nextBody,
          spaceSlug: spaceSlug || automationSettings.defaultSpaceSlug || "general",
            coverUrl: coverUrl.trim() || null,
            tags: nextTags,
            knowledgeCitations,
            status,
            scheduledAt,
          },
      });
      setQueueJobs((current) => [result.job, ...current]);
      await loadQueueDistributionMatrix({ quiet: true });
      setContentItems((current) =>
        current.map((content) =>
          content.id === item.id
            ? { ...content, stage: "queued", updatedAt: new Date().toISOString() }
            : content,
        ),
      );
      log(`审核通过并入队：「${result.job.title}」。`, "ok");
    });
  }

  async function approveReviewItemWithStrategy(item: ContentItem) {
    const strategy = selectedDistributionStrategy;
    if (!strategy) {
      log("请先创建或选择一个启用的分发策略。", "warn");
      return;
    }
    const editorBody = editorBodyValue(body);
    const usingEditor = selectedContentId === item.id && title.trim() && editorBody;
    const nextTitle = usingEditor ? title.trim() : item.draftTitle || item.sourceTitle;
    const nextBodyRaw = usingEditor ? editorBody : item.draftBody || item.sourceText;
    const nextBody = stripKnowledgeContextFromBody(nextBodyRaw);
    const nextTags = usingEditor ? splitTags(tags) : item.tags;
    const knowledgeCitations = payloadKnowledgeCitations(
      usingEditor && activeKnowledgeCitations.length > 0
        ? activeKnowledgeCitations
        : item.knowledgeCitations ?? [],
    );
    const scheduledAt = datetimeLocalToIso(queueScheduledAt);
    if (!nextTitle || !nextBody) {
      log("待审核稿缺少标题或正文。", "warn");
      return;
    }
    await withBusy(`review-approve-strategy-${item.id}`, async () => {
      let qualitySource = item;
      if (usingEditor) {
        const patched = await publisherRequest<{ item: ContentItem }>(`/content/${item.id}`, {
          method: "PATCH",
          body: {
            draftTitle: nextTitle,
            draftBody: nextBody,
            tags: nextTags,
            stage: "rewriting",
          },
        });
        setContentItems((current) =>
          current.map((content) => (content.id === item.id ? patched.item : content)),
        );
        qualitySource = patched.item;
      }
      if (qualitySource.qualityReport && qualitySource.qualityReport.status !== "pass") {
        log(`这条内容质检结果是「${QUALITY_LABELS[qualitySource.qualityReport.status]}」，已继续按策略入队，发布前建议再看一眼。`, "warn");
      }
      const result = await publisherRequest<QueueBatchResult>("/queue/batch", {
        method: "POST",
        body: {
          strategyId: strategy.id,
          contentId: item.id,
          title: nextTitle,
          body: nextBody,
          spaceSlug: spaceSlug || automationSettings.defaultSpaceSlug || "general",
          coverUrl: coverUrl.trim() || item.coverUrl || null,
          tags: nextTags,
          knowledgeCitations,
          status,
          scheduledAt,
          accountGroup: queueAccountGroup.trim(),
        },
      });
      setQueueJobs((current) => [...result.jobs, ...current]);
      setQueueDistributionMatrix(result.matrix);
      setContentItems((current) =>
        current.map((content) =>
          content.id === item.id
            ? { ...content, stage: "queued", updatedAt: new Date().toISOString() }
            : content,
        ),
      );
      const skippedText =
        result.skipped.length > 0 ? `，跳过 ${result.skipped.length} 个渠道` : "";
      log(
        `审核通过，并按策略「${result.strategy.name}」入队 ${result.jobs.length} 条${skippedText}。`,
        result.skipped.length > 0 ? "warn" : "ok",
      );
    });
  }

  async function returnReviewItem(item: ContentItem) {
    await withBusy(`review-return-${item.id}`, async () => {
      const result = await publisherRequest<{ item: ContentItem }>(`/content/${item.id}`, {
        method: "PATCH",
        body: {
          draftTitle: "",
          draftBody: "",
          stage: "collected",
        },
      });
      setContentItems((current) =>
        current.map((content) => (content.id === item.id ? result.item : content)),
      );
      if (selectedContentId === item.id) {
        setTitle("");
        setBody(initialBody);
      }
      log(`已退回待审核稿：「${item.draftTitle || item.sourceTitle}」。`);
    });
  }

  async function publishQueueJob(jobId: string) {
    const job = queueJobs.find((item) => item.id === jobId);
    if (!job) return;
    if (!isQueueJobDue(job)) {
      log(`未到最早发布时间：${formatTime(job.scheduledAt ?? "")}`, "warn");
      return;
    }
    const citationHealth = summarizeKnowledgeCitationHealth(
      job.knowledgeCitations ?? [],
      knowledgeBases,
    );
    if (citationHealth.invalid > 0) {
      log(`这条任务有 ${citationHealth.invalid} 个知识引用失效，先重召回再发布。`, "warn");
      return;
    }
    setQueueJobs((current) =>
      current.map((item) =>
        item.id === jobId ? { ...item, queueStatus: "publishing" } : item,
      ),
    );
    const result = await withBusy(`queue-${jobId}`, async () =>
      publisherRequest<{ job: QueueJob; post?: ApiPost }>(
        `/queue/${jobId}/publish`,
        { method: "POST" },
      ),
    );
    if (!result) {
      await loadPublishingState();
      return;
    }
    setQueueJobs((current) =>
      current.map((item) => (item.id === jobId ? result.job : item)),
    );
    if (result.post) {
      setQueueJobs((current) =>
        current.map((item) =>
          item.id === jobId
            ? {
                ...item,
                queueStatus: "published",
                postId: result.post?.id,
                lastResult: result.post?.url ?? result.post?.id,
              }
            : item,
        ),
      );
      setPosts((current) => [
        result.post as ApiPost,
        ...current.filter((item) => item.id !== result.post?.id),
      ]);
      log(`队列发布完成：${result.post.title}`, "ok");
    }
    await loadPublishingState();
  }

  function publishNextQueueJob() {
    const next = queueJobs.find(
      (job) =>
        ["ready", "failed"].includes(job.queueStatus) &&
        isQueueJobDue(job),
    );
    if (!next) {
      const future = queueJobs.find(
        (job) =>
          ["ready", "failed"].includes(job.queueStatus) &&
          !isQueueJobDue(job),
      );
      log(
        future
          ? `没有到点的队列任务。下一条最早 ${formatTime(future.scheduledAt ?? "")} 可发布。`
          : "没有待发布队列任务。",
        "warn",
      );
      return;
    }
    void publishQueueJob(next.id);
  }

  async function loadQueuePreview() {
    await withBusy("queue-preview", async () => {
      const result = await publisherRequest<QueuePreview>(
        `/queue/preview?limit=${automationSettings.publishBatchSize || 1}`,
      );
      setQueuePreview(result);
      log(`发布预演完成：${result.plan.length} 条。`, result.plan.some((item) => item.status === "blocked") ? "warn" : "ok");
    });
  }

  async function saveQueuePacingSettings() {
    await saveAutomationSettings();
    await loadQueuePreview();
  }

  async function reflowQueueSchedule() {
    await saveAutomationSettings();
    await withBusy("queue-reflow", async () => {
      const result = await publisherRequest<QueueReflowResult>("/queue/reflow", {
        method: "POST",
        body: {
          spacingMinutes: automationSettings.publishSpacingMinutes,
        },
      });
      setQueueJobs(result.jobs);
      setQueuePreview(null);
      setQueueValidation(null);
      log(
        `已按 ${result.spacingMinutes} 分钟间隔重排 ${result.updated} 条队列任务。`,
        "ok",
      );
    });
  }

  async function loadQueueValidation() {
    await withBusy("queue-validation", async () => {
      const result = await publisherRequest<QueueValidation>("/queue/validate");
      setQueueValidation(result);
      log(
        `队列体检完成：${result.counts.errors} 个错误，${result.counts.warnings} 个提醒。`,
        result.status === "fail" ? "error" : result.status === "warn" ? "warn" : "ok",
      );
    });
  }

  function setQueueRepairAuditFromParts(
    kind: QueueRepairAudit["kind"],
    label: string,
    parts: {
      group: string;
      repaired?: {
        job: Pick<QueueJob, "title">;
        message: string;
        before?: QueueCitationSummaryItem[];
        after?: QueueCitationSummaryItem[];
      }[];
      skipped?: { job: Pick<QueueJob, "title">; reason: string }[];
    }[],
  ) {
    setQueueRepairAudit({
      kind,
      label,
      generatedAt: new Date().toISOString(),
      repaired: parts.flatMap((part) =>
        (part.repaired ?? []).map((item) => ({
          group: part.group,
          title: item.job.title || "未命名任务",
          message: item.message,
          before: item.before,
          after: item.after,
        })),
      ),
      skipped: parts.flatMap((part) =>
        (part.skipped ?? []).map((item) => ({
          group: part.group,
          title: item.job.title || "未命名任务",
          reason: item.reason,
        })),
      ),
    });
  }

  async function repairQueueSpaces() {
    await withBusy("queue-repair-spaces", async () => {
      const result = await publisherRequest<QueueSpaceRepair>("/queue/repair-spaces", {
        method: "POST",
      });
      setQueueJobs(result.jobs);
      setQueueValidation(result.validation);
      setQueueRepairAuditFromParts("spaces", "空间修复", [
        { group: "space", repaired: result.repaired, skipped: result.skipped },
      ]);
      log(
        `空间修复完成：修复 ${result.repaired.length} 条，跳过 ${result.skipped.length} 条。`,
        result.skipped.length > 0 ? "warn" : "ok",
      );
    });
  }

  async function repairQueueAttempts() {
    await withBusy("queue-repair-attempts", async () => {
      const result = await publisherRequest<QueueAttemptsRepair>("/queue/repair-attempts", {
        method: "POST",
      });
      setQueueJobs(result.jobs);
      setQueueValidation(result.validation);
      setQueueRepairAuditFromParts("attempts", "重试次数修复", [
        { group: "重试超限", repaired: result.repaired },
      ]);
      log(`重试次数已重置：恢复 ${result.repaired.length} 条任务。`, "ok");
    });
  }

  async function repairQueueAccounts() {
    await withBusy("queue-repair-accounts", async () => {
      const result = await publisherRequest<QueueAccountRepair>("/queue/repair-accounts", {
        method: "POST",
      });
      setQueueJobs(result.jobs);
      setQueueValidation(result.validation);
      setQueueRepairAuditFromParts("accounts", "账号修复", [
        { group: "账号", repaired: result.repaired, skipped: result.skipped },
      ]);
      log(
        `账号修复完成：改为自动分配 ${result.repaired.length} 条，跳过 ${result.skipped.length} 条。`,
        result.skipped.length > 0 ? "warn" : "ok",
      );
    });
  }

  async function repairQueueCovers() {
    await withBusy("queue-repair-covers", async () => {
      const result = await publisherRequest<QueueCoverRepair>("/queue/repair-covers", {
        method: "POST",
      });
      setQueueJobs(result.jobs);
      setQueueValidation(result.validation);
      setQueueRepairAuditFromParts("covers", "缺封面修复", [
        { group: "封面", repaired: result.repaired },
      ]);
      log(`缺封面任务已转草稿：${result.repaired.length} 条。`, "ok");
    });
  }

  async function repairQueueCitations(job?: QueueJob) {
    await withBusy(job ? `queue-repair-citations-${job.id}` : "queue-repair-citations", async () => {
      const result = await publisherRequest<QueueCitationRepair>("/queue/repair-citations", {
        method: "POST",
        body: job ? { jobId: job.id } : {},
      });
      setQueueJobs(result.jobs);
      setQueueValidation(result.validation);
      setQueueRepairAuditFromParts("citations", "知识引用修复", [
        { group: "知识引用", repaired: result.repaired, skipped: result.skipped },
      ]);
      log(
        `知识引用重召回完成：修复 ${result.repaired.length} 条，跳过 ${result.skipped.length} 条。`,
        result.skipped.length > 0 ? "warn" : "ok",
      );
    });
  }

  async function repairQueueBatch() {
    await withBusy("queue-repair-batch", async () => {
      const result = await publisherRequest<QueueBatchRepair>("/queue/repair-batch", {
        method: "POST",
      });
      setQueueJobs(result.jobs);
      setQueueValidation(result.validation);
      setQueueRepairAuditFromParts("batch", "一键批量修复", [
        { group: "重试超限", repaired: result.repaired.attempts },
        { group: "账号", repaired: result.repaired.accounts, skipped: result.skipped.accounts },
        { group: "space", repaired: result.repaired.spaces, skipped: result.skipped.spaces },
        { group: "封面", repaired: result.repaired.covers },
        { group: "知识引用", repaired: result.repaired.citations, skipped: result.skipped.citations },
      ]);
      const repairedCount =
        result.repaired.attempts.length +
        result.repaired.accounts.length +
        result.repaired.spaces.length +
        result.repaired.covers.length +
        result.repaired.citations.length;
      const skippedCount =
        result.skipped.accounts.length +
        result.skipped.spaces.length +
        result.skipped.citations.length;
      log(
        `队列批量修复完成：修复 ${repairedCount} 项，跳过 ${skippedCount} 项。`,
        skippedCount > 0 || result.validation.status === "fail" ? "warn" : "ok",
      );
    });
  }

  function startEditQueueJob(job: QueueJob) {
    setEditingQueueJobId(job.id);
    setQueueEditTitle(job.title);
    setQueueEditBody(job.body);
    setQueueEditSpaceSlug(job.spaceSlug);
    setQueueEditTags(joinTags(job.tags));
    setQueueEditStatus(job.status);
    setQueueEditAutoAssign(Boolean(job.autoAssign));
    setQueueEditAccountId(job.accountId || activeAccountId || accounts[0]?.id || "");
    setQueueEditAccountGroup(job.accountGroup ?? "");
    setQueueEditChannelId(job.channelId ?? "");
    setQueueEditScheduledAt(job.scheduledAt ? toDatetimeLocalValue(job.scheduledAt) : "");
  }

  function cancelEditQueueJob() {
    setEditingQueueJobId(null);
  }

  async function saveQueueJobEdit(jobId: string) {
    const nextQueueBody = stripKnowledgeContextFromBody(queueEditBody);
    if (!queueEditTitle.trim() || !nextQueueBody || !queueEditSpaceSlug.trim()) {
      log("队列任务需要标题、正文和空间。", "warn");
      return;
    }
    await withBusy(`queue-edit-${jobId}`, async () => {
      const result = await publisherRequest<{ job: QueueJob }>(`/queue/${jobId}`, {
        method: "PATCH",
        body: {
          title: queueEditTitle.trim(),
          body: nextQueueBody,
          spaceSlug: queueEditSpaceSlug.trim(),
          channelId: queueEditChannelId,
          tags: splitTags(queueEditTags),
          status: queueEditStatus,
          autoAssign: queueEditAutoAssign,
          accountId: queueEditAutoAssign ? "__auto__" : queueEditAccountId,
          accountGroup: queueEditAutoAssign ? queueEditAccountGroup.trim() : "",
          scheduledAt: datetimeLocalToIso(queueEditScheduledAt),
        },
      });
      setQueueJobs((current) =>
        current.map((job) => (job.id === jobId ? result.job : job)),
      );
      setEditingQueueJobId(null);
      log(`已更新队列任务：「${result.job.title}」。`, "ok");
    });
  }

  function retryQueueJobNow(job: QueueJob) {
    void withBusy(`queue-retry-${job.id}`, async () => {
      const result = await publisherRequest<{ job: QueueJob }>(`/queue/${job.id}`, {
        method: "PATCH",
        body: {
          queueStatus: "ready",
          resetAttempts: true,
          scheduledAt: "",
        },
      });
      setQueueJobs((current) =>
        current.map((item) => (item.id === job.id ? result.job : item)),
      );
      log(`已重置为待发布：「${result.job.title}」。`, "ok");
    });
  }

  function syncRemoteQueueJob(job: QueueJob) {
    void withBusy(`queue-sync-remote-${job.id}`, async () => {
      const result = await publisherRequest<{ job: QueueJob }>(
        `/queue/${job.id}/sync-remote`,
        { method: "POST" },
      );
      setQueueJobs((current) =>
        current.map((item) => (item.id === job.id ? result.job : item)),
      );
      await loadDistributionDeliveries({ quiet: true });
      log(`已同步 WordPress 远端：「${result.job.title}」。`, "ok");
    });
  }

  function deleteRemoteQueueJob(job: QueueJob) {
    if (!window.confirm(`确定删除「${job.title}」的 WordPress 远端文章吗？本地队列会保留，可重新发布。`)) {
      return;
    }
    void withBusy(`queue-delete-remote-${job.id}`, async () => {
      const result = await publisherRequest<{ job: QueueJob }>(
        `/queue/${job.id}/remote`,
        { method: "DELETE" },
      );
      setQueueJobs((current) =>
        current.map((item) => (item.id === job.id ? result.job : item)),
      );
      await loadDistributionDeliveries({ quiet: true });
      log(`已删除 WordPress 远端：「${result.job.title}」。`, "ok");
    });
  }

  function removeQueueJob(jobId: string) {
    void withBusy("remove-queue", async () => {
      await publisherRequest<null>(`/queue/${jobId}`, { method: "DELETE" });
      setQueueJobs((current) => current.filter((job) => job.id !== jobId));
      log("已移除队列任务。");
    });
  }

  async function clearResolvedDiagnostics() {
    await withBusy("diagnostics-clear", async () => {
      const result = await publisherRequest<DiagnosticsClearResult>(
        "/diagnostics/clear-resolved",
        { method: "POST" },
      );
      setPublishLog(result.publishLog);
      applyAutomationStatus(result.status);
      setAutomationLog(result.automationLog);
      log(
        `已清理已解决失败日志：发布 ${result.clearedPublishLog} 条，采集 ${result.clearedAutomationLog} 条。`,
        result.clearedPublishLog + result.clearedAutomationLog > 0 ? "ok" : "info",
      );
    });
  }

  const publishableBody = stripKnowledgeContextFromBody(editorBodyValue(body));
  const bodyHasInternalKnowledgeContext = hasKnowledgeContextLeak(editorBodyValue(body));
  const postPayloadPreview = useMemo(() => {
    const payload = currentPayload(status);
    const publicEndpoint = "https://gainbrief.com/api/v1/posts";
    const proxyEndpoint = `${normalizedBase}/posts`;
    const tokenHint = activeAccount?.tokenPrefix
      ? `${activeAccount.tokenPrefix}...完整 token`
      : "gb_pat_你的token";
    const blockers = [
      !activeAccount ? "未选择发布账号" : "",
      !payload.title ? "标题为空" : "",
      !payload.body ? "正文为空" : "",
      !payload.space_slug ? "Space 为空" : "",
      prePublishReport.blockers > 0 ? `质检还有 ${prePublishReport.blockers} 个阻塞` : "",
    ].filter(Boolean);
    const warnings = [
      bodyHasInternalKnowledgeContext ? "正文含内部 RAG 上下文，payload 已自动剔除" : "",
      activeKnowledgeCitations.length === 0 ? "未记录知识引用来源" : "",
      activeKnowledgeCitationHealth.invalid > 0
        ? `${activeKnowledgeCitationHealth.invalid} 个知识引用已失效`
        : "",
      activeKnowledgeCitations.length > 0 &&
      activeKnowledgeCitationHealth.uniqueBases < minCitationSources
        ? `知识引用只覆盖 ${activeKnowledgeCitationHealth.uniqueBases}/${minCitationSources} 份资料`
        : "",
      !payload.cover_url
        ? payload.status === "published"
          ? "直接发布未带封面"
          : "草稿未带封面"
        : "",
      prePublishReport.warnings > 0 ? `${prePublishReport.warnings} 个复核项` : "",
    ].filter(Boolean);
    const payloadJson = JSON.stringify(payload, null, 2);
    const curl = [
      `curl ${publicEndpoint} \\`,
      "  -X POST \\",
      `  -H ${shellSingleQuote(`Authorization: Bearer ${tokenHint}`)} \\`,
      `  -H ${shellSingleQuote("Content-Type: application/json")} \\`,
      `  -d ${shellSingleQuote(payloadJson)}`,
    ].join("\n");

    return {
      payload,
      payloadJson,
      curl,
      publicEndpoint,
      proxyEndpoint,
      tokenHint,
      blockers,
      warnings,
      bodyChars: payload.body.length,
      tagCount: payload.tags.length,
      safeToSend: blockers.length === 0,
    };
  }, [
    activeAccount,
    activeKnowledgeCitationHealth.invalid,
    activeKnowledgeCitationHealth.uniqueBases,
    activeKnowledgeCitations.length,
    bodyHasInternalKnowledgeContext,
    coverUrl,
    minCitationSources,
    normalizedBase,
    prePublishReport.blockers,
    prePublishReport.warnings,
    publishableBody,
    spaceSlug,
    status,
    tags,
    title,
  ]);
  const canSubmit = Boolean(hasAccount && title.trim() && publishableBody && spaceSlug);
  const visiblePublisherTasks = useMemo(() => {
    if (taskListFilter === "repair") {
      return publisherTasks.filter((task) => Boolean(task.repairSource));
    }
    if (taskListFilter === "open_repair") {
      return publisherTasks.filter(isOpenRepairTask);
    }
    if (taskListFilter === "overdue_repair") {
      return publisherTasks.filter(isOverdueRepairTask);
    }
    if (taskListFilter === "snoozed_repair") {
      return publisherTasks.filter(isRepeatedSnoozeRepairTask);
    }
    return publisherTasks;
  }, [publisherTasks, taskListFilter]);
  const taskRepairAuditEntries = useMemo(() => {
    const entries: TaskRepairAuditEntry[] = [];
    for (const task of publisherTasks) {
      if (!task.repairSource) continue;
      for (const event of task.repairSource.events) {
        entries.push({
          id: `${task.id}-${event.id}`,
          taskId: task.id,
          taskName: task.name,
          repairStatus: task.repairSource.status,
          reportTitle: task.repairSource.reportTitle,
          sourceTaskName: task.repairSource.sourceTaskName,
          event,
        });
      }
    }
    return entries.sort((first, second) => {
      const firstTime = Date.parse(first.event.createdAt);
      const secondTime = Date.parse(second.event.createdAt);
      return (
        (Number.isFinite(secondTime) ? secondTime : 0) -
        (Number.isFinite(firstTime) ? firstTime : 0)
      );
    });
  }, [publisherTasks]);
  const visibleTaskRepairAuditEntries = useMemo(() => {
    if (taskRepairAuditFilter === "all") return taskRepairAuditEntries;
    return taskRepairAuditEntries.filter(
      (entry) => entry.event.type === taskRepairAuditFilter,
    );
  }, [taskRepairAuditEntries, taskRepairAuditFilter]);
  const taskRepairAuditSummary = useMemo(
    () => ({
      total: taskRepairAuditEntries.length,
      status: taskRepairAuditEntries.filter((entry) => entry.event.type === "status")
        .length,
      note: taskRepairAuditEntries.filter((entry) => entry.event.type === "note")
        .length,
      snooze: taskRepairAuditEntries.filter((entry) => entry.event.type === "snooze")
        .length,
      create: taskRepairAuditEntries.filter((entry) => entry.event.type === "create")
        .length,
    }),
    [taskRepairAuditEntries],
  );
  const taskRepairBatchCounts = useMemo(
    () => ({
      startOpen: publisherTasks.filter(
        (task) => task.repairSource?.status === "open",
      ).length,
      overdue: publisherTasks.filter(isOverdueRepairTask).length,
      repeated: publisherTasks.filter(isRepeatedSnoozeRepairTask).length,
    }),
    [publisherTasks],
  );
  const taskReportFiltersActive =
    Boolean(taskReportQuery.trim()) ||
    taskReportTrend !== "all" ||
    taskReportFailureOnly;
  const shouldShowTaskReportArchive =
    taskRunReports.length > 0 || taskReportFiltersActive;

  function refreshCurrentPage() {
    if (activePage === "publish") {
      void loadPosts();
      return;
    }
    if (activePage === "settings") {
      void loadAccounts();
      void loadAiSettings();
      void loadPromptSkills();
      return;
    }
    if (activePage === "tasks") {
      void loadTasks();
      return;
    }
    if (activePage === "channels") {
      void loadChannels();
      return;
    }
    if (activePage === "knowledge") {
      void loadKnowledge();
      return;
    }
    void loadWorkflowState();
  }

  function automationSectionMetric(section: AutomationSection): string {
    if (section === "worker") {
      return `${automationSettings.enabled ? "已启用" : "未启用"} · ${
        automationRuntime.running ? "运行中" : "空闲"
      }`;
    }
    if (section === "budget") {
      return `${budgetEstimate.budgetUsedPercent}% · ${moneyLabel(
        budgetEstimate.monthlyCost,
      )}/月`;
    }
    if (section === "alerts") {
      return `${budgetAlertSummary.active} 未处理 · ${budgetAlertSummary.critical} 严重`;
    }
    return `${automationSettings.budgetAlertWebhookEnabled ? "已启用" : "未启用"} · ${
      budgetWebhookSummary.retryable
    } 待重试`;
  }

  return (
    <div className="app-shell">
      <aside className="side">
	        <div className="brand">
	          <div className="brand-mark">L</div>
	          <div>
	            <div className="brand-title">Loam GEO Hub</div>
	            <div className="brand-subtitle">GEO 内容发布中枢</div>
	          </div>
	        </div>

	        <nav className="page-nav" aria-label="工作台页面">
	          {WORKSPACE_PAGES.map((page) => (
	            <button
	              className={activePage === page ? "active" : ""}
	              type="button"
	              key={page}
	              aria-current={activePage === page ? "page" : undefined}
	              onClick={() => setActivePage(page)}
	            >
	              <span>{WORKSPACE_PAGE_META[page].nav}</span>
	              <small>{WORKSPACE_PAGE_META[page].detail}</small>
	            </button>
	          ))}
	        </nav>

	        {activePage === "settings" ? (
	          <>
	        <section className="side-section">
          <div className="section-heading">
            <KeyRound size={15} />
            API 访问
          </div>
          <label className="field-label">
            API 地址
            <input
              value={apiBase}
              onChange={(event) => setApiBase(event.target.value)}
              className="input"
              spellCheck={false}
            />
          </label>
          <form className="token-form" onSubmit={saveAccount}>
            <input
              value={newAccountLabel}
              onChange={(event) => setNewAccountLabel(event.target.value)}
              placeholder="账号名称"
              className="input"
            />
            <textarea
              value={newAccountToken}
              onChange={(event) => setNewAccountToken(event.target.value)}
              placeholder="gb_pat_..."
              className="token-input"
              rows={3}
              spellCheck={false}
            />
            <div className="mini-grid">
              <input
                value={newAccountGroup}
                onChange={(event) => setNewAccountGroup(event.target.value)}
                placeholder="分组"
                className="input"
              />
              <input
                value={newAccountDailyLimit}
                onChange={(event) => setNewAccountDailyLimit(event.target.value)}
                placeholder="日上限"
                className="input"
                inputMode="numeric"
              />
            </div>
            <input
              value={newAccountCooldown}
              onChange={(event) => setNewAccountCooldown(event.target.value)}
              placeholder="冷却分钟，0 表示不限制"
              className="input"
              inputMode="numeric"
            />
            <button className="button primary" type="submit">
              <Plus size={15} />
              保存 token
            </button>
          </form>
        </section>

        <section className="side-section">
          <div className="section-heading">
            <Database size={15} />
            Token 配置
          </div>
          <div className="account-list">
            {accounts.length === 0 ? (
              <p className="empty-copy">暂无本地 token 配置。</p>
            ) : (
              accounts.map((account) => {
                const usage = usageByAccountId.get(account.id);
                const enabled = account.enabled !== false;
                const healthText = accountHealthText(usage?.health);
                const testText = accountTestText(account);
                return (
                  <div
                    className={`account-row ${account.id === activeAccountId ? "active" : ""} ${enabled ? "" : "disabled"} ${
                      usage?.health?.tripped
                        ? "tripped"
                        : healthText || account.lastTestStatus === "failed"
                          ? "warning"
                          : ""
                    }`}
                    key={account.id}
                  >
                    <button
                      className="account-main"
                      type="button"
                      onClick={() => setActiveAccountId(account.id)}
                    >
                      <span>{account.label}</span>
                      <small>
                        {enabled ? "" : "已停用 · "}
                        {account.group ? `${account.group} · ` : ""}
                        第 {usage?.rotationRound ?? (usage?.usedToday ?? 0) + 1} 轮 ·{" "}
                        gb_pat_{account.tokenPrefix ?? "••••"}… · 今日{" "}
                        {usage?.usedToday ?? 0}/{usage?.dailyLimit ?? account.dailyLimit ?? 20}
                        {(usage?.cooldownMinutes ?? account.cooldownMinutes ?? 0) > 0
                          ? ` · 冷却 ${usage?.cooldownMinutes ?? account.cooldownMinutes} 分钟`
                          : ""}
                        {usage?.coolingDown && usage.cooldownUntil
                          ? ` · ${formatTime(usage.cooldownUntil)} 后可用`
                          : ""}
                        {healthText ? ` · ${healthText}` : ""}
                        {testText ? ` · ${testText}` : ""}
                      </small>
                    </button>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => testAccountConnection(account)}
                      title="测试 API token"
                      aria-label="测试 API token"
                    >
                      {busy === `account-test-${account.id}` ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <ShieldCheck size={15} />
                      )}
                    </button>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => toggleAccountEnabled(account)}
                      title={enabled ? "停用账号" : "启用账号"}
                      aria-label={enabled ? "停用账号" : "启用账号"}
                    >
                      {busy === `account-toggle-${account.id}` ? (
                        <Loader2 className="spin" size={15} />
                      ) : enabled ? (
                        <CheckCircle2 size={15} />
                      ) : (
                        <AlertTriangle size={15} />
                      )}
                    </button>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => resetAccountHealth(account)}
                      title={healthText ? "重置账号健康" : "账号健康正常"}
                      aria-label={healthText ? "重置账号健康" : "账号健康正常"}
                      disabled={!healthText}
                    >
                      {busy === `account-reset-${account.id}` ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <RefreshCw size={15} />
                      )}
                    </button>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => removeAccount(account.id)}
                      title="删除本地 token 配置"
                      aria-label="删除本地 token 配置"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                );
              })
            )}
	          </div>
	        </section>
	          </>
	        ) : null}

	        <section className="side-section">
          <div className="section-heading">
            <Bot size={15} />
            AI 配置
          </div>
          <div className="connection-box">
            <span className={`status-dot ${aiSettings?.configured ? "online" : ""}`} />
            <span>
              {aiSettings?.configured
                ? `${providerLabel(aiSettings.provider)} · ${aiSettings.model}`
                : "未配置 AI key"}
            </span>
          </div>
          <form className="token-form ai-form" onSubmit={saveAiSettings}>
            <select
              className="input"
              value={newAiSlot}
              onChange={(event) => changeAiSlot(event.target.value as AiSlot)}
            >
              {AI_SLOT_ORDER.map((slot) => (
                <option value={slot} key={slot}>
                  {AI_SLOT_LABELS[slot]}
                </option>
              ))}
            </select>
            <input
              value={newAiLabel}
              onChange={(event) => setNewAiLabel(event.target.value)}
              placeholder={`${AI_SLOT_LABELS[newAiSlot]}配置名称`}
              className="input"
            />
            <select
              className="input"
              value={newAiProvider}
              onChange={(event) => changeAiProvider(event.target.value)}
            >
              <option value="anthropic">Claude / Anthropic 最新</option>
              <option value="openai-compatible">OpenAI 兼容接口</option>
            </select>
            <input
              value={newAiBaseUrl}
              onChange={(event) => setNewAiBaseUrl(event.target.value)}
              placeholder={
                newAiProvider === "anthropic"
                  ? DEFAULT_CLAUDE_BASE
                  : DEFAULT_OPENAI_BASE
              }
              className="input"
              spellCheck={false}
            />
            <input
              value={newAiModel}
              onChange={(event) => setNewAiModel(event.target.value)}
              placeholder={
                newAiProvider === "anthropic"
                  ? DEFAULT_CLAUDE_MODEL
                  : newAiSlot === "image"
                    ? DEFAULT_IMAGE_MODEL
                    : DEFAULT_OPENAI_MODEL
              }
              className="input"
              spellCheck={false}
            />
            <div className="model-preset-row" aria-label="常用模型">
              <span>常用模型</span>
              {newAiModelPresetOptions.map((preset) => (
                <button
                  className={newAiModel === preset.model ? "active" : ""}
                  type="button"
                  key={preset.model}
                  onClick={() => setNewAiModel(preset.model)}
                  title={preset.model}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <textarea
              value={newAiKey}
              onChange={(event) => setNewAiKey(event.target.value)}
              placeholder="sk-... / 兼容 API key"
              className="token-input"
              rows={3}
              spellCheck={false}
            />
            <button className="button primary" type="submit">
              <Save size={15} />
              保存此用途 API
            </button>
          </form>
          <div className="ai-slot-list">
            {AI_SLOT_ORDER.map((slot) => {
              const active = activeProfileForSlot(aiProfiles, activeAiProfileIds, slot);
              const slotProfiles = aiProfiles.filter((profile) => profile.slot === slot);
              return (
                <div className="ai-slot-row" key={slot}>
                  <div>
                    <strong>{AI_SLOT_LABELS[slot]}</strong>
                    <span>
                      {active
                        ? `${providerLabel(active.provider)} · ${active.model}`
                        : "未设置"}
                    </span>
                  </div>
                  {slotProfiles.length > 0 ? (
                    <div className="ai-profile-actions">
                      {slotProfiles.map((profile) => (
                        <button
                          className={`mini-profile ${active?.id === profile.id ? "active" : ""}`}
                          type="button"
                          key={profile.id}
                          onClick={() => activateAiProfile(profile.id)}
                          title={`${profile.label} · ${profile.keyPrefix}…`}
                        >
                          {profile.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {active ? (
                    <button
                      className="icon-button danger-icon"
                      type="button"
                      onClick={() => removeAiSettings(active.id)}
                      title="删除此用途当前 AI 配置"
                      aria-label="删除此用途当前 AI 配置"
                    >
                      <Trash2 size={15} />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        <section className="side-section">
          <div className="section-heading">
            <Globe2 size={15} />
            连接状态
          </div>
          <div className="connection-box">
            <span className={`status-dot ${hasAccount ? "online" : ""}`} />
            <span>{activeAccount ? activeAccount.label : "未选择 token"}</span>
            {activeAccount?.spacesSyncedAt ? (
              <small>{activeSpaces.length} 个 space · {formatTime(activeAccount.spacesSyncedAt)}</small>
            ) : null}
          </div>
          <div className="side-actions">
            <button
              className="button"
              type="button"
              onClick={loadSpaces}
              disabled={!hasAccount || busy === "spaces"}
            >
              {busy === "spaces" ? <Loader2 className="spin" size={15} /> : <RefreshCw size={15} />}
              加载空间
            </button>
            <button
              className="button"
              type="button"
              onClick={() => loadPosts()}
              disabled={!hasAccount || busy === "posts"}
            >
              <ListFilter size={15} />
              加载文章
            </button>
          </div>
        </section>
      </aside>

      <main className="workspace">
	        <header className="topbar">
	          <div>
	            <h1>{WORKSPACE_PAGE_META[activePage].title}</h1>
	            <p>{WORKSPACE_PAGE_META[activePage].description}</p>
	          </div>
	          <div className="topbar-actions">
	            <button
	              className="button"
	              type="button"
	              onClick={() => {
	                resetComposer();
	                setActivePage("publish");
	              }}
	            >
	              <FileText size={15} />
	              新建草稿
            </button>
	            <button
	              className="button"
	              type="button"
	              onClick={refreshCurrentPage}
	              disabled={activePage === "publish" && !hasAccount}
	            >
	              <RefreshCw size={15} />
	              刷新
            </button>
          </div>
	        </header>

	        {activePage === "settings" ? (
	          <section className="panel settings-page-panel">
	            <div className="panel-header compact">
	              <div>
	                <h2>连接配置</h2>
	                <p>账号 token 和 AI API 已移动到左侧，只在“配置”页展开，其他页面保持清爽。</p>
	              </div>
	              <div className="workflow-summary">
	                <span>{accounts.length} 个账号</span>
	                <span>{activeAiProfiles.length}/6 个 AI 用途</span>
	                <span>{activeSpaces.length} 个空间</span>
	              </div>
	            </div>
	            <div className="settings-page-grid">
	              <DashboardMetric
	                icon={<KeyRound size={17} />}
	                label="发布账号"
	                value={accounts.length}
	                detail={activeAccount ? `当前：${activeAccount.label}` : "左侧添加 Gainbrief token"}
	                tone={accounts.length > 0 ? "ok" : "error"}
	              />
	              <DashboardMetric
	                icon={<Bot size={17} />}
	                label="独立 AI API"
	                value={`${activeAiProfiles.length}/6`}
	                detail="采集、改写、翻译、图片、创建、发布"
	                tone={activeAiProfiles.length === 6 ? "ok" : "warn"}
	              />
	              <DashboardMetric
	                icon={<Globe2 size={17} />}
	                label="空间缓存"
	                value={activeSpaces.length}
	                detail={activeAccount?.spacesSyncedAt ? formatTime(activeAccount.spacesSyncedAt) : "点击左侧加载空间"}
	                tone={activeSpaces.length > 0 ? "ok" : "info"}
	              />
	            </div>
	          </section>
	        ) : null}

	        {activePage === "tasks" ? (
	          <section className="panel task-page-panel">
	            <div className="panel-header compact">
	              <div>
	                <h2>任务模板 / 任务实例</h2>
	                <p>把当前自动化策略保存成可复用、可应用、可复制的生产任务。</p>
	              </div>
	              <div className="workflow-summary">
	                <span>{taskSummary.total} 个任务</span>
	                <span>{taskSummary.active} 个运行中</span>
	                <span>{taskSummary.templates} 个模板</span>
	                <span>{taskSummary.repairTasks} 个修复任务</span>
	                <span>{taskSummary.unresolvedRepairTasks} 个未解决</span>
	                <span>{taskSummary.overdueRepairTasks} 个逾期</span>
	                <span>{taskSummary.repeatedSnoozeRepairTasks} 个反复延期</span>
	                <span>{taskSummary.withSources} 个含采集源</span>
	              </div>
	            </div>
	            <div className="task-page-grid">
	              <form className="task-create-card" onSubmit={createTaskFromCurrentAutomation}>
	                <div className="mini-title">从当前自动化策略创建</div>
	                <label className="field-label">
	                  任务名称
	                  <input
	                    className="input"
	                    value={newTaskName}
	                    onChange={(event) => setNewTaskName(event.target.value)}
	                    placeholder="例如：AI 行业日更任务"
	                  />
	                </label>
	                <label className="field-label">
	                  任务说明
	                  <textarea
	                    className="input"
	                    rows={3}
	                    value={newTaskDescription}
	                    onChange={(event) => setNewTaskDescription(event.target.value)}
	                    placeholder="说明目标读者、内容主题和发布策略"
	                  />
	                </label>
	                <div className="task-form-grid">
	                  <label className="field-label">
	                    类型
	                    <select
	                      className="input"
	                      value={newTaskKind}
	                      onChange={(event) =>
	                        setNewTaskKind(event.target.value as PublisherTaskKind)
	                      }
	                    >
	                      <option value="task">任务实例</option>
	                      <option value="template">任务模板</option>
	                    </select>
	                  </label>
	                  <label className="field-label">
	                    初始状态
	                    <select
	                      className="input"
	                      value={newTaskStatus}
	                      onChange={(event) =>
	                        setNewTaskStatus(event.target.value as PublisherTaskStatus)
	                      }
	                    >
	                      <option value="draft">草稿</option>
	                      <option value="active">运行中</option>
	                      <option value="paused">暂停</option>
	                    </select>
	                  </label>
	                  <label className="field-label">
	                    发布范围
	                    <select
	                      className="input"
	                      value={newTaskPublishScope}
	                      onChange={(event) =>
	                        setNewTaskPublishScope(
	                          event.target.value as PublisherTaskPublishScope,
	                        )
	                      }
	                    >
	                      <option value="gainbrief">发布到 Gainbrief</option>
	                      <option value="manual_review">审核后发布</option>
	                      <option value="draft_only">只产草稿</option>
	                    </select>
	                  </label>
	                  <label className="field-label">
	                    目标篇数
	                    <input
	                      className="input"
	                      value={newTaskTargetArticles}
	                      onChange={(event) => setNewTaskTargetArticles(event.target.value)}
	                      inputMode="numeric"
	                    />
	                  </label>
	                </div>
	                <label className="inline-check">
	                  <input
	                    type="checkbox"
	                    checked={newTaskReviewRequired}
	                    onChange={(event) => setNewTaskReviewRequired(event.target.checked)}
	                  />
	                  发布前需要人工审核
	                </label>
	                <div className="task-model-slot-grid" aria-label="任务模型槽">
	                  {AI_SLOT_ORDER.map((slot) => (
	                    <label
	                      className={`task-model-slot ${
	                        newTaskModelSlots.includes(slot) ? "active" : ""
	                      }`}
	                      key={slot}
	                    >
	                      <input
	                        type="checkbox"
	                        checked={newTaskModelSlots.includes(slot)}
	                        onChange={() => toggleNewTaskModelSlot(slot)}
	                      />
	                      <Bot size={14} />
	                      <span>{AI_SLOT_LABELS[slot]}</span>
	                    </label>
	                  ))}
	                </div>
	                <div className="task-capture-summary">
	                  <span>{automationSettings.collectSources.length} 个采集源</span>
	                  <span>{automationSettings.createBatchSize} 篇/轮成稿</span>
	                  <span>{automationSettings.publishBatchSize} 篇/轮发布</span>
	                  <span>{newTaskModelSlots.length}/6 个模型槽</span>
	                  <span>{moneyLabel(budgetEstimate.monthlyCost)}/月估算</span>
	                </div>
	                <button
	                  className="button primary"
	                  type="submit"
	                  disabled={busy === "task-create"}
	                >
	                  {busy === "task-create" ? (
	                    <Loader2 className="spin" size={15} />
	                  ) : (
	                    <Save size={15} />
	                  )}
	                  保存任务
	                </button>
	              </form>

	              <div className="task-list-panel">
	                <div className="task-list-head">
	                  <div>
	                    <strong>任务库</strong>
	                    <span>
	                      任务会保存完整自动化配置，可一键应用回 Worker；当前显示{" "}
	                      {visiblePublisherTasks.length} 个。
	                    </span>
	                  </div>
	                  <div className="task-list-actions">
	                    <div className="segmented five task-filter-segmented" aria-label="任务筛选">
	                      <button
	                        className={taskListFilter === "all" ? "selected" : ""}
	                        type="button"
	                        onClick={() => setTaskListFilter("all")}
	                      >
	                        全部
	                      </button>
	                      <button
	                        className={taskListFilter === "open_repair" ? "selected" : ""}
	                        type="button"
	                        onClick={() => setTaskListFilter("open_repair")}
	                      >
	                        未解决
	                      </button>
	                      <button
	                        className={taskListFilter === "overdue_repair" ? "selected" : ""}
	                        type="button"
	                        onClick={() => setTaskListFilter("overdue_repair")}
	                      >
	                        逾期
	                      </button>
	                      <button
	                        className={taskListFilter === "snoozed_repair" ? "selected" : ""}
	                        type="button"
	                        onClick={() => setTaskListFilter("snoozed_repair")}
	                      >
	                        反复延期
	                      </button>
	                      <button
	                        className={taskListFilter === "repair" ? "selected" : ""}
	                        type="button"
	                        onClick={() => setTaskListFilter("repair")}
	                      >
	                        修复
	                      </button>
	                    </div>
	                    <button
	                      className="button compact-button"
	                      type="button"
	                      onClick={() => void loadTasks()}
	                      disabled={busy === "tasks-load"}
	                    >
	                      <RefreshCw size={14} />
	                      刷新
	                    </button>
	                  </div>
	                </div>
	                <div className="task-portable-panel">
	                  <div className="task-portable-head">
	                    <div>
	                      <strong>模板迁移</strong>
	                      <span>导出 JSON 后可复制到另一台机器导入，密钥不会随模板迁移。</span>
	                    </div>
	                    {taskExportJson ? (
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() =>
	                          downloadTextFile(
	                            taskExportName || "gainbrief-task-template.json",
	                            taskExportJson,
	                          )
	                        }
	                      >
	                        <Save size={14} />
	                        下载 JSON
	                      </button>
	                    ) : null}
	                  </div>
	                  <div className="task-portable-grid">
	                    <label className="field-label">
	                      导出结果
	                      <textarea
	                        className="input task-portable-textarea"
	                        readOnly
	                        rows={4}
	                        value={taskExportJson}
	                        placeholder="点击任务卡片里的“导出”后，这里会显示可迁移 JSON。"
	                      />
	                    </label>
	                    <label className="field-label">
	                      导入模板 JSON
	                      <textarea
	                        className="input task-portable-textarea"
	                        rows={4}
	                        value={taskImportJson}
	                        onChange={(event) => setTaskImportJson(event.target.value)}
	                        placeholder='粘贴 {"schema":"gainbrief.publisher.task",...}'
	                      />
	                    </label>
	                  </div>
	                  <div className="task-portable-actions">
	                    <button
	                      className="button compact-button"
	                      type="button"
	                      onClick={() => copyText(taskExportJson, "已复制导出的任务模板 JSON。")}
	                      disabled={!taskExportJson}
	                    >
	                      <Clipboard size={14} />
	                      复制导出
	                    </button>
	                    <button
	                      className="button compact-button publish"
	                      type="button"
	                      onClick={() => void importPublisherTask()}
	                      disabled={busy === "task-import" || !taskImportJson.trim()}
	                    >
	                      {busy === "task-import" ? (
	                        <Loader2 className="spin" size={14} />
	                      ) : (
	                        <Upload size={14} />
	                      )}
	                      导入为草稿模板
	                    </button>
	                  </div>
	                  {taskImportWarnings.length > 0 ? (
	                    <div className="task-import-warnings">
	                      {taskImportWarnings.map((warning) => (
	                        <span key={warning}>{warning}</span>
	                      ))}
	                    </div>
	                  ) : null}
	                </div>
	                {taskMetricsReport ? (
	                  <div className="task-metrics-panel">
	                    <div className="task-metrics-head">
	                      <div>
	                        <strong>任务执行指标</strong>
	                        <span>按任务应用、版本和 Worker 运行日志统计模板效果。</span>
	                      </div>
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => void loadTaskMetrics()}
	                        disabled={busy === "task-metrics"}
	                      >
	                        {busy === "task-metrics" ? (
	                          <Loader2 className="spin" size={14} />
	                        ) : (
	                          <RefreshCw size={14} />
	                        )}
	                        刷新指标
	                      </button>
	                    </div>
	                    <div className="task-metrics-summary">
	                      <div>
	                        <span>任务</span>
	                        <strong>{taskMetricsReport.summary.total}</strong>
	                      </div>
	                      <div>
	                        <span>已应用</span>
	                        <strong>{taskMetricsReport.summary.applied}</strong>
	                      </div>
	                      <div>
	                        <span>有运行</span>
	                        <strong>{taskMetricsReport.summary.withRuns}</strong>
	                      </div>
	                      <div>
	                        <span>成稿/发布</span>
	                        <strong>
	                          {taskMetricsReport.summary.created}/
	                          {taskMetricsReport.summary.published}
	                        </strong>
	                      </div>
	                      <div>
	                        <span>失败</span>
	                        <strong>{taskMetricsReport.summary.failures}</strong>
	                      </div>
	                    </div>
	                    <div className="task-metrics-list">
	                      {taskMetricsReport.metrics.length === 0 ? (
	                        <div className="empty-mini">暂无任务指标。</div>
	                      ) : (
	                        taskMetricsReport.metrics.slice(0, 6).map((metric) => {
	                          const expanded = expandedTaskMetricId === metric.taskId;
	                          return (
	                            <div className={`task-metric-row ${metric.tone}`} key={metric.taskId}>
	                              <div className="task-metric-main">
	                                <strong>{metric.taskName}</strong>
	                                <small>{metric.summary}</small>
	                                <small>
	                                  {metric.lastRunAt
	                                    ? `最近运行 ${formatTime(metric.lastRunAt)}`
	                                    : metric.lastAppliedAt
	                                      ? `最近应用 ${formatTime(metric.lastAppliedAt)}`
	                                      : "尚未运行"}
	                                </small>
	                              </div>
	                              <div className="task-metric-cells">
	                                <span>
	                                  运行 <b>{metric.runs}</b>
	                                </span>
	                                <span>
	                                  成功率 <b>{metric.runs > 0 ? `${metric.successRate}%` : "-"}</b>
	                                </span>
	                                <span>
	                                  采集 <b>{metric.collected}</b>
	                                </span>
	                                <span>
	                                  成稿 <b>{metric.created}</b>
	                                </span>
	                                <span>
	                                  发布 <b>{metric.published}</b>
	                                </span>
	                                <span>
	                                  版本 <b>{metric.versionCount}</b>
	                                </span>
	                              </div>
	                              <div className="task-metric-actions">
	                                <button
	                                  className="button compact-button task-metric-toggle"
	                                  type="button"
	                                  onClick={() =>
	                                    setExpandedTaskMetricId(expanded ? "" : metric.taskId)
	                                  }
	                                >
	                                  <ListFilter size={14} />
	                                  {expanded ? "收起" : "明细"}
	                                </button>
	                                <button
	                                  className="button compact-button"
	                                  type="button"
	                                  onClick={() =>
	                                    void copyText(
	                                      metric.runReport.markdown,
	                                      `已复制「${metric.taskName}」复盘报告。`,
	                                    )
	                                  }
	                                >
	                                  <Clipboard size={14} />
	                                  复制复盘
	                                </button>
	                                <button
	                                  className="button compact-button"
	                                  type="button"
	                                  onClick={() => void archiveTaskRunReport(metric)}
	                                  disabled={busy === `task-run-report-${metric.taskId}`}
	                                >
	                                  {busy === `task-run-report-${metric.taskId}` ? (
	                                    <Loader2 className="spin" size={14} />
	                                  ) : (
	                                    <Save size={14} />
	                                  )}
	                                  归档复盘
	                                </button>
	                                {metric.retryStrategy.changeCount > 0 ? (
	                                  <button
	                                    className="button compact-button publish"
	                                    type="button"
	                                    onClick={() => void applyTaskRetryStrategy(metric)}
	                                    disabled={busy === `task-retry-strategy-${metric.taskId}`}
	                                  >
	                                    {busy === `task-retry-strategy-${metric.taskId}` ? (
	                                      <Loader2 className="spin" size={14} />
	                                    ) : (
	                                      <Wand2 size={14} />
	                                    )}
	                                    应用策略
	                                  </button>
	                                ) : null}
	                              </div>
	                              {metric.healthWarnings.length > 0 ? (
	                                <div className="task-metric-warnings">
	                                  {metric.healthWarnings.slice(0, 2).map((warning) => (
	                                    <span key={warning}>{warning}</span>
	                                  ))}
	                                </div>
	                              ) : null}
	                              {metric.retryStrategy.suggestions.length > 0 ? (
	                                <div className={`task-metric-strategy ${metric.retryStrategy.state}`}>
	                                  <div>
	                                    <strong>{metric.retryStrategy.title}</strong>
	                                    <small>{metric.retryStrategy.summary}</small>
	                                    <small>
	                                      趋势：{metric.retryStrategy.trend.title} · 连续异常{" "}
	                                      {metric.retryStrategy.trend.problemStreak} 轮 · 最近{" "}
	                                      {metric.retryStrategy.trend.windowSize} 轮异常{" "}
	                                      {metric.retryStrategy.trend.problemRuns} 次
	                                    </small>
	                                    {metric.retryStrategy.trend.dominantFailure.count > 0 ? (
	                                      <small>
	                                        主要异常：{metric.retryStrategy.trend.dominantFailure.label}{" "}
	                                        {metric.retryStrategy.trend.dominantFailure.count} 次 · 下一步：
	                                        {metric.retryStrategy.trend.nextEscalation}
	                                      </small>
	                                    ) : null}
	                                    {metric.retryStrategy.changes.length > 0 ? (
	                                      <small>
	                                        将调整：
	                                        {metric.retryStrategy.changes
	                                          .slice(0, 3)
	                                          .map((change) => change.label)
	                                          .join("、")}
	                                        {metric.retryStrategy.changes.length > 3 ? " 等" : ""}
	                                      </small>
	                                    ) : null}
	                                  </div>
	                                  <div className="task-metric-suggestions">
	                                    {metric.retryStrategy.suggestions.slice(0, 3).map((suggestion) => (
	                                      <span className={suggestion.severity} key={suggestion.id}>
	                                        <strong>{suggestion.label}</strong>
	                                        <small>{suggestion.detail}</small>
	                                      </span>
	                                    ))}
	                                  </div>
	                                </div>
	                              ) : null}
	                              {metric.runReport.highlights.length > 0 ? (
	                                <div className="task-metric-report">
	                                  <div>
	                                    <strong>本轮处理报告</strong>
	                                    <small>{metric.runReport.summary}</small>
	                                  </div>
	                                  <div className="task-metric-report-lines">
	                                    {metric.runReport.highlights.slice(0, 4).map((line) => (
	                                      <span key={line}>{line}</span>
	                                    ))}
	                                  </div>
	                                </div>
	                              ) : null}
	                              {expanded ? (
	                                <div className="task-metric-runs">
	                                  {metric.recentRuns.length === 0 ? (
	                                    <div className="empty-mini">这个任务还没有 Worker 运行记录。</div>
	                                  ) : (
	                                    metric.recentRuns.map((run) => (
	                                      <div className={`task-metric-run ${run.tone}`} key={run.id}>
	                                        <div>
	                                          <strong>
	                                            {run.type === "run_completed"
	                                              ? "完成"
	                                              : run.type === "run_partial"
	                                                ? "部分完成"
	                                                : "失败"}{" "}
	                                            · {formatTime(run.createdAt)}
	                                          </strong>
	                                          <small>{run.message || "暂无运行摘要。"}</small>
	                                        </div>
	                                        <div className="task-metric-run-cells">
	                                          <span>采集 {run.collected}</span>
	                                          <span>成稿 {run.created}</span>
	                                          <span>入队 {run.queued}</span>
	                                          <span>发布 {run.published}</span>
	                                          <span>失败 {run.failures}</span>
	                                        </div>
	                                        {run.failures > 0 ? (
	                                          <div className="task-metric-run-breakdown">
	                                            {[
	                                              ["采集失败", run.failedBreakdown.collect],
	                                              ["成稿失败", run.failedBreakdown.create],
	                                              ["封面提示失败", run.failedBreakdown.imagePrompt],
	                                              ["封面上传失败", run.failedBreakdown.cover],
	                                              ["发布失败", run.failedBreakdown.publish],
	                                            ]
	                                              .filter(([, count]) => Number(count) > 0)
	                                              .map(([label, count]) => (
	                                                <span key={label}>
	                                                  {label} {count}
	                                                </span>
	                                              ))}
	                                          </div>
	                                        ) : null}
	                                      </div>
	                                    ))
	                                  )}
	                                </div>
	                              ) : null}
	                            </div>
	                          );
	                        })
	                      )}
	                    </div>
	                  </div>
	                ) : null}
	                {taskSummary.repairTasks > 0 ? (
	                  <div className="task-repair-batch-panel">
	                    <div className="task-metrics-head">
	                      <div>
	                        <strong>修复批量处理</strong>
	                        <span>
	                          先预演影响范围，再执行接手、延期或忽略动作；每个任务都会写入处理记录。
	                        </span>
	                      </div>
	                      <div className="task-repair-batch-actions">
	                        <button
	                          className="button compact-button"
	                          type="button"
	                          onClick={() => previewTaskRepairBatch("start_open")}
	                          disabled={taskRepairBatchCounts.startOpen === 0}
	                        >
	                          接手待处理 {taskRepairBatchCounts.startOpen}
	                        </button>
	                        <button
	                          className="button compact-button"
	                          type="button"
	                          onClick={() => previewTaskRepairBatch("snooze_overdue")}
	                          disabled={taskRepairBatchCounts.overdue === 0}
	                        >
	                          延期逾期项 {taskRepairBatchCounts.overdue}
	                        </button>
	                        <button
	                          className="button compact-button"
	                          type="button"
	                          onClick={() => previewTaskRepairBatch("ignore_repeated")}
	                          disabled={taskRepairBatchCounts.repeated === 0}
	                        >
	                          忽略反复延期 {taskRepairBatchCounts.repeated}
	                        </button>
	                      </div>
	                    </div>
	                    {taskRepairBatchPreview ? (
	                      <div className="task-repair-batch-preview">
	                        <div>
	                          <strong>{taskRepairBatchPreview.title}</strong>
	                          <small>
	                            {taskRepairBatchPreview.detail} 将影响{" "}
	                            {taskRepairBatchPreview.tasks.length} 个任务。
	                          </small>
	                        </div>
	                        <div className="task-repair-batch-preview-list">
	                          {taskRepairBatchPreview.tasks.slice(0, 6).map((task) => (
	                            <span key={task.id}>
	                              {task.name} · {taskRepairStatusLabel(task.repairSource?.status)}
	                            </span>
	                          ))}
	                          {taskRepairBatchPreview.tasks.length > 6 ? (
	                            <span>还有 {taskRepairBatchPreview.tasks.length - 6} 个任务</span>
	                          ) : null}
	                        </div>
	                        <div className="task-repair-batch-preview-actions">
	                          <button
	                            className="button compact-button"
	                            type="button"
	                            onClick={() => setTaskRepairBatchPreview(null)}
	                            disabled={busy === "task-repair-batch"}
	                          >
	                            取消
	                          </button>
	                          <button
	                            className="button compact-button publish"
	                            type="button"
	                            onClick={() => void applyTaskRepairBatchPreview()}
	                            disabled={busy === "task-repair-batch"}
	                          >
	                            {busy === "task-repair-batch" ? (
	                              <Loader2 className="spin" size={14} />
	                            ) : (
	                              <CheckCircle2 size={14} />
	                            )}
	                            执行批量处理
	                          </button>
	                        </div>
	                      </div>
	                    ) : null}
	                  </div>
	                ) : null}
	                {taskRepairAuditEntries.length > 0 ? (
	                  <div className="task-repair-audit-panel">
	                    <div className="task-metrics-head">
	                      <div>
	                        <strong>修复处理记录</strong>
	                        <span>
	                          汇总修复任务的创建、备注、状态变更和延期动作；当前显示{" "}
	                          {visibleTaskRepairAuditEntries.length} /{" "}
	                          {taskRepairAuditEntries.length} 条。
	                        </span>
	                      </div>
	                      <div className="segmented five task-repair-audit-tabs">
	                        {[
	                          ["all", `全部 ${taskRepairAuditSummary.total}`],
	                          ["status", `状态 ${taskRepairAuditSummary.status}`],
	                          ["note", `备注 ${taskRepairAuditSummary.note}`],
	                          ["snooze", `延期 ${taskRepairAuditSummary.snooze}`],
	                          ["create", `创建 ${taskRepairAuditSummary.create}`],
	                        ].map(([value, label]) => (
	                          <button
	                            className={taskRepairAuditFilter === value ? "selected" : ""}
	                            type="button"
	                            key={value}
	                            onClick={() =>
	                              setTaskRepairAuditFilter(value as TaskRepairAuditFilter)
	                            }
	                          >
	                            {label}
	                          </button>
	                        ))}
	                      </div>
	                    </div>
	                    <div className="task-repair-audit-list">
	                      {visibleTaskRepairAuditEntries.length === 0 ? (
	                        <div className="empty-mini">当前筛选下没有处理记录。</div>
	                      ) : (
	                        visibleTaskRepairAuditEntries.slice(0, 8).map((entry) => (
	                          <div className="task-repair-audit-row" key={entry.id}>
	                            <div>
	                              <strong>{entry.event.label}</strong>
	                              <small>
	                                {formatTime(entry.event.createdAt)} ·{" "}
	                                {taskRepairStatusLabel(entry.event.status)} ·{" "}
	                                {entry.taskName}
	                              </small>
	                              <small>
	                                来源{" "}
	                                {entry.reportTitle || entry.sourceTaskName || "未命名复盘"}
	                                {entry.event.detail ? ` · ${entry.event.detail}` : ""}
	                              </small>
	                              {entry.event.note ? (
	                                <small>备注：{entry.event.note}</small>
	                              ) : null}
	                            </div>
	                            <div className="task-repair-audit-actions">
	                              <span className={`task-repair-audit-type ${entry.event.type}`}>
	                                {entry.event.type === "status"
	                                  ? "状态"
	                                  : entry.event.type === "note"
	                                    ? "备注"
	                                    : entry.event.type === "snooze"
	                                      ? "延期"
	                                      : entry.event.type === "create"
	                                        ? "创建"
	                                        : "记录"}
	                              </span>
	                              <button
	                                className="button compact-button"
	                                type="button"
	                                onClick={() => {
	                                  setTaskListFilter("repair");
	                                  setFocusedTaskId(entry.taskId);
	                                }}
	                              >
	                                定位任务
	                              </button>
	                            </div>
	                          </div>
	                        ))
	                      )}
	                    </div>
	                  </div>
	                ) : null}
	                {shouldShowTaskReportArchive ? (
	                  <div className="task-report-archive-panel">
	                    <div className="task-report-archive-head">
	                      <div>
	                        <strong>复盘报告历史</strong>
	                        <span>
	                          归档后的任务复盘会保留当时的趋势、失败归因和建议；当前显示{" "}
	                          {taskRunReports.length} 条。
	                        </span>
	                      </div>
	                      <div className="task-report-archive-filters">
	                        <input
	                          aria-label="搜索复盘报告"
	                          placeholder="搜索任务/摘要/报告"
	                          value={taskReportQuery}
	                          onChange={(event) => setTaskReportQuery(event.target.value)}
	                          onKeyDown={(event) => {
	                            if (event.key === "Enter") void loadTaskRunReports();
	                          }}
	                        />
	                        <select
	                          aria-label="筛选趋势"
	                          value={taskReportTrend}
	                          onChange={(event) =>
	                            setTaskReportTrend(event.target.value as TaskReportTrendFilter)
	                          }
	                        >
	                          <option value="all">全部趋势</option>
	                          <option value="watch">观察</option>
	                          <option value="slow_down">降速</option>
	                          <option value="pause">暂停</option>
	                          <option value="stable">稳定</option>
	                          <option value="recovered">恢复</option>
	                          <option value="idle">未运行</option>
	                        </select>
	                        <label className="task-report-filter-check">
	                          <input
	                            type="checkbox"
	                            checked={taskReportFailureOnly}
	                            onChange={(event) =>
	                              setTaskReportFailureOnly(event.target.checked)
	                            }
	                          />
	                          只看失败
	                        </label>
	                        <button
	                          className="button compact-button"
	                          type="button"
	                          onClick={() => void loadTaskRunReports()}
	                          disabled={busy === "task-report-filter"}
	                        >
	                          {busy === "task-report-filter" ? (
	                            <Loader2 className="spin" size={14} />
	                          ) : (
	                            <ListFilter size={14} />
	                          )}
	                          筛选
	                        </button>
	                        <button
	                          className="button compact-button"
	                          type="button"
	                          onClick={() => {
	                            setTaskReportQuery("");
	                            setTaskReportTrend("all");
	                            setTaskReportFailureOnly(false);
	                            void loadTaskRunReports({
	                              query: "",
	                              trend: "all",
	                              failureOnly: false,
	                            });
	                          }}
	                        >
	                          <RefreshCw size={14} />
	                          清空
	                        </button>
	                      </div>
	                    </div>
	                    {taskRunReports.length > 0 ? (
	                      <div className="task-report-archive-list">
	                        {taskRunReports.slice(0, 8).map((entry) => {
	                          const reportExpanded = expandedTaskReportId === entry.id;
	                          const existingRepairTask = publisherTasks.find(
	                            (task) => task.repairSource?.reportId === entry.id,
	                          );
	                          return (
	                          <div className="task-report-archive-row" key={entry.id}>
	                            <div>
	                              <strong>{entry.title}</strong>
	                              <small>
	                                {formatTime(entry.createdAt)} · 运行 {entry.runs} · 发布{" "}
	                                {entry.published} · 失败 {entry.failures} · 趋势{" "}
	                                {entry.trendLevel || "-"}
	                              </small>
	                              <small>{entry.summary}</small>
	                            </div>
	                            <div className="task-report-archive-actions">
	                              <button
	                                className="button compact-button"
	                                type="button"
	                                onClick={() =>
	                                  setExpandedTaskReportId(reportExpanded ? "" : entry.id)
	                                }
	                              >
	                                <FileText size={14} />
	                                {reportExpanded ? "收起" : "详情"}
	                              </button>
	                              <button
	                                className="button compact-button"
	                                type="button"
	                                onClick={() => void createRepairTaskFromReport(entry)}
	                                disabled={busy === `task-report-repair-${entry.id}`}
	                              >
	                                {busy === `task-report-repair-${entry.id}` ? (
	                                  <Loader2 className="spin" size={14} />
	                                ) : existingRepairTask ? (
	                                  <CheckCircle2 size={14} />
	                                ) : (
	                                  <Plus size={14} />
	                                )}
	                                {existingRepairTask ? "已转修复" : "转修复"}
	                              </button>
	                              <button
	                                className="button compact-button"
	                                type="button"
	                                onClick={() =>
	                                  void copyText(
	                                    entry.markdown,
	                                    `已复制历史复盘：「${entry.taskName}」。`,
	                                  )
	                                }
	                              >
	                                <Clipboard size={14} />
	                                复制
	                              </button>
	                            </div>
	                            {entry.highlights.length > 0 ? (
	                              <div className="task-report-archive-highlights">
	                                {entry.highlights.slice(0, 4).map((line) => (
	                                  <span key={line}>{line}</span>
	                                ))}
	                              </div>
	                            ) : null}
	                            {reportExpanded ? (
	                              <div className="task-report-archive-detail">
	                                <div className="task-report-archive-detail-grid">
	                                  <span>
	                                    <b>任务</b>
	                                    {entry.taskName}
	                                  </span>
	                                  <span>
	                                    <b>策略</b>
	                                    {entry.strategyMode || "-"}
	                                  </span>
	                                  <span>
	                                    <b>归档</b>
	                                    {formatTime(entry.createdAt)}
	                                  </span>
	                                  <span>
	                                    <b>最近运行</b>
	                                    {entry.latestRunAt ? formatTime(entry.latestRunAt) : "-"}
	                                  </span>
	                                </div>
	                                <pre>{entry.markdown}</pre>
	                              </div>
	                            ) : null}
	                          </div>
	                          );
	                        })}
	                      </div>
	                    ) : (
	                      <div className="empty-mini">没有匹配的复盘报告，换个关键词或清空筛选。</div>
	                    )}
	                  </div>
	                ) : null}
	                {taskApplyPreview ? (
	                  <div className="task-apply-preview">
	                    <div className="task-apply-preview-head">
	                      <div>
	                        <strong>应用前差异预览</strong>
	                        <span>{taskApplyPreview.summary}</span>
	                      </div>
	                      <button
	                        className="icon-button"
	                        type="button"
	                        onClick={() => setTaskApplyPreview(null)}
	                        title="关闭预览"
	                        aria-label="关闭预览"
	                      >
	                        <Trash2 size={14} />
	                      </button>
	                    </div>
	                    {taskApplyPreview.changes.length === 0 ? (
	                      <div className="empty-mini">当前 Worker 配置和任务模板一致。</div>
	                    ) : (
	                      <div className="task-apply-change-list">
	                        {taskApplyPreview.changes.slice(0, 8).map((change) => (
	                          <div className="task-apply-change" key={change.id}>
	                            <strong>{change.label}</strong>
	                            <span>{change.before}</span>
	                            <ArrowDown size={13} />
	                            <span>{change.after}</span>
	                          </div>
	                        ))}
	                      </div>
	                    )}
	                    <div className="task-apply-preview-actions">
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => setTaskApplyPreview(null)}
	                      >
	                        取消
	                      </button>
	                      <button
	                        className="button compact-button publish"
	                        type="button"
	                        onClick={() => void applyPublisherTask(taskApplyPreview.task)}
	                        disabled={busy === `task-apply-${taskApplyPreview.task.id}`}
	                      >
	                        {busy === `task-apply-${taskApplyPreview.task.id}` ? (
	                          <Loader2 className="spin" size={14} />
	                        ) : (
	                          <Wand2 size={14} />
	                        )}
	                        确认应用并生成回滚点
	                      </button>
	                    </div>
	                  </div>
	                ) : null}
	                {visiblePublisherTasks.length === 0 ? (
	                  <div className="empty-mini">
	                    {taskListFilter === "repair"
	                      ? "暂无修复任务。可以先从复盘报告历史里点击“转修复”。"
	                      : "暂无任务。先在自动化页调好策略，再在左侧保存为任务模板或任务实例。"}
	                  </div>
	                ) : (
	                  <div className="task-card-list">
	                    {visiblePublisherTasks.map((task) => (
	                      <article
	                        className={`task-card ${task.status} ${
	                          focusedTaskId === task.id ? "focused" : ""
	                        }`}
	                        key={task.id}
	                      >
	                        <div className="task-card-main">
	                          <div className="task-card-meta">
	                            <span>{publisherTaskKindLabel(task.kind)}</span>
	                            <span>{publisherTaskStatusLabel(task.status)}</span>
	                            <span>{publisherTaskScopeLabel(task.publishScope)}</span>
	                            {task.repairSource ? <span>复盘修复</span> : null}
	                            {isOverdueRepairTask(task) ? <span>逾期</span> : null}
	                            {isRepeatedSnoozeRepairTask(task) ? <span>反复延期</span> : null}
	                          </div>
	                          <strong>{task.name}</strong>
	                          <p>{task.description || "暂无说明。"}</p>
	                          {task.repairSource ? (
	                            <div
	                              className={`task-repair-source ${task.repairSource.status} ${
	                                isOverdueRepairTask(task) ? "overdue" : ""
	                              } ${isRepeatedSnoozeRepairTask(task) ? "repeated-snooze" : ""}`}
	                            >
	                              <div className="task-repair-source-head">
	                                <div>
	                                  <strong>来源复盘</strong>
	                                  <span>
	                                    {task.repairSource.reportTitle ||
	                                      task.repairSource.sourceTaskName ||
	                                      "未命名复盘报告"}
	                                  </span>
	                                </div>
	                                <b>{taskRepairStatusLabel(task.repairSource.status)}</b>
	                              </div>
	                              <small>
	                                原任务 {task.repairSource.sourceTaskName || "-"} · 趋势{" "}
	                                {task.repairSource.trendLevel || "-"} · 策略{" "}
	                                {task.repairSource.strategyMode || "-"}
	                                {task.repairSource.resolvedAt
	                                  ? ` · 关闭 ${formatTime(task.repairSource.resolvedAt)}`
	                                  : ""}
	                              </small>
	                              <small>
	                                {taskRepairSlaLabel(task)} · 转修复{" "}
	                                {formatTime(task.repairSource.createdAt)}
	                                {task.repairSource.snoozeCount > 0
	                                  ? ` · 已延期 ${task.repairSource.snoozeCount} 次`
	                                  : ""}
	                              </small>
	                              <div
	                                className={`task-repair-recommendation ${
	                                  taskRepairRecommendation(task).tone
	                                }`}
	                              >
	                                <strong>{taskRepairRecommendation(task).title}</strong>
	                                <small>{taskRepairRecommendation(task).detail}</small>
	                              </div>
	                              <textarea
	                                className="input task-repair-note"
	                                rows={2}
	                                value={repairTaskNoteValue(task)}
	                                onChange={(event) =>
	                                  setRepairNotesByTaskId((current) => ({
	                                    ...current,
	                                    [task.id]: event.target.value,
	                                  }))
	                                }
	                                placeholder="处理备注：记录修复动作、复查结论或忽略原因"
	                              />
	                              <div className="task-repair-actions">
	                                <button
	                                  className="button compact-button"
	                                  type="button"
	                                  onClick={() =>
	                                    void updateRepairTaskSource(
	                                      task,
	                                      {
	                                        status: "in_progress",
	                                      },
	                                      {
	                                        type: "status",
	                                        label: "标记处理中",
	                                        detail: "开始处理该修复任务。",
	                                      },
	                                    )
	                                  }
	                                  disabled={busy === `task-update-${task.id}`}
	                                >
	                                  处理中
	                                </button>
	                                <button
	                                  className="button compact-button publish"
	                                  type="button"
	                                  onClick={() =>
	                                    void updateRepairTaskSource(
	                                      task,
	                                      {
	                                        status: "resolved",
	                                      },
	                                      {
	                                        type: "status",
	                                        label: "标记已解决",
	                                        detail: "修复完成并关闭。",
	                                      },
	                                    )
	                                  }
	                                  disabled={busy === `task-update-${task.id}`}
	                                >
	                                  已解决
	                                </button>
	                                <button
	                                  className="button compact-button"
	                                  type="button"
	                                  onClick={() =>
	                                    void updateRepairTaskSource(
	                                      task,
	                                      {
	                                        status: "ignored",
	                                      },
	                                      {
	                                        type: "status",
	                                        label: "忽略修复任务",
	                                        detail: "人工判定暂不处理。",
	                                      },
	                                    )
	                                  }
	                                  disabled={busy === `task-update-${task.id}`}
	                                >
	                                  忽略
	                                </button>
	                                <button
	                                  className="button compact-button"
	                                  type="button"
	                                  onClick={() =>
	                                    void updateRepairTaskSource(
	                                      task,
	                                      {
	                                        note: repairTaskNoteValue(task),
	                                      },
	                                      {
	                                        type: "note",
	                                        label: "保存处理备注",
	                                        detail: "更新修复任务备注。",
	                                      },
	                                    )
	                                  }
	                                  disabled={busy === `task-update-${task.id}`}
	                                >
	                                  保存备注
	                                </button>
	                                {isOpenRepairTask(task) ? (
	                                  <button
	                                    className="button compact-button"
	                                    type="button"
	                                    onClick={() => void snoozeRepairTask(task, 24)}
	                                    disabled={busy === `task-update-${task.id}`}
	                                  >
	                                    延期24h
	                                  </button>
	                                ) : null}
	                                {task.repairSource.status === "resolved" ||
	                                task.repairSource.status === "ignored" ? (
	                                  <button
	                                    className="button compact-button"
	                                    type="button"
	                                    onClick={() =>
	                                      void updateRepairTaskSource(
	                                        task,
	                                        {
	                                          status: "open",
	                                        },
	                                        {
	                                          type: "status",
	                                          label: "重开修复任务",
	                                          detail: "重新进入待处理。",
	                                        },
	                                      )
	                                    }
	                                    disabled={busy === `task-update-${task.id}`}
	                                  >
	                                    重开
	                                  </button>
	                                ) : null}
	                              </div>
	                              {task.repairSource.events.length > 0 ? (
	                                <div className="task-repair-events">
	                                  {task.repairSource.events.slice(0, 4).map((event) => (
	                                    <div className="task-repair-event" key={event.id}>
	                                      <strong>{event.label}</strong>
	                                      <small>
	                                        {formatTime(event.createdAt)} ·{" "}
	                                        {taskRepairStatusLabel(event.status)}
	                                      </small>
	                                      {event.detail ? <small>{event.detail}</small> : null}
	                                      {event.note ? (
	                                        <small>备注：{event.note}</small>
	                                      ) : null}
	                                    </div>
	                                  ))}
	                                </div>
	                              ) : null}
	                            </div>
	                          ) : null}
	                          <div className="task-card-stats">
	                            <span>{task.sourceCount} 源</span>
	                            <span>{task.settings.createBatchSize} 成稿/轮</span>
	                            <span>{task.settings.publishBatchSize} 发布/轮</span>
	                            <span>目标 {task.targetArticles} 篇</span>
	                            <span>{task.modelSlots.length}/6 模型槽</span>
	                            <span>{task.reviewRequired ? "需审核" : "自动审核"}</span>
	                          </div>
	                          <div className="task-flow-strip">
	                            {taskWorkflowSteps(task).map((step) => (
	                              <span className={step.status} key={step.id}>
	                                <strong>{step.label}</strong>
	                                <small>{step.detail}</small>
	                              </span>
	                            ))}
	                          </div>
	                          <div className="task-health-list">
	                            {taskHealthChecks(task).map((check) => (
	                              <span className={check.severity} key={check.id}>
	                                <strong>{check.label}</strong>
	                                <small>{check.detail}</small>
	                              </span>
	                            ))}
	                          </div>
	                          <small>
	                            幂等前缀 {task.idempotencyPrefix} · 更新 {formatTime(task.updatedAt)}
	                            {task.lastAppliedAt ? ` · 应用 ${formatTime(task.lastAppliedAt)}` : ""}
	                          </small>
	                        </div>
	                        <div className="task-card-actions">
	                          <select
	                            className="input task-status-select"
	                            value={task.status}
	                            onChange={(event) =>
	                              void updatePublisherTask(task, {
	                                status: event.target.value as PublisherTaskStatus,
	                              })
	                            }
	                          >
	                            <option value="draft">草稿</option>
	                            <option value="active">运行中</option>
	                            <option value="paused">暂停</option>
	                          </select>
	                          <button
	                            className="button compact-button publish"
	                            type="button"
	                            onClick={() => void previewPublisherTaskApply(task)}
	                            disabled={busy === `task-preview-${task.id}`}
	                          >
	                            {busy === `task-preview-${task.id}` ? (
	                              <Loader2 className="spin" size={14} />
	                            ) : (
	                              <ListFilter size={14} />
	                            )}
	                            预览应用
	                          </button>
	                          <button
	                            className="icon-button"
	                            type="button"
	                            onClick={() => void exportPublisherTask(task)}
	                            title="导出任务模板"
	                            aria-label="导出任务模板"
	                          >
	                            <Clipboard size={15} />
	                          </button>
	                          <button
	                            className="icon-button"
	                            type="button"
	                            onClick={() => void duplicatePublisherTask(task)}
	                            title="复制任务"
	                            aria-label="复制任务"
	                          >
	                            <Copy size={15} />
	                          </button>
	                          <button
	                            className="icon-button danger-icon"
	                            type="button"
	                            onClick={() => void deletePublisherTask(task)}
	                            title="删除任务"
	                            aria-label="删除任务"
	                          >
	                            <Trash2 size={15} />
	                          </button>
	                        </div>
	                      </article>
	                    ))}
	                  </div>
	                )}
	                {taskVersions.length > 0 ? (
	                  <div className="task-version-panel">
	                    <div className="task-version-head">
	                      <div>
	                        <strong>任务模板版本历史</strong>
	                        <span>记录创建、导入、复制、编辑和版本回滚，每条都可展开查看差异。</span>
	                      </div>
	                    </div>
	                    <div className="task-version-list">
	                      {taskVersions.slice(0, 6).map((entry) => {
	                        const expanded = expandedTaskVersionId === entry.id;
	                        return (
	                          <div className={`task-version-row ${entry.event}`} key={entry.id}>
	                            <div className="task-version-row-main">
	                              <span>{entry.eventLabel}</span>
	                              <strong>{entry.taskName}</strong>
	                              <small>
	                                {formatTime(entry.createdAt)} · {entry.changes.length} 项变化
	                              </small>
	                              <small>{entry.summary}</small>
	                            </div>
	                            <div className="task-version-row-actions">
	                              <button
	                                className="button compact-button"
	                                type="button"
	                                onClick={() =>
	                                  setExpandedTaskVersionId(expanded ? "" : entry.id)
	                                }
	                              >
	                                <ListFilter size={14} />
	                                {expanded ? "收起" : "差异"}
	                              </button>
	                              <button
	                                className="button compact-button"
	                                type="button"
	                                onClick={() => void restoreTaskVersion(entry)}
	                                disabled={busy === `task-version-restore-${entry.id}`}
	                              >
	                                {busy === `task-version-restore-${entry.id}` ? (
	                                  <Loader2 className="spin" size={14} />
	                                ) : (
	                                  <RefreshCw size={14} />
	                                )}
	                                恢复
	                              </button>
	                            </div>
	                            {expanded ? (
	                              <div className="task-version-change-list">
	                                {entry.changes.length === 0 ? (
	                                  <div className="empty-mini">这个版本没有配置差异。</div>
	                                ) : (
	                                  entry.changes.slice(0, 10).map((change) => (
	                                    <div className="task-version-change" key={change.id}>
	                                      <strong>{change.label}</strong>
	                                      <span>{change.before}</span>
	                                      <ArrowDown size={13} />
	                                      <span>{change.after}</span>
	                                    </div>
	                                  ))
	                                )}
	                              </div>
	                            ) : null}
	                          </div>
	                        );
	                      })}
	                    </div>
	                  </div>
	                ) : null}
	                {taskApplications.length > 0 ? (
	                  <div className="task-rollback-panel">
	                    <div className="task-rollback-head">
	                      <div>
	                        <strong>任务应用回滚点</strong>
	                        <span>每次确认应用任务都会保留应用前 Worker 配置。</span>
	                      </div>
	                    </div>
	                    <div className="task-rollback-list">
	                      {taskApplications.slice(0, 4).map((entry) => (
	                        <div className={`task-rollback-row ${entry.type}`} key={entry.id}>
	                          <div>
	                            <strong>
	                              {entry.type === "rollback" ? "回滚" : "应用"} · {entry.taskName}
	                            </strong>
	                            <small>
	                              {formatTime(entry.createdAt)} · {entry.changes.length} 项变化
	                            </small>
	                            <small>{entry.summary}</small>
	                          </div>
	                          <button
	                            className="button compact-button"
	                            type="button"
	                            onClick={() => void rollbackTaskApplication(entry)}
	                            disabled={busy === `task-rollback-${entry.id}`}
	                          >
	                            {busy === `task-rollback-${entry.id}` ? (
	                              <Loader2 className="spin" size={14} />
	                            ) : (
	                              <RefreshCw size={14} />
	                            )}
	                            {entry.type === "rollback" ? "恢复前状态" : "回滚"}
	                          </button>
	                        </div>
	                      ))}
	                    </div>
	                  </div>
	                ) : null}
	              </div>
	            </div>
	          </section>
	        ) : null}

	        {activePage === "channels" ? (
	          <section className="panel channel-page-panel">
	            <div className="panel-header compact">
	              <div>
	                <h2>分发渠道管理</h2>
	                <p>把不同发布出口统一成可检测、可复制、可启停的分发目标。</p>
	              </div>
	              <div className="workflow-summary">
	                <span>{channelSummary.total} 个渠道</span>
	                <span>{channelSummary.active} 个启用</span>
	                <span>{channelSummary.social} 个平台</span>
	                <span>{channelSummary.healthy} 个健康</span>
	                <span>{channelSummary.warnings} 个需检查</span>
	              </div>
	            </div>
	            <div className="channel-page-grid">
	              <form className="channel-create-card" onSubmit={createDistributionChannel}>
	                <div className="mini-title">新增分发渠道</div>
	                <div className="channel-type-groups">
	                  <div>
	                    <span>基础出口</span>
	                    <div className="channel-type-grid">
	                      {CORE_DISTRIBUTION_CHANNEL_TYPES.map((type) => (
	                        <button
	                          className={newChannelType === type ? "active" : ""}
	                          type="button"
	                          key={type}
	                          onClick={() => changeNewChannelType(type)}
	                        >
	                          {distributionChannelTypeLabel(type)}
	                        </button>
	                      ))}
	                    </div>
	                  </div>
	                  <div>
	                    <span>平台出口</span>
	                    <div className="channel-type-grid platform">
	                      {PLATFORM_DISTRIBUTION_CHANNEL_TYPES.map((type) => (
	                        <button
	                          className={newChannelType === type ? "active" : ""}
	                          type="button"
	                          key={type}
	                          onClick={() => changeNewChannelType(type)}
	                        >
	                          {distributionChannelTypeLabel(type)}
	                        </button>
	                      ))}
	                    </div>
	                  </div>
	                </div>
	                <label className="field-label">
	                  渠道名称
	                  <input
	                    className="input"
	                    value={newChannelName}
	                    onChange={(event) => setNewChannelName(event.target.value)}
	                    placeholder="例如：主站 / WordPress A / 飞书 Webhook"
	                  />
	                </label>
	                <label className="field-label">
	                  说明
	                  <textarea
	                    className="input"
	                    rows={3}
	                    value={newChannelDescription}
	                    onChange={(event) => setNewChannelDescription(event.target.value)}
	                  />
	                </label>
	                {newChannelType === "static_site" ? (
	                  <label className="field-label">
	                    静态输出目录
	                    <input
	                      className="input"
	                      value={newChannelStaticPath}
	                      onChange={(event) => setNewChannelStaticPath(event.target.value)}
	                      spellCheck={false}
	                    />
	                  </label>
	                ) : (
	                  <label className="field-label">
	                    {distributionChannelEndpointLabel(newChannelType)}
	                    <input
	                      className="input"
	                      value={newChannelEndpoint}
	                      onChange={(event) => setNewChannelEndpoint(event.target.value)}
	                      placeholder={
	                        isSocialDistributionChannel(newChannelType)
	                          ? "https://your-worker.example.com/publish"
	                          : undefined
	                      }
	                      spellCheck={false}
	                    />
	                  </label>
	                )}
	                {newChannelType === "wordpress_rest" ? (
	                  <div className="task-form-grid">
	                    <label className="field-label">
	                      WordPress 用户名
	                      <input
	                        className="input"
	                        value={newChannelWordpressUsername}
	                        onChange={(event) =>
	                          setNewChannelWordpressUsername(event.target.value)
	                        }
	                        autoComplete="username"
	                        spellCheck={false}
	                      />
	                    </label>
	                    <label className="field-label">
	                      应用密码
	                      <input
	                        className="input"
	                        type="password"
	                        value={newChannelWordpressPassword}
	                        onChange={(event) =>
	                          setNewChannelWordpressPassword(event.target.value)
	                        }
	                        autoComplete="new-password"
	                        spellCheck={false}
	                      />
	                    </label>
	                  </div>
	                ) : null}
	                <div className="task-form-grid">
	                  <label className="field-label">
	                    状态
	                    <select
	                      className="input"
	                      value={newChannelStatus}
	                      onChange={(event) =>
	                        setNewChannelStatus(
	                          event.target.value as DistributionChannelStatus,
	                        )
	                      }
	                    >
	                      <option value="draft">草稿</option>
	                      <option value="active">启用</option>
	                      <option value="paused">暂停</option>
	                    </select>
	                  </label>
	                  <label className="field-label">
	                    默认空间
	                    <input
	                      className="input"
	                      value={newChannelSpace}
	                      onChange={(event) => setNewChannelSpace(event.target.value)}
	                      placeholder="general"
	                    />
	                  </label>
	                </div>
	                <div className="channel-capture-summary">
	                  <span>{accounts.length} 个 Gainbrief 账号</span>
	                  <span>{activeSpaces.length} 个空间缓存</span>
	                  <span>{automationSettings.defaultPostStatus}</span>
	                </div>
	                <button
	                  className="button primary"
	                  type="submit"
	                  disabled={busy === "channel-create"}
	                >
	                  {busy === "channel-create" ? (
	                    <Loader2 className="spin" size={15} />
	                  ) : (
	                    <Save size={15} />
	                  )}
	                  保存渠道
	                </button>
	              </form>

	              <div className="channel-list-panel">
	                <div className="task-list-head">
	                  <div>
	                    <strong>渠道库</strong>
	                    <span>启用后可作为队列任务的分发目标，Webhook 和平台桥接会直接投递。</span>
	                  </div>
	                  <button
	                    className="button compact-button"
	                    type="button"
	                    onClick={() => void loadChannels()}
	                    disabled={busy === "channels-load"}
	                  >
	                    <RefreshCw size={14} />
	                    刷新
	                  </button>
	                </div>
	                {distributionChannels.length === 0 ? (
	                  <div className="empty-mini">
	                    暂无分发渠道。先添加 Gainbrief 主站，后续再补 WordPress、Webhook、静态站或平台桥接。
	                  </div>
	                ) : (
	                  <div className="channel-card-list">
	                    {distributionChannels.map((channel) => (
	                      <article className={`channel-card ${channel.lastTestStatus}`} key={channel.id}>
	                        <div className="channel-card-main">
	                          <div className="task-card-meta">
	                            <span>{distributionChannelTypeLabel(channel.type)}</span>
	                            <span>{distributionChannelStatusLabel(channel.status)}</span>
	                            <span>{distributionChannelHealthLabel(channel.lastTestStatus)}</span>
	                          </div>
	                          <strong>{channel.name}</strong>
	                          <p>{channel.description || "暂无说明。"}</p>
	                          <div className="task-card-stats">
	                            <span>{channel.maxAttempts} 次重试</span>
	                            <span>{channel.rateLimitPerHour}/小时</span>
	                            <span>默认 {channel.defaultPostStatus}</span>
	                            <span>空间 {channel.defaultSpaceSlug}</span>
	                            {channel.type === "wordpress_rest" ? (
	                              <>
	                                <span>
	                                  用户 {channel.wordpressUsername || "未填"}
	                                </span>
	                                <span>
	                                  {channel.hasSecret
	                                    ? `应用密码 ${channel.secretHint || "已保存"}`
	                                    : "未保存应用密码"}
	                                </span>
	                              </>
	                            ) : null}
	                            {isSocialDistributionChannel(channel.type) ? (
	                              <span>桥接端凭据</span>
	                            ) : null}
	                          </div>
	                          <small>
	                            {channel.type === "static_site"
	                              ? channel.staticOutputPath
	                              : channel.endpointUrl}
	                            {channel.lastTestAt
	                              ? ` · 检测 ${formatTime(channel.lastTestAt)}`
	                              : " · 尚未检测"}
	                          </small>
	                          {channel.lastTestMessage ? (
	                            <em>{channel.lastTestMessage}</em>
	                          ) : null}
	                        </div>
	                        <div className="channel-card-actions">
	                          <select
	                            className="input task-status-select"
	                            value={channel.status}
	                            onChange={(event) =>
	                              void updateDistributionChannel(channel, {
	                                status: event.target.value as DistributionChannelStatus,
	                              })
	                            }
	                          >
	                            <option value="draft">草稿</option>
	                            <option value="active">启用</option>
	                            <option value="paused">暂停</option>
	                          </select>
	                          <button
	                            className="button compact-button publish"
	                            type="button"
	                            onClick={() => void testDistributionChannel(channel)}
	                            disabled={busy === `channel-test-${channel.id}`}
	                          >
	                            {busy === `channel-test-${channel.id}` ? (
	                              <Loader2 className="spin" size={14} />
	                            ) : (
	                              <ShieldCheck size={14} />
	                            )}
	                            检测
	                          </button>
	                          <button
	                            className="icon-button"
	                            type="button"
	                            onClick={() => void duplicateDistributionChannel(channel)}
	                            title="复制渠道"
	                            aria-label="复制渠道"
	                          >
	                            <Copy size={15} />
	                          </button>
	                          <button
	                            className="icon-button danger-icon"
	                            type="button"
	                            onClick={() => void deleteDistributionChannel(channel)}
	                            title="删除渠道"
	                            aria-label="删除渠道"
	                          >
	                            <Trash2 size={15} />
	                          </button>
	                        </div>
	                      </article>
	                    ))}
	                  </div>
	                )}
	              </div>
	              <div className="channel-capability-panel">
	                <div className="task-list-head">
	                  <div>
	                    <strong>渠道能力矩阵</strong>
	                    <span>
	                      看每个出口能不能创建、更新、删除、带封面和标签，避免队列发到不支持的目标。
	                    </span>
	                  </div>
	                  <button
	                    className="button compact-button"
	                    type="button"
	                    onClick={() => void loadChannels()}
	                    disabled={busy === "channels-load"}
	                  >
	                    <RefreshCw size={14} />
	                    刷新
	                  </button>
	                </div>
	                <div className="channel-capability-summary">
	                  <div>
	                    <span>渠道</span>
	                    <strong>{channelCapabilitySummary.channels}</strong>
	                  </div>
	                  <div>
	                    <span>可用</span>
	                    <strong>{channelCapabilitySummary.ready}</strong>
	                  </div>
	                  <div>
	                    <span>阻塞</span>
	                    <strong>{channelCapabilitySummary.blocked}</strong>
	                  </div>
	                  <div>
	                    <span>可创建</span>
	                    <strong>{channelCapabilitySummary.create}</strong>
	                  </div>
	                  <div>
	                    <span>可更新</span>
	                    <strong>{channelCapabilitySummary.update}</strong>
	                  </div>
	                  <div>
	                    <span>可删除</span>
	                    <strong>{channelCapabilitySummary.delete}</strong>
	                  </div>
	                  <div>
	                    <span>封面/标签</span>
	                    <strong>
	                      {channelCapabilitySummary.cover}/{channelCapabilitySummary.tags}
	                    </strong>
	                  </div>
	                </div>
	                {visibleChannelCapabilityRows.length === 0 ? (
	                  <div className="empty-mini">暂无渠道能力数据。</div>
	                ) : (
	                  <div className="channel-capability-list">
	                    {visibleChannelCapabilityRows.map((row) => (
	                      <article
	                        className={`channel-capability-row ${
	                          row.readiness.ready ? "ready" : "blocked"
	                        }`}
	                        key={`${row.channel.id}-${row.channel.type}`}
	                      >
	                        <div className="channel-capability-main">
	                          <div className="task-card-meta">
	                            <span>{distributionChannelTypeLabel(row.channel.type)}</span>
	                            <span>{distributionChannelStatusLabel(row.channel.status)}</span>
	                            <span>{readinessLabel(row.readiness)}</span>
	                            {row.implicit ? <span>内置</span> : null}
	                          </div>
	                          <strong>{row.channel.name}</strong>
	                          <small>{row.capability.notes}</small>
	                          {row.readiness.blockers.length > 0 ? (
	                            <p>{row.readiness.blockers.join("；")}</p>
	                          ) : row.readiness.warnings.length > 0 ? (
	                            <p>{row.readiness.warnings.join("；")}</p>
	                          ) : (
	                            <p>渠道配置完整，可以进入发布队列。</p>
	                          )}
	                        </div>
	                        <div className="capability-chip-grid">
	                          {distributionCapabilityItems(row.capability).map((item) => (
	                            <span
	                              className={`capability-chip ${item.enabled ? "" : "off"}`}
	                              key={item.label}
	                              title={`${item.label}：${capabilityFlag(item.enabled)}`}
	                            >
	                              {item.label}
	                            </span>
	                          ))}
	                        </div>
	                      </article>
	                    ))}
	                  </div>
	                )}
	              </div>
	              <div className="budget-webhook-deliveries channel-delivery-panel">
	                <div className="budget-webhook-deliveries-head">
	                  <div>
	                    <strong>渠道投递历史 / 失败重试</strong>
	                    <span>
	                      记录队列实际投到 Gainbrief 或 Webhook 的结果；失败项可在这里直接重试。
	                    </span>
	                  </div>
	                  <div className="budget-webhook-delivery-actions">
	                    <button
	                      className="button compact-button"
	                      type="button"
	                      onClick={() => void loadDistributionDeliveries()}
	                      disabled={busy === "channel-deliveries-load"}
	                    >
	                      {busy === "channel-deliveries-load" ? (
	                        <Loader2 className="spin" size={14} />
	                      ) : (
	                        <RefreshCw size={14} />
	                      )}
	                      刷新
	                    </button>
	                    <button
	                      className="button compact-button publish"
	                      type="button"
	                      onClick={() => void retryFailedDistributionDeliveries()}
	                      disabled={
	                        busy === "channel-delivery-retry-failed" ||
	                        distributionDeliverySummary.retryable === 0
	                      }
	                    >
	                      {busy === "channel-delivery-retry-failed" ? (
	                        <Loader2 className="spin" size={14} />
	                      ) : (
	                        <RefreshCw size={14} />
	                      )}
	                      重试失败
	                    </button>
	                  </div>
	                </div>
	                <div className="budget-webhook-delivery-stats">
	                  <div>
	                    <span>成功</span>
	                    <strong>{distributionDeliverySummary.success}</strong>
	                  </div>
	                  <div>
	                    <span>失败</span>
	                    <strong>{distributionDeliverySummary.failed}</strong>
	                  </div>
	                  <div>
	                    <span>可重试</span>
	                    <strong>{distributionDeliverySummary.retryable}</strong>
	                  </div>
	                  <div>
	                    <span>渠道数</span>
	                    <strong>{distributionDeliverySummary.channels}</strong>
	                  </div>
	                </div>
	                {visibleDistributionDeliveries.length === 0 ? (
	                  <div className="budget-webhook-delivery-empty">
	                    暂无渠道投递记录。发布队列任务后会自动写入这里。
	                  </div>
	                ) : (
	                  <div className="budget-webhook-delivery-list">
	                    {visibleDistributionDeliveries.map((delivery) => (
	                      <article
	                        className={`budget-webhook-delivery-row ${delivery.status}`}
	                        key={delivery.id}
	                      >
	                        <div className="budget-webhook-delivery-main">
	                          <div className="budget-webhook-delivery-meta">
	                            <span>{distributionDeliveryStatusLabel(delivery.status)}</span>
	                            <span>
	                              {distributionChannelTypeLabel(delivery.channelType)}
	                            </span>
	                            <time>{formatTime(delivery.createdAt)}</time>
	                          </div>
	                          <strong>{delivery.title || "未命名队列任务"}</strong>
	                          <small>
	                            {delivery.channelName || "默认渠道"} ·{" "}
	                            {delivery.endpointUrl || "内置 API"} · 第{" "}
	                            {delivery.attempts}/{delivery.maxAttempts} 次
	                            {delivery.nextRetryAt
	                              ? ` · 下次 ${formatTime(delivery.nextRetryAt)}`
	                              : ""}
	                          </small>
	                          <p>
	                            {delivery.message ||
	                              delivery.responsePreview ||
	                              "投递完成，暂无额外响应内容。"}
	                          </p>
	                        </div>
	                        {delivery.retryable ? (
	                          <button
	                            className="button compact-button"
	                            type="button"
	                            onClick={() => void retryDistributionDelivery(delivery)}
	                            disabled={busy === `channel-delivery-retry-${delivery.id}`}
	                          >
	                            {busy === `channel-delivery-retry-${delivery.id}` ? (
	                              <Loader2 className="spin" size={14} />
	                            ) : (
	                              <RefreshCw size={14} />
	                            )}
	                            重试
	                          </button>
	                        ) : null}
	                      </article>
	                    ))}
	                  </div>
	                )}
	              </div>
	            </div>
	          </section>
	        ) : null}

	        {activePage === "knowledge" ? (
	          <section className="panel knowledge-page-panel">
	            <div className="panel-header compact">
	              <div>
	                <h2>知识库 / 素材切片</h2>
	                <p>把真实资料、采集素材和业务说明沉淀成可复用上下文，后续接 RAG 召回给成稿任务使用。</p>
	              </div>
	              <div className="workflow-summary">
	                <span>{knowledgeSummary.total} 条资料</span>
	                <span>{knowledgeSummary.active} 条可用</span>
	                <span>{knowledgeSummary.chunks} 个切片</span>
	                <span>{knowledgeSummary.tokens} 估算 tokens</span>
	              </div>
	            </div>
	            <div className="knowledge-recall-panel">
	              <div className="knowledge-recall-head">
	                <div>
	                  <strong>RAG 召回模拟</strong>
	                  <span>先用规则召回验证流程；以后可以把打分层替换成 embedding/向量检索。</span>
	                </div>
	                <div className="knowledge-recall-stats">
	                  <span>{knowledgeRecallResult?.summary.searchedChunks ?? 0} 个已检索切片</span>
	                  <span>{knowledgeRecallResult?.summary.uniqueBases ?? 0} 份资料覆盖</span>
	                  <span>每资料 {knowledgeRecallResult?.summary.perBaseLimit ?? knowledgeRecallPerBaseLimit}</span>
	                  <span>Top {knowledgeRecallResult?.summary.topScore ?? 0}</span>
	                  <span>{selectedKnowledgeMatches.length} 个已选</span>
	                </div>
	              </div>
	              <div className="knowledge-recall-controls">
	                <label className="field-label recall-query-field">
	                  查询 / 成稿方向
	                  <textarea
	                    className="input"
	                    rows={3}
	                    value={knowledgeRecallQuery}
	                    onChange={(event) => setKnowledgeRecallQuery(event.target.value)}
	                    placeholder="输入主题、标题、目标读者或粘贴一段待写作素材"
	                  />
	                </label>
	                <label className="field-label recall-limit-field">
	                  返回数量
	                  <input
	                    className="input"
	                    value={knowledgeRecallLimit}
	                    onChange={(event) => setKnowledgeRecallLimit(event.target.value)}
	                    inputMode="numeric"
	                  />
	                </label>
	                <label className="field-label recall-limit-field">
	                  每资料上限
	                  <input
	                    className="input"
	                    value={knowledgeRecallPerBaseLimit}
	                    onChange={(event) => setKnowledgeRecallPerBaseLimit(event.target.value)}
	                    inputMode="numeric"
	                  />
	                </label>
	                <div className="knowledge-recall-buttons">
	                  <button
	                    className="button compact-button"
	                    type="button"
	                    onClick={useKnowledgeRecallQueryFromSelectedMaterial}
	                  >
	                    <Library size={14} />
	                    取用素材
	                  </button>
	                  <button
	                    className="button compact-button"
	                    type="button"
	                    onClick={useKnowledgeRecallQueryFromComposer}
	                  >
	                    <FileText size={14} />
	                    取用成稿
	                  </button>
	                  <button
	                    className="button compact-button publish"
	                    type="button"
	                    onClick={() => void runKnowledgeRecall()}
	                    disabled={busy === "knowledge-recall"}
	                  >
	                    {busy === "knowledge-recall" ? (
	                      <Loader2 className="spin" size={14} />
	                    ) : (
	                      <ListFilter size={14} />
	                    )}
	                    召回
	                  </button>
	                </div>
	              </div>
	              {knowledgeRecallResult ? (
	                <div className="knowledge-recall-result">
	                  <div className="knowledge-recall-result-head">
	                    <div>
	                      <strong>
	                        {knowledgeRecallResult.matches.length > 0
	                          ? "召回结果"
	                          : "暂无命中"}
	                      </strong>
	                      <span>
	                        {knowledgeRecallResult.summary.queryTokens.slice(0, 8).join("、") ||
	                          "未拆出关键词"}{" "}
	                        · {formatTime(knowledgeRecallResult.generatedAt)}
	                      </span>
	                    </div>
	                    <div className="knowledge-recall-actions">
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => selectKnowledgeMatches("top1")}
	                        disabled={knowledgeRecallResult.matches.length === 0}
	                      >
	                        只选 Top1
	                      </button>
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => selectKnowledgeMatches("all")}
	                        disabled={knowledgeRecallResult.matches.length === 0}
	                      >
	                        全选
	                      </button>
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => selectKnowledgeMatches("none")}
	                        disabled={selectedKnowledgeMatches.length === 0}
	                      >
	                        清空
	                      </button>
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={copyKnowledgeRecallContext}
	                        disabled={selectedKnowledgeMatches.length === 0}
	                      >
	                        <Copy size={14} />
	                        复制上下文
	                      </button>
	                      <button
	                        className="button compact-button publish"
	                        type="button"
	                        onClick={applyKnowledgeContextToComposer}
	                        disabled={selectedKnowledgeMatches.length === 0}
	                      >
	                        <Wand2 size={14} />
	                        注入成稿
	                      </button>
	                    </div>
	                  </div>
	                  {knowledgeRecallResult.matches.length === 0 ? (
	                    <div className="empty-mini">
	                      没有召回到可用切片。可以放宽查询词，或先新增更多知识资料。
	                    </div>
	                  ) : (
	                    <div className="knowledge-recall-list">
	                      {knowledgeRecallResult.matches.map((match) => (
	                        <label className="knowledge-recall-row" key={match.id}>
	                          <input
	                            type="checkbox"
	                            checked={selectedKnowledgeMatchIds.includes(match.id)}
	                            onChange={(event) =>
	                              toggleKnowledgeMatch(match.id, event.target.checked)
	                            }
	                          />
	                          <div>
	                            <div className="knowledge-recall-row-head">
	                              <strong>{match.baseTitle}</strong>
	                              <span>
	                                {match.score} · {match.scoreLabel}
	                              </span>
	                            </div>
	                            <small>
	                              {match.chunkTitle} · {match.category || "未分类"} ·{" "}
	                              {match.tokenCount} tokens
	                            </small>
	                            <p>{match.content}</p>
	                            <em>
	                              {match.reasons.length > 0
	                                ? match.reasons.join("；")
	                                : "按最近可用资料兜底"}
	                            </em>
	                          </div>
	                        </label>
	                      ))}
	                    </div>
	                  )}
	                </div>
	              ) : (
	                <div className="empty-mini">
	                  输入主题后点击“召回”，这里会显示可注入成稿的知识切片。
	                </div>
	              )}
	            </div>
	            <div className="geo-standard-panel" aria-label="GEO 内容标准">
	              <div className="geo-standard-head">
	                <div>
	                  <strong>GEO 内容标准</strong>
	                  <span>让内容更容易被 AI 搜索、问答引擎和站内 RAG 稳定理解、引用和复述。</span>
	                </div>
	                <small>用于知识沉淀、成稿审核和发布前质检</small>
	              </div>
	              <div className="geo-standard-grid">
	                {GEO_STANDARD_ITEMS.map((item) => (
	                  <div className="geo-standard-item" key={item.label}>
	                    <strong>{item.label}</strong>
	                    <span>{item.detail}</span>
	                  </div>
	                ))}
	              </div>
	            </div>
	            <div className="knowledge-page-grid">
	              <form className="knowledge-create-card" onSubmit={createKnowledgeBase}>
	                <div className="mini-title">新增知识资料</div>
	                <label className="field-label">
	                  来源
	                  <select
	                    className="input"
	                    value={newKnowledgeSourceId}
	                    onChange={(event) => {
	                      const sourceId = event.target.value;
	                      const source = contentItems.find((item) => item.id === sourceId);
	                      setNewKnowledgeSourceId(sourceId);
	                      if (source) {
	                        setNewKnowledgeTitle(contentTitleValue(source) || "素材知识资料");
	                        setNewKnowledgeDescription(
	                          `从采集素材「${contentTitleValue(source) || "未命名素材"}」沉淀为知识库。`,
	                        );
	                        setNewKnowledgeCategory(source.sourceType || "采集素材");
	                        setNewKnowledgeTags(joinTags(source.tags) || "source, knowledge");
	                      }
	                    }}
	                  >
	                    <option value="">手动粘贴资料</option>
	                    {contentItems.map((item) => (
	                      <option value={item.id} key={item.id}>
	                        {contentTitleValue(item) || "未命名素材"}
	                      </option>
	                    ))}
	                  </select>
	                </label>
	                <label className="field-label">
	                  标题
	                  <input
	                    className="input"
	                    value={newKnowledgeTitle}
	                    onChange={(event) => setNewKnowledgeTitle(event.target.value)}
	                    placeholder="例如：品牌 FAQ / 行业资料 / 产品说明"
	                  />
	                </label>
	                <label className="field-label">
	                  说明
	                  <textarea
	                    className="input"
	                    rows={3}
	                    value={newKnowledgeDescription}
	                    onChange={(event) => setNewKnowledgeDescription(event.target.value)}
	                    placeholder="说明这份资料适合被哪些任务引用"
	                  />
	                </label>
	                {newKnowledgeSource ? (
	                  <div className="knowledge-source-preview">
	                    <div>
	                      <strong>{contentTitleValue(newKnowledgeSource) || "未命名素材"}</strong>
	                      <span>
	                        {(contentBodyValue(newKnowledgeSource).length || 0).toLocaleString()} 字符 ·{" "}
	                        {newKnowledgeSource.stage ? stageLabel(newKnowledgeSource.stage) : "素材"}
	                      </span>
	                    </div>
	                    <button
	                      className="button compact-button"
	                      type="button"
	                      onClick={() => void createKnowledgeFromContent(newKnowledgeSource)}
	                      disabled={busy === `knowledge-from-content-${newKnowledgeSource.id}`}
	                    >
	                      {busy === `knowledge-from-content-${newKnowledgeSource.id}` ? (
	                        <Loader2 className="spin" size={14} />
	                      ) : (
	                        <Library size={14} />
	                      )}
	                      快速沉淀
	                    </button>
	                  </div>
	                ) : (
	                  <label className="field-label">
	                    正文资料
	                    <textarea
	                      className="input knowledge-body-input"
	                      rows={9}
	                      value={newKnowledgeContent}
	                      onChange={(event) => setNewKnowledgeContent(event.target.value)}
	                      placeholder="粘贴可验证资料、FAQ、产品说明、行业报告摘要或内部 SOP。"
	                    />
	                  </label>
	                )}
	                <div className="task-form-grid">
	                  <label className="field-label">
	                    分类
	                    <input
	                      className="input"
	                      value={newKnowledgeCategory}
	                      onChange={(event) => setNewKnowledgeCategory(event.target.value)}
	                      placeholder="素材库"
	                    />
	                  </label>
	                  <label className="field-label">
	                    标签
	                    <input
	                      className="input"
	                      value={newKnowledgeTags}
	                      onChange={(event) => setNewKnowledgeTags(event.target.value)}
	                      placeholder="knowledge, product"
	                    />
	                  </label>
	                </div>
	                <div className="knowledge-capture-summary">
	                  <span>
	                    {newKnowledgeSource ? "来自采集素材" : "手动资料"}
	                  </span>
	                  <span>
	                    {(newKnowledgeSource
	                      ? contentBodyValue(newKnowledgeSource).length
	                      : newKnowledgeContent.length
	                    ).toLocaleString()} 字符
	                  </span>
	                  <span>自动切片</span>
	                  <span>后续可接 embedding</span>
	                </div>
	                <button
	                  className="button primary"
	                  type="submit"
	                  disabled={busy === "knowledge-create"}
	                >
	                  {busy === "knowledge-create" ? (
	                    <Loader2 className="spin" size={15} />
	                  ) : (
	                    <Save size={15} />
	                  )}
	                  保存知识
	                </button>
	              </form>

	              <div className="knowledge-list-panel">
	                <div className="knowledge-list-head">
	                  <div>
	                    <strong>知识资料库</strong>
	                    <span>每条资料会保存正文 hash、字符量、token 估算和切片结果。</span>
	                  </div>
	                  <div className="knowledge-list-actions">
	                    <input
	                      className="input"
	                      value={knowledgeQuery}
	                      onChange={(event) => setKnowledgeQuery(event.target.value)}
	                      placeholder="搜索标题、分类、标签、来源"
	                    />
	                    <button
	                      className="button compact-button"
	                      type="button"
	                      onClick={() => void loadKnowledge()}
	                      disabled={busy === "knowledge-load"}
	                    >
	                      <RefreshCw size={14} />
	                      刷新
	                    </button>
	                  </div>
	                </div>
	                {knowledgeBases.length === 0 ? (
	                  <div className="empty-mini">
	                    暂无知识资料。先从左侧保存一段资料，系统会自动拆成可复用切片。
	                  </div>
	                ) : filteredKnowledgeBases.length === 0 ? (
	                  <div className="empty-mini">没有匹配的知识资料。</div>
	                ) : (
	                  <div className="knowledge-card-list">
	                    {filteredKnowledgeBases.map((base) => {
	                      const sourceUrl = safeExternalUrl(base.sourceUrl);
	                      const focusedBase = knowledgeFocus?.baseId === base.id;
	                      const chunksToShow = visibleKnowledgeChunks(base);
	                      return (
	                        <article
	                          className={`knowledge-card ${base.status}${focusedBase ? " is-focused" : ""}`}
	                          data-knowledge-base-id={base.id}
	                          key={base.id}
	                        >
	                          <div className="knowledge-card-main">
	                            <div className="task-card-meta">
	                              <span>{knowledgeSourceLabel(base.sourceType)}</span>
	                              <span>{knowledgeStatusLabel(base.status)}</span>
	                              <span>{base.category || "未分类"}</span>
	                            </div>
	                            <strong>{base.title}</strong>
	                            <p>{base.description || "暂无说明。"}</p>
	                            <div className="task-card-stats">
	                              <span>{base.chunkCount} 切片</span>
	                              <span>{base.tokenCount} tokens</span>
	                              <span>{base.charCount} 字符</span>
	                              <span>{base.chunkStrategy}</span>
	                            </div>
	                            {base.tags.length > 0 ? (
	                              <div className="knowledge-tags">
	                                {base.tags.map((tag) => (
	                                  <span key={tag}>{tag}</span>
	                                ))}
	                              </div>
	                            ) : null}
	                            <small>
	                              hash {base.contentHash.slice(0, 12)} · 更新{" "}
	                              {formatTime(base.updatedAt)}
	                              {base.sourceContentId ? ` · 素材 ${base.sourceContentId.slice(0, 8)}` : ""}
	                            </small>
	                            {base.chunks.length > 0 ? (
	                              <div className="knowledge-chunk-list">
	                                {chunksToShow.map((chunk) => {
	                                  const focusedChunk =
	                                    focusedBase && knowledgeFocus?.chunkId === chunk.id;
	                                  return (
	                                    <div
	                                      className={`knowledge-chunk${focusedChunk ? " is-focused" : ""}`}
	                                      data-knowledge-chunk-id={chunk.id}
	                                      key={chunk.id}
	                                    >
	                                      <span>
	                                        #{chunk.index + 1} · {chunk.tokenCount} tokens
	                                      </span>
	                                      <strong>{chunk.title}</strong>
	                                      <p>{chunk.content}</p>
	                                    </div>
	                                  );
	                                })}
	                              </div>
	                            ) : null}
	                          </div>
	                          <div className="knowledge-card-actions">
	                            <select
	                              className="input task-status-select"
	                              value={base.status}
	                              onChange={(event) =>
	                                void updateKnowledgeBase(base, {
	                                  status: event.target.value as KnowledgeStatus,
	                                })
	                              }
	                            >
	                              <option value="active">可用</option>
	                              <option value="archived">归档</option>
	                            </select>
	                            <button
	                              className="button compact-button publish"
	                              type="button"
	                              onClick={() => void rebuildKnowledgeBase(base)}
	                              disabled={busy === `knowledge-rebuild-${base.id}`}
	                            >
	                              {busy === `knowledge-rebuild-${base.id}` ? (
	                                <Loader2 className="spin" size={14} />
	                              ) : (
	                                <RefreshCw size={14} />
	                              )}
	                              重建
	                            </button>
	                            {sourceUrl ? (
	                              <a
	                                className="icon-button"
	                                href={sourceUrl}
	                                target="_blank"
	                                rel="noreferrer"
	                                title="打开来源"
	                                aria-label="打开来源"
	                              >
	                                <ExternalLink size={15} />
	                              </a>
	                            ) : null}
	                            <button
	                              className="icon-button danger-icon"
	                              type="button"
	                              onClick={() => void deleteKnowledgeBase(base)}
	                              title="删除知识资料"
	                              aria-label="删除知识资料"
	                            >
	                              <Trash2 size={15} />
	                            </button>
	                          </div>
	                        </article>
	                      );
	                    })}
	                  </div>
	                )}
	              </div>
	            </div>
	          </section>
	        ) : null}

	        {activePage === "dashboard" ? (
	          <>
	        <section className="panel dashboard-panel">
          <div className="panel-header compact">
            <div>
              <h2>中控看板</h2>
              <p>把采集、成稿、审核、队列、账号额度和风险项集中到一屏。</p>
            </div>
            <div className="dashboard-actions">
              <button
                className="button"
                type="button"
                onClick={() => void loadWorkflowState()}
                disabled={busy === "workflow"}
              >
                {busy === "workflow" ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <RefreshCw size={15} />
                )}
                刷新状态
              </button>
              <button
                className="button"
                type="button"
                onClick={() => void runAutomationPreflight()}
                disabled={busy === "automation-preflight"}
              >
                {busy === "automation-preflight" ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <ListFilter size={15} />
                )}
                运行预检
              </button>
              <button
                className="button publish"
                type="button"
                onClick={runAutomationNow}
                disabled={
                  busy === "automation-run" ||
                  automationRuntime.running ||
                  Boolean(currentBudgetStatus?.shouldPause)
                }
                title={
                  currentBudgetStatus?.shouldPause
                    ? "本月预算已超限，先提高预算或清理流水后再运行。"
                    : "立即运行一次自动任务"
                }
              >
                {busy === "automation-run" || automationRuntime.running ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <Activity size={15} />
                )}
                跑一次
              </button>
            </div>
          </div>
          <div className="dashboard-grid">
            <div className="dashboard-metrics">
              <DashboardMetric
                icon={<Rss size={17} />}
                label="采集源"
                value={`${dashboardStats.activeSources}/${dashboardStats.totalSources}`}
                detail={automationSettings.collectEnabled ? "自动采集中" : "手动采集模式"}
                tone={
                  automationSettings.collectEnabled && dashboardStats.activeSources === 0
                    ? "error"
                    : "ok"
                }
              />
              <DashboardMetric
                icon={<Library size={17} />}
                label="素材池"
                value={contentItems.length}
                detail={`${dashboardStats.highPriorityMaterials} 条达到 ${automationSettings.minPriorityScore} 分门槛`}
                tone={contentItems.length > 0 ? "ok" : "info"}
              />
              <DashboardMetric
                icon={<ShieldCheck size={17} />}
                label="审核稿"
                value={reviewItems.length}
                detail={`${dashboardStats.qualityRisks} 条待质检或复核`}
                tone={dashboardStats.qualityRisks > 0 ? "warn" : "ok"}
              />
              <DashboardMetric
                icon={<Send size={17} />}
                label="发布队列"
                value={dashboardStats.readyQueue}
                detail={`${dashboardStats.scheduledQueue} 个排期中，${dashboardStats.failedQueue} 个失败`}
                tone={dashboardStats.failedQueue > 0 ? "warn" : "ok"}
              />
              <DashboardMetric
                icon={<KeyRound size={17} />}
                label="账号额度"
                value={dashboardStats.remainingQuota}
                detail={`${dashboardStats.availableAccounts}/${accounts.length} 个账号可用`}
                tone={dashboardStats.availableAccounts > 0 ? "ok" : accounts.length ? "warn" : "error"}
              />
              <DashboardMetric
                icon={<Bot size={17} />}
                label="独立模型"
                value={`${activeAiProfiles.length}/6`}
                detail="采集、改写、翻译、图片、创建、发布"
                tone={activeAiProfiles.length === 6 ? "ok" : "warn"}
              />
            </div>

            <div className="dashboard-flow">
              <div className="flow-step">
                <span>采集</span>
                <strong>{dashboardStats.activeSources} 源</strong>
              </div>
              <i />
              <div className="flow-step">
                <span>素材</span>
                <strong>{contentItems.length} 条</strong>
              </div>
              <i />
              <div className="flow-step">
                <span>审核</span>
                <strong>{reviewItems.length} 条</strong>
              </div>
              <i />
              <div className="flow-step">
                <span>队列</span>
                <strong>{dashboardStats.readyQueue} 待发</strong>
              </div>
              <i />
              <div className="flow-step">
                <span>今日</span>
                <strong>
                  {dashboardStats.publishedToday}/{dashboardStats.failedToday}
                </strong>
              </div>
            </div>

            <div className="risk-board">
              <div className="risk-board-head">
                <div>
                  <strong>风险提醒</strong>
                  <span>
                    {dashboardStats.duplicateBlocks} 条高相似，{dashboardStats.possibleDuplicates} 条疑似
                  </span>
                </div>
                <span className={`preflight-chip ${automationPreflight?.status ?? "info"}`}>
                  {automationPreflight
                    ? `预检${PREFLIGHT_LABELS[automationPreflight.status]}`
                    : "未预检"}
                </span>
              </div>
              <div className="risk-list">
                {dashboardRisks.map((risk) => (
                  <div className={`risk-line ${risk.tone}`} key={risk.id}>
                    {risk.tone === "ok" ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      <AlertTriangle size={15} />
                    )}
                    <div>
                      <strong>{risk.title}</strong>
                      <small>{risk.detail}</small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="panel health-panel">
          <div className="panel-header compact">
            <div>
              <h2>连接体检</h2>
              <p>检测发布账号、6 个独立 AI 用途和封面模型，提前发现 token、scope 或模型配置问题。</p>
            </div>
            <div className="health-actions">
              <button
                className="button"
                type="button"
                onClick={() => void testAllAccounts()}
                disabled={busy === "health-accounts" || accounts.length === 0}
              >
                {busy === "health-accounts" ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <KeyRound size={15} />
                )}
                检测全部账号
              </button>
              <button
                className="button"
                type="button"
                onClick={() => void testAllAiProfiles()}
                disabled={busy === "health-ai" || aiProfiles.length === 0}
              >
                {busy === "health-ai" ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <Bot size={15} />
                )}
                检测全部 AI
              </button>
            </div>
          </div>
          <div className="health-grid">
            <div className="health-card">
              <div className="health-card-head">
                <KeyRound size={16} />
                <div>
                  <strong>发布账号</strong>
                  <span>{accounts.length} 个 token，自动发布前建议全部可用</span>
                </div>
              </div>
              <div className="health-list">
                {accounts.length === 0 ? (
                  <div className="health-empty">还没有发布账号。</div>
                ) : (
                  accounts.map((account) => {
                    const tone = connectionStatusTone(account.lastTestStatus);
                    const usage = usageByAccountId.get(account.id);
                    return (
                      <div className={`health-row ${tone}`} key={account.id}>
                        <div className="health-row-main">
                          <strong>{account.label}</strong>
                          <span>
                            {account.lastTestMessage ||
                              accountTestText(account) ||
                              "尚未检测"}
                          </span>
                        </div>
                        <div className="health-row-meta">
                          <span className={`health-status ${tone}`}>
                            {connectionStatusLabel(account.lastTestStatus)}
                          </span>
                          <small>
                            {account.lastTestAt
                              ? formatTime(account.lastTestAt)
                              : usage
                                ? `余量 ${usage.remainingToday}/${usage.dailyLimit}`
                                : account.tokenPrefix
                                  ? `${account.tokenPrefix}…`
                                  : "未检测"}
                          </small>
                        </div>
                        <button
                          className="icon-button"
                          type="button"
                          onClick={() => testAccountConnection(account)}
                          title="重新检测账号"
                          aria-label="重新检测账号"
                        >
                          {busy === `account-test-${account.id}` ? (
                            <Loader2 className="spin" size={15} />
                          ) : (
                            <ShieldCheck size={15} />
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="health-card">
              <div className="health-card-head">
                <Bot size={16} />
                <div>
                  <strong>AI 用途</strong>
                  <span>采集、改写、翻译、图片、创建、发布各自独立检测</span>
                </div>
              </div>
              <div className="health-list">
                {AI_SLOT_ORDER.map((slot) => {
                  const profile = activeProfileForSlot(
                    aiProfiles,
                    activeAiProfileIds,
                    slot,
                  );
                  const status = profile?.lastTestStatus ?? (profile ? undefined : "missing");
                  const tone = connectionStatusTone(status);
                  return (
                    <div className={`health-row ${tone}`} key={slot}>
                      <div className="health-row-main">
                        <strong>{AI_SLOT_LABELS[slot]}</strong>
                        <span>
                          {profile
                            ? `${profile.label} · ${providerLabel(profile.provider)} · ${profile.model}`
                            : "未配置独立 API"}
                        </span>
                      </div>
                      <div className="health-row-meta">
                        <span className={`health-status ${tone}`}>
                          {connectionStatusLabel(status)}
                        </span>
                        <small>{profile ? aiTestText(profile) : "需要配置"}</small>
                      </div>
                      <button
                        className="icon-button"
                        type="button"
                        onClick={() => profile && testAiProfileConnection(profile)}
                        title={profile ? "重新检测 AI" : "未配置"}
                        aria-label={profile ? "重新检测 AI" : "未配置"}
                        disabled={!profile}
                      >
                        {profile && busy === `ai-test-${profile.id}` ? (
                          <Loader2 className="spin" size={15} />
                        ) : (
                          <ShieldCheck size={15} />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="panel diagnostics-panel">
          <div className="panel-header compact">
            <div>
              <h2>失败诊断中心</h2>
              <p>把预检、账号、AI、采集、队列和日志中的失败集中处理。</p>
            </div>
            <div className="diagnostics-actions">
              <button
                className="button"
                type="button"
                onClick={() => void loadWorkflowState()}
                disabled={busy === "workflow"}
              >
                {busy === "workflow" ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <RefreshCw size={15} />
                )}
                刷新诊断
              </button>
              <button
                className="button"
                type="button"
                onClick={() => void clearResolvedDiagnostics()}
                disabled={busy === "diagnostics-clear"}
              >
                {busy === "diagnostics-clear" ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <Trash2 size={15} />
                )}
                清理已解决
              </button>
            </div>
          </div>
          <div className="diagnostics-body">
            <div className="diagnostics-summary">
              <div>
                <span>阻塞</span>
                <strong>{diagnosticCounts.fail}</strong>
              </div>
              <div>
                <span>注意</span>
                <strong>{diagnosticCounts.warn}</strong>
              </div>
              <div>
                <span>总计</span>
                <strong>{diagnosticCounts.total}</strong>
              </div>
            </div>
            <div className="diagnostics-filters" aria-label="诊断筛选">
              {DIAGNOSTIC_FILTERS.map((filter) => (
                <button
                  type="button"
                  key={filter}
                  className={diagnosticFilter === filter ? "selected" : ""}
                  onClick={() => setDiagnosticFilter(filter)}
                >
                  {DIAGNOSTIC_TYPE_LABELS[filter]}
                </button>
              ))}
            </div>
            <div className="diagnostic-list">
              {filteredDiagnostics.length === 0 ? (
                <div className="diagnostic-empty">
                  <CheckCircle2 size={17} />
                  <div>
                    <strong>当前没有这类失败</strong>
                    <span>自动任务、队列和连接状态没有发现需要处理的项目。</span>
                  </div>
                </div>
              ) : (
                filteredDiagnostics.slice(0, 14).map((item) => {
                  const account = item.accountId
                    ? accounts.find((candidate) => candidate.id === item.accountId)
                    : null;
                  const profile = item.aiProfileId
                    ? aiProfiles.find((candidate) => candidate.id === item.aiProfileId)
                    : null;
                  const source = item.sourceId
                    ? automationSettings.collectSources.find(
                        (candidate) => candidate.id === item.sourceId,
                      )
                    : null;
                  const job = item.queueJobId
                    ? queueJobs.find((candidate) => candidate.id === item.queueJobId)
                    : null;
                  return (
                    <article className={`diagnostic-item ${item.severity}`} key={item.id}>
                      <div className="diagnostic-icon">
                        {item.severity === "fail" ? (
                          <AlertTriangle size={16} />
                        ) : (
                          <ListFilter size={16} />
                        )}
                      </div>
                      <div className="diagnostic-copy">
                        <div className="diagnostic-title">
                          <span>{DIAGNOSTIC_TYPE_LABELS[item.type]}</span>
                          <strong>{item.title}</strong>
                        </div>
                        <p>{item.detail}</p>
                        {item.createdAt ? <small>{formatTime(item.createdAt)}</small> : null}
                      </div>
                      <div className="diagnostic-actions">
                        {item.type === "preflight" ? (
                          <button
                            className="button"
                            type="button"
                            onClick={() => void runAutomationPreflight()}
                            disabled={busy === "automation-preflight"}
                          >
                            <ListFilter size={15} />
                            重跑预检
                          </button>
                        ) : null}
                        {account ? (
                          <button
                            className="button"
                            type="button"
                            onClick={() => testAccountConnection(account)}
                            disabled={busy === `account-test-${account.id}`}
                          >
                            {busy === `account-test-${account.id}` ? (
                              <Loader2 className="spin" size={15} />
                            ) : (
                              <ShieldCheck size={15} />
                            )}
                            测账号
                          </button>
                        ) : null}
                        {profile ? (
                          <button
                            className="button"
                            type="button"
                            onClick={() => testAiProfileConnection(profile)}
                            disabled={busy === `ai-test-${profile.id}`}
                          >
                            {busy === `ai-test-${profile.id}` ? (
                              <Loader2 className="spin" size={15} />
                            ) : (
                              <Bot size={15} />
                            )}
                            测 AI
                          </button>
                        ) : item.aiSlot ? (
                          <button
                            className="button"
                            type="button"
                            onClick={() => changeAiSlot(item.aiSlot!)}
                          >
                            <Bot size={15} />
                            去配置
                          </button>
                        ) : null}
                        {source ? (
                          <>
                            <button
                              className="button"
                              type="button"
                              onClick={() => void runCollectSource(source)}
                              disabled={busy === `source-run-${source.id}`}
                            >
                              {busy === `source-run-${source.id}` ? (
                                <Loader2 className="spin" size={15} />
                              ) : (
                                <Rss size={15} />
                              )}
                              重试源
                            </button>
                            <button
                              className="button"
                              type="button"
                              onClick={() => void resetCollectSourceHealth(source)}
                              disabled={busy === `source-reset-${source.id}`}
                            >
                              <ShieldCheck size={15} />
                              恢复
                            </button>
                          </>
                        ) : null}
                        {job ? (
                          <>
                            <button
                              className="button"
                              type="button"
                              onClick={() => retryQueueJobNow(job)}
                              disabled={busy === `queue-retry-${job.id}`}
                            >
                              {busy === `queue-retry-${job.id}` ? (
                                <Loader2 className="spin" size={15} />
                              ) : (
                                <RefreshCw size={15} />
                              )}
                              重试
                            </button>
                            <button
                              className="button"
                              type="button"
                              onClick={() => startEditQueueJob(job)}
                            >
                              <Edit3 size={15} />
                              编辑
                            </button>
                          </>
                        ) : null}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
	          </div>
	        </section>
	          </>
	        ) : null}

	        {activePage === "pipeline" ? (
	          <>
	        <section className="panel pipeline-panel">
          <div className="panel-header compact">
            <div>
              <h2>内容生产流水线</h2>
              <p>采集素材、生成改写/翻译/配图提示词，再进入多账号发布队列。</p>
            </div>
            <div className="workflow-summary">
              <span>{contentItems.length} 条素材</span>
              <span>{reviewItems.length} 条待审核</span>
              <span>{queueJobs.filter((job) => job.queueStatus === "ready").length} 条待发布</span>
            </div>
          </div>

          <div className="pipeline-grid">
            <section className="workflow-column">
              <div className="column-title">
                <Library size={16} />
                素材采集
              </div>
              <div className={`ai-inline-status ${collectorAiProfile ? "online" : ""}`}>
                <span className={`status-dot ${collectorAiProfile ? "online" : ""}`} />
                <span>采集筛选：{collectorAiProfile ? collectorAiProfile.model : "未设置"}</span>
              </div>
              <div className="collector-box">
                <label className="field-label">
                  网页 / RSS 链接
                  <input
                    className="input"
                    value={collectUrl}
                    onChange={(event) => setCollectUrl(event.target.value)}
                    placeholder="https://example.com/article 或 feed.xml"
                    spellCheck={false}
                  />
                </label>
                <div className="collector-actions">
                  <button
                    className="button"
                    type="button"
                    onClick={collectSingleUrl}
                    disabled={busy === "collect-url"}
                  >
                    {busy === "collect-url" ? (
                      <Loader2 className="spin" size={15} />
                    ) : (
                      <Globe2 size={15} />
                    )}
                    采集网页
                  </button>
                  <div className="rss-collector">
                    <input
                      className="input"
                      value={rssLimit}
                      onChange={(event) => setRssLimit(event.target.value)}
                      aria-label="RSS 入库条数"
                      inputMode="numeric"
                    />
                    <button
                      className="button"
                      type="button"
                      onClick={collectRssFeed}
                      disabled={busy === "collect-rss"}
                    >
                      {busy === "collect-rss" ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <Rss size={15} />
                      )}
                      采集 RSS
                    </button>
                  </div>
                </div>
                <button
                  className="button publish"
                  type="button"
                  onClick={runAiCollectScreen}
                  disabled={!selectedContent || busy === "ai-collect"}
                >
                  {busy === "ai-collect" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  AI 筛选当前素材
                </button>
              </div>
              <form className="material-form" onSubmit={saveMaterial}>
                <div className="mini-grid">
                  <input
                    className="input"
                    value={sourceType}
                    onChange={(event) => setSourceType(event.target.value)}
                    placeholder="来源类型"
                  />
                  <input
                    className="input"
                    value={sourceTags}
                    onChange={(event) => setSourceTags(event.target.value)}
                    placeholder="标签"
                  />
                </div>
                <input
                  className="input"
                  value={sourceTitle}
                  onChange={(event) => setSourceTitle(event.target.value)}
                  placeholder="素材标题"
                />
                <input
                  className="input"
                  value={sourceUrl}
                  onChange={(event) => setSourceUrl(event.target.value)}
                  placeholder="来源链接，可选"
                  spellCheck={false}
                />
                <textarea
                  className="material-input"
                  value={sourceText}
                  onChange={(event) => setSourceText(event.target.value)}
                  placeholder="粘贴热点、链接正文、RSS 摘要或人工整理的素材。后续可接采集器自动写入这里。"
                  rows={8}
                />
                <button className="button primary" type="submit">
                  <Plus size={15} />
                  保存到素材库
                </button>
              </form>

              <div className="material-toolbar">
                <div className="material-toolbar-head">
                  <div>
                    <strong>素材库</strong>
                    <span>
                      显示 {filteredContentItems.length}/{contentItems.length} 条 ·{" "}
                      {filteredMaterialKnowledgeStats.existing} 已沉淀 ·{" "}
                      {filteredMaterialKnowledgeStats.pending} 待沉淀
                    </span>
                  </div>
                  <div className="material-toolbar-actions">
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() => void refreshFilteredMaterialReports()}
                      disabled={
                        filteredContentItems.length === 0 ||
                        busy === "material-reports-refresh"
                      }
                    >
                      {busy === "material-reports-refresh" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <ShieldCheck size={14} />
                      )}
                      批量检测
                    </button>
                    <button
                      className="button compact-button publish"
                      type="button"
                      onClick={() => void batchCreateKnowledgeFromFilteredContent()}
                      disabled={
                        filteredMaterialKnowledgeStats.pending === 0 ||
                        busy === "knowledge-batch-from-content"
                      }
                    >
                      {busy === "knowledge-batch-from-content" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Library size={14} />
                      )}
                      批量沉淀
                    </button>
                    <button
                      className="button"
                      type="button"
                      onClick={() => {
                        setMaterialSearch("");
                        setMaterialStageFilter("all");
                        setMaterialPriorityFilter("all");
                        setMaterialDuplicateFilter("all");
                      }}
                      disabled={!hasMaterialFilters}
                    >
                      清除筛选
                    </button>
                  </div>
                </div>
                <input
                  className="input"
                  value={materialSearch}
                  onChange={(event) => setMaterialSearch(event.target.value)}
                  placeholder="搜索标题、正文、来源、标签"
                />
                <div className="material-filter-grid">
                  <select
                    className="input"
                    value={materialStageFilter}
                    onChange={(event) =>
                      setMaterialStageFilter(event.target.value as ContentFilterStage)
                    }
                    aria-label="素材阶段"
                  >
                    <option value="all">全部阶段</option>
                    <option value="collected">已采集</option>
                    <option value="rewriting">改写中</option>
                    <option value="translated">已翻译</option>
                    <option value="image">配图中</option>
                    <option value="queued">已入队</option>
                  </select>
                  <select
                    className="input"
                    value={materialPriorityFilter}
                    onChange={(event) =>
                      setMaterialPriorityFilter(event.target.value as ContentFilterPriority)
                    }
                    aria-label="素材评分"
                  >
                    <option value="all">全部评分</option>
                    <option value="high">高优先级</option>
                    <option value="medium">可观察</option>
                    <option value="low">低优先级</option>
                    <option value="unscored">未评分</option>
                  </select>
                  <select
                    className="input"
                    value={materialDuplicateFilter}
                    onChange={(event) =>
                      setMaterialDuplicateFilter(event.target.value as ContentFilterDuplicate)
                    }
                    aria-label="重复状态"
                  >
                    <option value="all">全部重复状态</option>
                    <option value="unique">无重复</option>
                    <option value="possible">疑似重复</option>
                    <option value="duplicate">高重复</option>
                    <option value="unchecked">未检测</option>
                  </select>
                </div>
                <div className="material-radar">
                  <div className="material-radar-grid">
                    <div className="material-radar-card">
                      <span>入库素材</span>
                      <strong>{materialRadar.total}</strong>
                      <small>
                        高 {materialRadar.high} · 中 {materialRadar.medium} · 低{" "}
                        {materialRadar.low}
                      </small>
                    </div>
                    <div className="material-radar-card good">
                      <span>可进入改写</span>
                      <strong>{materialRadar.ready}</strong>
                      <small>评分 ≥ {automationSettings.minPriorityScore} 且非高重复</small>
                    </div>
                    <div
                      className={`material-radar-card ${
                        materialRadar.duplicateRisk > 0 ? "warn" : ""
                      }`}
                    >
                      <span>重复风险</span>
                      <strong>{materialRadar.duplicateRisk}</strong>
                      <small>
                        高重复 {materialRadar.duplicate} · 疑似 {materialRadar.possible}
                      </small>
                    </div>
                    <div
                      className={`material-radar-card ${
                        materialRadar.unscored + materialRadar.uncheckedDuplicate > 0
                          ? "review"
                          : ""
                      }`}
                    >
                      <span>待检测</span>
                      <strong>
                        {materialRadar.unscored + materialRadar.uncheckedDuplicate}
                      </strong>
                      <small>
                        未评分 {materialRadar.unscored} · 未查重{" "}
                        {materialRadar.uncheckedDuplicate}
                      </small>
                    </div>
                  </div>
                  <div className="material-radar-stage">
                    {materialRadar.stageCounts.length === 0 ? (
                      <span>暂无阶段分布</span>
                    ) : (
                      materialRadar.stageCounts.map((item) => (
                        <span key={item.stage}>
                          {stageLabel(item.stage)} {item.count}
                        </span>
                      ))
                    )}
                  </div>
                  {materialRadar.topDuplicate ? (
                    <div className="material-radar-alert">
                      <AlertTriangle size={14} />
                      <div>
                        <strong>最高重复风险</strong>
                        <span>
                          {materialRadar.topDuplicate.sourceTitle} ·{" "}
                          {percentLabel(materialRadar.topDuplicate.duplicateReport?.score)}
                        </span>
                      </div>
                      <button
                        className="button compact-button"
                        type="button"
                        onClick={() => {
                          setMaterialDuplicateFilter(
                            materialRadar.topDuplicate?.duplicateReport?.status ===
                              "duplicate"
                              ? "duplicate"
                              : "possible",
                          );
                          setSelectedContentId(materialRadar.topDuplicate?.id ?? null);
                        }}
                      >
                        查看
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="material-list">
                {contentItems.length === 0 ? (
                  <div className="empty-mini">暂无素材。先粘贴一条热点或链接正文。</div>
                ) : filteredContentItems.length === 0 ? (
                  <div className="empty-mini">没有匹配当前筛选的素材。</div>
                ) : (
                  filteredContentItems.map((item) => {
                    const knowledgeBase = knowledgeByContentId.get(item.id);
                    return (
                      <article
                        className={`material-card ${selectedContentId === item.id ? "selected" : ""} ${
                          knowledgeBase ? "has-knowledge" : ""
                        }`}
                        key={item.id}
                      >
                        <button type="button" onClick={() => selectMaterial(item)}>
                          <span className="stage-chip">{stageLabel(item.stage)}</span>
                          {knowledgeBase ? <span className="knowledge-chip">已沉淀</span> : null}
                          <h3>{item.sourceTitle}</h3>
                          <PriorityBadge report={item.priorityReport} />
                          <DuplicateBadge report={item.duplicateReport} />
                          <p>
                            {item.sourceType} · {formatTime(item.createdAt)}
                          </p>
                        </button>
                        <button
                          className={`icon-button ${knowledgeBase ? "knowledge-ready" : ""}`}
                          type="button"
                          onClick={() =>
                            knowledgeBase
                              ? openKnowledgeForContent(item)
                              : void createKnowledgeFromContent(item)
                          }
                          disabled={busy === `knowledge-from-content-${item.id}`}
                          title={knowledgeBase ? "查看知识资料" : "沉淀为知识资料"}
                          aria-label={knowledgeBase ? "查看知识资料" : "沉淀为知识资料"}
                        >
                          {busy === `knowledge-from-content-${item.id}` ? (
                            <Loader2 className="spin" size={15} />
                          ) : (
                            <Library size={15} />
                          )}
                        </button>
                        <button
                          className="icon-button"
                          type="button"
                          onClick={() => void refreshPriorityReport(item)}
                          disabled={busy === `priority-${item.id}`}
                          title="重算素材评分"
                          aria-label="重算素材评分"
                        >
                          {busy === `priority-${item.id}` ? (
                            <Loader2 className="spin" size={15} />
                          ) : (
                            <ListFilter size={15} />
                          )}
                        </button>
                        <button
                          className="icon-button danger-icon"
                          type="button"
                          onClick={() => removeMaterial(item.id)}
                          title="删除素材"
                          aria-label="删除素材"
                        >
                          <Trash2 size={15} />
                        </button>
                      </article>
                    );
                  })
                )}
              </div>
            </section>

            <section className="workflow-column">
              <div className="column-title">
                <Wand2 size={16} />
                改写与翻译
              </div>
              <div className="selected-source">
                {selectedContent ? (
                  <>
                    <strong>{selectedContent.sourceTitle}</strong>
                    <span>{selectedContent.sourceText.slice(0, 150)}...</span>
                    {selectedContent.priorityReport ? (
                      <div className={`priority-detail ${selectedContent.priorityReport.status}`}>
                        <div>
                          <strong>{selectedContent.priorityReport.score}</strong>
                          <span>{PRIORITY_LABELS[selectedContent.priorityReport.status]}</span>
                        </div>
                        <small>
                          {selectedContent.priorityReport.checks
                            .map((check) => `${check.label} ${percentLabel(check.value)}`)
                            .join(" · ")}
                        </small>
                      </div>
                    ) : null}
                    {selectedContent.duplicateReport &&
                    selectedContent.duplicateReport.status !== "unique" ? (
                      <div className={`duplicate-detail ${selectedContent.duplicateReport.status}`}>
                        <div>
                          <strong>{percentLabel(selectedContent.duplicateReport.score)}</strong>
                          <span>{DUPLICATE_LABELS[selectedContent.duplicateReport.status]}</span>
                        </div>
                        <small>
                          {selectedContent.duplicateReport.matches
                            .map((match) => `${match.title} (${percentLabel(match.score)})`)
                            .join(" · ")}
                        </small>
                      </div>
                    ) : null}
                    <div className={`selected-source-knowledge ${selectedContentKnowledge ? "ready" : ""}`}>
                      <div>
                        <strong>{selectedContentKnowledge ? "已沉淀知识库" : "尚未沉淀知识库"}</strong>
                        <small>
                          {selectedContentKnowledge
                            ? `${selectedContentKnowledge.chunkCount} 个切片 · ${selectedContentKnowledge.tokenCount} tokens`
                            : "沉淀后可被 RAG 召回和 AI 创建文章引用"}
                        </small>
                      </div>
                      <button
                        className="button compact-button"
                        type="button"
                        onClick={() =>
                          selectedContentKnowledge
                            ? openKnowledgeForContent(selectedContent)
                            : void createKnowledgeFromContent(selectedContent)
                        }
                        disabled={busy === `knowledge-from-content-${selectedContent.id}`}
                      >
                        {busy === `knowledge-from-content-${selectedContent.id}` ? (
                          <Loader2 className="spin" size={14} />
                        ) : (
                          <Library size={14} />
                        )}
                        {selectedContentKnowledge ? "查看知识" : "沉淀知识"}
                      </button>
                    </div>
                  </>
                ) : (
                  <span>先从左侧选择一条素材。</span>
                )}
              </div>
              <div className={`ai-inline-status ${rewriteAiProfile ? "online" : ""}`}>
                <span className={`status-dot ${rewriteAiProfile ? "online" : ""}`} />
                <span>
                  改写：{rewriteAiProfile ? rewriteAiProfile.model : "未设置"} · 翻译：
                  {translateAiProfile ? translateAiProfile.model : "未设置"}
                </span>
              </div>
              <div className="skill-box">
                <label className="field-label">
                  Prompt Skill
                  <select
                    className="input"
                    value={selectedPromptSkillId}
                    onChange={(event) => setSelectedPromptSkillId(event.target.value)}
                  >
                    <option value="">默认内置提示词</option>
                    {promptSkills.map((skill) => (
                      <option value={skill.id} key={skill.id}>
                        {skill.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="skill-actions">
                  <input
                    className="input"
                    value={skillImportUrl}
                    onChange={(event) => setSkillImportUrl(event.target.value)}
                    placeholder="GitHub 仓库 / tree / raw / blob / 文本链接"
                    spellCheck={false}
                  />
                  <button
                    className="button"
                    type="button"
                    onClick={importPromptSkillFromUrl}
                    disabled={busy === "skill-import"}
                  >
                    <ExternalLink size={15} />
                    导入
                  </button>
                </div>
                <div className="skill-actions">
                  <label className="file-picker compact-file">
                    <Upload size={15} />
                    <span>上传 .md/.txt skill</span>
                    <input
                      type="file"
                      accept=".md,.txt,text/markdown,text/plain"
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        event.currentTarget.value = "";
                        void uploadPromptSkill(file);
                      }}
                    />
                  </label>
                  {selectedPromptSkillId ? (
                    <button
                      className="button danger"
                      type="button"
                      onClick={() => removePromptSkill(selectedPromptSkillId)}
                    >
                      <Trash2 size={15} />
                      删除 Skill
                    </button>
                  ) : null}
                </div>
                <div className="translation-options">
                  <span>翻译目标</span>
                  <select
                    className="input"
                    value={translationMode}
                    onChange={(event) =>
                      setTranslationMode(event.target.value as TranslationMode)
                    }
                    aria-label="翻译目标"
                  >
                    <option value="bilingual">中英双语发布</option>
                    <option value="zh_to_en">中文 → 英文终稿</option>
                    <option value="en_to_zh">英文 → 中文终稿</option>
                  </select>
                  <small>{translationModeHelp(translationMode, translationRounds)}</small>
                </div>
                <div className="translation-options">
                  <span>翻译轮次</span>
                  <div className="segmented three" aria-label="翻译轮次">
                    {[1, 2, 3].map((round) => (
                      <button
                        className={translationRounds === round ? "selected" : ""}
                        type="button"
                        key={round}
                        onClick={() => setTranslationRounds(round)}
                      >
                        {round} 轮
                      </button>
                    ))}
                  </div>
                  <small>2 轮用于回译校验，3 轮会回到目标语言做终稿。</small>
                </div>
              </div>
              <div className="prompt-actions">
                <button
                  className="button publish"
                  type="button"
                  onClick={runAiRewrite}
                  disabled={!selectedContent || busy === "ai-rewrite"}
                >
                  {busy === "ai-rewrite" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  AI 自动改写
                </button>
                <button className="button" type="button" onClick={generateRewritePrompt}>
                  <Sparkles size={15} />
                  生成改写提示词
                </button>
                <button className="button" type="button" onClick={applyOriginalAnalysisTemplate}>
                  <Bot size={15} />
                  填入原创模板
                </button>
                <button
                  className="button"
                  type="button"
                  onClick={runAiTranslate}
                  disabled={busy === "ai-translate"}
                >
                  {busy === "ai-translate" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Languages size={15} />
                  )}
                  AI 中英润色
                </button>
                <button className="button" type="button" onClick={generateTranslationPrompt}>
                  <Languages size={15} />
                  多轮翻译提示词
                </button>
              </div>
              <label className="field-label">
                改写提示词
                <textarea
                  className="prompt-box"
                  value={rewritePrompt}
                  onChange={(event) => setRewritePrompt(event.target.value)}
                  rows={7}
                />
              </label>
              <div className="prompt-actions">
                <button
                  className="button"
                  type="button"
                  onClick={() => copyText(rewritePrompt, "已复制改写提示词。")}
                  disabled={!rewritePrompt}
                >
                  <Clipboard size={15} />
                  复制改写提示词
                </button>
              </div>
              <label className="field-label">
                翻译提示词
                <textarea
                  className="prompt-box"
                  value={translationPrompt}
                  onChange={(event) => setTranslationPrompt(event.target.value)}
                  rows={6}
                />
              </label>
              {translationRunMeta ? (
                <div className="translation-round-panel" aria-label="翻译轮次结果">
                  <div className="translation-round-head">
                    <div>
                      <strong>翻译轮次结果</strong>
                      <span>
                        {TRANSLATION_MODE_LABELS[translationRunMeta.mode]} ·{" "}
                        {translationRunMeta.roundCount} 轮 ·{" "}
                        {formatTime(translationRunMeta.generatedAt)}
                      </span>
                    </div>
                    {translationFinalResult ? (
                      <button
                        className="button"
                        type="button"
                        onClick={() =>
                          applyTranslationCandidate(translationFinalResult, "翻译终稿")
                        }
                      >
                        <CheckCircle2 size={15} />
                        采纳终稿
                      </button>
                    ) : null}
                  </div>

                  {translationQualityCandidates.length > 0 ? (
                    <div className="translation-quality-panel" aria-label="翻译质量对比">
                      <div className="translation-quality-head">
                        <div>
                          <strong>质量对比</strong>
                          <span>自动比较漂移风险、事实保留、语言匹配、完整度和自然度。</span>
                        </div>
                      </div>
                      <div className="translation-quality-list">
                        {translationQualityCandidates.map((quality) => (
                          <article
                            className={`translation-quality-row ${quality.status} ${
                              quality.recommended ? "recommended" : ""
                            }`}
                            key={quality.id}
                          >
                            <div className="translation-quality-main">
                              <span className="stage-chip">
                                {quality.recommended ? "推荐" : quality.label}
                              </span>
                              <div>
                                <strong>{quality.title}</strong>
                                <small>
                                  {quality.label} · {quality.reason}
                                </small>
                              </div>
                            </div>
                            <div className="translation-quality-score">
                              <strong>{percentLabel(quality.score)}</strong>
                              <span>{QUALITY_LABELS[quality.status]}</span>
                            </div>
                            <div className="translation-quality-metrics">
                              {quality.metrics.map((metric) => (
                                <div
                                  className={`translation-quality-meter ${metric.status}`}
                                  key={`${quality.id}-${metric.id}`}
                                  title={metric.detail}
                                >
                                  <div>
                                    <span>{metric.label}</span>
                                    <strong>{percentLabel(metric.value)}</strong>
                                  </div>
                                  <div className="meter-track">
                                    <i
                                      style={{
                                        width: `${Math.max(4, Math.min(100, metric.value))}%`,
                                      }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                            <button
                              className={quality.recommended ? "button publish" : "button"}
                              type="button"
                              onClick={() =>
                                applyTranslationCandidate(
                                  quality.candidate,
                                  quality.recommended
                                    ? `推荐项「${quality.label}」`
                                    : quality.label,
                                )
                              }
                            >
                              <CheckCircle2 size={15} />
                              {quality.recommended ? "采纳推荐" : "采纳"}
                            </button>
                          </article>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {translationFinalResult ? (
                    <article className="translation-round-card final">
                      <div className="translation-round-card-head">
                        <span className="stage-chip">终稿</span>
                        <strong>{translationFinalResult.title}</strong>
                      </div>
                      <p>{previewText(translationFinalResult.body, 520)}</p>
                      {translationFinalResult.notes.length > 0 ? (
                        <div className="translation-notes">
                          {translationFinalResult.notes.map((note, index) => (
                            <span key={`${index}-${note}`}>{note}</span>
                          ))}
                        </div>
                      ) : (
                        <small>未返回额外语义漂移提示。</small>
                      )}
                    </article>
                  ) : null}

                  {translationRoundResults.length > 0 ? (
                    <div className="translation-round-list">
                      {translationRoundResults.map((round) => (
                        <article className="translation-round-card" key={round.round}>
                          <div className="translation-round-card-head">
                            <span className="stage-chip">第 {round.round} 轮</span>
                            <div>
                              <strong>{round.label}</strong>
                              <small>{round.title}</small>
                            </div>
                          </div>
                          <p>{previewText(round.bodyPreview || round.body, 460)}</p>
                          {round.notes.length > 0 ? (
                            <div className="translation-notes">
                              {round.notes.map((note, index) => (
                                <span key={`${round.round}-${index}-${note}`}>{note}</span>
                              ))}
                            </div>
                          ) : (
                            <small>本轮没有额外风险提示。</small>
                          )}
                          <div className="translation-round-actions">
                            <button
                              className="button"
                              type="button"
                              onClick={() =>
                                applyTranslationCandidate(round, `第 ${round.round} 轮`)
                              }
                            >
                              <CheckCircle2 size={15} />
                              采纳此轮
                            </button>
                            <button
                              className="button"
                              type="button"
                              onClick={() =>
                                copyText(round.body, `已复制第 ${round.round} 轮正文。`)
                              }
                            >
                              <Clipboard size={15} />
                              复制正文
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-mini">这次是单轮直出，只有终稿结果。</div>
                  )}
                </div>
              ) : null}
            </section>

            <section className="workflow-column">
              <div className="column-title">
                <Image size={16} />
                图片与封面
              </div>
              <div className={`ai-inline-status ${imageAiProfile ? "online" : ""}`}>
                <span className={`status-dot ${imageAiProfile ? "online" : ""}`} />
                <span>图片封面：{imageAiProfile ? imageAiProfile.model : "未设置"}</span>
              </div>
              <div className="prompt-actions">
                <button
                  className="button publish"
                  type="button"
                  onClick={runAiImagePrompt}
                  disabled={busy === "ai-image"}
                >
                  {busy === "ai-image" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  AI 封面提示词
                </button>
                <button
                  className="button publish"
                  type="button"
                  onClick={runAiGenerateCover}
                  disabled={busy === "ai-cover-generate"}
                >
                  {busy === "ai-cover-generate" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Image size={15} />
                  )}
                  AI 生成封面图
                </button>
                <button className="button" type="button" onClick={generateImagePrompt}>
                  <Sparkles size={15} />
                  本地封面提示词
                </button>
              </div>
              <textarea
                className="prompt-box image-prompt-box"
                value={imagePrompt}
                onChange={(event) => setImagePrompt(event.target.value)}
                placeholder="这里会生成给 DALL·E / SD / Runway 使用的封面提示词。生成图片后，在下方编辑器选择文件并上传。"
                rows={10}
              />
              <div className="prompt-actions">
                <button
                  className="button"
                  type="button"
                  onClick={() => copyText(imagePrompt, "已复制封面提示词。")}
                  disabled={!imagePrompt}
                >
                  <Clipboard size={15} />
                  复制图片提示词
                </button>
              </div>
              <div className="tip-box">
                <strong>当前策略</strong>
                <span>图片生成在外部模型完成；本工具负责提示词、上传、绑定和孤儿封面清理。</span>
              </div>
            </section>

            <section className="workflow-column">
              <div className="column-title">
                <CalendarClock size={16} />
                多账号发布队列
              </div>
              <div className={`ai-inline-status ${publisherAiProfile ? "online" : ""}`}>
                <span className={`status-dot ${publisherAiProfile ? "online" : ""}`} />
                <span>发布排队：{publisherAiProfile ? publisherAiProfile.model : "未设置"}</span>
              </div>
              <div className="queue-toolbar">
                <button
                  className="button"
                  type="button"
                  onClick={runAiPublishPlan}
                  disabled={busy === "ai-publish-plan"}
                >
                  {busy === "ai-publish-plan" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  AI 发布排队建议
                </button>
                <label className="field-label queue-channel-field">
                  分发渠道
                  <select
                    className="input"
                    value={queueChannelId}
                    onChange={(event) => setQueueChannelId(event.target.value)}
                  >
                    {queueChannelOptions.map((channel) => (
                      <option value={channel.id} key={channel.id || "implicit-gainbrief"}>
                        {channel.name} · {distributionChannelTypeLabel(channel.type)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={autoAssignAccount}
                    onChange={(event) => setAutoAssignAccount(event.target.checked)}
                    disabled={!selectedQueueChannelNeedsAccount}
                  />
                  账号池自动分配
                </label>
                <label className="field-label queue-group-field">
                  目标分组
                  <input
                    className="input"
                    value={queueAccountGroup}
                    onChange={(event) => setQueueAccountGroup(event.target.value)}
                    placeholder="留空=全部账号"
                    list="account-groups"
                    disabled={!autoAssignAccount || !selectedQueueChannelNeedsAccount}
                  />
                </label>
                <datalist id="account-groups">
                  {accountGroups.map((group) => (
                    <option value={group} key={group} />
                  ))}
                </datalist>
                <label className="field-label queue-schedule-field">
                  最早发布
                  <input
                    className="input"
                    type="datetime-local"
                    value={queueScheduledAt}
                    onChange={(event) => setQueueScheduledAt(event.target.value)}
                  />
                </label>
                <button
                  className="button"
                  type="button"
                  onClick={() =>
                    setQueueScheduledAt(
                      toDatetimeLocalValue(new Date(Date.now() + 30 * 60_000).toISOString()),
                    )
                  }
                >
                  30分钟后
                </button>
                <button
                  className="button"
                  type="button"
                  onClick={() => setQueueScheduledAt("")}
                  disabled={!queueScheduledAt}
                >
                  清空排期
                </button>
                <button className="button primary" type="button" onClick={enqueueCurrentPost}>
                  <Plus size={15} />
                  当前文章入队
                </button>
                <button
                  className="button"
                  type="button"
                  onClick={() => void loadQueuePreview()}
                  disabled={busy === "queue-preview"}
                >
                  {busy === "queue-preview" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <ListFilter size={15} />
                  )}
                  发布预演
                </button>
                <button
                  className="button"
                  type="button"
                  onClick={() => void loadQueueValidation()}
                  disabled={busy === "queue-validation"}
                >
                  {busy === "queue-validation" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <ShieldCheck size={15} />
                  )}
                  队列体检
                </button>
                <button className="button publish" type="button" onClick={publishNextQueueJob}>
                  <Send size={15} />
                  发布下一条
                </button>
              </div>
              <div className="distribution-strategy-panel">
                <div className="distribution-strategy-head">
                  <div>
                    <strong>分发策略预设</strong>
                    <span>
                      {distributionStrategySummary.active} 个启用 · 覆盖{" "}
                      {distributionStrategySummary.uniqueChannels} 个渠道
                    </span>
                  </div>
                  <button
                    className="button compact-button"
                    type="button"
                    onClick={() => void loadDistributionStrategies()}
                    disabled={busy === "distribution-strategies-load"}
                  >
                    {busy === "distribution-strategies-load" ? (
                      <Loader2 className="spin" size={14} />
                    ) : (
                      <RefreshCw size={14} />
                    )}
                    刷新
                  </button>
                </div>
                <div className="distribution-strategy-picker">
                  <label className="field-label">
                    当前策略
                    <select
                      className="input"
                      value={selectedDistributionStrategy?.id ?? ""}
                      onChange={(event) =>
                        setSelectedDistributionStrategyId(event.target.value)
                      }
                    >
                      {activeDistributionStrategies.length === 0 ? (
                        <option value="">暂无启用策略</option>
                      ) : (
                        activeDistributionStrategies.map((strategy) => (
                          <option value={strategy.id} key={strategy.id}>
                            {strategy.name} · {strategy.channelIds.length} 渠道
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <button
                    className="button"
                    type="button"
                    onClick={() => void previewCurrentPostWithStrategy()}
                    disabled={!selectedDistributionStrategy || busy === "enqueue-batch-preview"}
                  >
                    {busy === "enqueue-batch-preview" ? (
                      <Loader2 className="spin" size={15} />
                    ) : (
                      <ListFilter size={15} />
                    )}
                    预演策略
                  </button>
                  <button
                    className="button primary"
                    type="button"
                    onClick={() => void enqueueCurrentPostWithStrategy()}
                    disabled={!selectedDistributionStrategy || busy === "enqueue-batch"}
                  >
                    {busy === "enqueue-batch" ? (
                      <Loader2 className="spin" size={15} />
                    ) : (
                      <Plus size={15} />
                    )}
                    按策略批量入队
                  </button>
                </div>
                {selectedDistributionStrategy ? (
                  <div className="distribution-strategy-current">
                    <div>
                      <strong>{selectedDistributionStrategy.name}</strong>
                      <span>
                        默认 {statusLabel(selectedDistributionStrategy.defaultPostStatus)} · #
                        {selectedDistributionStrategy.defaultSpaceSlug} · 间隔{" "}
                        {selectedDistributionStrategy.perChannelSpacingMinutes} 分钟
                      </span>
                    </div>
                    <div className="distribution-strategy-targets">
                      {selectedDistributionStrategy.targets.map((target) => (
                        <span
                          className={target.readiness.ready ? "" : "blocked"}
                          key={target.channelId || "implicit-gainbrief"}
                        >
                          {target.channel?.name || target.channelId || "Gainbrief API"}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                <DistributionStrategyPreviewPanel
                  preview={queueBatchPreview}
                  onEnqueueUsable={() =>
                    void enqueueCurrentPostWithStrategy({ skipBlocked: true })
                  }
                  onFix={handleStrategyPreviewFix}
                  busy={busy === "enqueue-batch-skip"}
                />
                <form
                  className="distribution-strategy-create"
                  onSubmit={createDistributionStrategy}
                >
                  <label className="field-label">
                    策略名称
                    <input
                      className="input"
                      value={newStrategyName}
                      onChange={(event) => setNewStrategyName(event.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    状态
                    <select
                      className="input"
                      value={newStrategyStatus}
                      onChange={(event) =>
                        setNewStrategyStatus(
                          event.target.value as DistributionStrategyStatus,
                        )
                      }
                    >
                      <option value="active">启用</option>
                      <option value="draft">草稿</option>
                      <option value="paused">暂停</option>
                    </select>
                  </label>
                  <label className="field-label">
                    默认空间
                    <input
                      className="input"
                      value={newStrategySpace}
                      onChange={(event) => setNewStrategySpace(event.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    默认状态
                    <select
                      className="input"
                      value={newStrategyPostStatus}
                      onChange={(event) =>
                        setNewStrategyPostStatus(event.target.value as Status)
                      }
                    >
                      <option value="draft">草稿</option>
                      <option value="published">直接发布</option>
                    </select>
                  </label>
                  <label className="field-label">
                    起始延迟分钟
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={newStrategyStartDelay}
                      onChange={(event) => setNewStrategyStartDelay(event.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    渠道间隔分钟
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={newStrategySpacing}
                      onChange={(event) => setNewStrategySpacing(event.target.value)}
                    />
                  </label>
                  <label className="field-label strategy-description-field">
                    说明
                    <input
                      className="input"
                      value={newStrategyDescription}
                      onChange={(event) =>
                        setNewStrategyDescription(event.target.value)
                      }
                    />
                  </label>
                  <label className="field-label">
                    Gainbrief 分组
                    <input
                      className="input"
                      value={newStrategyAccountGroup}
                      onChange={(event) =>
                        setNewStrategyAccountGroup(event.target.value)
                      }
                      list="account-groups"
                    />
                  </label>
                  <div className="strategy-channel-picker">
                    {queueChannelOptions.map((channel) => (
                      <label key={channel.id || "implicit-gainbrief"}>
                        <input
                          type="checkbox"
                          checked={newStrategyChannelIds.includes(channel.id)}
                          onChange={(event) =>
                            toggleNewStrategyChannel(channel.id, event.target.checked)
                          }
                        />
                        <span>
                          {channel.name} · {distributionChannelTypeLabel(channel.type)}
                        </span>
                      </label>
                    ))}
                  </div>
                  <button
                    className="button compact-button publish"
                    type="submit"
                    disabled={busy === "distribution-strategy-create"}
                  >
                    {busy === "distribution-strategy-create" ? (
                      <Loader2 className="spin" size={14} />
                    ) : (
                      <Save size={14} />
                    )}
                    保存策略
                  </button>
                </form>
                {distributionStrategies.length > 0 ? (
                  <div className="distribution-strategy-list">
                    {distributionStrategies.slice(0, 4).map((strategy) => (
                      <article className="distribution-strategy-row" key={strategy.id}>
                        <div>
                          <strong>{strategy.name}</strong>
                          <span>
                            {distributionStrategyStatusLabel(strategy.status)} ·{" "}
                            {strategy.channelIds.length} 渠道 ·{" "}
                            {strategy.perChannelSpacingMinutes} 分钟间隔
                          </span>
                        </div>
                        <div className="distribution-strategy-row-actions">
                          <select
                            className="input task-status-select"
                            value={strategy.status}
                            onChange={(event) =>
                              void updateDistributionStrategy(strategy, {
                                status: event.target.value as DistributionStrategyStatus,
                              })
                            }
                          >
                            <option value="active">启用</option>
                            <option value="draft">草稿</option>
                            <option value="paused">暂停</option>
                          </select>
                          <button
                            className="icon-button danger-icon"
                            type="button"
                            onClick={() => void deleteDistributionStrategy(strategy)}
                            title="删除策略"
                            aria-label="删除策略"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="queue-pacing-panel">
                <div className="queue-pacing-head">
                  <div>
                    <strong>队列发布节奏控制</strong>
                    <span>按账号轮换、冷却、额度和发布间隔预估下一批执行顺序。</span>
                  </div>
                  <div className="queue-pacing-actions">
                    <button
                      className="button compact-button publish"
                      type="button"
                      onClick={() => void saveQueuePacingSettings()}
                      disabled={busy === "automation-save" || busy === "queue-preview"}
                    >
                      {busy === "automation-save" || busy === "queue-preview" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Save size={14} />
                      )}
                      保存并预演
                    </button>
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() => void reflowQueueSchedule()}
                      disabled={
                        queueJobs.length === 0 ||
                        busy === "automation-save" ||
                        busy === "queue-reflow"
                      }
                    >
                      {busy === "queue-reflow" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      重排已有
                    </button>
                  </div>
                </div>
                <div className="queue-pacing-controls">
                  <label className="field-label">
                    每轮发布数
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={20}
                      value={automationSettings.publishBatchSize}
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          publishBatchSize: Number(event.target.value) || 1,
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    发布间隔分钟
                    <input
                      className="input"
                      type="number"
                      min={0}
                      max={1440}
                      value={automationSettings.publishSpacingMinutes}
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          publishSpacingMinutes: Number(event.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <div className="queue-pacing-note">
                    新入队任务未指定“最早发布”时，会按这个间隔自动后排；已有任务会保留各自排期。
                  </div>
                </div>
                <div className="queue-pacing-summary">
                  <div>
                    <span>候选任务</span>
                    <strong>{queuePacingPlan.dueNow}/{queuePacingPlan.candidates}</strong>
                  </div>
                  <div>
                    <span>可用账号</span>
                    <strong>{queuePacingPlan.availableAccounts}</strong>
                  </div>
                  <div>
                    <span>剩余额度</span>
                    <strong>{queuePacingPlan.remainingQuota}</strong>
                  </div>
                  <div>
                    <span>预计收尾</span>
                    <strong>
                      {queuePacingPlan.finishAt
                        ? durationLabel(
                            scheduleNow,
                            isoMs(queuePacingPlan.finishAt) ?? scheduleNow,
                          )
                      : "暂无"}
                    </strong>
                  </div>
                </div>
                {queueRotationOverview ? (
                  <div className="queue-rotation-overview">
                    <div className="queue-rotation-head">
                      <div>
                        <strong>
                          第 {queueRotationOverview.currentRound} 轮账号轮换
                        </strong>
                        <span>
                          {queueRotationOverview.group
                            ? `分组 ${queueRotationOverview.group} · `
                            : ""}
                          已完成 {queueRotationOverview.completed}/
                          {queueRotationOverview.total || queueRotationOverview.rows.length}
                          {queueRotationOverview.nextLabel
                            ? ` · 下一位 ${queueRotationOverview.nextLabel}`
                            : " · 暂无可用下一位"}
                        </span>
                      </div>
                    </div>
                    <div className="queue-rotation-track">
                      {queueRotationOverview.rows.length === 0 ? (
                        <div className="empty-mini">暂无账号池。添加 Gainbrief token 后会显示轮换回合。</div>
                      ) : (
                        queueRotationOverview.rows.map((item) => (
                          <div
                            className={`queue-rotation-node ${item.state}`}
                            key={item.id}
                          >
                            <span>
                              {item.state === "next"
                                ? "下一位"
                                : item.state === "done"
                                  ? "已发"
                                  : item.state === "blocked"
                                    ? "跳过"
                                    : "待发"}
                            </span>
                            <strong>{item.label}</strong>
                            <small>
                              {item.detail} · {item.usedToday}/{item.dailyLimit}
                              {item.group ? ` · ${item.group}` : ""}
                            </small>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : null}
                <div className="queue-pacing-list">
                  {queuePacingPlan.items.length === 0 ? (
                    <div className="empty-mini">暂无可排期的队列任务。</div>
                  ) : (
                    queuePacingPlan.items.map((item, index) => (
                      <div
                        className={`queue-pacing-row ${item.status}`}
                        key={`${item.job.id}-${index}`}
                      >
                        <span>{item.status === "blocked" ? "阻塞" : `#${index + 1}`}</span>
                        <div>
                          <strong>{item.job.title || "未命名任务"}</strong>
                          <small>
                            {item.plannedAt
                              ? `${formatTime(item.plannedAt)} · ${
                                  item.accountLabel
                                } · 账号第 ${item.accountRound ?? "-"} 轮`
                              : item.message}
                          </small>
                          <small>
                            {item.plannedAt
                              ? `执行第 ${item.executionRound} 轮 · 批内 ${item.slot}/${
                                  queuePacingPlan.batchSize
                                } · ${item.message}`
                              : item.job.accountGroup
                                ? `目标分组：${item.job.accountGroup}`
                                : "需要先修复账号、额度或队列配置"}
                          </small>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div className="account-calendar-panel">
                <div className="account-calendar-head">
                  <div>
                    <strong>账号发布日历</strong>
                    <span>
                      今天已发布 + 下一批预计发布；用于检查账号轮换和节奏冲突。
                    </span>
                  </div>
                  <div className="account-calendar-stats">
                    <span>
                      下次：
                      {accountPublishCalendar.nextAt
                        ? formatTime(accountPublishCalendar.nextAt)
                        : "暂无"}
                    </span>
                    <span>{accountPublishCalendar.totalSlots} 个日历项</span>
                    <span
                      className={
                        accountPublishCalendar.conflicts.some(
                          (conflict) => conflict.severity === "error",
                        )
                          ? "error"
                          : accountPublishCalendar.conflicts.length > 0
                            ? "warn"
                            : "ok"
                      }
                    >
                      {accountPublishCalendar.conflicts.length} 个提醒
                    </span>
                  </div>
                </div>
                <div className="account-calendar-grid">
                  {accountPublishCalendar.rows.length === 0 ? (
                    <div className="empty-mini">暂无账号，添加 token 后会显示发布日历。</div>
                  ) : (
                    accountPublishCalendar.rows.map((row) => (
                      <article className="account-calendar-card" key={row.account.id}>
                        <div className="account-calendar-card-head">
                          <div>
                            <strong>{row.account.label}</strong>
                            <span>{row.account.group || "未分组"}</span>
                          </div>
                          <span
                            className={
                              row.usage?.available || row.slots.length > 0 ? "ok" : "muted"
                            }
                          >
                            {row.usage
                              ? `${row.usage.usedToday}/${row.usage.dailyLimit}`
                              : "0/0"}
                          </span>
                        </div>
                        <div className="account-calendar-slots">
                          {row.slots.length === 0 ? (
                            <div className="empty-mini">今天暂无发布安排。</div>
                          ) : (
                            row.slots.map((slot) => (
                              <div
                                className={`account-calendar-slot ${slot.tone}`}
                                key={slot.id}
                              >
                                <time>{formatTime(slot.at)}</time>
                                <div>
                                  <strong>{slot.title}</strong>
                                  <small>{slot.meta}</small>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </article>
                    ))
                  )}
                </div>
                <div className="queue-conflict-panel">
                  <div className="mini-title">
                    节奏冲突提醒
                    <span>
                      {
                        accountPublishCalendar.conflicts.filter(
                          (conflict) => conflict.severity === "error",
                        ).length
                      }{" "}
                      阻塞 ·{" "}
                      {
                        accountPublishCalendar.conflicts.filter(
                          (conflict) => conflict.severity === "warn",
                        ).length
                      }{" "}
                      提醒
                    </span>
                  </div>
                  {accountPublishCalendar.conflicts.length === 0 ? (
                    <div className="empty-mini">暂无节奏冲突。</div>
                  ) : (
                    <div className="queue-conflict-list">
                      {accountPublishCalendar.conflicts.map((conflict) => (
                        <div
                          className={`queue-conflict-row ${conflict.severity}`}
                          key={conflict.id}
                        >
                          <span>
                            {conflict.severity === "error" ? (
                              <AlertTriangle size={13} />
                            ) : (
                              <CalendarClock size={13} />
                            )}
                          </span>
                          <div>
                            <strong>{conflict.title}</strong>
                            <small>{conflict.detail}</small>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="usage-strip">
                {accountUsage.length === 0 ? (
                  <span>暂无账号额度数据</span>
                ) : (
                  <>
                    <span className={`next ${nextRotationUsage ? "" : "exhausted"}`}>
                      下一位：
                      {nextRotationUsage
                        ? `${nextRotationUsage.account.label} · 第 ${
                            nextRotationUsage.rotationRound ??
                            nextRotationUsage.usedToday + 1
                          } 轮`
                        : "暂无可用账号"}
                    </span>
                    {accountUsage.map((item) => (
                      <span className={item.available ? "" : "exhausted"} key={item.account.id}>
                        {item.account.label}: 第 {item.rotationRound ?? item.usedToday + 1} 轮 ·{" "}
                        {item.usedToday}/{item.dailyLimit}
                        {item.enabled === false ? " · 停用" : ""}
                        {item.coolingDown && item.cooldownUntil
                          ? ` · 冷却到 ${formatTime(item.cooldownUntil)}`
                          : ""}
                        {accountHealthText(item.health) ? ` · ${accountHealthText(item.health)}` : ""}
                      </span>
                    ))}
                  </>
                )}
              </div>
              {queuePreview ? (
                <div className="queue-preview">
                  <div className="mini-title">
                    发布预演
                    <span>{formatTime(queuePreview.generatedAt)}</span>
                  </div>
                  {queuePreview.plan.length === 0 ? (
                    <div className="empty-mini">没有到点可发布的队列任务。</div>
                  ) : (
                    queuePreview.plan.map((item, index) => (
                      <div className={`queue-preview-row ${item.status}`} key={item.job.id}>
                        <span>{index + 1}</span>
                        <div>
                          <strong>{item.job.title}</strong>
                          <small>
                            {queueChannelLabel(item.job)} ·{" "}
                            {item.account
                              ? `${item.account.label} · 第 ${item.round ?? 1} 轮`
                              : item.message}
                            {item.job.accountGroup ? ` · ${item.job.accountGroup}` : ""}
                          </small>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
              {queueValidation ? (
                <div className={`queue-preview queue-validation ${queueValidation.status}`}>
                  <div className="mini-title">
                    队列体检
                    <div className="mini-title-actions">
                      {queueRepairStats.repairable > 0 ? (
                        <button
                          className="button compact-button publish"
                          type="button"
                          onClick={() => void repairQueueBatch()}
                          disabled={busy === "queue-repair-batch"}
                        >
                          {busy === "queue-repair-batch" ? (
                            <Loader2 className="spin" size={14} />
                          ) : (
                            <Wand2 size={14} />
                          )}
                          一键修复
                        </button>
                      ) : null}
                      {queueValidation.issues.some((issue) =>
                        ["missing_space", "invalid_space"].includes(issue.code),
                      ) ? (
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={() => void repairQueueSpaces()}
                          disabled={busy === "queue-repair-spaces"}
                        >
                          {busy === "queue-repair-spaces" ? (
                            <Loader2 className="spin" size={14} />
                          ) : (
                            <Wand2 size={14} />
                          )}
                          修复空间
                        </button>
                      ) : null}
                      {queueValidation.issues.some(
                        (issue) => issue.code === "attempts_exhausted",
                      ) ? (
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={() => void repairQueueAttempts()}
                          disabled={busy === "queue-repair-attempts"}
                        >
                          {busy === "queue-repair-attempts" ? (
                            <Loader2 className="spin" size={14} />
                          ) : (
                            <RefreshCw size={14} />
                          )}
                          重置重试
                        </button>
                      ) : null}
                      {queueValidation.issues.some(
                        (issue) => issue.code === "account_blocked",
                      ) ? (
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={() => void repairQueueAccounts()}
                          disabled={busy === "queue-repair-accounts"}
                        >
                          {busy === "queue-repair-accounts" ? (
                            <Loader2 className="spin" size={14} />
                          ) : (
                            <RefreshCw size={14} />
                          )}
                          修复账号
                        </button>
                      ) : null}
                      {queueValidation.issues.some(
                        (issue) => issue.code === "missing_cover",
                      ) ? (
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={() => void repairQueueCovers()}
                          disabled={busy === "queue-repair-covers"}
                        >
                          {busy === "queue-repair-covers" ? (
                            <Loader2 className="spin" size={14} />
                          ) : (
                            <FileText size={14} />
                          )}
                          缺封面转草稿
                        </button>
                      ) : null}
                      {queueValidation.issues.some(
                        (issue) =>
                          issue.code === "knowledge_citations_invalid" ||
                          issue.code === "knowledge_citations_narrow",
                      ) ? (
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={() => void repairQueueCitations()}
                          disabled={busy === "queue-repair-citations"}
                        >
                          {busy === "queue-repair-citations" ? (
                            <Loader2 className="spin" size={14} />
                          ) : (
                            <Library size={14} />
                          )}
                          补齐引用
                        </button>
                      ) : null}
                      <span>
                        {queueValidation.counts.errors} 错误 ·{" "}
                        {queueValidation.counts.warnings} 提醒 ·{" "}
                        {formatTime(queueValidation.generatedAt)}
                      </span>
                    </div>
                  </div>
                  {queueValidation.issues.length > 0 ? (
                    <div className="queue-repair-strip" aria-label="队列批量修复统计">
                      <div className={queueRepairStats.spaces > 0 ? "active" : ""}>
                        <strong>{queueRepairStats.spaces}</strong>
                        <span>space 错误</span>
                      </div>
                      <div className={queueRepairStats.accounts > 0 ? "active" : ""}>
                        <strong>{queueRepairStats.accounts}</strong>
                        <span>账号不可用</span>
                      </div>
                      <div className={queueRepairStats.attempts > 0 ? "active" : ""}>
                        <strong>{queueRepairStats.attempts}</strong>
                        <span>重试超限</span>
                      </div>
                      <div className={queueRepairStats.covers > 0 ? "active" : ""}>
                        <strong>{queueRepairStats.covers}</strong>
                        <span>缺封面</span>
                      </div>
                      <div className={queueRepairStats.citations > 0 ? "active" : ""}>
                        <strong>{queueRepairStats.citations}</strong>
                        <span>引用失效</span>
                      </div>
                      <div className={queueRepairStats.structural > 0 ? "blocked" : ""}>
                        <strong>{queueRepairStats.structural}</strong>
                        <span>需手动编辑</span>
                      </div>
                    </div>
                  ) : null}
                  {queueRepairAudit ? (
                    <div className={`queue-repair-audit ${queueRepairAudit.kind}`}>
                      <div className="mini-title">
                        最近修复结果
                        <span>
                          {queueRepairAudit.label} · {formatTime(queueRepairAudit.generatedAt)}
                        </span>
                      </div>
                      {queueRepairAudit.repaired.length === 0 &&
                      queueRepairAudit.skipped.length === 0 ? (
                        <div className="empty-mini">本次没有可自动修复的队列项。</div>
                      ) : (
                        <div className="queue-repair-audit-list">
                          {queueRepairAudit.repaired.map((item, index) => (
                            <div className="queue-repair-audit-row fixed" key={`fixed-${index}`}>
                              <span>{item.group}</span>
                              <div>
                                <strong>{item.title}</strong>
                                <small>{item.message}</small>
                                {item.before?.length || item.after?.length ? (
                                  <div className="queue-repair-diff">
                                    <div>
                                      <span>修复前</span>
                                      {(item.before ?? []).slice(0, 3).map((citation, citationIndex) => (
                                        <em key={`before-${citationIndex}`}>
                                          {citation.label} · {citation.health}
                                        </em>
                                      ))}
                                    </div>
                                    <div>
                                      <span>修复后</span>
                                      {(item.after ?? []).slice(0, 3).map((citation, citationIndex) => (
                                        <em key={`after-${citationIndex}`}>
                                          {citation.label} · {citation.score}/100
                                        </em>
                                      ))}
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          ))}
                          {queueRepairAudit.skipped.map((item, index) => (
                            <div className="queue-repair-audit-row skipped" key={`skipped-${index}`}>
                              <span>跳过</span>
                              <div>
                                <strong>{item.title}</strong>
                                <small>
                                  {item.group} · {item.reason}
                                </small>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                  {queueValidation.issues.length === 0 ? (
                    <div className="empty-mini">
                      已检查 {queueValidation.counts.checked} 个待发布任务，未发现阻塞项。
                    </div>
                  ) : (
                    queueValidation.issues.map((issue, index) => (
                      <div
                        className={`queue-preview-row ${issue.severity}`}
                        key={`${issue.job.id}-${issue.code}-${index}`}
                      >
                        <span>{issue.severity === "error" ? "!" : "i"}</span>
                        <div>
                          <strong>
                            {issue.label} · {issue.job.title || "未命名任务"}
                          </strong>
                          <small>
                            {issue.message}
                            {issue.account ? ` · ${issue.account.label}` : ""}
                          </small>
                        </div>
                      </div>
                    ))
                  )}
	                </div>
	              ) : null}
	              {queueDistributionMatrix ? (
	                <div className="queue-preview distribution-matrix-panel">
	                  <div className="mini-title">
	                    批量分发视图
	                    <div className="mini-title-actions">
	                      <span>{formatTime(queueDistributionMatrix.generatedAt)}</span>
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => void loadQueueDistributionMatrix()}
	                        disabled={busy === "queue-distribution-load"}
	                      >
	                        {busy === "queue-distribution-load" ? (
	                          <Loader2 className="spin" size={14} />
	                        ) : (
	                          <RefreshCw size={14} />
	                        )}
	                        刷新
	                      </button>
	                    </div>
	                  </div>
	                  <div className="channel-capability-summary distribution-summary">
	                    <div>
	                      <span>渠道</span>
	                      <strong>{queueDistributionSummary.channels}</strong>
	                    </div>
	                    <div>
	                      <span>启用</span>
	                      <strong>{queueDistributionSummary.activeChannels}</strong>
	                    </div>
	                    <div>
	                      <span>队列</span>
	                      <strong>{queueDistributionSummary.totalJobs}</strong>
	                    </div>
	                    <div>
	                      <span>到点</span>
	                      <strong>{queueDistributionSummary.dueJobs}</strong>
	                    </div>
	                    <div>
	                      <span>阻塞</span>
	                      <strong>{queueDistributionSummary.blockedJobs}</strong>
	                    </div>
	                    <div>
	                      <span>已发布</span>
	                      <strong>{queueDistributionSummary.publishedJobs}</strong>
	                    </div>
	                  </div>
	                  {visibleQueueDistributionRows.length === 0 ? (
	                    <div className="empty-mini">暂无分发队列数据。</div>
	                  ) : (
	                    <div className="distribution-matrix-list">
	                      {visibleQueueDistributionRows.map((row) => (
	                        <article
	                          className={`distribution-matrix-row ${
	                            row.readiness.ready && row.blockers.length === 0
	                              ? "ready"
	                              : "blocked"
	                          }`}
	                          key={row.key}
	                        >
	                          <div className="distribution-matrix-main">
	                            <div className="task-card-meta">
	                              <span>{distributionChannelTypeLabel(row.channel.type)}</span>
	                              <span>{distributionChannelStatusLabel(row.channel.status)}</span>
	                              <span>{readinessLabel(row.readiness)}</span>
	                              {row.implicit ? <span>内置</span> : null}
	                            </div>
	                            <strong>{row.channel.name}</strong>
	                            <small>
	                              {row.blockers.length > 0
	                                ? row.blockers.join("；")
	                                : row.readiness.blockers.length > 0
	                                  ? row.readiness.blockers.join("；")
	                                  : row.readiness.warnings.length > 0
	                                    ? row.readiness.warnings.join("；")
	                                    : row.capability.notes}
	                            </small>
	                          </div>
	                          <div className="distribution-counts">
	                            <span>
	                              <strong>{row.counts.due}</strong>
	                              到点
	                            </span>
	                            <span>
	                              <strong>{row.counts.ready}</strong>
	                              待发
	                            </span>
	                            <span>
	                              <strong>{row.counts.scheduled}</strong>
	                              排期
	                            </span>
	                            <span>
	                              <strong>{row.counts.failed}</strong>
	                              失败
	                            </span>
	                            <span>
	                              <strong>{row.counts.published}</strong>
	                              已发
	                            </span>
	                            <span className={row.counts.blocked > 0 ? "blocked" : ""}>
	                              <strong>{row.counts.blocked}</strong>
	                              阻塞
	                            </span>
	                          </div>
	                          <div className="distribution-sample-list">
	                            {row.jobs.length === 0 ? (
	                              <span>暂无该渠道任务</span>
	                            ) : (
	                              row.jobs.slice(0, 3).map((job) => (
	                                <span key={job.id}>
	                                  {job.title || "未命名任务"} · {QUEUE_LABELS[job.queueStatus]} ·{" "}
	                                  {job.due ? "到点" : job.scheduledAt ? formatTime(job.scheduledAt) : "未排期"}
	                                  {job.errorCount > 0 ? ` · ${job.errorCount} 错误` : ""}
	                                </span>
	                              ))
	                            )}
	                          </div>
	                        </article>
	                      ))}
	                    </div>
	                  )}
	                </div>
	              ) : null}
	              <div className="queue-filter-panel">
	                <div className="queue-filter-head">
                  <div>
                    <strong>发布队列</strong>
                    <span>
                      显示 {filteredQueueJobs.length}/{queueJobs.length} 条
                    </span>
                  </div>
                  <button
                    className="button"
                    type="button"
                    onClick={() => {
                      setQueueSearch("");
                      setQueueStatusFilter("all");
                      setQueueAssignmentFilter("all");
                    }}
                    disabled={!hasQueueFilters}
                  >
                    清除筛选
                  </button>
                </div>
                <input
                  className="input"
                  value={queueSearch}
                  onChange={(event) => setQueueSearch(event.target.value)}
                  placeholder="搜索标题、正文、space、标签、账号"
                />
                <div className="queue-filter-grid">
                  <select
                    className="input"
                    value={queueStatusFilter}
                    onChange={(event) =>
                      setQueueStatusFilter(event.target.value as QueueFilterStatus)
                    }
                    aria-label="队列状态"
                  >
                    <option value="all">全部状态</option>
                    <option value="due">到点可发</option>
                    <option value="scheduled">已排期</option>
                    <option value="ready">待发布</option>
                    <option value="publishing">发布中</option>
                    <option value="published">已发布</option>
                    <option value="failed">失败</option>
                  </select>
                  <select
                    className="input"
                    value={queueAssignmentFilter}
                    onChange={(event) =>
                      setQueueAssignmentFilter(event.target.value as QueueFilterAssignment)
                    }
                    aria-label="账号策略"
                  >
                    <option value="all">全部账号策略</option>
                    <option value="auto">自动分配</option>
                    <option value="manual">指定账号</option>
                    <option value="grouped">自动分组</option>
                    <option value="ungrouped">自动全局</option>
                  </select>
                </div>
              </div>
              <div className="queue-list">
                {queueJobs.length === 0 ? (
                  <div className="empty-mini">暂无队列任务。</div>
                ) : filteredQueueJobs.length === 0 ? (
                  <div className="empty-mini">没有匹配当前筛选的队列任务。</div>
                ) : (
                  filteredQueueJobs.map((job) => {
                    const account = accounts.find((item) => item.id === job.accountId);
                    const due = isQueueJobDue(job, scheduleNow);
                    const citationHealth = summarizeKnowledgeCitationHealth(
                      job.knowledgeCitations ?? [],
                      knowledgeBases,
                    );
                    const hasInvalidCitations = citationHealth.invalid > 0;
                    const hasNarrowCitations =
                      !hasInvalidCitations &&
                      citationHealth.total > 0 &&
                      citationHealth.uniqueBases < minCitationSources;
                    return (
                      <article
                        className={`queue-card ${job.queueStatus} ${due ? "" : "scheduled"} ${
                          hasInvalidCitations || hasNarrowCitations ? "citation-invalid" : ""
                        }`}
                        key={job.id}
                      >
                        <div>
                          <span className="stage-chip">
                            {due ? QUEUE_LABELS[job.queueStatus] : "已排期"}
                          </span>
                          <h3>{job.title}</h3>
                          <p>
                            {queueChannelLabel(job)} · #{job.spaceSlug} · {statusLabel(job.status)} ·{" "}
                            {job.autoAssign && !account
                              ? `账号池自动分配${job.accountGroup ? `：${job.accountGroup}` : ""}`
                              : job.accountLabel ?? account?.label ?? "未知账号"}
                            {job.attempts ? ` · ${job.attempts} 次` : ""}
                            {job.scheduledAt ? ` · 最早 ${formatTime(job.scheduledAt)}` : ""}
                          </p>
                          {job.knowledgeCitations && job.knowledgeCitations.length > 0 ? (
                            <button
                              className={`citation-strip ${
                                hasInvalidCitations
                                  ? "invalid"
                                  : hasNarrowCitations
                                    ? "narrow"
                                    : ""
                              }`}
                              type="button"
                              onClick={() =>
                                openCitationDrawer({
                                  title: job.title,
                                  subtitle: `#${job.spaceSlug} · ${statusLabel(job.status)} · ${QUEUE_LABELS[job.queueStatus]}`,
                                  sourceLabel: "发布队列",
                                  citations: job.knowledgeCitations ?? [],
                                })
                              }
                            >
                              <Library size={12} />
                              <span>
                                {knowledgeCitationDigest(job.knowledgeCitations)}
                                {hasInvalidCitations
                                  ? ` · ${citationHealth.invalid} 个失效`
                                  : hasNarrowCitations
                                    ? ` · 覆盖 ${citationHealth.uniqueBases}/${minCitationSources} 份`
                                  : ""}
                              </span>
                            </button>
                          ) : null}
                          {hasInvalidCitations || hasNarrowCitations ? (
                            <button
                              className="citation-repair-button"
                              type="button"
                              onClick={() => void repairQueueCitations(job)}
                              disabled={busy === `queue-repair-citations-${job.id}`}
                            >
                              {busy === `queue-repair-citations-${job.id}` ? (
                                <Loader2 className="spin" size={12} />
                              ) : (
                                <RefreshCw size={12} />
                              )}
                              {hasInvalidCitations ? "重新召回引用" : "补齐来源"}
                            </button>
                          ) : null}
                          {job.lastResult ? <small>{job.lastResult}</small> : null}
                        </div>
                        <div className="queue-actions">
                          <button
                            className="icon-button"
                            type="button"
                            onClick={() => startEditQueueJob(job)}
                            disabled={job.queueStatus === "publishing"}
                            title="编辑队列任务"
                            aria-label="编辑队列任务"
                          >
                            <Edit3 size={15} />
                          </button>
                          {job.queueStatus === "failed" ? (
                            <button
                              className="icon-button"
                              type="button"
                              onClick={() => retryQueueJobNow(job)}
                              disabled={busy === `queue-retry-${job.id}`}
                              title="重置为待发布"
                              aria-label="重置为待发布"
                            >
                              {busy === `queue-retry-${job.id}` ? (
                                <Loader2 className="spin" size={15} />
                              ) : (
                                <RefreshCw size={15} />
                              )}
                            </button>
                          ) : null}
                          {job.queueStatus === "published" &&
                          job.channelType === "wordpress_rest" &&
                          job.postId ? (
                            <>
                              <button
                                className="icon-button"
                                type="button"
                                onClick={() => syncRemoteQueueJob(job)}
                                disabled={busy === `queue-sync-remote-${job.id}`}
                                title="同步到 WordPress 远端"
                                aria-label="同步到 WordPress 远端"
                              >
                                {busy === `queue-sync-remote-${job.id}` ? (
                                  <Loader2 className="spin" size={15} />
                                ) : (
                                  <Upload size={15} />
                                )}
                              </button>
                              <button
                                className="icon-button danger-icon"
                                type="button"
                                onClick={() => deleteRemoteQueueJob(job)}
                                disabled={busy === `queue-delete-remote-${job.id}`}
                                title="删除 WordPress 远端文章"
                                aria-label="删除 WordPress 远端文章"
                              >
                                {busy === `queue-delete-remote-${job.id}` ? (
                                  <Loader2 className="spin" size={15} />
                                ) : (
                                  <ExternalLink size={15} />
                                )}
                              </button>
                            </>
                          ) : null}
                          <button
                            className="icon-button"
                            type="button"
                            onClick={() => publishQueueJob(job.id)}
                            disabled={job.queueStatus === "publishing" || !due}
                            title={due ? "发布此任务" : "未到最早发布时间"}
                            aria-label={due ? "发布此任务" : "未到最早发布时间"}
                          >
                            <Send size={15} />
                          </button>
                          <button
                            className="icon-button danger-icon"
                            type="button"
                            onClick={() => removeQueueJob(job.id)}
                            title="移除队列任务"
                            aria-label="移除队列任务"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                        {editingQueueJobId === job.id ? (
                          <div className="queue-edit-form">
                            <div className="mini-grid">
                              <label className="field-label">
                                标题
                                <input
                                  className="input"
                                  value={queueEditTitle}
                                  onChange={(event) => setQueueEditTitle(event.target.value)}
                                />
                              </label>
                              <label className="field-label">
                                状态
                                <select
                                  className="input"
                                  value={queueEditStatus}
                                  onChange={(event) => setQueueEditStatus(event.target.value as Status)}
                                >
                                  <option value="draft">草稿</option>
                                  <option value="published">发布</option>
                                </select>
                              </label>
                            </div>
                            <label className="field-label">
                              正文
                              <textarea
                                className="prompt-box queue-edit-body"
                                value={queueEditBody}
                                onChange={(event) => setQueueEditBody(event.target.value)}
                                rows={6}
                              />
                            </label>
                            <div className="mini-grid">
                              <label className="field-label">
                                空间
                                <select
                                  className="input"
                                  value={queueEditSpaceSlug}
                                  onChange={(event) => setQueueEditSpaceSlug(event.target.value)}
                                >
                                  {activeSpaces.length === 0 ? (
                                    <option value={queueEditSpaceSlug}>
                                      {queueEditSpaceSlug || "general"}
                                    </option>
                                  ) : (
                                    activeSpaces.map((space) => (
                                      <option value={space.slug} key={space.id}>
                                        #{space.slug}
                                      </option>
                                    ))
                                  )}
                                </select>
                              </label>
                              <label className="field-label">
                                标签
                                <input
                                  className="input"
                                  value={queueEditTags}
                                  onChange={(event) => setQueueEditTags(event.target.value)}
                                  placeholder="tag1, tag2"
                                />
                              </label>
                            </div>
                            <div className="mini-grid">
                              <label className="field-label">
                                分发渠道
                                <select
                                  className="input"
                                  value={queueEditChannelId}
                                  onChange={(event) => setQueueEditChannelId(event.target.value)}
                                >
                                  {queueChannelOptions.map((channel) => (
                                    <option value={channel.id} key={channel.id || "implicit-gainbrief-edit"}>
                                      {channel.name} · {distributionChannelTypeLabel(channel.type)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="inline-check queue-edit-check">
                                <input
                                  type="checkbox"
                                  checked={queueEditAutoAssign}
                                  onChange={(event) => setQueueEditAutoAssign(event.target.checked)}
                                />
                                自动分配账号
                              </label>
                              {queueEditAutoAssign ? (
                                <label className="field-label">
                                  目标分组
                                  <input
                                    className="input"
                                    value={queueEditAccountGroup}
                                    onChange={(event) => setQueueEditAccountGroup(event.target.value)}
                                    placeholder="留空=全部账号"
                                    list="account-groups"
                                  />
                                </label>
                              ) : (
                                <label className="field-label">
                                  指定账号
                                  <select
                                    className="input"
                                    value={queueEditAccountId}
                                    onChange={(event) => setQueueEditAccountId(event.target.value)}
                                  >
                                    {accounts.map((account) => (
                                      <option value={account.id} key={account.id}>
                                        {account.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}
                            </div>
                            <div className="mini-grid">
                              <label className="field-label">
                                最早发布
                                <input
                                  className="input"
                                  type="datetime-local"
                                  value={queueEditScheduledAt}
                                  onChange={(event) => setQueueEditScheduledAt(event.target.value)}
                                />
                              </label>
                              <div className="queue-edit-buttons">
                                <button
                                  className="button"
                                  type="button"
                                  onClick={() => setQueueEditScheduledAt("")}
                                >
                                  立即可发
                                </button>
                                <button
                                  className="button"
                                  type="button"
                                  onClick={() =>
                                    setQueueEditScheduledAt(
                                      toDatetimeLocalValue(
                                        new Date(Date.now() + 30 * 60_000).toISOString(),
                                      ),
                                    )
                                  }
                                >
                                  延后30分钟
                                </button>
                              </div>
                            </div>
                            <div className="queue-edit-actions">
                              <button
                                className="button primary"
                                type="button"
                                onClick={() => void saveQueueJobEdit(job.id)}
                                disabled={busy === `queue-edit-${job.id}`}
                              >
                                {busy === `queue-edit-${job.id}` ? (
                                  <Loader2 className="spin" size={15} />
                                ) : (
                                  <Save size={15} />
                                )}
                                保存任务
                              </button>
                              <button className="button" type="button" onClick={cancelEditQueueJob}>
                                取消
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </article>
                    );
                  })
                )}
              </div>
              <div className="publish-log-mini">
                <div className="mini-title">发布日志</div>
                {publishLog.length === 0 ? (
                  <div className="empty-mini">暂无发布记录。</div>
                ) : (
                  publishLog.slice(0, 5).map((entry) => (
                    <div className={`publish-log-item ${entry.type}`} key={entry.id}>
                      <span>{entry.type === "publish_success" ? "成功" : "失败"}</span>
                      <strong>{entry.title ?? "未命名文章"}</strong>
	                      <small>
	                        {entry.channelName ?? "Gainbrief API"} · {entry.accountLabel ?? "账号池"} · {formatTime(entry.createdAt)}
	                      </small>
                      {entry.knowledgeCitations && entry.knowledgeCitations.length > 0 ? (
                        <button
                          className="citation-strip log-citation-strip"
                          type="button"
                          onClick={() =>
                            openCitationDrawer({
                              title: entry.title ?? "未命名文章",
                              subtitle: `${entry.type === "publish_success" ? "发布成功" : "发布失败"} · ${formatTime(entry.createdAt)}`,
                              sourceLabel: "发布日志",
                              citations: entry.knowledgeCitations ?? [],
                            })
                          }
                        >
                          <Library size={12} />
                          <span>{knowledgeCitationDigest(entry.knowledgeCitations)}</span>
                        </button>
                      ) : null}
	                    </div>
	                  ))
	                )}
              </div>
            </section>
          </div>
        </section>

        <section className="panel review-panel">
          <div className="panel-header compact">
            <div>
              <h2>审核队列</h2>
              <p>自动成稿先停在这里，确认标题、正文、标签和空间后再入队。</p>
            </div>
            <div className="workflow-summary">
              <span>{reviewItems.length} 条待审核</span>
              <span>{automationSettings.enqueueCreated ? "成稿自动入队" : "成稿待审核"}</span>
            </div>
          </div>
          <div className="review-list">
            {reviewItems.length === 0 ? (
              <div className="empty-mini">暂无待审核稿。关闭“成稿后入队”后，自动成稿会先进入这里。</div>
            ) : (
              reviewItems.map((item) => (
                <article className="review-card" key={item.id}>
                  <div className="review-main">
                    <span className="stage-chip">待审核</span>
                    <h3>{item.draftTitle || item.sourceTitle}</h3>
                    <p>{(item.draftBody || item.sourceText).slice(0, 180)}...</p>
                    <small>
                      {item.sourceType} · {formatTime(item.updatedAt)} ·{" "}
                      {item.tags.length > 0 ? item.tags.join(", ") : "无标签"}
                    </small>
                    <QualityGate report={item.qualityReport} />
                  </div>
                  <div className="review-actions">
                    <button
                      className="button"
                      type="button"
                      onClick={() => void refreshQualityReport(item)}
                      disabled={busy === `quality-${item.id}`}
                    >
                      {busy === `quality-${item.id}` ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <ListFilter size={15} />
                      )}
                      刷新质检
                    </button>
                    <button
                      className="button publish"
                      type="button"
                      onClick={() => void repairGeoContent(item)}
                      disabled={busy === `geo-repair-${item.id}`}
                    >
                      {busy === `geo-repair-${item.id}` ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <Sparkles size={15} />
                      )}
                      GEO 修复
                    </button>
                    <button
                      className="button"
                      type="button"
                      onClick={() => loadReviewItem(item)}
                    >
                      <Edit3 size={15} />
                      载入编辑器
                    </button>
                    <button
                      className="button primary"
                      type="button"
                      onClick={() => void approveReviewItem(item)}
                      disabled={busy === `review-approve-${item.id}`}
                    >
                      {busy === `review-approve-${item.id}` ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <CheckCircle2 size={15} />
                      )}
                      批准入队
                    </button>
                    <button
                      className="button publish"
                      type="button"
                      onClick={() => void approveReviewItemWithStrategy(item)}
                      disabled={
                        !selectedDistributionStrategy ||
                        busy === `review-approve-strategy-${item.id}`
                      }
                    >
                      {busy === `review-approve-strategy-${item.id}` ? (
                        <Loader2 className="spin" size={15} />
                      ) : (
                        <Plus size={15} />
                      )}
                      按策略批准
                    </button>
                    <button
                      className="button"
                      type="button"
                      onClick={() => void returnReviewItem(item)}
                      disabled={busy === `review-return-${item.id}`}
                    >
                      <RefreshCw size={15} />
                      退回素材
                    </button>
                  </div>
                </article>
              ))
            )}
	          </div>
	        </section>
	          </>
	        ) : null}

	        {activePage === "automation" ? (
	          <>
	        <section className="panel automation-panel">
          <div className="panel-header compact">
            <div>
              <h2>自动任务 Worker</h2>
              <p>定时采集 RSS，按账号池额度消费队列，失败任务按次数重试。</p>
            </div>
            <div className="workflow-summary">
              <span>{automationSettings.enabled ? "Worker 已启用" : "Worker 未启用"}</span>
              <span>{automationRuntime.running ? "运行中" : "空闲"}</span>
              <span>{budgetStatusLabel(currentBudgetStatus?.status)}</span>
              <span>
                成稿 ≥{" "}
                {automationSettings.minPriorityScore ??
                  DEFAULT_AUTOMATION_SETTINGS.minPriorityScore}{" "}
                分
              </span>
              <span>{automationQueue.ready} 条待发布</span>
              <span>{automationQueue.retryable} 条可重试</span>
            </div>
          </div>

	          {currentBudgetStatus && currentBudgetStatus.status !== "ok" ? (
	            <div className={`budget-guard-banner ${currentBudgetStatus.status}`}>
	              <AlertTriangle size={15} />
	              <div>
	                <strong>{budgetStatusLabel(currentBudgetStatus.status)}</strong>
	                <span>{currentBudgetStatus.message}</span>
	              </div>
	            </div>
	          ) : null}

	          <div className="automation-subnav" aria-label="自动化分区">
	            {AUTOMATION_SECTIONS.map((section) => (
	              <button
	                className={automationSection === section ? "active" : ""}
	                type="button"
	                key={section}
	                aria-current={automationSection === section ? "page" : undefined}
	                onClick={() => setAutomationSection(section)}
	              >
	                <span>{AUTOMATION_SECTION_META[section].title}</span>
	                <strong>{automationSectionMetric(section)}</strong>
	                <small>{AUTOMATION_SECTION_META[section].description}</small>
	              </button>
	            ))}
	          </div>

	          <div className={`automation-grid automation-view-${automationSection}`}>
            <div className="automation-card">
              <div className="automation-switches">
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={automationSettings.enabled}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        enabled: event.target.checked,
                      }))
                    }
                  />
                  启用本地 worker
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={automationSettings.collectEnabled}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        collectEnabled: event.target.checked,
                      }))
                    }
                  />
                  定时采集 RSS
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={automationSettings.createEnabled}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        createEnabled: event.target.checked,
                      }))
                    }
                  />
                  AI 自动成稿
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={automationSettings.enqueueCreated}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        enqueueCreated: event.target.checked,
                      }))
                    }
                  />
                  成稿后入队
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={automationSettings.autoImagePromptEnabled}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        autoImagePromptEnabled: event.target.checked,
                      }))
                    }
                  />
                  成稿后生成封面提示词
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={automationSettings.autoCoverImageEnabled}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        autoCoverImageEnabled: event.target.checked,
                      }))
                    }
                  />
                  成稿后生成并上传封面图
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={automationSettings.publishEnabled}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        publishEnabled: event.target.checked,
                      }))
                    }
                  />
                  自动发布队列
                </label>
              </div>

              <div className="automation-core-grid">
                <label className="field-label">
                  间隔分钟
                  <input
                    className="input"
                    value={automationSettings.intervalMinutes}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        intervalMinutes: Number(event.target.value) || 1,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  每轮发布数
                  <input
                    className="input"
                    value={automationSettings.publishBatchSize}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        publishBatchSize: Number(event.target.value) || 1,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  每轮成稿数
                  <input
                    className="input"
                    value={automationSettings.createBatchSize}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        createBatchSize: Number(event.target.value) || 1,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  失败重试上限
                  <input
                    className="input"
                    value={automationSettings.maxAttempts}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        maxAttempts: Number(event.target.value) || 1,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  账号熔断阈值
                  <input
                    className="input"
                    value={automationSettings.accountFailureTripCount}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        accountFailureTripCount: Number(event.target.value) || 1,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  默认空间
                  <select
                    className="input"
                    value={automationSettings.defaultSpaceSlug}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        defaultSpaceSlug: event.target.value,
                      }))
                    }
                  >
                    {activeSpaces.length === 0 ? (
                      <option value={automationSettings.defaultSpaceSlug}>
                        {automationSettings.defaultSpaceSlug || "general"}
                      </option>
                    ) : (
                      activeSpaces.map((space) => (
                        <option value={space.slug} key={space.id}>
                          #{space.slug}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>
              <div className="automation-failure-grid">
                <label className="field-label">
                  失败降速分钟
                  <input
                    className="input"
                    value={
                      automationSettings.accountFailureBackoffMinutes ??
                      DEFAULT_AUTOMATION_SETTINGS.accountFailureBackoffMinutes
                    }
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        accountFailureBackoffMinutes: Number(event.target.value) || 0,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  熔断暂停分钟
                  <input
                    className="input"
                    value={
                      automationSettings.accountFailurePauseMinutes ??
                      DEFAULT_AUTOMATION_SETTINGS.accountFailurePauseMinutes
                    }
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        accountFailurePauseMinutes: Number(event.target.value) || 0,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <div className="automation-failure-note">
                  发布失败后先降速冷却；连续失败达到熔断阈值后暂停账号，到点后自动回到轮换。
                </div>
              </div>
              <div className={`budget-panel ${budgetEstimate.status}`}>
                <div className="budget-head">
                  <div>
                    <strong>内容生产成本 / API 调用预算</strong>
                    <span>按当前 worker 配置估算单轮、每日和每月成本。</span>
	                  </div>
	                  <div className="budget-actions">
	                    <button
	                      className="button compact-button"
	                      type="button"
	                      onClick={() => void previewBudgetDowngrade()}
	                      disabled={busy === "budget-downgrade-preview"}
	                    >
	                      {busy === "budget-downgrade-preview" ? (
	                        <Loader2 className="spin" size={14} />
	                      ) : (
	                        <ListFilter size={14} />
	                      )}
	                      预览降档
	                    </button>
	                    <button
	                      className="button compact-button"
	                      type="button"
                      onClick={() => void applyBudgetDowngrade()}
                      disabled={busy === "budget-downgrade"}
                    >
                      {busy === "budget-downgrade" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Wand2 size={14} />
                      )}
                      一键降档
                    </button>
                    <button
                      className="button compact-button publish"
                      type="button"
                      onClick={saveAutomationSettings}
                      disabled={busy === "automation-save"}
                    >
                      {busy === "automation-save" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Save size={14} />
                      )}
                      保存预算
                    </button>
                  </div>
                </div>
                <div className="budget-input-grid">
                  <label className="field-label">
                    月预算 $
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={
                        automationSettings.budgetMonthlyLimitUsd ??
                        DEFAULT_AUTOMATION_SETTINGS.budgetMonthlyLimitUsd
                      }
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          budgetMonthlyLimitUsd: Number(event.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    预警 %
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={100}
                      value={
                        automationSettings.budgetAlertThresholdPercent ??
                        DEFAULT_AUTOMATION_SETTINGS.budgetAlertThresholdPercent
                      }
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          budgetAlertThresholdPercent: Number(event.target.value) || 1,
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    采集/源 $
                    <input
                      className="input"
                      type="number"
                      min={0}
                      step="0.001"
                      value={
                        automationSettings.costCollectSourceUsd ??
                        DEFAULT_AUTOMATION_SETTINGS.costCollectSourceUsd
                      }
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          costCollectSourceUsd: Number(event.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    成稿/篇 $
                    <input
                      className="input"
                      type="number"
                      min={0}
                      step="0.001"
                      value={
                        automationSettings.costCreateArticleUsd ??
                        DEFAULT_AUTOMATION_SETTINGS.costCreateArticleUsd
                      }
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          costCreateArticleUsd: Number(event.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    封面提示 $
                    <input
                      className="input"
                      type="number"
                      min={0}
                      step="0.001"
                      value={
                        automationSettings.costImagePromptUsd ??
                        DEFAULT_AUTOMATION_SETTINGS.costImagePromptUsd
                      }
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          costImagePromptUsd: Number(event.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    封面图 $
                    <input
                      className="input"
                      type="number"
                      min={0}
                      step="0.001"
                      value={
                        automationSettings.costCoverImageUsd ??
                        DEFAULT_AUTOMATION_SETTINGS.costCoverImageUsd
                      }
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          costCoverImageUsd: Number(event.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    发布/次 $
                    <input
                      className="input"
                      type="number"
                      min={0}
                      step="0.001"
                      value={
                        automationSettings.costPublishCallUsd ??
                        DEFAULT_AUTOMATION_SETTINGS.costPublishCallUsd
                      }
                      onChange={(event) =>
                        setAutomationSettings((current) => ({
                          ...current,
                          costPublishCallUsd: Number(event.target.value) || 0,
                        }))
                      }
                    />
	                  </label>
	                </div>
	                <div className="budget-alert-rules">
	                  <div className="budget-alert-rules-head">
	                    <div>
	                      <strong>告警规则配置 / 自定义触发阈值</strong>
	                      <span>控制预算收件箱会生成哪些提醒，以及成本异常的触发门槛。</span>
	                    </div>
	                    <label className="inline-check">
	                      <input
	                        type="checkbox"
	                        checked={automationSettings.budgetAlertsEnabled}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertsEnabled: event.target.checked,
	                          }))
	                        }
	                      />
	                      启用预算告警
	                    </label>
	                  </div>
	                  <div className="budget-alert-rule-toggles">
	                    <label className="inline-check">
	                      <input
	                        type="checkbox"
	                        checked={automationSettings.budgetAlertMonthlyEnabled}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertMonthlyEnabled: event.target.checked,
	                          }))
	                        }
	                      />
	                      月预算预警/超限
	                    </label>
	                    <label className="inline-check">
	                      <input
	                        type="checkbox"
	                        checked={automationSettings.budgetAlertDisabledBudgetEnabled}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertDisabledBudgetEnabled: event.target.checked,
	                          }))
	                        }
	                      />
	                      未设置预算提醒
	                    </label>
	                    <label className="inline-check">
	                      <input
	                        type="checkbox"
	                        checked={automationSettings.budgetAlertNextRunEnabled}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertNextRunEnabled: event.target.checked,
	                          }))
	                        }
	                      />
	                      下一轮预算风险
	                    </label>
	                    <label className="inline-check">
	                      <input
	                        type="checkbox"
	                        checked={automationSettings.budgetAlertDominantCostEnabled}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertDominantCostEnabled: event.target.checked,
	                          }))
	                        }
	                      />
	                      主要成本项
	                    </label>
	                    <label className="inline-check">
	                      <input
	                        type="checkbox"
	                        checked={automationSettings.budgetAlertFailedCallsEnabled}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertFailedCallsEnabled: event.target.checked,
	                          }))
	                        }
	                      />
	                      API 失败调用
	                    </label>
	                    <label className="inline-check">
	                      <input
	                        type="checkbox"
	                        checked={automationSettings.budgetAlertAutoResolve}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertAutoResolve: event.target.checked,
	                          }))
	                        }
	                      />
	                      恢复后自动归档
	                    </label>
	                  </div>
	                  <div className="budget-alert-rule-inputs">
	                    <label className="field-label">
	                      主要成本占比 %
	                      <input
	                        className="input"
	                        type="number"
	                        min={1}
	                        max={100}
	                        value={
	                          automationSettings.budgetAlertDominantCostPercent ??
	                          DEFAULT_AUTOMATION_SETTINGS.budgetAlertDominantCostPercent
	                        }
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertDominantCostPercent:
	                              Number(event.target.value) || 1,
	                          }))
	                        }
	                      />
	                    </label>
	                    <label className="field-label">
	                      失败调用阈值
	                      <input
	                        className="input"
	                        type="number"
	                        min={1}
	                        value={
	                          automationSettings.budgetAlertFailedCallsThreshold ??
	                          DEFAULT_AUTOMATION_SETTINGS.budgetAlertFailedCallsThreshold
	                        }
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertFailedCallsThreshold:
	                              Number(event.target.value) || 1,
	                          }))
	                        }
	                      />
	                    </label>
	                    <div>
	                      月预算预警线使用上方“预警 %”；下一轮风险会按跑后预算状态判断。
	                    </div>
	                  </div>
	                </div>
	                <div className="budget-webhook-channel">
	                  <div className="budget-webhook-head">
	                    <div>
	                      <strong>告警通知渠道 / Webhook 推送</strong>
	                      <span>新告警生成后自动 POST 到外部系统，适合接 Slack、飞书、Zapier 或自建 Worker。</span>
	                    </div>
	                    <div className="budget-webhook-actions">
	                      <label className="inline-check">
	                        <input
	                          data-budget-webhook-enabled
	                          type="checkbox"
	                          checked={automationSettings.budgetAlertWebhookEnabled}
	                          onChange={(event) =>
	                            setAutomationSettings((current) => ({
	                              ...current,
	                              budgetAlertWebhookEnabled: event.target.checked,
	                            }))
	                          }
	                        />
	                        启用 Webhook
	                      </label>
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => void testBudgetAlertWebhook()}
	                        disabled={
	                          busy === "budget-webhook-test" ||
	                          !(automationSettings.budgetAlertWebhookUrl ?? "").trim()
	                        }
	                      >
	                        {busy === "budget-webhook-test" ? (
	                          <Loader2 className="spin" size={14} />
	                        ) : (
	                          <Send size={14} />
	                        )}
	                        测试
	                      </button>
	                    </div>
		                  </div>
		                  <div className="budget-webhook-grid">
		                    <label className="field-label webhook-url-field">
		                      Webhook URL
	                      <input
	                        data-budget-webhook-url
	                        className="input"
	                        placeholder="https://example.com/webhook"
	                        value={automationSettings.budgetAlertWebhookUrl ?? ""}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertWebhookUrl: event.target.value,
	                          }))
	                        }
	                      />
	                    </label>
	                    <label className="field-label">
	                      签名密钥
	                      <input
	                        data-budget-webhook-secret
	                        className="input"
	                        type="password"
	                        placeholder="可选"
	                        value={automationSettings.budgetAlertWebhookSecret ?? ""}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertWebhookSecret: event.target.value,
	                          }))
	                        }
	                      />
	                    </label>
	                    <label className="field-label">
	                      最小级别
	                      <select
	                        data-budget-webhook-min-severity
	                        className="input"
	                        value={
	                          automationSettings.budgetAlertWebhookMinSeverity ??
	                          DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookMinSeverity
	                        }
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertWebhookMinSeverity:
	                              event.target.value as BudgetAlertSeverity,
	                          }))
	                        }
	                      >
	                        <option value="info">提示及以上</option>
	                        <option value="warn">提醒及以上</option>
	                        <option value="critical">只推严重</option>
		                      </select>
		                    </label>
		                  </div>
		                  <div
		                    className={`budget-webhook-quality ${budgetWebhookQualityStatus}`}
		                  >
		                    <div className="budget-webhook-quality-head">
		                      <div>
		                        <strong>Webhook 配置质检</strong>
		                        <span>
		                          保存前检查启用状态、URL、签名、级别规则、字段映射和发送模拟。
		                        </span>
		                      </div>
		                      <span className={`preflight-chip ${budgetWebhookQualityStatus}`}>
		                        {budgetWebhookQualitySeverityLabel(budgetWebhookQualityStatus)}
		                      </span>
		                    </div>
		                    <div className="budget-webhook-quality-list">
		                      {budgetWebhookQualityChecks.slice(0, 6).map((check) => (
		                        <div
		                          className={`budget-webhook-quality-item ${check.severity}`}
		                          key={check.id}
		                        >
		                          <span>{budgetWebhookQualitySeverityLabel(check.severity)}</span>
		                          <div>
		                            <strong>{check.label}</strong>
		                            <small>{check.detail}</small>
		                          </div>
		                          {check.target ? (
		                            <button
		                              type="button"
		                              onClick={() =>
		                                focusBudgetWebhookControl(
		                                  check.target ?? "[data-budget-webhook-template]",
		                                  `已定位到质检项：${check.label}`,
		                                )
		                              }
		                            >
		                              定位
		                            </button>
		                          ) : null}
		                        </div>
		                      ))}
		                    </div>
		                  </div>
		                  <div
		                    className={`budget-webhook-dirty ${
		                      budgetWebhookUnsavedChanges.length > 0 ? "active" : ""
		                    }`}
		                  >
		                    <div className="budget-webhook-dirty-head">
		                      <div>
		                        <strong>未保存变更</strong>
		                        <span>
		                          {budgetWebhookUnsavedChanges.length > 0
		                            ? `当前有 ${budgetWebhookUnsavedChanges.length} 项 Webhook 配置尚未保存。`
		                            : "当前 Webhook 配置与已保存版本一致。"}
		                        </span>
		                      </div>
		                      <span>
		                        {budgetWebhookUnsavedChanges.length > 0 ? "待保存" : "已同步"}
		                      </span>
		                    </div>
		                    {budgetWebhookUnsavedChanges.length > 0 ? (
		                      <div className="budget-webhook-dirty-list">
		                        {budgetWebhookUnsavedChanges.slice(0, 6).map((change) => (
		                          <button
		                            type="button"
		                            key={change.id}
		                            onClick={() =>
		                              change.target
		                                ? focusBudgetWebhookControl(
		                                    change.target,
		                                    `已定位到未保存变更：${change.label}`,
		                                  )
		                                : undefined
		                            }
		                          >
		                            <strong>{change.label}</strong>
		                            <small>
		                              {change.before} → {change.after}
		                            </small>
		                          </button>
		                        ))}
		                      </div>
		                    ) : null}
		                  </div>
		                  <div className="budget-webhook-event-matrix">
		                    <div className="budget-webhook-event-matrix-head">
		                      <div>
		                        <strong>事件规则命中</strong>
		                        <span>按当前配置预判所有预算、测试和修复任务事件是否会投递。</span>
		                      </div>
		                      <span>
		                        {
		                          budgetWebhookEventMatrix.filter((row) => !row.blockedReason)
		                            .length
		                        }
		                        /{budgetWebhookEventMatrix.length} 会发送
		                      </span>
		                    </div>
		                    <div className="budget-webhook-event-matrix-list">
		                      {budgetWebhookEventMatrix.map((row) => (
		                        <button
		                          className={row.blockedReason ? "blocked" : "sendable"}
		                          type="button"
		                          key={row.event}
		                          onClick={() => updateBudgetWebhookSampleEvent(row.event)}
		                        >
		                          <strong>{budgetWebhookSampleEventLabel(row.event)}</strong>
		                          <small>
		                            {budgetAlertSeverityLabel(row.severity)} ·{" "}
		                            {row.blockedReason || "会发送"}
		                          </small>
		                        </button>
			                      ))}
			                    </div>
			                  </div>
			                  <div className="budget-webhook-debug">
			                    <div className="budget-webhook-debug-head">
			                      <div>
			                        <strong>本地接收端调试沙盒</strong>
			                        <span>
			                          用本机 receiver 接住测试请求，直接查看 headers、签名和最终 body。
			                        </span>
			                      </div>
			                      <div className="budget-webhook-debug-actions">
			                        <button
			                          className="button compact-button"
			                          type="button"
			                          onClick={useBudgetWebhookDebugReceiver}
			                          disabled={!budgetWebhookDebug?.receiverUrl}
			                        >
			                          <Clipboard size={14} />
			                          填入测试 URL
			                        </button>
			                        <button
			                          className="button compact-button"
			                          type="button"
			                          onClick={() => void loadBudgetWebhookDebug()}
			                          disabled={busy === "budget-webhook-debug-refresh"}
			                        >
			                          {busy === "budget-webhook-debug-refresh" ? (
			                            <Loader2 className="spin" size={14} />
			                          ) : (
			                            <RefreshCw size={14} />
			                          )}
			                          刷新
			                        </button>
			                        <button
			                          className="button compact-button"
			                          type="button"
			                          onClick={() => void clearBudgetWebhookDebugLogs()}
			                          disabled={
			                            busy === "budget-webhook-debug-clear" ||
			                            budgetWebhookDebugSummary.total === 0
			                          }
			                        >
			                          {busy === "budget-webhook-debug-clear" ? (
			                            <Loader2 className="spin" size={14} />
			                          ) : (
			                            <Trash2 size={14} />
			                          )}
			                          清空
			                        </button>
			                      </div>
			                    </div>
			                    <div className="budget-webhook-debug-url">
			                      <code>
			                        {budgetWebhookDebug?.receiverUrl ?? "正在加载本地接收端地址..."}
			                      </code>
			                    </div>
			                    <div className="budget-webhook-debug-stats">
			                      <div>
			                        <span>已接收</span>
			                        <strong>{budgetWebhookDebugSummary.total}</strong>
			                      </div>
			                      <div>
			                        <span>带签名</span>
			                        <strong>{budgetWebhookDebugSummary.signed}</strong>
			                      </div>
			                      <div>
			                        <span>最近</span>
			                        <strong>
			                          {budgetWebhookDebugSummary.lastReceivedAt
			                            ? formatTime(budgetWebhookDebugSummary.lastReceivedAt)
			                            : "暂无"}
			                        </strong>
			                      </div>
			                    </div>
			                    {visibleBudgetWebhookDebugEntries.length > 0 ? (
			                      <div className="budget-webhook-debug-list">
				                        {visibleBudgetWebhookDebugEntries.map((entry) => (
				                          <div
				                            className="budget-webhook-debug-entry"
				                            data-budget-webhook-debug-delivery-id={entry.deliveryId}
				                            key={entry.id}
				                            tabIndex={-1}
				                          >
				                            <div className="budget-webhook-debug-meta">
				                              <span>{entry.event || "无事件头"}</span>
				                              <span>{entry.hasSignature ? "签名已收到" : "未签名"}</span>
				                              {entry.deliveryId ? (
				                                <span>投递 {entry.deliveryId.slice(0, 8)}</span>
				                              ) : null}
				                              <time>{formatTime(entry.receivedAt)}</time>
				                            </div>
			                            <strong>
			                              {entry.method} · {entry.contentType || "unknown"} ·{" "}
			                              {entry.bodyBytes} bytes
			                            </strong>
			                            <details>
			                              <summary>查看 Headers / Body</summary>
			                              <pre>
			                                {JSON.stringify(entry.headers, null, 2)}
			                                {"\n\n"}
			                                {entry.bodyPreview}
			                              </pre>
			                            </details>
			                          </div>
			                        ))}
			                      </div>
			                    ) : (
			                      <div className="budget-webhook-debug-empty">
			                        点“填入测试 URL”后再点“测试”，这里会显示 receiver 收到的请求。
			                      </div>
			                    )}
			                  </div>
			                  <div className="budget-webhook-payload">
			                    <div className="budget-webhook-payload-head">
		                      <div>
	                        <strong>Webhook Payload 模板 / 字段映射</strong>
	                        <span>默认 JSON 保留完整告警；Slack/飞书适合直接接机器人；自定义字段适合接独立 Worker。</span>
	                      </div>
	                      <div className="budget-webhook-payload-controls">
	                        <label className="field-label payload-template-field">
	                          Payload 模板
	                          <select
	                            data-budget-webhook-template
	                            className="input"
	                            value={
	                              automationSettings.budgetAlertWebhookPayloadTemplate ??
	                              DEFAULT_AUTOMATION_SETTINGS.budgetAlertWebhookPayloadTemplate
	                            }
	                            onChange={(event) =>
	                              setAutomationSettings((current) => ({
	                                ...current,
	                                budgetAlertWebhookPayloadTemplate:
	                                  event.target.value as BudgetWebhookPayloadTemplate,
	                              }))
	                            }
	                          >
	                            <option value="default">默认 JSON</option>
	                            <option value="slack">Slack Incoming Webhook</option>
	                            <option value="feishu">飞书机器人</option>
	                            <option value="custom">自定义字段</option>
	                          </select>
	                        </label>
	                        <button
	                          className="button compact-button"
	                          type="button"
	                          onClick={() => void previewBudgetAlertWebhook()}
	                          disabled={busy === "budget-webhook-preview"}
	                        >
	                          {busy === "budget-webhook-preview" ? (
	                            <Loader2 className="spin" size={14} />
	                          ) : (
	                            <FileText size={14} />
	                          )}
	                          预览
	                        </button>
	                      </div>
	                    </div>
	                    <div className="budget-webhook-mapping-grid">
	                      <label className="field-label">
	                        event 字段
	                          <input
	                            data-budget-webhook-field="event"
	                            className="input"
	                          disabled={
	                            automationSettings.budgetAlertWebhookPayloadTemplate !== "custom"
	                          }
	                          placeholder="event"
	                          value={automationSettings.budgetAlertWebhookFieldEvent ?? "event"}
	                          onChange={(event) =>
	                            setAutomationSettings((current) => ({
	                              ...current,
	                              budgetAlertWebhookFieldEvent: event.target.value,
	                            }))
	                          }
	                        />
	                      </label>
	                      <label className="field-label">
	                        title 字段
	                          <input
	                            data-budget-webhook-field="title"
	                            className="input"
	                          disabled={
	                            automationSettings.budgetAlertWebhookPayloadTemplate !== "custom"
	                          }
	                          placeholder="title"
	                          value={automationSettings.budgetAlertWebhookFieldTitle ?? "title"}
	                          onChange={(event) =>
	                            setAutomationSettings((current) => ({
	                              ...current,
	                              budgetAlertWebhookFieldTitle: event.target.value,
	                            }))
	                          }
	                        />
	                      </label>
	                      <label className="field-label">
	                        message 字段
	                          <input
	                            data-budget-webhook-field="message"
	                            className="input"
	                          disabled={
	                            automationSettings.budgetAlertWebhookPayloadTemplate !== "custom"
	                          }
	                          placeholder="message"
	                          value={
	                            automationSettings.budgetAlertWebhookFieldMessage ?? "message"
	                          }
	                          onChange={(event) =>
	                            setAutomationSettings((current) => ({
	                              ...current,
	                              budgetAlertWebhookFieldMessage: event.target.value,
	                            }))
	                          }
	                        />
	                      </label>
	                      <label className="field-label">
	                        severity 字段
	                          <input
	                            data-budget-webhook-field="severity"
	                            className="input"
	                          disabled={
	                            automationSettings.budgetAlertWebhookPayloadTemplate !== "custom"
	                          }
	                          placeholder="severity"
	                          value={
	                            automationSettings.budgetAlertWebhookFieldSeverity ?? "severity"
	                          }
	                          onChange={(event) =>
	                            setAutomationSettings((current) => ({
	                              ...current,
	                              budgetAlertWebhookFieldSeverity: event.target.value,
	                            }))
	                          }
	                        />
	                      </label>
	                      <label className="field-label">
	                        time 字段
	                          <input
	                            data-budget-webhook-field="time"
	                            className="input"
	                          disabled={
	                            automationSettings.budgetAlertWebhookPayloadTemplate !== "custom"
	                          }
	                          placeholder="generatedAt"
	                          value={
	                            automationSettings.budgetAlertWebhookFieldTime ?? "generatedAt"
	                          }
	                          onChange={(event) =>
	                            setAutomationSettings((current) => ({
	                              ...current,
	                              budgetAlertWebhookFieldTime: event.target.value,
	                            }))
	                          }
	                        />
	                      </label>
	                    </div>
		                    <div className="budget-webhook-payload-note">
		                      自定义字段支持点路径，例如 <code>alert.title</code> 或 <code>payload.sent_at</code>；签名会按最终 payload 计算。
		                    </div>
		                    <div className="budget-webhook-sample-editor">
		                      <div className="budget-webhook-sample-head">
		                        <div>
		                          <strong>事件样例编辑器</strong>
		                          <span>切换预算或修复任务事件后会带入样例，预览和测试都会使用这里的内容。</span>
		                        </div>
		                        <div className="budget-webhook-event-switch" aria-label="Webhook 事件样例">
		                          {BUDGET_WEBHOOK_SAMPLE_EVENTS.map((eventName) => (
		                            <button
		                              key={eventName}
		                              className={
		                                budgetWebhookSampleEvent === eventName ? "active" : ""
		                              }
		                              type="button"
		                              onClick={() => updateBudgetWebhookSampleEvent(eventName)}
		                            >
		                              {budgetWebhookSampleEventLabel(eventName)}
		                            </button>
		                          ))}
		                        </div>
		                      </div>
		                      <div className="budget-webhook-sample-grid">
		                        <label className="field-label">
		                          样例级别
		                          <select
		                            className="input"
		                            value={budgetWebhookSampleSeverity}
		                            onChange={(event) =>
		                              setBudgetWebhookSampleSeverity(
		                                event.target.value as BudgetAlertSeverity,
		                              )
		                            }
		                          >
		                            <option value="info">提示</option>
		                            <option value="warn">提醒</option>
		                            <option value="critical">严重</option>
		                          </select>
		                        </label>
		                        <label className="field-label webhook-sample-title">
		                          样例标题
		                          <input
		                            className="input"
		                            value={budgetWebhookSampleTitle}
		                            onChange={(event) =>
		                              setBudgetWebhookSampleTitle(event.target.value)
		                            }
		                          />
		                        </label>
		                        <label className="field-label webhook-sample-message">
		                          样例消息
		                          <textarea
		                            className="input"
		                            rows={3}
		                            value={budgetWebhookSampleMessage}
		                            onChange={(event) =>
		                              setBudgetWebhookSampleMessage(event.target.value)
		                            }
		                          />
		                        </label>
		                      </div>
		                    </div>
		                    <div
		                      className={`budget-webhook-preview ${
	                        budgetWebhookPreview
	                          ? budgetWebhookPreview.wouldSend
	                            ? "pass"
	                            : "warn"
	                          : ""
	                      }`}
	                    >
	                      <div className="budget-webhook-preview-head">
	                        <div>
	                          <strong>发送前模拟</strong>
	                          <span>
	                            生成最终 POST body、headers 摘要和规则判断；这里不会真的发送请求。
	                          </span>
	                        </div>
	                        <span
	                          className={`preflight-chip ${
	                            budgetWebhookPreview
	                              ? budgetWebhookPreview.wouldSend
	                                ? "pass"
	                                : "warn"
	                              : ""
	                          }`}
	                        >
	                          {budgetWebhookPreview
	                            ? budgetWebhookPreview.wouldSend
	                              ? "会发送"
	                              : "会拦截"
	                            : "未生成"}
	                        </span>
	                      </div>
	                      {budgetWebhookPreview ? (
	                        <>
		                          <div className="budget-webhook-preview-meta">
		                            <span>{budgetWebhookPreview.event}</span>
		                            <span>
		                              模板 {budgetWebhookPayloadTemplateLabel(budgetWebhookPreview.template)}
		                            </span>
	                            <span>{budgetWebhookPreview.bodyBytes} bytes</span>
	                            <span>
	                              {budgetWebhookPreview.hasSignature ? "签名已生成" : "未签名"}
	                            </span>
	                            <span>
	                              {budgetWebhookPreview.destination || "未填写 URL"}
	                            </span>
	                          </div>
	                          {!budgetWebhookPreview.wouldSend ? (
	                            <div className="budget-webhook-preview-warning">
	                              {budgetWebhookPreview.blockedReason}
	                            </div>
	                          ) : null}
	                          <pre className="budget-webhook-preview-code">
	                            {budgetWebhookPreview.body}
	                          </pre>
	                          <details className="budget-webhook-preview-headers">
	                            <summary>Headers 摘要</summary>
	                            <pre>
	                              {JSON.stringify(budgetWebhookPreview.headers, null, 2)}
	                            </pre>
	                          </details>
	                        </>
	                      ) : (
	                        <div className="empty-mini">
	                          点击“预览”后，这里会显示当前模板生成的最终 Payload。
	                        </div>
	                      )}
	                    </div>
	                  </div>
	                  <div className="budget-webhook-footer">
		                    <label className="inline-check">
		                      <input
		                        data-budget-webhook-resolved
		                        type="checkbox"
		                        checked={automationSettings.budgetAlertWebhookOnResolved}
	                        onChange={(event) =>
	                          setAutomationSettings((current) => ({
	                            ...current,
	                            budgetAlertWebhookOnResolved: event.target.checked,
	                          }))
	                        }
	                      />
	                      处理完成也推送
	                    </label>
	                    <span>
	                      默认 Payload 含 event、generatedAt、app 和 alert；Slack/飞书模板会改成对应机器人格式。
	                    </span>
	                  </div>
	                </div>
	                <div className="budget-webhook-deliveries">
	                  <div className="budget-webhook-deliveries-head">
	                    <div>
	                      <strong>Webhook 投递历史 / 失败重试队列</strong>
	                      <span>
	                        记录测试、预算告警、修复任务告警和处理完成事件；当前显示{" "}
	                        {filteredBudgetWebhookDeliveries.length} /{" "}
	                        {budgetWebhookDeliverySourceCounts.all} 条。
	                      </span>
	                    </div>
	                    <div className="budget-webhook-delivery-actions">
	                      <button
	                        className="button compact-button"
	                        type="button"
	                        onClick={() => void refreshBudgetWebhookDeliveries()}
	                        disabled={busy === "budget-webhook-refresh"}
	                      >
	                        {busy === "budget-webhook-refresh" ? (
	                          <Loader2 className="spin" size={14} />
	                        ) : (
	                          <RefreshCw size={14} />
	                        )}
	                        刷新
	                      </button>
	                      <button
	                        className="button compact-button publish"
	                        type="button"
	                        onClick={() => void retryFailedBudgetWebhookDeliveries()}
	                        disabled={
	                          filteredBudgetWebhookRetryable === 0 ||
	                          busy === "budget-webhook-retry-failed"
	                        }
	                      >
	                        {busy === "budget-webhook-retry-failed" ? (
	                          <Loader2 className="spin" size={14} />
	                        ) : (
	                          <RefreshCw size={14} />
	                        )}
	                        重试当前失败
	                      </button>
	                    </div>
	                  </div>
	                  <div className="budget-webhook-delivery-filters">
	                    {(
	                      [
	                        ["all", budgetWebhookDeliverySourceCounts.all],
	                        ["budget", budgetWebhookDeliverySourceCounts.budget],
	                        ["task_repair", budgetWebhookDeliverySourceCounts.task_repair],
	                        ["test", budgetWebhookDeliverySourceCounts.test],
	                      ] as Array<[BudgetWebhookDeliverySourceFilter, number]>
	                    ).map(([filter, count]) => (
	                      <button
	                        className={budgetWebhookDeliveryFilter === filter ? "selected" : ""}
	                        type="button"
	                        key={filter}
	                        onClick={() => setBudgetWebhookDeliveryFilter(filter)}
	                      >
	                        {budgetWebhookDeliverySourceLabel(filter)} {count}
	                      </button>
	                    ))}
	                  </div>
	                  <div className="budget-webhook-delivery-stats">
	                    <div>
	                      <span>成功</span>
	                      <strong>{filteredBudgetWebhookStats.success}</strong>
	                    </div>
	                    <div>
	                      <span>失败</span>
	                      <strong>{filteredBudgetWebhookStats.failed}</strong>
	                    </div>
	                    <div>
	                      <span>可重试</span>
	                      <strong>{filteredBudgetWebhookStats.retryable}</strong>
	                    </div>
	                    <div>
	                      <span>总投递</span>
	                      <strong>{filteredBudgetWebhookStats.total}</strong>
	                    </div>
	                  </div>
	                  {filteredBudgetWebhookFailureReasons.length > 0 ? (
	                    <div className="budget-webhook-failure-diagnostics">
	                      <div className="budget-webhook-failure-diagnostics-head">
	                        <div>
	                          <strong>失败快速诊断</strong>
	                          <span>
	                            主要原因：{filteredBudgetWebhookFailureReasons[0].label} ·{" "}
	                            {filteredBudgetWebhookFailureReasons[0].hint}
	                          </span>
	                        </div>
	                        <b>
	                          {filteredBudgetWebhookFailureReasons.reduce(
	                            (sum, item) => sum + item.count,
	                            0,
	                          )}{" "}
	                          条异常
	                        </b>
	                      </div>
	                      <div className="budget-webhook-failure-reasons">
	                        {filteredBudgetWebhookFailureReasons.slice(0, 4).map((reason) => (
	                          <span key={reason.kind}>
	                            <strong>{reason.label}</strong>
	                            <small>
	                              {reason.count} 条
	                              {reason.retryable > 0 ? ` · ${reason.retryable} 条可重试` : ""}
	                            </small>
	                            <button
	                              type="button"
	                              onClick={() => void handleBudgetWebhookFailureAction(reason)}
	                              disabled={busy === "budget-webhook-retry-failed"}
	                            >
	                              {busy === "budget-webhook-retry-failed" &&
	                              ["http_5xx", "timeout", "network", "unknown"].includes(
	                                reason.kind,
	                              ) ? (
	                                <Loader2 className="spin" size={12} />
	                              ) : null}
	                              {budgetWebhookFailureActionLabel(reason.kind)}
	                            </button>
	                          </span>
	                        ))}
	                      </div>
	                    </div>
	                  ) : null}
	                  {visibleBudgetWebhookDeliveries.length === 0 ? (
	                    <div className="budget-webhook-delivery-empty">
	                      当前筛选下暂无 Webhook 投递记录。点击“测试”或生成新告警后会出现在这里。
	                    </div>
	                  ) : (
		                    <div className="budget-webhook-delivery-list">
		                      {visibleBudgetWebhookDeliveries.map((delivery) => {
		                        const debugEntry = budgetWebhookDebugByDeliveryId.get(delivery.id);
		                        return (
		                          <div
		                            className={`budget-webhook-delivery-row ${delivery.status}`}
		                            key={delivery.id}
		                          >
		                            <div className="budget-webhook-delivery-main">
		                              <div className="budget-webhook-delivery-meta">
		                                <span>{budgetWebhookDeliveryStatusLabel(delivery.status)}</span>
		                                <span>{budgetWebhookDeliverySourceLabel(delivery.source)}</span>
		                                <span>{budgetWebhookDeliveryEventLabel(delivery.event)}</span>
		                                {debugEntry ? (
		                                  <button
		                                    className="budget-webhook-debug-link"
		                                    type="button"
		                                    onClick={() => focusBudgetWebhookDebugEntry(delivery.id)}
		                                  >
		                                    Receiver 已收到
		                                  </button>
		                                ) : null}
		                                <time>{formatTime(delivery.updatedAt)}</time>
		                              </div>
		                              <strong>{delivery.alertTitle}</strong>
		                              <small>
		                                {delivery.url || "未配置 URL"} · 第 {delivery.attempts}/
		                                {delivery.maxAttempts} 次
		                                {delivery.nextRetryAt
		                                  ? ` · 下次 ${formatTime(delivery.nextRetryAt)}`
		                                  : ""}
		                              </small>
		                              {debugEntry ? (
		                                <small>
		                                  Receiver：{formatTime(debugEntry.receivedAt)} ·{" "}
		                                  {debugEntry.bodyBytes} bytes
		                                </small>
		                              ) : null}
		                              {delivery.message ? <p>{delivery.message}</p> : null}
		                              {delivery.failureKind &&
		                              !["none", "pending"].includes(delivery.failureKind) ? (
		                                <small>
		                                  诊断：{delivery.failureLabel} · {delivery.failureHint}
		                                </small>
		                              ) : null}
		                            </div>
		                            {delivery.retryable ? (
		                              <button
		                                className="button compact-button"
		                                type="button"
		                                onClick={() => void retryBudgetWebhookDelivery(delivery)}
		                                disabled={busy === `budget-webhook-retry-${delivery.id}`}
		                              >
		                                {busy === `budget-webhook-retry-${delivery.id}` ? (
		                                  <Loader2 className="spin" size={14} />
		                                ) : (
		                                  <RefreshCw size={14} />
		                                )}
		                                重试
		                              </button>
		                            ) : null}
		                          </div>
		                        );
		                      })}
		                    </div>
	                  )}
	                </div>
	                <div className="budget-downgrade-config">
	                  <div className="budget-downgrade-head">
	                    <div>
	                      <strong>降档策略配置</strong>
	                      <span>一键降档会按下面顺序执行，只做能实际降低本轮成本的动作。</span>
	                    </div>
	                    <label className="field-label compact-field">
	                      预设
	                      <select
	                        className="input"
	                        value={budgetDowngradePreset}
	                        onChange={(event) => applyBudgetDowngradePreset(event.target.value)}
	                      >
	                        {BUDGET_DOWNGRADE_PRESETS.map((preset) => (
	                          <option value={preset.id} key={preset.id}>
	                            {preset.label}
	                          </option>
	                        ))}
	                        <option value="custom">自定义顺序</option>
	                      </select>
	                    </label>
	                  </div>
	                  <div className="budget-downgrade-order">
	                    {budgetDowngradeOrder.map((actionId, index) => {
	                      const action = budgetDowngradeActionMeta(actionId);
	                      return (
	                        <div className="budget-downgrade-step" key={actionId}>
	                          <span>{index + 1}</span>
	                          <div>
	                            <strong>{action.label}</strong>
	                            <small>{action.description}</small>
	                          </div>
	                          <button
	                            className="icon-button"
	                            type="button"
	                            title="上移"
	                            aria-label={`${action.label} 上移`}
	                            disabled={index === 0}
	                            onClick={() => moveBudgetDowngradeAction(actionId, -1)}
	                          >
	                            <ArrowUp size={14} />
	                          </button>
	                          <button
	                            className="icon-button"
	                            type="button"
	                            title="下移"
	                            aria-label={`${action.label} 下移`}
	                            disabled={index === budgetDowngradeOrder.length - 1}
	                            onClick={() => moveBudgetDowngradeAction(actionId, 1)}
	                          >
	                            <ArrowDown size={14} />
	                          </button>
	                        </div>
	                      );
		                    })}
		                  </div>
		                </div>
		                {budgetDowngradePreview ? (
		                  <div
		                    className={`budget-downgrade-preview ${
		                      budgetDowngradePreview.changed ? "changed" : "idle"
		                    }`}
		                  >
		                    <div className="budget-downgrade-preview-head">
		                      <div>
		                        <strong>降档前后对比预览</strong>
		                        <span>{budgetDowngradePreview.message}</span>
		                      </div>
		                      <div className="budget-downgrade-preview-actions">
		                        <button
		                          className="button compact-button publish"
		                          type="button"
		                          onClick={() => void applyBudgetDowngrade()}
		                          disabled={
		                            !budgetDowngradePreview.changed ||
		                            busy === "budget-downgrade"
		                          }
		                        >
		                          {busy === "budget-downgrade" ? (
		                            <Loader2 className="spin" size={14} />
		                          ) : (
		                            <Wand2 size={14} />
		                          )}
		                          确认执行
		                        </button>
		                        <button
		                          className="button compact-button"
		                          type="button"
		                          onClick={() => setBudgetDowngradePreview(null)}
		                        >
		                          清除预览
		                        </button>
		                      </div>
		                    </div>
		                    <div className="budget-downgrade-compare-grid">
		                      <div>
		                        <span>降档前</span>
		                        <strong>{moneyLabel(budgetDowngradePreview.before.estimatedCostUsd)}</strong>
		                        <small>{budgetDowngradePreview.before.callCount} 次调用</small>
		                      </div>
		                      <div>
		                        <span>降档后</span>
		                        <strong>{moneyLabel(budgetDowngradePreview.after.estimatedCostUsd)}</strong>
		                        <small>{budgetDowngradePreview.after.callCount} 次调用</small>
		                      </div>
		                      <div>
		                        <span>预计节省</span>
		                        <strong>
		                          {moneyLabel(
		                            Math.max(
		                              0,
		                              budgetDowngradePreview.before.estimatedCostUsd -
		                                budgetDowngradePreview.after.estimatedCostUsd,
		                            ),
		                          )}
		                        </strong>
		                        <small>本轮</small>
		                      </div>
		                      <div>
		                        <span>跑后预算</span>
		                        <strong>
		                          {budgetStatusLabel(
		                            budgetDowngradePreview.after.projectedBudget.status,
		                          )}
		                        </strong>
		                        <small>
		                          {moneyLabel(budgetDowngradePreview.after.projectedMonthlyCostUsd)}
		                        </small>
		                      </div>
		                    </div>
		                    {budgetDowngradePreview.changes.length > 0 ? (
		                      <div className="budget-downgrade-change-list">
		                        {budgetDowngradePreview.changes.map((change) => (
		                          <div key={change.id}>
		                            <strong>{change.label}</strong>
		                            <span>
		                              {String(change.before)} → {String(change.after)}
		                            </span>
		                            <small>{change.detail}</small>
		                          </div>
		                        ))}
		                      </div>
		                    ) : (
		                      <div className="budget-downgrade-noop">
		                        当前配置不用调整，直接运行不会超过本轮预算估算。
		                      </div>
		                    )}
		                  </div>
		                ) : null}
		                <div className="budget-strategy-history">
		                  <div className="budget-strategy-history-head">
		                    <div>
		                      <strong>预算策略版本历史</strong>
		                      <span>
		                        最近 {budgetStrategyHistory.length} 个版本，支持回滚预算、单价和降档顺序。
		                      </span>
		                    </div>
		                    <button
		                      className="button compact-button"
		                      type="button"
		                      onClick={() =>
		                        void withBusy("budget-history-refresh", async () => {
		                          await loadBudgetStrategyHistory();
		                        })
		                      }
		                      disabled={busy === "budget-history-refresh"}
		                    >
		                      {busy === "budget-history-refresh" ? (
		                        <Loader2 className="spin" size={14} />
		                      ) : (
		                        <RefreshCw size={14} />
		                      )}
		                      刷新
		                    </button>
		                  </div>
		                  {budgetStrategyHistory.length === 0 ? (
		                    <div className="budget-strategy-empty">
		                      暂无预算策略历史。保存预算或执行降档后会出现在这里。
		                    </div>
		                  ) : (
		                    <div className="budget-strategy-list">
		                      {budgetStrategyHistory.slice(0, 5).map((entry) => {
		                        const expanded = expandedBudgetStrategyId === entry.id;
		                        const snapshotCount = Object.keys(
		                          entry.afterSnapshot ?? entry.snapshot ?? {},
		                        ).length;
		                        return (
		                        <div
		                          className={`budget-strategy-entry ${expanded ? "expanded" : ""}`}
		                          key={entry.id}
		                        >
		                          <div className="budget-strategy-entry-main">
		                            <div className="budget-strategy-entry-meta">
		                              <span>{entry.reasonLabel}</span>
		                              <time>{formatTime(entry.createdAt)}</time>
		                              <small>
		                                {entry.changes.length} 项变更 · {snapshotCount} 字段快照
		                              </small>
		                            </div>
		                            <strong>{entry.summary}</strong>
		                            {entry.changes.length > 0 ? (
		                              <div className="budget-strategy-change-chips">
		                                {entry.changes.slice(0, 3).map((change) => (
		                                  <span key={`${entry.id}-${change.id}`}>
		                                    {change.label}: {String(change.before)} →{" "}
		                                    {String(change.after)}
		                                  </span>
		                                ))}
		                                {entry.changes.length > 3 ? (
		                                  <span>另 {entry.changes.length - 3} 项</span>
		                                ) : null}
		                              </div>
		                            ) : null}
		                            {expanded ? (
		                              <div className="budget-strategy-detail">
		                                {entry.changes.length === 0 ? (
		                                  <div className="budget-strategy-detail-empty">
		                                    这个版本没有具体字段变化。
		                                  </div>
		                                ) : (
		                                  entry.changes.map((change) => (
		                                    <div key={`${entry.id}-detail-${change.id}`}>
		                                      <strong>{change.label}</strong>
		                                      <span>
		                                        {String(change.before)} → {String(change.after)}
		                                      </span>
		                                      <small>{change.detail}</small>
		                                    </div>
		                                  ))
		                                )}
		                              </div>
		                            ) : null}
		                          </div>
		                          <div className="budget-strategy-entry-actions">
		                            <button
		                              className="button compact-button"
		                              type="button"
		                              onClick={() =>
		                                setExpandedBudgetStrategyId((current) =>
		                                  current === entry.id ? "" : entry.id,
		                                )
		                              }
		                            >
		                              <ListFilter size={14} />
		                              {expanded ? "收起" : "详情"}
		                            </button>
		                            <button
		                              className="button compact-button"
		                              type="button"
		                              onClick={() => void rollbackBudgetStrategy(entry)}
		                              disabled={busy === `budget-rollback-${entry.id}`}
		                            >
		                              {busy === `budget-rollback-${entry.id}` ? (
		                                <Loader2 className="spin" size={14} />
		                              ) : (
		                                <RefreshCw size={14} />
		                              )}
		                              回滚
		                            </button>
		                          </div>
		                        </div>
		                      );
		                      })}
		                    </div>
		                  )}
		                </div>
		                <div className="budget-summary-grid">
                  <div>
                    <span>单轮成本</span>
                    <strong>{moneyLabel(budgetEstimate.perRunCost)}</strong>
                  </div>
                  <div>
                    <span>每日成本</span>
                    <strong>{moneyLabel(budgetEstimate.dailyCost)}</strong>
                  </div>
                  <div>
                    <span>月预计</span>
                    <strong>{moneyLabel(budgetEstimate.monthlyCost)}</strong>
                  </div>
                  <div>
                    <span>预算占用</span>
                    <strong>{budgetEstimate.budgetUsedPercent}%</strong>
                  </div>
                  <div>
                    <span>API/月</span>
                    <strong>{budgetEstimate.callsPerMonth}</strong>
                  </div>
                  <div>
                    <span>成稿/月</span>
                    <strong>{budgetEstimate.articlesPerMonth}</strong>
                  </div>
                </div>
                <div className="budget-detail-grid">
                  {budgetEstimate.rows.map((row) => (
                    <div className={row.callsPerRun > 0 ? "active" : ""} key={row.id}>
                      <strong>{row.label}</strong>
                      <span>
                        {row.callsPerRun} 次/轮 · {moneyLabel(row.unitCost)} /次 ·{" "}
                        {moneyLabel(row.runCost)}
                      </span>
                    </div>
                  ))}
                </div>
                {budgetEstimate.warnings.length > 0 ? (
                  <div className="budget-warnings">
                    {budgetEstimate.warnings.map((warning) => (
                      <span key={warning}>{warning}</span>
                    ))}
                  </div>
                ) : null}
              </div>
              <div
                className={`budget-alert-inbox ${
                  budgetAlertSummary.critical > 0
                    ? "critical"
                    : budgetAlertSummary.warn > 0
                      ? "warn"
                      : "ok"
                }`}
              >
                <div className="budget-alert-head">
                  <div>
                    <strong>自动化告警收件箱</strong>
                    <span>
                      自动汇总月预算、下一轮预估、Worker 暂停、成本异常和修复任务风险。
                    </span>
                  </div>
                  <div className="budget-alert-actions">
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() => void refreshBudgetAlerts()}
                      disabled={busy === "budget-alert-refresh"}
                    >
                      {busy === "budget-alert-refresh" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      刷新
                    </button>
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() => void clearResolvedBudgetAlerts()}
                      disabled={
                        budgetAlertSummary.resolved === 0 ||
                        busy === "budget-alert-clear"
                      }
                    >
                      {busy === "budget-alert-clear" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      清空已处理
                    </button>
                  </div>
                </div>
                <div className="budget-alert-stats">
                  <div>
                    <span>未读</span>
                    <strong>{budgetAlertSummary.unread}</strong>
                  </div>
                  <div>
                    <span>未处理</span>
                    <strong>{budgetAlertSummary.active}</strong>
                  </div>
                  <div>
                    <span>严重</span>
                    <strong>{budgetAlertSummary.critical}</strong>
                  </div>
                  <div>
                    <span>已处理</span>
                    <strong>{budgetAlertSummary.resolved}</strong>
                  </div>
                </div>
                {visibleBudgetAlerts.length === 0 ? (
                  <div className="budget-alert-empty">
                    <CheckCircle2 size={16} />
                    暂无自动化告警。刷新后会重新检查预算、下一轮预估和修复任务。
                  </div>
                ) : (
                  <div className="budget-alert-list">
                    {visibleBudgetAlerts.map((alert) => (
                      <div
                        className={`budget-alert-row ${alert.severity} ${alert.status}`}
                        key={alert.id}
                      >
                        <div className="budget-alert-icon">
                          {alert.severity === "info" ? (
                            <CheckCircle2 size={15} />
                          ) : (
                            <AlertTriangle size={15} />
                          )}
                        </div>
                        <div className="budget-alert-main">
                          <div className="budget-alert-meta">
                            <span>{budgetAlertSeverityLabel(alert.severity)}</span>
                            <span>{budgetAlertSourceLabel(alert.source)}</span>
                            <span>{budgetAlertStatusLabel(alert.status)}</span>
                            <time>{formatTime(alert.updatedAt || alert.createdAt)}</time>
                          </div>
                          <strong>{alert.title}</strong>
                          <p>{alert.message}</p>
                          {alert.actionLabel ? (
                            <small>{alert.actionLabel}</small>
                          ) : null}
                        </div>
                        <div className="budget-alert-row-actions">
                          {alert.actionLabel ? (
                            <button
                              className="button compact-button"
                              type="button"
                              onClick={() => openBudgetAlertAction(alert)}
                            >
                              <ListFilter size={14} />
                              去处理
                            </button>
                          ) : null}
                          {alert.status === "unread" ? (
                            <button
                              className="button compact-button"
                              type="button"
                              onClick={() => void updateBudgetAlertStatus(alert, "read")}
                              disabled={busy === `budget-alert-${alert.id}`}
                            >
                              标已读
                            </button>
                          ) : null}
                          {alert.status !== "resolved" ? (
                            <button
                              className="button compact-button publish"
                              type="button"
                              onClick={() =>
                                void updateBudgetAlertStatus(alert, "resolved")
                              }
                              disabled={busy === `budget-alert-${alert.id}`}
                            >
                              {busy === `budget-alert-${alert.id}` ? (
                                <Loader2 className="spin" size={14} />
                              ) : (
                                <CheckCircle2 size={14} />
                              )}
                              处理完成
                            </button>
                          ) : (
                            <button
                              className="button compact-button"
                              type="button"
                              onClick={() => void updateBudgetAlertStatus(alert, "read")}
                              disabled={busy === `budget-alert-${alert.id}`}
                            >
                              重新打开
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className={`cost-ledger-panel ${currentBudgetStatus?.status ?? "ok"}`}>
                <div className="cost-ledger-head">
                  <div>
                    <strong>真实 API 调用日志 / 成本流水</strong>
                    <span>
                      记录 AI、采集、封面上传和 Gainbrief 发布调用，成本按上方单价估算。
                    </span>
                  </div>
                  <div className="cost-ledger-actions">
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() => void refreshCostLedger()}
                      disabled={busy === "cost-ledger-refresh"}
                    >
                      {busy === "cost-ledger-refresh" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      刷新
                    </button>
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() => void clearCostLedger()}
                      disabled={busy === "cost-ledger-clear"}
                    >
                      {busy === "cost-ledger-clear" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      清空
                    </button>
                  </div>
                </div>
                {currentBudgetStatus ? (
                  <div className={`cost-budget-alert ${currentBudgetStatus.status}`}>
                    <AlertTriangle size={14} />
                    <span>{currentBudgetStatus.message}</span>
                  </div>
                ) : null}
                <div className="cost-ledger-summary">
                  <div>
                    <span>今日成本</span>
                    <strong>{moneyLabel(apiCostSummary?.todayCostUsd ?? 0)}</strong>
                  </div>
                  <div>
                    <span>本月成本</span>
                    <strong>{moneyLabel(apiCostSummary?.monthCostUsd ?? 0)}</strong>
                  </div>
                  <div>
                    <span>今日调用</span>
                    <strong>{apiCostSummary?.todayCalls ?? 0}</strong>
                  </div>
                  <div>
                    <span>本月调用</span>
                    <strong>{apiCostSummary?.monthCalls ?? 0}</strong>
                  </div>
                  <div>
                    <span>失败调用</span>
                    <strong>{apiCostSummary?.failedCalls ?? 0}</strong>
                  </div>
                  <div>
                    <span>预算占用</span>
                    <strong>{currentBudgetStatus?.usedPercent ?? 0}%</strong>
                  </div>
                </div>
                <div className="cost-ledger-ops">
                  {topApiCostOperations.length === 0 ? (
                    <span className="cost-ledger-empty">暂无分类流水</span>
                  ) : (
                    topApiCostOperations.map((item) => (
                      <span className="cost-op-chip" key={item.operation}>
                        {item.label || apiCostOperationLabel(item.operation)} · {item.calls} 次 ·{" "}
                        {moneyLabel(item.costUsd)}
                      </span>
                    ))
                  )}
                </div>
                <div className="cost-ledger-list">
                  {recentApiCostEntries.length === 0 ? (
                    <div className="empty-mini">
                      暂无真实 API 调用记录。跑一次 AI、采集、封面或发布后这里会自动出现流水。
                    </div>
                  ) : (
                    recentApiCostEntries.map((entry) => {
                      const detailParts = [
                        entry.operationLabel || apiCostOperationLabel(entry.operation),
                        entry.provider && entry.model
                          ? `${entry.provider} · ${entry.model}`
                          : entry.accountLabel,
                        durationMsLabel(entry.durationMs),
                        apiCostStatusLabel(entry.status),
                      ].filter(Boolean);
                      return (
                        <div className={`cost-ledger-row ${entry.status}`} key={entry.id}>
                          <span />
                          <div>
                            <strong>{entry.itemTitle || entry.label}</strong>
                            <small>
                              {formatTime(entry.createdAt)} · {detailParts.join(" · ")}
                            </small>
                          </div>
                          <b>{moneyLabel(entry.costUsd)}</b>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
              <div className="publish-simulation-panel">
                <div className="publish-simulation-head">
                  <div>
                    <strong>发布策略模拟器</strong>
                    <span>
                      用假账号和假任务压测当前发布间隔、失败降速、暂停和重试策略。
                    </span>
                  </div>
                  <button
                    className="button compact-button publish"
                    type="button"
                    onClick={() => void runPublishPolicySimulation()}
                    disabled={busy === "publish-simulation"}
                  >
                    {busy === "publish-simulation" ? (
                      <Loader2 className="spin" size={14} />
                    ) : (
                      <Activity size={14} />
                    )}
                    跑压测
                  </button>
                </div>
                <div className="publish-simulation-controls">
                  <label className="field-label">
                    假账号数
                    <input
                      className="input"
                      value={simulationAccountCount}
                      onChange={(event) => setSimulationAccountCount(event.target.value)}
                      inputMode="numeric"
                    />
                  </label>
                  <label className="field-label">
                    假任务数
                    <input
                      className="input"
                      value={simulationJobCount}
                      onChange={(event) => setSimulationJobCount(event.target.value)}
                      inputMode="numeric"
                    />
                  </label>
                  <label className="field-label">
                    日上限
                    <input
                      className="input"
                      value={simulationDailyLimit}
                      onChange={(event) => setSimulationDailyLimit(event.target.value)}
                      inputMode="numeric"
                    />
                  </label>
                  <label className="field-label">
                    账号冷却
                    <input
                      className="input"
                      value={simulationCooldownMinutes}
                      onChange={(event) => setSimulationCooldownMinutes(event.target.value)}
                      inputMode="numeric"
                    />
                  </label>
                  <label className="field-label">
                    失败率 %
                    <input
                      className="input"
                      value={simulationFailureRate}
                      onChange={(event) => setSimulationFailureRate(event.target.value)}
                      inputMode="numeric"
                    />
                  </label>
                  <label className="field-label">
                    Seed
                    <input
                      className="input"
                      value={simulationSeed}
                      onChange={(event) => setSimulationSeed(event.target.value)}
                      spellCheck={false}
                    />
                  </label>
                </div>
                <div className="publish-simulation-policy">
                  <span>每轮 {automationSettings.publishBatchSize} 条</span>
                  <span>间隔 {automationSettings.publishSpacingMinutes} 分钟</span>
                  <span>重试 {automationSettings.maxAttempts} 次</span>
                  <span>降速 {automationSettings.accountFailureBackoffMinutes ?? 0} 分钟</span>
                  <span>暂停 {automationSettings.accountFailurePauseMinutes ?? 0} 分钟</span>
                </div>
                {pendingSimulationTune ? (
                  <div className="publish-simulation-pending">
                    <div>
                      <strong>
                        {pendingSimulationTune.source === "history"
                          ? "已载入历史参数，尚未保存"
                          : "已应用压测建议，尚未保存"}
                      </strong>
                      <span>
                        {pendingSimulationTune.title} · {pendingSimulationTune.detail} ·
                        保存后会写入“预算策略版本历史”，可回滚。
                      </span>
                    </div>
                    <button
                      className="button compact-button publish"
                      type="button"
                      onClick={saveAutomationSettings}
                      disabled={busy === "automation-save"}
                    >
                      {busy === "automation-save" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <Save size={14} />
                      )}
                      保存调参
                    </button>
                  </div>
                ) : null}
                {publishSimulationHistory.length > 0 ? (
                  <div className="publish-simulation-history-summary">
                    {[
                      {
                        id: "fastest",
                        label: "最高吞吐",
                        entry: publishSimulationHistorySummary.fastest,
                        detail: publishSimulationHistorySummary.fastest
                          ? `${publishSimulationHistorySummary.fastest.summary.throughputPerHour} 条/小时 · 成功 ${publishSimulationHistorySummary.fastest.summary.published}`
                          : "",
                      },
                      {
                        id: "stable",
                        label: "最稳记录",
                        entry: publishSimulationHistorySummary.stable,
                        detail: publishSimulationHistorySummary.stable
                          ? `终态失败 ${publishSimulationHistorySummary.stable.summary.terminalFailed} · 待处理 ${publishSimulationHistorySummary.stable.summary.pending}`
                          : "",
                      },
                      {
                        id: "latest",
                        label: "最近一次",
                        entry: publishSimulationHistorySummary.latest,
                        detail: publishSimulationHistorySummary.latest
                          ? `${formatTime(
                              publishSimulationHistorySummary.latest.createdAt ||
                                publishSimulationHistorySummary.latest.generatedAt,
                            )} · 失败率 ${publishSimulationHistorySummary.latest.options.failureRate}%`
                          : "",
                      },
                    ].map((item) => {
                      const entry = item.entry;
                      return entry ? (
                        <button
                          className="publish-simulation-history-card"
                          type="button"
                          key={item.id}
                          onClick={() => loadPublishSimulationRun(entry)}
                        >
                          <span>{item.label}</span>
                          <strong>
                            {entry.options.accountCount} 账号 / {entry.options.jobCount} 任务
                          </strong>
                          <small>{item.detail}</small>
                        </button>
                      ) : null;
                    })}
                  </div>
                ) : null}
                {publishSimulationBaseline ? (
                  <div className="publish-simulation-baseline">
                    <div className="publish-simulation-baseline-head">
                      <div>
                        <strong>基线对比</strong>
                        <span>
                          基线 {formatTime(
                            publishSimulationBaseline.createdAt ||
                              publishSimulationBaseline.generatedAt,
                          )} · {publishSimulationBaseline.options.accountCount} 账号 /{" "}
                          {publishSimulationBaseline.options.jobCount} 任务
                        </span>
                      </div>
                      <div className="publish-simulation-baseline-actions">
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={() => loadPublishSimulationRun(publishSimulationBaseline)}
                        >
                          <ListFilter size={14} />
                          载入基线
                        </button>
                        <button
                          className="button compact-button publish"
                          type="button"
                          onClick={() =>
                            void runPublishPolicySimulation(publishSimulationBaseline.options)
                          }
                          disabled={busy === "publish-simulation"}
                        >
                          {busy === "publish-simulation" ? (
                            <Loader2 className="spin" size={14} />
                          ) : (
                            <Activity size={14} />
                          )}
                          复跑基线
                        </button>
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={() => setPublishSimulationBaselineId("")}
                        >
                          <RefreshCw size={14} />
                          清除
                        </button>
                      </div>
                    </div>
                    {publishSimulationBaselineVerdict ? (
                      <div
                        className={`publish-simulation-baseline-verdict ${publishSimulationBaselineVerdict.tone}`}
                      >
                        <strong>{publishSimulationBaselineVerdict.title}</strong>
                        <span>{publishSimulationBaselineVerdict.detail}</span>
                      </div>
                    ) : null}
                    {publishSimulationBaselineMetrics.length > 0 ? (
                      <div className="publish-simulation-baseline-metrics">
                        {publishSimulationBaselineMetrics.map((item) => (
                          <div
                            className={`publish-simulation-baseline-metric ${item.tone}`}
                            key={item.id}
                          >
                            <span>{item.label}</span>
                            <strong>{item.value}</strong>
                            <small>{item.detail}</small>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="publish-simulation-baseline-empty">
                        已保存基线。跑一次新压测后会显示吞吐、失败、耗时和剩余待发的差值。
                      </div>
                    )}
                  </div>
                ) : null}
                {publishSimulation ? (
                  <div className="publish-simulation-result">
                    <div className="publish-simulation-current-head">
                      <div>
                        <strong>当前压测结果</strong>
                        <span>
                          {formatTime(
                            publishSimulation.createdAt || publishSimulation.generatedAt,
                          )} · Seed {publishSimulation.options.seed}
                        </span>
                      </div>
                      <button
                        className="button compact-button publish"
                        type="button"
                        onClick={() => setPublishSimulationBaseline(publishSimulation)}
                        disabled={
                          publishSimulationBaselineId ===
                          publishSimulationEntryId(publishSimulation)
                        }
                      >
                        <CheckCircle2 size={14} />
                        {publishSimulationBaselineId ===
                        publishSimulationEntryId(publishSimulation)
                          ? "当前是基线"
                          : "设当前为基线"}
                      </button>
                    </div>
                    <div className="publish-simulation-summary">
                      <div>
                        <span>成功发布</span>
                        <strong>{publishSimulation.summary.published}</strong>
                      </div>
                      <div>
                        <span>终态失败</span>
                        <strong>{publishSimulation.summary.terminalFailed}</strong>
                      </div>
                      <div>
                        <span>耗时</span>
                        <strong>{publishSimulation.summary.totalMinutes} 分</strong>
                      </div>
                      <div>
                        <span>吞吐/小时</span>
                        <strong>{publishSimulation.summary.throughputPerHour}</strong>
                      </div>
                      <div>
                        <span>限速等待</span>
                        <strong>{publishSimulation.summary.rateLimitedMinutes} 分</strong>
                      </div>
                      <div>
                        <span>暂停/降速</span>
                        <strong>
                          {publishSimulation.summary.pausedAccounts}/
                          {publishSimulation.summary.slowedAccounts}
                        </strong>
                      </div>
                    </div>
                    {publishSimulation.recommendations?.length > 0 ? (
                      <div className="publish-simulation-recommendations">
                        {publishSimulation.recommendations.map((item) => (
                          <div
                            className={`publish-simulation-recommendation ${item.severity}`}
                            key={item.id}
                          >
                            <span>
                              {item.severity === "error"
                                ? "阻塞"
                                : item.severity === "warn"
                                  ? "建议"
                                  : "稳定"}
                            </span>
                            <div>
                              <strong>{item.title}</strong>
                              <small>{item.detail}</small>
                              <em>{item.action}</em>
                              {item.settingsPatch || item.simulationPatch ? (
                                <button
                                  className="publish-simulation-apply"
                                  type="button"
                                  onClick={() => applyPublishSimulationRecommendation(item)}
                                >
                                  应用建议
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <div className="publish-simulation-columns">
                      <div className="publish-simulation-list">
                        <div className="mini-title">账号结果</div>
                        {publishSimulation.accountStats.map((item) => (
                          <div className="publish-simulation-account" key={item.accountId}>
                            <strong>{item.label}</strong>
                            <span>
                              成功 {item.published} · 失败 {item.failed} · 尝试{" "}
                              {item.attempts}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="publish-simulation-list">
                        <div className="mini-title">模拟时间线</div>
                        {publishSimulation.events.slice(0, 10).map((event) => (
                          <div
                            className={`publish-simulation-event ${event.status}`}
                            key={event.id}
                          >
                            <span>{event.status === "published" ? "成" : event.status === "retry" ? "重" : "败"}</span>
                            <div>
                              <strong>{event.title}</strong>
                              <small>
                                {formatTime(event.at)} · {event.accountLabel} · 第{" "}
                                {event.attempt} 次
                              </small>
                            </div>
                          </div>
                        ))}
                        {publishSimulation.blockedReasons.length > 0 ? (
                          <div className="publish-simulation-blocks">
                            {publishSimulation.blockedReasons.slice(0, 3).map((item) => (
                              <small key={`${item.at}-${item.reason}`}>
                                {formatTime(item.at)} · {item.reason}
                              </small>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="empty-mini">跑一次压测后，这里会显示吞吐、失败、限速等待和账号分布。</div>
                )}
                <div className="publish-simulation-history">
                  <div className="publish-simulation-history-head">
                    <div>
                      <strong>最近压测记录</strong>
                      <span>保留最近 {publishSimulationHistory.length} 次，用于复盘参数和复跑。</span>
                    </div>
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() =>
                        void withBusy("publish-simulation-history", async () => {
                          await loadPublishSimulationHistory();
                        })
                      }
                      disabled={busy === "publish-simulation-history"}
                    >
                      {busy === "publish-simulation-history" ? (
                        <Loader2 className="spin" size={14} />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      刷新
                    </button>
                  </div>
                  {publishSimulationHistory.length === 0 ? (
                    <div className="empty-mini">暂无压测记录。跑一次压测后会自动保存。</div>
                  ) : (
                    <div className="publish-simulation-history-list">
                      {publishSimulationHistory.slice(0, 5).map((entry) => {
                        const entryId = publishSimulationEntryId(entry);
                        const isBaseline = entryId === publishSimulationBaselineId;
                        return (
                          <div
                            className={`publish-simulation-history-row ${
                              isBaseline ? "baseline" : ""
                            }`}
                            key={entryId}
                          >
                            <div>
                              <strong>
                                成功 {entry.summary.published} · 失败{" "}
                                {entry.summary.terminalFailed}
                                {isBaseline ? (
                                  <em className="publish-simulation-baseline-badge">
                                    基线
                                  </em>
                                ) : null}
                              </strong>
                              <span>
                                {formatTime(entry.createdAt || entry.generatedAt)} · 账号{" "}
                                {entry.options.accountCount} · 任务 {entry.options.jobCount} ·
                                吞吐 {entry.summary.throughputPerHour}/小时 · 失败率{" "}
                                {entry.options.failureRate}%
                              </span>
                            </div>
                            <div className="publish-simulation-history-actions">
                              <button
                                className="button compact-button"
                                type="button"
                                onClick={() => setPublishSimulationBaseline(entry)}
                                disabled={isBaseline}
                              >
                                <CheckCircle2 size={14} />
                                {isBaseline ? "已是基线" : "设基线"}
                              </button>
                              <button
                                className="button compact-button"
                                type="button"
                                onClick={() => loadPublishSimulationRun(entry)}
                              >
                                <ListFilter size={14} />
                                载入参数
                              </button>
                              <button
                                className="button compact-button publish"
                                type="button"
                                onClick={() => void runPublishPolicySimulation(entry.options)}
                                disabled={busy === "publish-simulation"}
                              >
                                {busy === "publish-simulation" ? (
                                  <Loader2 className="spin" size={14} />
                                ) : (
                                  <Activity size={14} />
                                )}
                                复跑
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              <div className="automation-advanced-grid">
                <label className="field-label">
                  RSS 每源条数
                  <input
                    className="input"
                    value={automationSettings.rssLimit}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        rssLimit: Number(event.target.value) || 1,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  发布间隔分钟
                  <input
                    className="input"
                    value={automationSettings.publishSpacingMinutes}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        publishSpacingMinutes: Number(event.target.value) || 0,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  最低素材评分
                  <input
                    className="input"
                    value={
                      automationSettings.minPriorityScore ??
                      DEFAULT_AUTOMATION_SETTINGS.minPriorityScore
                    }
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        minPriorityScore: Number(event.target.value) || 0,
                      }))
                    }
                    min={0}
                    max={100}
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  采集源熔断阈值
                  <input
                    className="input"
                    value={automationSettings.sourceFailureTripCount}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        sourceFailureTripCount: Number(event.target.value) || 1,
                      }))
                    }
                    inputMode="numeric"
                  />
                </label>
              </div>
              <label className="field-label">
                默认账号分组
                <input
                  className="input"
                  value={automationSettings.defaultAccountGroup}
                  onChange={(event) =>
                    setAutomationSettings((current) => ({
                      ...current,
                      defaultAccountGroup: event.target.value,
                    }))
                  }
                  placeholder="留空=全部账号"
                  list="account-groups"
                />
              </label>
              <div className="automation-skill-grid">
                <label className="field-label">
                  最少引用资料
                  <input
                    className="input"
                    value={
                      automationSettings.minCitationSources ??
                      DEFAULT_AUTOMATION_SETTINGS.minCitationSources
                    }
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        minCitationSources: Number(event.target.value) || 1,
                      }))
                    }
                    min={1}
                    max={6}
                    inputMode="numeric"
                  />
                </label>
                <label className="field-label">
                  默认状态
                  <select
                    className="input"
                    value={automationSettings.defaultPostStatus}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        defaultPostStatus: event.target.value as Status,
                      }))
                    }
                  >
                    <option value="draft">草稿</option>
                    <option value="published">发布</option>
                  </select>
                </label>
                <label className="field-label">
                  成稿 Skill
                  <select
                    className="input"
                    value={automationSettings.creatorPromptSkillId}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        creatorPromptSkillId: event.target.value,
                      }))
                    }
                  >
                    <option value="">默认内置提示词</option>
                    {promptSkills.map((skill) => (
                      <option value={skill.id} key={skill.id}>
                        {skill.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  封面 Skill
                  <select
                    className="input"
                    value={automationSettings.imagePromptSkillId}
                    onChange={(event) =>
                      setAutomationSettings((current) => ({
                        ...current,
                        imagePromptSkillId: event.target.value,
                      }))
                    }
                  >
                    <option value="">默认内置提示词</option>
                    {promptSkills.map((skill) => (
                      <option value={skill.id} key={skill.id}>
                        {skill.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field-label">
                全局采集标签
                <input
                  className="input"
                  value={automationTags}
                  onChange={(event) => setAutomationTags(event.target.value)}
                  placeholder="auto, rss"
                />
              </label>
              <div className="source-manager">
                <div className="mini-title">采集源管理</div>
                <div className="source-template-library">
                  <div className="source-template-head">
                    <div>
                      <strong>采集源模板库</strong>
                      <span>已验证的 RSS / 网页源，一键导入后可立即试跑。</span>
                    </div>
                    <div className="source-template-actions">
                      <select
                        className="input"
                        value={sourceTemplateCategory}
                        onChange={(event) =>
                          setSourceTemplateCategory(
                            event.target.value as SourceTemplateCategory | "all",
                          )
                        }
                        aria-label="模板分类"
                      >
                        {SOURCE_TEMPLATE_CATEGORIES.map((category) => (
                          <option value={category} key={category}>
                            {SOURCE_TEMPLATE_CATEGORY_LABELS[category]}
                          </option>
                        ))}
                      </select>
                      <button
                        className="button"
                        type="button"
                        onClick={() => importSourceTemplates(filteredSourceTemplates)}
                      >
                        <Plus size={15} />
                        导入当前分类
                      </button>
                    </div>
                  </div>
                  <div className="source-template-list">
                    {filteredSourceTemplates.map((template) => {
                      const exists = sourceTemplateExistingUrls.has(
                        normalizedSourceUrl(template.url),
                      );
                      return (
                        <div className={`source-template-row ${exists ? "imported" : ""}`} key={template.id}>
                          <span>{template.type === "rss" ? "RSS" : "网页"}</span>
                          <div>
                            <strong>{template.label}</strong>
                            <small>{template.description}</small>
                          </div>
                          <em>{SOURCE_TEMPLATE_CATEGORY_LABELS[template.category]}</em>
                          <button
                            className="button"
                            type="button"
                            onClick={() => importSourceTemplate(template)}
                            disabled={exists}
                          >
                            {exists ? "已导入" : "导入"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="source-form">
                  <select
                    className="input"
                    value={newSourceType}
                    onChange={(event) => setNewSourceType(event.target.value as CollectSource["type"])}
                    aria-label="采集源类型"
                  >
                    <option value="rss">RSS</option>
                    <option value="url">网页</option>
                  </select>
                  <input
                    className="input"
                    value={newSourceLabel}
                    onChange={(event) => setNewSourceLabel(event.target.value)}
                    placeholder="名称"
                  />
                  <input
                    className="input source-url-input"
                    value={newSourceUrl}
                    onChange={(event) => setNewSourceUrl(event.target.value)}
                    placeholder="https://example.com/feed.xml"
                    spellCheck={false}
                  />
                  <input
                    className="input"
                    value={newSourceCategory}
                    onChange={(event) => setNewSourceCategory(event.target.value)}
                    placeholder="分类"
                  />
                  <input
                    className="input"
                    value={newSourceTags}
                    onChange={(event) => setNewSourceTags(event.target.value)}
                    placeholder="标签"
                  />
                  <input
                    className="input"
                    value={newSourceLimit}
                    onChange={(event) => setNewSourceLimit(event.target.value)}
                    aria-label="单源条数"
                    inputMode="numeric"
                  />
                  <button className="button" type="button" onClick={addCollectSource}>
                    <Plus size={15} />
                    添加源
                  </button>
                </div>
                <div className="source-list">
                  {automationSettings.collectSources.length === 0 ? (
                    <div className="empty-mini">暂无采集源。添加 RSS 或网页链接后保存。</div>
                  ) : (
                    automationSettings.collectSources.map((source) => {
                      const sourceHealthText = collectSourceHealthText(
                        source,
                        automationSettings.sourceFailureTripCount,
                      );
                      const sourceRunSummary = collectSourceRunSummaryById.get(source.id);
                      const sourceTripped =
                        (source.failureStreak ?? 0) >=
                        automationSettings.sourceFailureTripCount;
                      return (
                      <article
                        className={`source-card ${source.enabled ? "" : "disabled"} ${
                          sourceTripped ? "tripped" : sourceHealthText ? "warning" : ""
                        }`}
                        key={source.id}
                      >
                        <div className="source-card-main">
                          <label className="inline-check source-enable">
                            <input
                              type="checkbox"
                              checked={source.enabled}
                              onChange={(event) =>
                                updateCollectSource(source.id, { enabled: event.target.checked })
                              }
                            />
                            {source.enabled ? "启用" : "停用"}
                          </label>
                          <span className="stage-chip">
                            {source.type === "rss" ? "RSS" : "网页"}
                          </span>
                          <strong>{source.label}</strong>
                          {sourceHealthText ? (
                            <span className={`source-health ${sourceTripped ? "tripped" : ""}`}>
                              {sourceHealthText}
                            </span>
                          ) : null}
                          <small>{source.url}</small>
                          <button
                            className="button source-run-button"
                            type="button"
                            onClick={() => void runCollectSource(source)}
                            disabled={busy === `source-run-${source.id}`}
                          >
                            {busy === `source-run-${source.id}` ? (
                              <Loader2 className="spin" size={15} />
                            ) : (
                              <RefreshCw size={15} />
                            )}
                            立即采集
                          </button>
                          {sourceHealthText ? (
                            <button
                              className="button source-run-button"
                              type="button"
                              onClick={() => void resetCollectSourceHealth(source)}
                              disabled={busy === `source-reset-${source.id}`}
                            >
                              {busy === `source-reset-${source.id}` ? (
                                <Loader2 className="spin" size={15} />
                              ) : (
                                <ShieldCheck size={15} />
                              )}
                              恢复健康
                            </button>
                          ) : null}
                        </div>
                        {source.lastRunAt ? (
                          <div className={`source-run-state ${source.lastRunStatus || ""}`}>
                            <span>
                              {source.lastRunStatus === "failed"
                                ? "上次失败"
                                : source.lastRunStatus === "reset"
                                  ? "已重置"
                                  : "上次成功"}
                            </span>
                            <small>
                              {formatTime(source.lastRunAt)} · 新增 {source.lastCollected ?? 0} 条，
                              跳过 {source.lastSkipped ?? 0} 条
                              {source.lastRunMessage ? ` · ${source.lastRunMessage}` : ""}
                              {source.trippedAt ? ` · ${formatTime(source.trippedAt)} 熔断` : ""}
                            </small>
                          </div>
                        ) : null}
                        {sourceRunSummary ? (
                          <div className="source-quality-strip">
                            <span>近 {sourceRunSummary.totalRuns} 次</span>
                            <span>成功率 {sourceRunSummary.successRate}%</span>
                            <span>新增 {sourceRunSummary.collected}</span>
                            <span>跳过 {sourceRunSummary.skipped}</span>
                            {sourceRunSummary.failedRuns > 0 ? (
                              <span className="warn">失败 {sourceRunSummary.failedRuns}</span>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="source-card-fields">
                          <input
                            className="input"
                            value={source.label}
                            onChange={(event) =>
                              updateCollectSource(source.id, { label: event.target.value })
                            }
                            aria-label="采集源名称"
                          />
                          <select
                            className="input"
                            value={source.type}
                            onChange={(event) =>
                              updateCollectSource(source.id, {
                                type: event.target.value as CollectSource["type"],
                              })
                            }
                            aria-label="采集源类型"
                          >
                            <option value="rss">RSS</option>
                            <option value="url">网页</option>
                          </select>
                          <input
                            className="input"
                            value={source.url}
                            onChange={(event) =>
                              updateCollectSource(source.id, { url: event.target.value })
                            }
                            aria-label="采集源 URL"
                            spellCheck={false}
                          />
                          <input
                            className="input"
                            value={source.category}
                            onChange={(event) =>
                              updateCollectSource(source.id, { category: event.target.value })
                            }
                            placeholder="分类"
                          />
                          <input
                            className="input"
                            value={joinTags(source.tags)}
                            onChange={(event) =>
                              updateCollectSource(source.id, {
                                tags: splitTags(event.target.value),
                              })
                            }
                            placeholder="标签"
                          />
                          <input
                            className="input"
                            value={source.limit}
                            onChange={(event) =>
                              updateCollectSource(source.id, {
                                limit: Number(event.target.value) || 1,
                              })
                            }
                            aria-label="单源条数"
                            inputMode="numeric"
                          />
                          <button
                            className="icon-button danger-icon"
                            type="button"
                            onClick={() => removeCollectSource(source.id)}
                            title="删除采集源"
                            aria-label="删除采集源"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </article>
                      );
                    })
                  )}
                </div>
                <div className="source-history-panel">
                  <div className="source-history-head">
                    <div>
                      <strong>采集质量复盘</strong>
                      <span>按最近运行历史统计成功率、新增量、跳过量和异常源。</span>
                    </div>
                    <div className="source-history-actions">
                      {collectSourceQuality.noisySources.length > 0 ? (
                        <button
                          className="button compact-button"
                          type="button"
                          onClick={pauseNoisyCollectSources}
                        >
                          <ShieldCheck size={14} />
                          停用异常源
                        </button>
                      ) : null}
                      <button
                        className="button compact-button"
                        type="button"
                        onClick={() =>
                          void withBusy("source-history", async () => {
                            await loadCollectSourceRunHistory();
                          })
                        }
                        disabled={busy === "source-history"}
                      >
                        {busy === "source-history" ? (
                          <Loader2 className="spin" size={14} />
                        ) : (
                          <RefreshCw size={14} />
                        )}
                        刷新历史
                      </button>
                    </div>
                  </div>
                  <div className="source-history-summary">
                    <div>
                      <span>运行次数</span>
                      <strong>{collectSourceQuality.totalRuns}</strong>
                      <small>成功 {collectSourceQuality.successRuns} · 失败 {collectSourceQuality.failedRuns}</small>
                    </div>
                    <div>
                      <span>成功率</span>
                      <strong>{collectSourceQuality.successRate}%</strong>
                      <small>失败源会进入诊断和熔断判断</small>
                    </div>
                    <div>
                      <span>新增 / 跳过</span>
                      <strong>
                        {collectSourceQuality.collected}/{collectSourceQuality.skipped}
                      </strong>
                      <small>跳过通常代表 URL 或标题重复</small>
                    </div>
                    <div>
                      <span>最佳来源</span>
                      <strong>{collectSourceQuality.bestSource?.sourceLabel ?? "暂无"}</strong>
                      <small>
                        {collectSourceQuality.bestSource
                          ? `新增 ${collectSourceQuality.bestSource.collected} · 成功率 ${collectSourceQuality.bestSource.successRate}%`
                          : "运行采集源后自动统计"}
                      </small>
                    </div>
                    <div>
                      <span>主要原因</span>
                      <strong>{collectSourceQuality.topReason?.label ?? "暂无"}</strong>
                      <small>
                        {collectSourceQuality.topReason
                          ? `${collectSourceQuality.topReason.count} 次 · ${collectSourceQuality.topReason.sourceCount} 个源`
                          : "暂无运行样本"}
                      </small>
                    </div>
                  </div>
                  <div className="source-history-insights">
                    <div>
                      <strong>异常原因分类</strong>
                      {collectSourceQuality.reasons.length === 0 ? (
                        <span>暂无原因样本</span>
                      ) : (
                        collectSourceQuality.reasons.map((item) => (
                          <span key={item.reason}>
                            {item.label} {item.count}
                          </span>
                        ))
                      )}
                    </div>
                    <div>
                      <strong>近 7 天趋势</strong>
                      {collectSourceQuality.trend.length === 0 ? (
                        <span>暂无趋势</span>
                      ) : (
                        collectSourceQuality.trend.map((item) => (
                          <span key={item.day}>
                            {item.day.slice(5)} · 新增 {item.collected} · 成功率{" "}
                            {item.successRate}%
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  {collectSourceQuality.recommendations.length > 0 ? (
                    <div className="source-recommendations">
                      {collectSourceQuality.recommendations.map((item) => (
                        <div
                          className={`source-recommendation ${item.severity}`}
                          key={item.id}
                        >
                          <span>{item.actionLabel}</span>
                          <div>
                            <strong>{item.title}</strong>
                            <small>{item.detail}</small>
                            <em>{item.action}</em>
                          </div>
                          <button
                            className="button compact-button"
                            type="button"
                            onClick={() => applyCollectSourceRecommendation(item)}
                          >
                            {item.sourcePatch ? <Wand2 size={14} /> : <ListFilter size={14} />}
                            {item.sourcePatch ? "应用建议" : "查看建议"}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {collectSourceQuality.noisySources.length > 0 ? (
                    <div className="source-history-alerts">
                      {collectSourceQuality.noisySources.map((item) => (
                        <span key={item.sourceId}>
                          {item.sourceLabel} · 失败 {item.failedRuns} · 成功率 {item.successRate}%
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <div className="source-history-list">
                    {collectSourceQuality.recent.length === 0 ? (
                      <div className="empty-mini">暂无采集源运行历史。立即采集或运行 Worker 后会出现记录。</div>
                    ) : (
                      collectSourceQuality.recent.map((entry) => (
                        <div className={`source-history-row ${entry.status}`} key={entry.id}>
                          <span>
                            {entry.status === "success"
                              ? "成功"
                              : entry.status === "reset"
                                ? "重置"
                                : "失败"}
                          </span>
                          <div>
                            <strong>{entry.sourceLabel}</strong>
                            <small>
                              {formatTime(entry.createdAt)} · 新增 {entry.collected} · 跳过{" "}
                              {entry.skipped} · {entry.reasonLabel}
                              {entry.durationMs ? ` · ${durationMsLabel(entry.durationMs)}` : ""}
                            </small>
                            {entry.itemTitles.length > 0 ? (
                              <small>{entry.itemTitles.join(" · ")}</small>
                            ) : (
                              <small>{entry.message}</small>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
              <div className="prompt-actions">
                <button
                  className="button primary"
                  type="button"
                  onClick={saveAutomationSettings}
                  disabled={busy === "automation-save"}
                >
                  {busy === "automation-save" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Save size={15} />
                  )}
                  保存自动任务
                </button>
                <button
                  className="button publish"
                  type="button"
                  onClick={runAutomationNow}
                  disabled={
                    busy === "automation-run" ||
                    automationRuntime.running ||
                    Boolean(currentBudgetStatus?.shouldPause)
                  }
                  title={
                    currentBudgetStatus?.shouldPause
                      ? "本月预算已超限，先提高预算或清理流水后再运行。"
                      : "立即运行一次自动任务"
                  }
                >
                  {busy === "automation-run" || automationRuntime.running ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <RefreshCw size={15} />
                  )}
                  立即跑一次
                </button>
                <button
                  className="button"
                  type="button"
                  onClick={() => void runAutomationPreflight()}
                  disabled={busy === "automation-preflight"}
                >
                  {busy === "automation-preflight" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <ListFilter size={15} />
                  )}
                  运行预检
                </button>
                <button
                  className="button"
                  type="button"
                  onClick={() => void loadAutomationState()}
                >
                  <RefreshCw size={15} />
                  刷新状态
                </button>
              </div>
            </div>

            <div className="automation-card automation-status-card">
              <div className="automation-status-grid">
                <div>
                  <span>上次运行</span>
                  <strong>
                    {automationRuntime.lastRunAt ? formatTime(automationRuntime.lastRunAt) : "尚未运行"}
                  </strong>
                </div>
                <div>
                  <span>下次运行</span>
                  <strong>
                    {automationRuntime.nextRunAt ? formatTime(automationRuntime.nextRunAt) : "未排定"}
                  </strong>
                </div>
                <div>
                  <span>排期队列</span>
                  <strong>{automationQueue.scheduled ?? 0}</strong>
                </div>
              </div>
              <div className={`preflight-panel ${automationPreflight?.status ?? ""}`}>
                <div className="mini-title">
                  自动任务预检
                  {automationPreflight ? (
                    <span>{PREFLIGHT_LABELS[automationPreflight.status]}</span>
                  ) : null}
                </div>
                {automationPreflight ? (
                  <>
                    <div className="preflight-counts">
                      <span>{automationPreflight.counts.activeSources} 源</span>
                      <span>{automationPreflight.counts.trippedSources ?? 0} 个源熔断</span>
                      <span>{automationPreflight.counts.eligibleContent} 条达标素材</span>
                      <span>{automationPreflight.counts.selectedForCreate} 条本轮成稿</span>
                      <span>{automationPreflight.counts.duplicateSkipped} 条重复跳过</span>
                      <span>{automationPreflight.counts.scheduledQueue ?? 0} 条排期中</span>
                      <span>{automationPreflight.counts.availableAccounts} 个可用账号</span>
                      <span>{automationPreflight.counts.accountFailed ?? 0} 个账号失败</span>
                      <span>{automationPreflight.counts.accountUntested ?? 0} 个账号未检</span>
                      <span>{automationPreflight.counts.aiFailed ?? 0} 个 AI 失败</span>
                      <span>{automationPreflight.counts.aiWarnings ?? 0} 个 AI 注意</span>
                    </div>
                    {automationPreflight.estimatedRun ? (
                      <div
                        className={`run-cost-preview ${automationPreflight.estimatedRun.projectedBudget.status}`}
                      >
                        <div className="run-cost-preview-head">
                          <div>
                            <strong>自动化运行模拟</strong>
                            <span>按当前素材、队列、账号和预算估算，不执行真实 API。</span>
                          </div>
                          <div className="run-cost-preview-actions">
                            <span>
                              {budgetStatusLabel(
                                automationPreflight.estimatedRun.projectedBudget.status,
                              )}
                            </span>
	                            <button
	                              className="button compact-button"
	                              type="button"
	                              onClick={() => void previewBudgetDowngrade()}
	                              disabled={busy === "budget-downgrade-preview"}
	                            >
	                              {busy === "budget-downgrade-preview" ? (
	                                <Loader2 className="spin" size={14} />
	                              ) : (
	                                <ListFilter size={14} />
	                              )}
	                              预览降档
	                            </button>
                          </div>
                        </div>
                        <div className="run-cost-summary">
                          <div>
                            <span>预计本轮成本</span>
                            <strong>
                              {moneyLabel(automationPreflight.estimatedRun.estimatedCostUsd)}
                            </strong>
                          </div>
                          <div>
                            <span>API 调用</span>
                            <strong>{automationPreflight.estimatedRun.callCount}</strong>
                          </div>
                          <div>
                            <span>预计发布</span>
                            <strong>
                              {automationPreflight.estimatedRun.actions.publishPosts}
                            </strong>
                          </div>
                          <div>
                            <span>跑后月成本</span>
                            <strong>
                              {moneyLabel(
                                automationPreflight.estimatedRun.projectedMonthlyCostUsd,
                              )}
                            </strong>
                          </div>
                        </div>
                        {automationPreflight.estimatedRun.rows.some((row) => row.calls > 0) ? (
                          <div className="run-cost-rows">
                            {automationPreflight.estimatedRun.rows
                              .filter((row) => row.calls > 0)
                              .map((row) => (
                                <div className="run-cost-row" key={row.id}>
                                  <div>
                                    <strong>{row.label}</strong>
                                    <small>{row.detail}</small>
                                  </div>
                                  <span>{row.calls} 次</span>
                                  <b>{moneyLabel(row.costUsd)}</b>
                                </div>
                              ))}
                          </div>
                        ) : (
                          <div className="run-cost-empty">本轮预计不会产生付费 API 调用。</div>
                        )}
                        {automationPreflight.estimatedRun.warnings.length > 0 ? (
                          <div className="run-cost-warnings">
                            {automationPreflight.estimatedRun.warnings.map((warning) => (
                              <span key={warning}>{warning}</span>
                            ))}
                          </div>
                        ) : null}
                        {budgetDowngrade ? (
                          <div
                            className={`run-cost-downgrade ${
                              budgetDowngrade.changed ? "changed" : "idle"
                            }`}
                          >
                            <strong>{budgetDowngrade.message}</strong>
                            <span>
                              {moneyLabel(budgetDowngrade.before.estimatedCostUsd)} →{" "}
                              {moneyLabel(budgetDowngrade.after.estimatedCostUsd)}
                            </span>
                            {budgetDowngrade.changes.length > 0 ? (
                              <div>
                                {budgetDowngrade.changes.map((change) => (
                                  <small key={change.id}>
                                    {change.label}: {String(change.before)} →{" "}
                                    {String(change.after)}
                                  </small>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="preflight-checks">
                      {automationPreflight.checks.map((check) => (
                        <div className={`preflight-check ${check.status}`} key={check.id}>
                          <span>{PREFLIGHT_LABELS[check.status]}</span>
                          <strong>{check.label}</strong>
                          <small>{check.detail}</small>
                        </div>
                      ))}
                    </div>
                    <small className="preflight-time">
                      {formatTime(automationPreflight.generatedAt)}
                    </small>
                  </>
                ) : (
                  <div className="empty-mini">运行预检后，这里会显示阻塞项、注意项和本轮预计动作。</div>
                )}
              </div>
              <div className="automation-timeline">
                <div className="mini-title timeline-title">
                  <span>运行时间线</span>
                  {latestAutomationRun ? (
                    <small>
                      {latestAutomationRun.trigger === "timer" ? "定时" : "手动"} ·{" "}
                      {formatTime(latestAutomationRun.createdAt)}
                    </small>
                  ) : null}
                </div>
                {automationTimeline.length > 0 ? (
                  <>
                    <div className="timeline-stats">
                      <span>{timelineStats.completed} 步完成</span>
                      <span>{timelineStats.warned} 个注意</span>
                      <span>{timelineStats.failed} 个失败</span>
                    </div>
                    <div className="timeline-list">
                      {automationTimeline.map((step) => (
                        <div className={`timeline-step ${step.status}`} key={step.id}>
                          <span>{TIMELINE_STATUS_LABELS[step.status]}</span>
                          <div>
                            <strong>{step.label}</strong>
                            <small>{step.detail}</small>
                            <em>输入：{step.input}</em>
                            {step.status === "fail" || step.status === "warn" ? (
                              <em>下一步：{step.nextAction}</em>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="empty-mini">
                    跑一次自动任务后，这里会按预检、采集、筛选、成稿、封面、入队、发布显示每步结果。
                  </div>
                )}
              </div>
              <div className="publish-log-mini automation-log">
                <div className="mini-title">Worker 日志</div>
                {automationLog.length === 0 ? (
                  <div className="empty-mini">暂无自动任务记录。</div>
                ) : (
                  automationLog.slice(0, 6).map((entry) => (
                    <div className={`publish-log-item ${entry.type}`} key={entry.id}>
                      <span>{entry.type === "run_completed" ? "完成" : "注意"}</span>
                      <strong>{entry.message}</strong>
                      <small>
                        {entry.trigger === "timer" ? "定时" : "手动"} · {formatTime(entry.createdAt)}
                      </small>
                    </div>
                  ))
                )}
              </div>
            </div>
	          </div>
	        </section>
	          </>
	        ) : null}

	        {activePage === "publish" ? (
	        <div className="content-grid">
          <section className="panel composer-panel">
            <div className="panel-header">
              <div>
                <h2>{selectedPostId ? "编辑文章" : "创建文章"}</h2>
                <p>{selectedPostId ? selectedPostId : "创建草稿，或确认后直接发布。"}</p>
                <div className={`ai-inline-status composer-ai ${creatorAiProfile ? "online" : ""}`}>
                  <span className={`status-dot ${creatorAiProfile ? "online" : ""}`} />
                  <span>创建文章：{creatorAiProfile ? creatorAiProfile.model : "未设置"}</span>
                </div>
                <div className={`composer-knowledge ${knowledgeAutoCreateEnabled ? "active" : ""}`}>
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={knowledgeAutoCreateEnabled}
                      onChange={(event) => setKnowledgeAutoCreateEnabled(event.target.checked)}
                    />
                    AI 创建时携带知识库上下文
                  </label>
                  <small>
                    {selectedKnowledgeMatches.length > 0
                      ? `已选 ${selectedKnowledgeMatches.length} 个切片，最高 ${
                          selectedKnowledgeMatches[0]?.score ?? 0
                        }`
                      : knowledgeAutoCreateEnabled
                        ? "未手动选择时会自动召回 Top 3"
                        : "已关闭知识库注入"}
                  </small>
                  <button
                    className="button compact-button"
                    type="button"
                    onClick={() => void previewKnowledgeForCreate()}
                    disabled={busy === "knowledge-create-preview"}
                  >
                    {busy === "knowledge-create-preview" ? (
                      <Loader2 className="spin" size={14} />
                    ) : (
                      <ListFilter size={14} />
                    )}
                    预检知识
                  </button>
                  <button
                    className="button compact-button"
                    type="button"
                    onClick={() => setActivePage("knowledge")}
                  >
                    <Library size={14} />
                    去召回
                  </button>
                  {knowledgeRecallResult ? (
                    <small className="composer-knowledge-preview">
                      最近召回 {knowledgeRecallResult.matches.length} 条 · Top{" "}
                      {knowledgeRecallResult.summary.topScore} ·{" "}
                      {formatTime(knowledgeRecallResult.generatedAt)}
                    </small>
                  ) : null}
                </div>
              </div>
              <div className="segmented" aria-label="发布状态">
                {(["draft", "published"] as Status[]).map((item) => (
                  <button
                    type="button"
                    key={item}
                    className={status === item ? "selected" : ""}
                    onClick={() => setStatus(item)}
                  >
                    {item === "draft" ? "草稿" : "发布"}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-grid">
              <label className="field-label wide">
                标题
                <input
                  className="input title-input"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="清晰的文章标题"
                />
              </label>

              <label className="field-label">
                空间
                <select
                  className="input"
                  value={spaceSlug}
                  onChange={(event) => setSpaceSlug(event.target.value)}
                >
                  {activeSpaces.length === 0 ? (
                    <option value={spaceSlug}>{spaceSlug || "加载空间"}</option>
                  ) : (
                    activeSpaces.map((space) => (
                      <option value={space.slug} key={space.id}>
                        #{space.slug}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="field-label">
                标签
                <input
                  className="input"
                  value={tags}
                  onChange={(event) => setTags(event.target.value)}
                  placeholder="regression, v2"
                />
              </label>

              <label className="field-label body-field">
                正文
                <textarea
                  className="body-input"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  rows={14}
                />
              </label>

              <div className="cover-tool">
                <div className="cover-preview">
                  {coverUrl || coverPreviewUrl ? (
                    <img src={coverUrl || coverPreviewUrl} alt="封面预览" />
                  ) : (
                    <div className="cover-empty">
                      <Image size={30} />
                      <span>无封面</span>
                    </div>
                  )}
                </div>
                <div className="cover-controls">
                  <label className="file-picker">
                    <Upload size={15} />
                    <span>{coverFile ? coverFile.name : "选择封面"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(event) => setCoverFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                  <button
                    className="button"
                    type="button"
                    onClick={uploadCover}
                    disabled={!coverFile || !hasAccount || busy === "upload"}
                  >
                    {busy === "upload" ? <Loader2 className="spin" size={15} /> : <Upload size={15} />}
                    上传
                  </button>
                  <button
                    className="button danger"
                    type="button"
                    onClick={deleteCover}
                    disabled={!coverUrl || !hasAccount || busy === "delete-cover"}
                  >
                    <Trash2 size={15} />
                    删除封面
                  </button>
                </div>
                <input
                  className="input cover-url"
                  value={coverUrl}
                  onChange={(event) => setCoverUrl(event.target.value)}
                  placeholder="封面 URL"
                  spellCheck={false}
                />
              </div>
            </div>

            {activeKnowledgeCitations.length > 0 || hasKnowledgeContextLeak(editorBodyValue(body)) ? (
              <div className="knowledge-citation-panel">
                <div className="knowledge-citation-head">
                  <div>
                    <strong>知识引用审计</strong>
                    <span>
                      {activeKnowledgeCitations.length > 0
                        ? activeKnowledgeCitationHealth.invalid > 0
                          ? `${activeKnowledgeCitationHealth.valid}/${activeKnowledgeCitationHealth.total} 个引用可定位，${activeKnowledgeCitationHealth.invalid} 个失效`
                          : `${activeKnowledgeCitationHealth.valid} 个切片 · 覆盖 ${activeKnowledgeCitationHealth.uniqueBases} 份资料`
                        : "正文中检测到知识库上下文痕迹"}
                    </span>
                  </div>
                  <div className="knowledge-citation-actions">
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() =>
                        openCitationDrawer({
                          sourceLabel: "成稿编辑器",
                          title: title.trim() || "当前成稿",
                          subtitle: `${activeKnowledgeCitations.length} 个知识切片`,
                          citations: activeKnowledgeCitations,
                        })
                      }
                      disabled={activeKnowledgeCitations.length === 0}
                    >
                      <Library size={14} />
                      引用详情
                    </button>
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={copyKnowledgeReferences}
                      disabled={activeKnowledgeCitations.length === 0}
                    >
                      <Copy size={14} />
                      复制引用
                    </button>
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={() => {
                        const cleaned = stripKnowledgeContextFromBody(editorBodyValue(body));
                        setBody(cleaned || initialBody);
                        log("已清理正文里的知识库上下文。", "ok");
                      }}
                      disabled={!hasKnowledgeContextLeak(editorBodyValue(body))}
                    >
                      <Wand2 size={14} />
                      清理上下文
                    </button>
                    <button
                      className="button compact-button"
                      type="button"
                      onClick={clearComposerKnowledgeCitations}
                      disabled={activeKnowledgeCitations.length === 0}
                    >
                      <Trash2 size={14} />
                      清空引用
                    </button>
                  </div>
                </div>
                {hasKnowledgeContextLeak(editorBodyValue(body)) ? (
                  <div className="knowledge-leak-warning">
                    正文包含内部召回上下文，发布前会从 API payload 中剔除，建议先清理编辑器正文。
                  </div>
                ) : null}
                {activeKnowledgeCitations.length > 0 ? (
                  <div className="knowledge-citation-list">
                    {activeKnowledgeCitations.slice(0, 4).map((citation) => {
                      const health = citationHealth(citation);
                      return (
                        <div className="knowledge-citation-row" key={citation.id}>
                          <div>
                            <strong>{citation.baseTitle}</strong>
                            <small>
                              {citation.chunkTitle} · {citation.score} / 100 ·{" "}
                              {citation.tokenCount} tokens
                            </small>
                            <p>{citation.contentPreview}</p>
                          </div>
                          <div className="knowledge-citation-badges">
                            <span>{citation.scoreLabel}</span>
                            <span className={`citation-health ${health.status}`}>
                              {health.label}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className={`publish-payload-panel ${postPayloadPreview.safeToSend ? "ready" : "blocked"}`}>
              <div className="publish-payload-head">
                <div>
                  <strong>发布载荷预览</strong>
                  <span>
                    POST {postPayloadPreview.publicEndpoint} ·{" "}
                    {postPayloadPreview.payload.status === "draft" ? "草稿" : "发布"}
                  </span>
                </div>
                <div className="publish-payload-actions">
                  <button className="button compact-button" type="button" onClick={copyPublishPayloadJson}>
                    <Clipboard size={14} />
                    复制 JSON
                  </button>
                  <button className="button compact-button" type="button" onClick={copyPublishCurl}>
                    <Copy size={14} />
                    复制 cURL
                  </button>
                </div>
              </div>

              <div className="publish-payload-meta">
                <div>
                  <span>账号</span>
                  <strong>{activeAccount?.label ?? "未选择"}</strong>
                </div>
                <div>
                  <span>Space</span>
                  <strong>#{postPayloadPreview.payload.space_slug || "-"}</strong>
                </div>
                <div>
                  <span>正文</span>
                  <strong>{postPayloadPreview.bodyChars} 字</strong>
                </div>
                <div>
                  <span>标签</span>
                  <strong>{postPayloadPreview.tagCount}</strong>
                </div>
                <div>
                  <span>封面</span>
                  <strong>{postPayloadPreview.payload.cover_url ? "已带" : "无"}</strong>
                </div>
                <div>
                  <span>引用</span>
                  <strong>{activeKnowledgeCitations.length}</strong>
                </div>
                <div>
                  <span>覆盖</span>
                  <strong>{activeKnowledgeCitationHealth.uniqueBases}</strong>
                </div>
              </div>

              {postPayloadPreview.blockers.length > 0 || postPayloadPreview.warnings.length > 0 ? (
                <div className="publish-payload-flags">
                  {postPayloadPreview.blockers.map((item) => (
                    <span className="blocker" key={`blocker-${item}`}>
                      {item}
                    </span>
                  ))}
                  {postPayloadPreview.warnings.map((item) => (
                    <span key={`warning-${item}`}>{item}</span>
                  ))}
                </div>
              ) : null}

              <details className="publish-payload-details">
                <summary>JSON / cURL</summary>
                <div className="publish-payload-code-grid">
                  <pre>{postPayloadPreview.payloadJson}</pre>
                  <pre>{postPayloadPreview.curl}</pre>
                </div>
                <small>本地代理：{postPayloadPreview.proxyEndpoint}</small>
              </details>
            </div>

            <PrePublishPanel report={prePublishReport} onFix={fixPrePublishCheck} />

            <div className="distribution-strategy-panel publish-strategy-panel">
              <div className="distribution-strategy-head">
                <div>
                  <strong>分发策略预设</strong>
                  <span>
                    把当前编辑器内容复制为多个队列任务，分别投到策略里的渠道。
                  </span>
                </div>
                <button
                  className="button compact-button"
                  type="button"
                  onClick={() => void loadDistributionStrategies()}
                  disabled={busy === "distribution-strategies-load"}
                >
                  {busy === "distribution-strategies-load" ? (
                    <Loader2 className="spin" size={14} />
                  ) : (
                    <RefreshCw size={14} />
                  )}
                  刷新
                </button>
              </div>
              <div className="distribution-strategy-picker">
                <label className="field-label">
                  当前策略
                  <select
                    className="input"
                    value={selectedDistributionStrategy?.id ?? ""}
                    onChange={(event) =>
                      setSelectedDistributionStrategyId(event.target.value)
                    }
                  >
                    {activeDistributionStrategies.length === 0 ? (
                      <option value="">暂无启用策略</option>
                    ) : (
                      activeDistributionStrategies.map((strategy) => (
                        <option value={strategy.id} key={strategy.id}>
                          {strategy.name} · {strategy.channelIds.length} 渠道
                        </option>
                      ))
                    )}
                  </select>
                </label>
                <button
                  className="button"
                  type="button"
                  onClick={() => void previewCurrentPostWithStrategy()}
                  disabled={!selectedDistributionStrategy || busy === "enqueue-batch-preview"}
                >
                  {busy === "enqueue-batch-preview" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <ListFilter size={15} />
                  )}
                  预演策略
                </button>
                <button
                  className="button primary"
                  type="button"
                  onClick={() => void enqueueCurrentPostWithStrategy()}
                  disabled={!selectedDistributionStrategy || busy === "enqueue-batch"}
                >
                  {busy === "enqueue-batch" ? (
                    <Loader2 className="spin" size={15} />
                  ) : (
                    <Plus size={15} />
                  )}
                  按策略批量入队
                </button>
                {activeDistributionStrategies.length === 0 ? (
                  <button
                    className="button"
                    type="button"
                    onClick={() => setActivePage("pipeline")}
                  >
                    <ListFilter size={15} />
                    去生产页创建
                  </button>
                ) : null}
              </div>
              {selectedDistributionStrategy ? (
                <div className="distribution-strategy-targets">
                  {selectedDistributionStrategy.targets.map((target) => (
                    <span
                      className={target.readiness.ready ? "" : "blocked"}
                      key={target.channelId || "implicit-gainbrief"}
                    >
                      {target.channel?.name || target.channelId || "Gainbrief API"}
                    </span>
                  ))}
                </div>
              ) : null}
              <DistributionStrategyPreviewPanel
                preview={queueBatchPreview}
                onEnqueueUsable={() =>
                  void enqueueCurrentPostWithStrategy({ skipBlocked: true })
                }
                onFix={handleStrategyPreviewFix}
                busy={busy === "enqueue-batch-skip"}
              />
            </div>

            <div className="composer-actions">
              <button
                className="button publish"
                type="button"
                disabled={busy === "ai-create"}
                onClick={runAiCreateArticle}
              >
                {busy === "ai-create" ? (
                  <Loader2 className="spin" size={15} />
                ) : (
                  <Sparkles size={15} />
                )}
                AI 创建文章
              </button>
              <button
                className="button primary"
                type="button"
                disabled={!canSubmit || busy === "create"}
                onClick={() => createPost("draft")}
              >
                <Save size={15} />
                创建草稿
              </button>
              <button
                className="button publish"
                type="button"
                disabled={!canSubmit || busy === "create"}
                onClick={() => createPost("published")}
              >
                <Send size={15} />
                直接发布
              </button>
              <button
                className="button"
                type="button"
                disabled={!selectedPostId || !canSubmit || busy === "update"}
                onClick={() => updatePost()}
              >
                <Edit3 size={15} />
                更新所选
              </button>
              <button
                className="button danger"
                type="button"
                disabled={!selectedPostId || busy === "delete-post"}
                onClick={() => deletePost()}
              >
                <Trash2 size={15} />
                删除草稿
              </button>
            </div>
          </section>

          <section className="panel posts-panel">
            <div className="panel-header compact">
              <div>
                <h2>文章</h2>
                <p>显示 {filteredPosts.length}/{posts.length} 篇</p>
              </div>
              <select
                className="input small-select"
                value={postFilter}
                onChange={(event) => {
                  const next = event.target.value as PostFilter;
                  setPostFilter(next);
                  void loadPosts(next);
                }}
              >
                <option value="draft">草稿</option>
                <option value="published">已发布</option>
                <option value="scheduled">已定时</option>
                <option value="all">全部</option>
              </select>
            </div>
            <div className="post-filter-panel">
              <input
                className="input"
                value={postSearch}
                onChange={(event) => setPostSearch(event.target.value)}
                placeholder="搜索标题、正文、space、标签、URL"
              />
              <button
                className="button"
                type="button"
                onClick={() => setPostSearch("")}
                disabled={!postSearch.trim()}
              >
                清除搜索
              </button>
            </div>

            <div className="post-list">
              {posts.length === 0 ? (
                <div className="empty-state">
                  <FileText size={28} />
                  <span>暂无已加载文章。</span>
                </div>
              ) : filteredPosts.length === 0 ? (
                <div className="empty-state">
                  <FileText size={28} />
                  <span>没有匹配当前搜索的文章。</span>
                </div>
              ) : (
                filteredPosts.map((post) => (
                  (() => {
                    const postUrl = safeExternalUrl(post.url);
                    return (
                      <article
                        key={post.id}
                        className={`post-card ${selectedPostId === post.id ? "selected" : ""}`}
                      >
                        <button type="button" onClick={() => openPost(post.id)}>
                          <span className={`pill ${post.status}`}>{statusLabel(post.status)}</span>
                          <h3>{post.title}</h3>
                          <p>
                            #{post.slug} · {formatTime(post.created_at)}
                          </p>
                          {post.tags.length > 0 ? (
                            <div className="tag-row">
                              {post.tags.map((tag) => (
                                <span key={tag}>{tag}</span>
                              ))}
                            </div>
                          ) : null}
                        </button>
                        <div className="post-actions">
                          {postUrl ? (
                            <a
                              href={postUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="icon-button link"
                              title="打开已发布文章"
                              aria-label="打开已发布文章"
                            >
                              <ExternalLink size={15} />
                            </a>
                          ) : null}
                          <button
                            className="icon-button"
                            type="button"
                            onClick={() => copyUrl(postUrl)}
                            disabled={!postUrl}
                            title={post.url && !postUrl ? "文章 URL 无效" : "复制 URL"}
                            aria-label={post.url && !postUrl ? "文章 URL 无效" : "复制 URL"}
                          >
                            <Copy size={15} />
                          </button>
                          <button
                            className="icon-button danger-icon"
                            type="button"
                            onClick={() => deletePost(post.id)}
                            title="删除草稿"
                            aria-label="删除草稿"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </article>
                    );
                  })()
                ))
              )}
            </div>
          </section>

          <section className="panel log-panel">
            <div className="panel-header compact">
              <div>
                <h2>活动记录</h2>
                <p>最近的 API 调用和本地操作</p>
              </div>
            </div>
            <div className="log-list">
              {logs.map((entry) => (
                <div className={`log-row ${entry.tone}`} key={entry.id}>
                  {entry.tone === "ok" ? (
                    <CheckCircle2 size={15} />
                  ) : entry.tone === "error" ? (
                    <AlertTriangle size={15} />
                  ) : (
                    <Database size={15} />
                  )}
                  <span>{entry.message}</span>
                  <time>{formatTime(entry.time)}</time>
                </div>
              ))}
            </div>
	          </section>
	        </div>
	        ) : null}
	      </main>
      {citationDrawer ? (
        <div
          className="citation-drawer-backdrop"
          role="presentation"
          onClick={() => setCitationDrawer(null)}
        >
          <aside
            className="citation-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="知识引用详情"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="citation-drawer-head">
              <div>
                <span>{citationDrawer.sourceLabel}</span>
                <strong>{citationDrawer.title}</strong>
                <small>{citationDrawer.subtitle}</small>
              </div>
              <div className="citation-drawer-actions">
                <button className="button compact-button" type="button" onClick={copyCitationDrawerReferences}>
                  <Clipboard size={14} />
                  复制引用
                </button>
                <button className="button compact-button" type="button" onClick={() => setCitationDrawer(null)}>
                  关闭
                </button>
              </div>
            </div>
            <div className="citation-drawer-summary">
              <div>
                <span>引用切片</span>
                <strong>{citationDrawer.citations.length}</strong>
              </div>
              <div>
                <span>最高相关度</span>
                <strong>{Math.max(...citationDrawer.citations.map((item) => item.score))}</strong>
              </div>
              <div>
                <span>总 tokens</span>
                <strong>
                  {citationDrawer.citations.reduce((total, item) => total + item.tokenCount, 0)}
                </strong>
              </div>
            </div>
            <div className="citation-detail-list">
              {citationDrawer.citations.map((citation, index) => {
                const sourceUrl = safeExternalUrl(citation.sourceUrl);
                const health = citationHealth(citation);
                return (
                  <article className="citation-detail-card" key={`${citation.id}-${index}`}>
                    <div className="citation-detail-card-head">
                      <div>
                        <strong>{citation.baseTitle}</strong>
                        <small>{citation.chunkTitle}</small>
                      </div>
                      <span>{citation.score} / 100</span>
                    </div>
                    <div className="citation-detail-meta">
                      <span>{citation.scoreLabel || "相关"}</span>
                      <span>{citation.category || "未分类"}</span>
                      <span>{citation.tokenCount} tokens</span>
                      <span className={`citation-health ${health.status}`}>
                        {health.label}
                      </span>
                    </div>
                    {citation.matchedTerms.length > 0 ? (
                      <div className="citation-term-row">
                        {citation.matchedTerms.slice(0, 8).map((term) => (
                          <span key={term}>{term}</span>
                        ))}
                      </div>
                    ) : null}
                    <p>{citation.contentPreview || "暂无摘要。"}</p>
                    <div className="citation-detail-footer">
                      {citation.tags.length > 0 ? (
                        <small>{citation.tags.join(", ")}</small>
                      ) : (
                        <small>无标签</small>
                      )}
                      {sourceUrl ? (
                        <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={13} />
                          来源
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => locateCitationInKnowledge(citation)}
                        disabled={!health.canLocate}
                        title={health.canLocate ? "跳转到对应知识资料和切片" : health.label}
                      >
                        <Library size={13} />
                        定位知识库
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
