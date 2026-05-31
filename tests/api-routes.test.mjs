import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

function normalizeClientPath(path) {
  return path
    .replace(/\$\{[^}]+}/g, ":param")
    .replace(/\?.*$/, "")
    .replace(/\/+/g, "/");
}

function routeToRegex(route) {
  return new RegExp(`^${route.replace(/:[^/]+/g, "[^/]+")}$`);
}

function collectClientPublisherPaths(source) {
  const paths = [];
  const patterns = [
    /publisherRequest<[^>]*>\(\s*`([^`]+)`/g,
    /publisherRequest<[^>]*>\(\s*"([^"]+)"/g,
    /publisherRequest<[^>]*>\(\s*'([^']+)'/g,
    /fetch\(\s*`\/publisher-api([^`]+)`/g,
    /fetch\(\s*"\/publisher-api([^"]+)"/g,
    /fetch\(\s*'\/publisher-api([^']+)'/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const rawPath = match[1];
      if (!rawPath || !rawPath.startsWith("/")) continue;
      paths.push(normalizeClientPath(rawPath));
    }
  }
  return Array.from(new Set(paths)).sort();
}

function collectServerRoutes(source) {
  return [...source.matchAll(/app\.(get|post|patch|delete)\(\s*"([^"]+)"/g)]
    .map((match) => match[2])
    .filter((route) => route.startsWith("/api/"));
}

describe("frontend publisher API routes", () => {
  it("all local publisher API calls have matching Express routes", async () => {
    const [appSource, serverSource] = await Promise.all([
      readFile(new URL("../src/App.tsx", import.meta.url), "utf8"),
      readFile(new URL("../server/index.mjs", import.meta.url), "utf8"),
    ]);
    const clientPaths = collectClientPublisherPaths(appSource);
    const serverRoutes = collectServerRoutes(serverSource);
    const missing = clientPaths.filter((clientPath) => {
      const apiPath = clientPath.startsWith("/api/")
        ? clientPath
        : `/api${clientPath}`;
      return !serverRoutes.some((route) => routeToRegex(route).test(apiPath));
    });

    expect(missing).toEqual([]);
  });
});
