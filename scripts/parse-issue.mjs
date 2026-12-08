// Parses a GitHub Issue Form body from .github/ISSUE_TEMPLATE/submit-project.yml
// into a structured project entry compatible with data/projects.json.

const CATEGORY_MAP = {
  "3d-spatial": "3d-spatial",
  "3d / vr / ar & spatial": "3d-spatial",
  "2d-games": "2d-games",
  "playable 2d games": "2d-games",
  simulations: "simulations",
  "simulations & dashboards": "simulations",
  "tools-templates": "tools-templates",
  "starters, tools & templates": "tools-templates",
};

const USAGE_MAP = {
  "npm-package": "npm-package",
  "npm (@0xtrou/cozy-ui)": "npm-package",
  "shadcn-registry": "shadcn-registry",
  "shadcn github registry (cozy-ui-framework/cozy-ui/...)": "shadcn-registry",
  spatial: "spatial",
  "cozy spatial (@0xtrou/cozy-ui/spatial)": "spatial",
  "css-only": "css-only",
  "css only (cozy.css / cz-*)": "css-only",
};

function cleanValue(raw) {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (/^_no response_$/i.test(trimmed)) return "";
  return trimmed;
}

export function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Extracts `### Heading\n\nValue` sections produced by GitHub Issue Forms. */
export function parseIssueForm(body, issueAuthor = "") {
  const normalized = String(body || "").replace(/\r\n/g, "\n");
  const sections = {};
  const parts = normalized.split(/^### /m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf("\n");
    const heading = (nl === -1 ? part : part.slice(0, nl)).trim().toLowerCase();
    const content = nl === -1 ? "" : part.slice(nl + 1).trim();
    sections[heading] = cleanValue(content);
  }

  const pick = (...keys) => {
    for (const k of keys) {
      if (sections[k]) return sections[k];
    }
    return "";
  };

  const name = pick("project name", "name");
  const tagline = pick("short description / tagline", "tagline", "description");
  const rawCategory = pick("category").toLowerCase();
  const category = CATEGORY_MAP[rawCategory] ?? rawCategory;
  const repoUrl = pick("open-source github repository url", "repository url", "repo url").replace(/\/+$/, "");
  const liveUrl = pick("live playable / demo url", "live url", "demo url");
  const license = pick("osi open-source license (spdx)", "license").split(/\s+/)[0];
  const rawUsage = pick("how does it use cozy ui?", "cozy ui integration", "cozy usage").toLowerCase();
  const cozyUsage = USAGE_MAP[rawUsage] ?? rawUsage;
  const cozyProofPath = pick("cozy ui proof file path (optional)", "proof file path");
  const previewImage = pick("preview screenshot / gif url (optional)", "screenshot url", "preview image");
  const rawTags = pick("tags (comma-separated)", "tags");
  const tags = rawTags
    ? rawTags
        .split(",")
        .map((t) => slugify(t))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const authorName = pick("author display name (optional)", "author") || issueAuthor || "community";
  const githubHandle = (pick("author github handle (optional)") || issueAuthor || "").replace(/^@/, "").trim();
  const checklist = pick("verification checklist", "confirmations");
  const checkedCount = (checklist.match(/^\s*- \[[xX]\]/gm) || []).length;

  const entry = {
    slug: slugify(name),
    name,
    tagline,
    category,
    repoUrl,
    liveUrl,
    license,
    cozyUsage,
    author: {
      name: authorName,
      github: githubHandle,
    },
    tags,
  };
  if (cozyProofPath) entry.cozyProofPath = cozyProofPath.replace(/^\/+/, "");
  if (previewImage) entry.previewImage = previewImage;

  return { entry, checklistCheckedCount: checkedCount };
}
