import { describe, expect, it } from "vitest";
import { filterPosts } from "../src/lib/post-filter";

const basePost = {
  id: "post-1",
  title: "API 测试文章",
  body: "这是通过 API 发布的草稿。",
  status: "draft",
  slug: "general",
  url: null,
  cover_url: null,
  tags: ["api-test"],
  created_at: "2026-05-20T00:00:00.000Z",
};

describe("post filters", () => {
  it("searches title, body, space, tags and URL", () => {
    const posts = [
      basePost,
      {
        ...basePost,
        id: "post-2",
        title: "宏观观察",
        body: "利率和通胀仍是主线。",
        status: "published",
        slug: "macro",
        url: "https://gainbrief.com/post/macro-observer",
        tags: ["macro"],
      },
    ];

    expect(filterPosts(posts, { search: "api" }).map((post) => post.id)).toEqual([
      "post-1",
    ]);
    expect(filterPosts(posts, { search: "macro" }).map((post) => post.id)).toEqual([
      "post-2",
    ]);
    expect(filterPosts(posts, { search: "通胀" }).map((post) => post.id)).toEqual([
      "post-2",
    ]);
  });

  it("returns all posts when search is empty", () => {
    expect(filterPosts([basePost], { search: "   " })).toEqual([basePost]);
  });
});
