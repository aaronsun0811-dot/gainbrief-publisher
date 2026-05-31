export type ContentFilterStage =
  | "all"
  | "collected"
  | "rewriting"
  | "translated"
  | "image"
  | "queued";

export type ContentFilterPriority = "all" | "high" | "medium" | "low" | "unscored";
export type ContentFilterDuplicate =
  | "all"
  | "unique"
  | "possible"
  | "duplicate"
  | "unchecked";

export type ContentFilters = {
  search: string;
  stage: ContentFilterStage;
  priority: ContentFilterPriority;
  duplicate: ContentFilterDuplicate;
};

type FilterableContentItem = {
  sourceTitle: string;
  sourceUrl?: string;
  sourceText: string;
  sourceType: string;
  stage: Exclude<ContentFilterStage, "all">;
  tags: string[];
  draftTitle?: string;
  draftBody?: string;
  imagePrompt?: string;
  priorityReport?: {
    status: Exclude<ContentFilterPriority, "all" | "unscored">;
  };
  duplicateReport?: {
    status: Exclude<ContentFilterDuplicate, "all" | "unchecked">;
  };
};

function normalizedSearchText(item: FilterableContentItem): string {
  return [
    item.sourceTitle,
    item.sourceUrl,
    item.sourceText,
    item.sourceType,
    item.draftTitle,
    item.draftBody,
    item.imagePrompt,
    item.tags.join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function contentMatchesFilters(
  item: FilterableContentItem,
  filters: ContentFilters,
): boolean {
  const search = filters.search.trim().toLowerCase();
  if (search && !normalizedSearchText(item).includes(search)) return false;
  if (filters.stage !== "all" && item.stage !== filters.stage) return false;
  if (filters.priority === "unscored") {
    if (item.priorityReport) return false;
  } else if (
    filters.priority !== "all" &&
    item.priorityReport?.status !== filters.priority
  ) {
    return false;
  }
  if (filters.duplicate === "unchecked") {
    if (item.duplicateReport) return false;
  } else if (
    filters.duplicate !== "all" &&
    item.duplicateReport?.status !== filters.duplicate
  ) {
    return false;
  }
  return true;
}

export function filterContentItems<T extends FilterableContentItem>(
  items: T[],
  filters: ContentFilters,
): T[] {
  return items.filter((item) => contentMatchesFilters(item, filters));
}
