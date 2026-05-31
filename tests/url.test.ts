import { describe, expect, it } from "vitest";
import { normalizeBase, safeExternalUrl } from "../src/lib/url";

describe("URL helpers", () => {
  it("normalizes API base without losing relative proxy paths", () => {
    expect(normalizeBase("")).toBe("/gainbrief-api");
    expect(normalizeBase(" /publisher-api/ ")).toBe("/publisher-api");
    expect(normalizeBase("https://gainbrief.com/api/v1/")).toBe(
      "https://gainbrief.com/api/v1",
    );
  });

  it("only allows safe external post links", () => {
    expect(safeExternalUrl("https://gainbrief.com/post/demo")).toBe(
      "https://gainbrief.com/post/demo",
    );
    expect(safeExternalUrl("http://localhost:3000/post/demo")).toBe(
      "http://localhost:3000/post/demo",
    );
    expect(safeExternalUrl("/post/demo")).toBe("");
    expect(safeExternalUrl("javascript:alert(1)")).toBe("");
    expect(safeExternalUrl("not a url")).toBe("");
    expect(safeExternalUrl(null)).toBe("");
  });
});
