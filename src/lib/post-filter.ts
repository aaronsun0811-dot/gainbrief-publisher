export type PostFilters = {
  search: string;
};

type FilterablePost = {
  title: string;
  body?: string;
  status: string;
  slug: string;
  url?: string | null;
  cover_url?: string | null;
  tags: string[];
};

function postSearchText(post: FilterablePost): string {
  return [
    post.title,
    post.body,
    post.status,
    post.slug,
    post.url,
    post.cover_url,
    post.tags.join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function postMatchesFilters(post: FilterablePost, filters: PostFilters): boolean {
  const search = filters.search.trim().toLowerCase();
  if (!search) return true;
  return postSearchText(post).includes(search);
}

export function filterPosts<T extends FilterablePost>(posts: T[], filters: PostFilters): T[] {
  return posts.filter((post) => postMatchesFilters(post, filters));
}
