export type QueueFilterStatus =
  | "all"
  | "due"
  | "scheduled"
  | "ready"
  | "publishing"
  | "published"
  | "failed";

export type QueueFilterAssignment = "all" | "auto" | "manual" | "grouped" | "ungrouped";

export type QueueFilters = {
  search: string;
  status: QueueFilterStatus;
  assignment: QueueFilterAssignment;
};

type FilterableQueueJob = {
  title: string;
  body: string;
  spaceSlug: string;
  tags: string[];
  status: string;
  queueStatus: "ready" | "publishing" | "published" | "failed";
  accountId?: string;
  accountLabel?: string;
  autoAssign?: boolean;
  accountGroup?: string;
  channelId?: string;
  channelName?: string;
  channelType?: string;
  scheduledAt?: string;
  lastResult?: string;
  knowledgeCitations?: Array<{
    baseTitle?: string;
    chunkTitle?: string;
    category?: string;
    tags?: string[];
    matchedTerms?: string[];
  }>;
};

export function isQueueJobDueAt(job: Pick<FilterableQueueJob, "scheduledAt">, now: number): boolean {
  if (!job.scheduledAt) return true;
  const scheduledAt = new Date(job.scheduledAt).getTime();
  if (!Number.isFinite(scheduledAt)) return true;
  return scheduledAt <= now;
}

function queueSearchText(job: FilterableQueueJob): string {
  return [
    job.title,
    job.body,
    job.spaceSlug,
    job.status,
    job.queueStatus,
    job.accountId,
    job.accountLabel,
    job.accountGroup,
    job.channelId,
    job.channelName,
    job.channelType,
    job.lastResult,
    job.tags.join(" "),
    ...(job.knowledgeCitations ?? []).flatMap((citation) => [
      citation.baseTitle,
      citation.chunkTitle,
      citation.category,
      citation.tags?.join(" "),
      citation.matchedTerms?.join(" "),
    ]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function queueStatusMatches(
  job: FilterableQueueJob,
  status: QueueFilterStatus,
  now: number,
): boolean {
  if (status === "all") return true;
  const due = isQueueJobDueAt(job, now);
  if (status === "due") return ["ready", "failed"].includes(job.queueStatus) && due;
  if (status === "scheduled") return ["ready", "failed"].includes(job.queueStatus) && !due;
  if (status === "ready") return job.queueStatus === "ready" && due;
  return job.queueStatus === status;
}

function queueAssignmentMatches(
  job: FilterableQueueJob,
  assignment: QueueFilterAssignment,
): boolean {
  if (assignment === "all") return true;
  if (assignment === "auto") return Boolean(job.autoAssign);
  if (assignment === "manual") return !job.autoAssign;
  if (assignment === "grouped") return Boolean(job.autoAssign && job.accountGroup);
  return Boolean(job.autoAssign && !job.accountGroup);
}

export function queueJobMatchesFilters(
  job: FilterableQueueJob,
  filters: QueueFilters,
  now: number,
): boolean {
  const search = filters.search.trim().toLowerCase();
  if (search && !queueSearchText(job).includes(search)) return false;
  if (!queueStatusMatches(job, filters.status, now)) return false;
  return queueAssignmentMatches(job, filters.assignment);
}

export function filterQueueJobs<T extends FilterableQueueJob>(
  jobs: T[],
  filters: QueueFilters,
  now: number,
): T[] {
  return jobs.filter((job) => queueJobMatchesFilters(job, filters, now));
}
