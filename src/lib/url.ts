export const DEFAULT_API_BASE = "/gainbrief-api";

export function normalizeBase(value: string): string {
  return value.trim().replace(/\/$/, "") || DEFAULT_API_BASE;
}

export function safeExternalUrl(value?: string | null): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}
