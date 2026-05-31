const GEO_PASS_SCORE = 80;
const GEO_REVIEW_SCORE = 55;

function normalizeWhitespace(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function clampScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function statusForScore(score) {
  if (score >= 75) return "pass";
  if (score >= 50) return "review";
  return "fail";
}

function reportStatus(score, checks) {
  if (score < GEO_REVIEW_SCORE || checks.some((check) => check.status === "fail")) {
    return "fail";
  }
  if (score < GEO_PASS_SCORE || checks.some((check) => check.status === "review")) {
    return "review";
  }
  return "pass";
}

function sentenceCount(text) {
  return normalizeWhitespace(text)
    .split(/[。！？.!?]+/u)
    .map((item) => item.trim())
    .filter(Boolean).length;
}

function headingCount(body) {
  return (String(body ?? "").match(/(^|\n)#{2,3}\s+\S/g) ?? []).length;
}

function listCount(body) {
  return (String(body ?? "").match(/(^|\n)\s*(?:[-*]|\d+[.)、])\s+\S/g) ?? []).length;
}

function faqCount(body) {
  return (
    String(body ?? "").match(
      /(^|\n)\s*(?:Q[:：]|问[:：]|#{2,3}\s*(?:Q|问|FAQ|常见问题|.{2,60}(?:是什么|为什么|如何|怎么|哪些|能否|吗|么|\?|？)))/giu,
    ) ?? []
  ).length;
}

function factCount(text) {
  return (normalizeWhitespace(text).match(/\d+(?:[.,]\d+)*(?:\s?(?:%|bp|bps|美元|亿元|亿|万|年|月|日|倍|人|家|台|只|条|份))?/gi) ?? [])
    .length;
}

function extractEntities({ title = "", body = "", tags = [] }) {
  const text = `${title}\n${body}`;
  const quoted = [...text.matchAll(/[《“"]([^》”"]{2,24})[》”"]/g)].map((match) => match[1]);
  const latin = text.match(/\b[A-Z][A-Za-z0-9&.-]{1,}(?:\s+[A-Z][A-Za-z0-9&.-]{1,}){0,3}\b/g) ?? [];
  const cjk =
    text.match(
      /[\u4e00-\u9fffA-Za-z0-9]{2,24}(?:公司|平台|模型|系统|工具|政策|市场|产品|服务|标准|协议|框架|接口|渠道|账号|预算|任务|知识库|工作台)/g,
    ) ?? [];
  return Array.from(
    new Set(
      [...quoted, ...latin, ...cjk, ...tags]
        .map((item) => normalizeWhitespace(item).replace(/^#/, ""))
        .filter((item) => item.length >= 2 && item.length <= 40),
    ),
  ).slice(0, 12);
}

function answerReadyScore(body) {
  const paragraphs = String(body ?? "")
    .split(/\n{2,}/)
    .map(normalizeWhitespace)
    .filter(Boolean);
  const lead = paragraphs[0] ?? "";
  let score = 0;
  const leadLength = Array.from(lead).length;
  if (leadLength >= 60 && leadLength <= 420) score += 35;
  else if (leadLength > 0) score += 18;
  if (sentenceCount(lead) >= 2) score += 20;
  if (/结论|核心|意味着|影响|为什么|如何|是什么|主要|适合|建议|because|why|how|impact|means/iu.test(lead)) {
    score += 25;
  }
  if (!/^#/.test(lead) && !/^[-*]\s/.test(lead)) score += 20;
  return clampScore(score);
}

function entityScore(entities, tags) {
  return clampScore(Math.min(100, entities.length * 12 + Math.min(tags.length, 5) * 8));
}

function sourceScore({ sourceUrl = "", citations = [] }) {
  const uniqueSources = new Set(
    citations
      .map((citation) => citation?.baseId || citation?.baseTitle)
      .filter(Boolean),
  ).size;
  return clampScore((sourceUrl ? 65 : 0) + Math.min(30, uniqueSources * 22) + Math.min(5, citations.length * 2));
}

function structureScore(body) {
  const headings = headingCount(body);
  const lists = listCount(body);
  const faqs = faqCount(body);
  return clampScore(Math.min(35, headings * 15) + Math.min(35, lists * 8) + Math.min(30, faqs * 30));
}

function extractionScore({ title = "", body = "", tags = [] }) {
  const titleLength = Array.from(normalizeWhitespace(title)).length;
  const bodyLength = Array.from(normalizeWhitespace(body)).length;
  return clampScore(
    (titleLength >= 8 && titleLength <= 90 ? 28 : titleLength > 0 ? 14 : 0) +
      Math.min(22, (bodyLength / 900) * 22) +
      Math.min(25, tags.length * 8) +
      Math.min(25, factCount(body) * 8),
  );
}

function schemaScore({ title = "", body = "", tags = [], sourceUrl = "", coverUrl = "", citations = [] }) {
  return clampScore(
    (normalizeWhitespace(title) ? 20 : 0) +
      (normalizeWhitespace(body).length >= 300 ? 20 : 8) +
      (sourceUrl || citations.length > 0 ? 25 : 0) +
      (tags.length > 0 ? 15 : 0) +
      (faqCount(body) > 0 ? 10 : 0) +
      (coverUrl ? 10 : 0),
  );
}

function faqCandidates(body) {
  const headings = [...String(body ?? "").matchAll(/(^|\n)#{2,3}\s+(.{2,80})/g)].map((match) =>
    normalizeWhitespace(match[2]),
  );
  return headings
    .filter((heading) => /吗|么|如何|怎么|为什么|是什么|哪些|能否|\?|？|FAQ|常见问题/iu.test(heading))
    .slice(0, 4);
}

function uniqueStrings(values) {
  return Array.from(new Set(values.map(normalizeWhitespace).filter(Boolean)));
}

function firstSentence(value, fallback = "") {
  const text = normalizeWhitespace(value).replace(/^#+\s*/u, "");
  const sentence = text.split(/[。！？.!?]/u).map((item) => item.trim()).find(Boolean);
  return sentence || fallback;
}

function trimSentence(value, maxLength = 120) {
  const chars = Array.from(normalizeWhitespace(value));
  if (chars.length <= maxLength) return chars.join("");
  return `${chars.slice(0, maxLength - 1).join("")}…`;
}

function hasHeading(body, pattern) {
  return String(body ?? "")
    .split("\n")
    .some((line) => /^#{2,3}\s+/u.test(line) && pattern.test(line));
}

function repairTagCandidates({ title = "", body = "", tags = [] }) {
  return uniqueStrings([
    ...tags,
    ...extractEntities({ title, body, tags }).slice(0, 5),
    "GEO",
  ])
    .map((tag) => tag.replace(/^#/, "").trim())
    .filter((tag) => Array.from(tag).length >= 2 && Array.from(tag).length <= 24)
    .slice(0, 8);
}

function sourceReferenceLines({ sourceUrl = "", knowledgeCitations = [] }) {
  const citations = Array.isArray(knowledgeCitations) ? knowledgeCitations : [];
  const citationNames = uniqueStrings(
    citations.map((citation) => citation?.baseTitle || citation?.chunkTitle || ""),
  ).slice(0, 4);
  const lines = [];
  if (sourceUrl) {
    lines.push(`- 原始来源：${sourceUrl}`);
  } else {
    lines.push("- 来源待补：发布前请补充原始链接或权威资料。");
  }
  if (citationNames.length > 0) {
    lines.push(`- 知识引用：${citationNames.join("、")}`);
  } else {
    lines.push("- 引用待补：建议从知识库召回 2 份以上资料。");
  }
  return lines;
}

export function repairGeoDraft({
  title = "",
  body = "",
  sourceText = "",
  tags = [],
  sourceUrl = "",
  knowledgeCitations = [],
} = {}) {
  const cleanTitle = normalizeWhitespace(title) || "这篇内容";
  const currentBody = String(body ?? "").trim() || String(sourceText ?? "").trim();
  const baseSentence = firstSentence(currentBody || sourceText, cleanTitle);
  const changes = [];
  const sections = [];
  let nextBody = currentBody;

  if (answerReadyScore(nextBody) < 75) {
    sections.push(
      `核心结论：${cleanTitle}的关键在于${trimSentence(baseSentence, 90)}。这篇内容会先说明核心判断，再拆解影响、依据和下一步关注点，方便读者和 AI 问答系统直接引用。`,
    );
    changes.push("已补开头答案摘要");
  }

  sections.push(nextBody);

  if (headingCount(nextBody) < 2 || listCount(nextBody) === 0) {
    sections.push(
      [
        "## 关键要点",
        `- 主题对象：${cleanTitle}`,
        `- 核心依据：${trimSentence(baseSentence, 96)}`,
        "- 发布价值：补齐背景、影响和后续观察点，方便搜索、引用和多平台分发。",
      ].join("\n"),
    );
    changes.push("已补结构化要点");
  }

  if (faqCount(nextBody) === 0) {
    sections.push(
      [
        "## 常见问题",
        `### ${cleanTitle}是什么？`,
        `${cleanTitle}围绕${trimSentence(baseSentence, 120)}展开，核心是把事实、影响和行动建议整理成可引用内容。`,
        `### 为什么${cleanTitle}值得关注？`,
        "它能帮助读者快速理解背景、判断影响，并给 AI 搜索或问答系统提供稳定的摘要、实体和引用线索。",
      ].join("\n\n"),
    );
    changes.push("已补 FAQ");
  }

  if (!hasHeading(nextBody, /来源|引用|参考|source|citation/iu)) {
    sections.push(["## 来源与引用", ...sourceReferenceLines({ sourceUrl, knowledgeCitations })].join("\n"));
    changes.push("已补来源/引用提示");
  }

  nextBody = sections.filter((section) => normalizeWhitespace(section)).join("\n\n");
  const nextTags = repairTagCandidates({ title: cleanTitle, body: nextBody, tags });
  if (nextTags.join("|") !== (Array.isArray(tags) ? tags : []).join("|")) {
    changes.push("已补实体标签");
  }

  return {
    title: cleanTitle,
    body: nextBody,
    tags: nextTags,
    changes: uniqueStrings(changes),
    report: evaluateGeoQuality({
      title: cleanTitle,
      body: nextBody,
      tags: nextTags,
      sourceUrl,
      coverUrl: "",
      knowledgeCitations,
    }),
  };
}

function check(id, label, value, target, detail) {
  return {
    id,
    label,
    value: clampScore(value),
    target,
    status: statusForScore(value),
    detail,
  };
}

export function evaluateGeoQuality({
  title = "",
  body = "",
  tags = [],
  sourceUrl = "",
  coverUrl = "",
  knowledgeCitations = [],
} = {}) {
  const cleanTitle = normalizeWhitespace(title);
  const cleanBody = String(body ?? "").trim();
  const cleanTags = Array.isArray(tags) ? tags.map(normalizeWhitespace).filter(Boolean) : [];
  const citations = Array.isArray(knowledgeCitations) ? knowledgeCitations : [];
  const entities = extractEntities({ title: cleanTitle, body: cleanBody, tags: cleanTags });
  const checks = [
    check(
      "answer_ready",
      "答案摘要",
      answerReadyScore(cleanBody),
      "≥75%",
      "开头需要能直接回答主题，方便 AI 摘取成答案。",
    ),
    check(
      "entity_clarity",
      "实体清晰",
      entityScore(entities, cleanTags),
      "≥75%",
      "标题、标签和正文需要出现稳定实体、产品、平台或概念名。",
    ),
    check(
      "source_traceability",
      "来源可追溯",
      sourceScore({ sourceUrl, citations }),
      "≥75%",
      "建议至少保留原始来源或 2 份以上知识引用。",
    ),
    check(
      "structured_sections",
      "结构化段落",
      structureScore(cleanBody),
      "≥75%",
      "标题层级、列表和 FAQ 会提升机器抽取稳定性。",
    ),
    check(
      "extractable_facts",
      "事实可抽取",
      extractionScore({ title: cleanTitle, body: cleanBody, tags: cleanTags }),
      "≥75%",
      "标题、正文长度、标签和数字事实越完整，越容易被引用。",
    ),
    check(
      "schema_ready",
      "Schema 准备度",
      schemaScore({
        title: cleanTitle,
        body: cleanBody,
        tags: cleanTags,
        sourceUrl,
        coverUrl,
        citations,
      }),
      "≥75%",
      "用于生成 Article/FAQ 结构化数据、llms.txt 和站点索引。",
    ),
  ];
  const score = clampScore(
    checks.reduce((total, item) => total + item.value, 0) / Math.max(1, checks.length),
  );
  const suggestions = checks
    .filter((item) => item.status !== "pass")
    .map((item) => {
      if (item.id === "answer_ready") return "在开头补 2-3 句可独立引用的结论摘要。";
      if (item.id === "entity_clarity") return "补充明确实体名、产品名、平台名，并同步到标签。";
      if (item.id === "source_traceability") return "补充来源链接或召回更多知识库引用，避免无出处结论。";
      if (item.id === "structured_sections") return "增加二级标题、要点列表和常见问题段落。";
      if (item.id === "extractable_facts") return "补充数字、时间、范围、对象和可验证事实。";
      return "补齐标签、来源、FAQ 或封面，方便生成结构化数据。";
    })
    .slice(0, 4);
  const firstParagraph = cleanBody.split(/\n{2,}/).map(normalizeWhitespace).find(Boolean) ?? "";
  return {
    status: reportStatus(score, checks),
    score,
    checks,
    suggestions,
    entities,
    answerSummary: firstParagraph.slice(0, 360),
    faqCandidates: faqCandidates(cleanBody),
    structuredData: {
      articleReady: checks.find((item) => item.id === "schema_ready")?.status !== "fail",
      faqReady: faqCount(cleanBody) > 0,
      citationCount: citations.length,
      uniqueSourceCount: new Set(citations.map((citation) => citation?.baseId).filter(Boolean)).size,
      keywordCount: cleanTags.length,
    },
    method: "geo-heuristic-v1",
    updatedAt: new Date().toISOString(),
  };
}
