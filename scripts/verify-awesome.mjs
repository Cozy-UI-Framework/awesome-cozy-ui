#!/usr/bin/env node
// Automated verifier for Awesome Cozy UI submissions.
//
// For each entry it checks the schema, a public GitHub repository, an OSI-approved open-source
// license, a live HTTPS URL, verifiable Cozy UI usage in the repository and an optional preview image.
//
// Modes:
//   node scripts/verify-awesome.mjs                    every entry in data/projects.json (online)
//   node scripts/verify-awesome.mjs --offline          schema and hygiene only (used by pre-commit)
//   node scripts/verify-awesome.mjs --slug my-game     one entry of data/projects.json
//   node scripts/verify-awesome.mjs --issue-file f.md  parse and verify a GitHub Issue Form submission
//   --markdown                                         print a GitHub Markdown report instead
//   GITHUB_TOKEN / GH_TOKEN                            optional; raises the GitHub API rate limit
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseIssueForm } from "./parse-issue.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const USER_AGENT = "awesome-cozy-ui-verifier";
const HTTP_TIMEOUT_MS = 12000;

export const VALID_CATEGORIES = new Set(["3d-spatial", "2d-games", "simulations", "tools-templates"]);
/** `in-repo` is for the official examples that live inside the cozy-ui repository itself. */
export const VALID_USAGE = new Set(["npm-package", "shadcn-registry", "spatial", "css-only", "in-repo"]);
export const OSI_LICENSES = new Set([
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "MPL-2.0",
  "GPL-2.0",
  "GPL-3.0",
  "LGPL-2.1",
  "LGPL-3.0",
  "AGPL-3.0",
  "Unlicense",
  "CC0-1.0",
  "Zlib",
  "BSL-1.0",
  "0BSD",
  "EUPL-1.2",
  "Artistic-2.0",
]);

const COZY_SIGNATURES = [
  { label: "Cozy Spatial import or dependency (@0xtrou/cozy-ui/spatial)", re: /@0xtrou\/cozy-ui\/spatial/ },
  { label: "Cozy UI npm package (@0xtrou/cozy-ui)", re: /@0xtrou\/cozy-ui/ },
  { label: "Cozy UI shadcn GitHub Registry item", re: /(?:0xtrou|Cozy-UI-Framework)\/cozy-ui\/[a-z0-9-]+/ },
  { label: "legacy @cozy registry namespace", re: /"@cozy"\s*:/ },
  { label: "Cozy UI stylesheet (cozy.css)", re: /cozy\.css/ },
  { label: "Cozy UI component classes (cz-button, cz-card, cz-gameshell, …)", re: /\bcz-(?:button|card|gameshell|knob|gauge|inventory|dialog|sheet)\b/ },
  { label: "Cozy UI design tokens (--cz-surface, --cz-outline, data-palette)", re: /--cz-(?:surface|outline|primary)|data-palette=/ },
  { label: "Cozy UI or Cozy Spatial component import", re: /\b(?:GameShell|CozySoundProvider|SpatialButton|SpatialGauge|SpatialPanel|SelectionProvider)\b/ },
];

// Used only when GitHub cannot classify the LICENSE file (it reports NOASSERTION or "Other").
// Licenses whose text is too close to another one (0BSD and ISC, for example) are left to GitHub.
const GPL_FAMILY = [
  ["AGPL-3.0", /GNU (?:AFFERO|Affero) GENERAL PUBLIC LICENSE\s+Version 3/],
  ["LGPL-3.0", /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3/],
  ["LGPL-2.1", /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 2\.1/],
  ["GPL-3.0", /GNU GENERAL PUBLIC LICENSE\s+Version 3/],
  ["GPL-2.0", /GNU GENERAL PUBLIC LICENSE\s+Version 2/],
];
const LICENSE_TEXT = [
  ["MIT", /Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files/],
  ["Apache-2.0", /Licensed under the Apache License, Version 2\.0/],
  ["ISC", /Permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee is hereby granted, provided that this notice appears in all copies/],
  ["MPL-2.0", /This Source Code Form is subject to the terms of the Mozilla Public License/],
  ["Unlicense", /This is free and unencumbered software released into the public domain/],
  ["CC0-1.0", /CC0 1\.0 Universal/],
  ["Zlib", /This software is provided 'as-is', without any express or implied warranty/],
  ["BSL-1.0", /Boost Software License - Version 1\.0/],
  ...GPL_FAMILY,
];
const BSD_TEXT = /Redistribution and use in source and binary forms, with or without modification/;
const BSD_NO_ENDORSEMENT = /Neither the name of .{0,200}? nor the names of its contributors may be used to endorse/;

/** The SPDX id a license file reads as, or null when the text is not recognised. */
export function detectLicenseFromText(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  for (const [spdx, re] of LICENSE_TEXT) if (re.test(text)) return spdx;
  if (BSD_TEXT.test(text)) return BSD_NO_ENDORSEMENT.test(text) ? "BSD-3-Clause" : "BSD-2-Clause";
  return null;
}

export function parseGitHubRepo(url) {
  if (typeof url !== "string") return null;
  const m = url.trim().match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  if (!m) return null;
  return { owner: m[1], repo: m[2] };
}

export function isPublicHttpsUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h.endsWith(".local") ||
      h === "0.0.0.0" ||
      h === "::1" ||
      h === "[::1]" ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      /^169\.254\./.test(h)
    ) {
      return false;
    }
    return h.includes(".");
  } catch {
    return false;
  }
}

export function detectCozyProof(content) {
  if (typeof content !== "string" || !content) return null;
  for (const sig of COZY_SIGNATURES) {
    if (sig.re.test(content)) return sig.label;
  }
  return null;
}

/** Pure offline schema and hygiene validation for a single entry. */
export function validateProjectSchema(project, seenSlugs = new Set()) {
  const errors = [];
  if (!project || typeof project !== "object") return ["Entry must be a JSON object."];

  if (!project.slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug)) {
    errors.push(`Invalid slug "${project.slug ?? ""}" (use lowercase kebab-case).`);
  } else if (seenSlugs.has(project.slug)) {
    errors.push(`Duplicate slug "${project.slug}".`);
  } else {
    seenSlugs.add(project.slug);
  }
  if (!project.name || typeof project.name !== "string" || project.name.trim().length < 2 || project.name.length > 80) {
    errors.push("Name must be 2-80 characters.");
  }
  if (!project.tagline || typeof project.tagline !== "string" || project.tagline.trim().length < 10 || project.tagline.length > 220) {
    errors.push("Tagline must be 10-220 characters.");
  }
  if (!VALID_CATEGORIES.has(project.category)) {
    errors.push(`Invalid category "${project.category ?? ""}" (allowed: ${[...VALID_CATEGORIES].join(", ")}).`);
  }
  if (!parseGitHubRepo(project.repoUrl)) {
    errors.push(`repoUrl must be a public GitHub repository URL like https://github.com/owner/repo (got "${project.repoUrl ?? ""}").`);
  }
  if (!isPublicHttpsUrl(project.liveUrl)) {
    errors.push(`liveUrl must be a public HTTPS URL (got "${project.liveUrl ?? ""}").`);
  }
  if (!OSI_LICENSES.has(project.license)) {
    errors.push(`License "${project.license ?? ""}" is not in the OSI open-source allowlist (${[...OSI_LICENSES].slice(0, 8).join(", ")}, …).`);
  }
  if (!VALID_USAGE.has(project.cozyUsage)) {
    errors.push(`Invalid cozyUsage "${project.cozyUsage ?? ""}" (allowed: ${[...VALID_USAGE].join(", ")}).`);
  }
  if (
    !project.author?.name ||
    !project.author?.github ||
    !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(project.author.github)
  ) {
    errors.push("author.name and a valid author.github handle are required.");
  }
  if (!Array.isArray(project.tags) || project.tags.length < 1 || project.tags.length > 6) {
    errors.push("tags must contain 1-6 lowercase kebab-case tags.");
  } else if (project.tags.some((t) => !/^[a-z0-9-]+$/.test(t))) {
    errors.push(`All tags must be lowercase kebab-case (got: ${project.tags.join(", ")}).`);
  }
  if (project.previewImage && !isPublicHttpsUrl(project.previewImage)) {
    errors.push(`previewImage must be a public HTTPS URL (got "${project.previewImage}").`);
  }
  if (project.cozyProofPath && (project.cozyProofPath.includes("..") || project.cozyProofPath.startsWith("/"))) {
    errors.push(`cozyProofPath must be a clean repo-relative file path (got "${project.cozyProofPath}").`);
  }
  return errors;
}

// ---- network -----------------------------------------------------------------

function githubHeaders() {
  const h = { Accept: "application/vnd.github+json", "User-Agent": USER_AGENT };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = HTTP_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}

const RATE_LIMIT_HINT = " (GitHub API rate limit? set GITHUB_TOKEN or GH_TOKEN)";

async function githubJson(path) {
  const res = await fetchWithTimeout(`https://api.github.com${path}`, { headers: githubHeaders() });
  if (!res.ok) return { status: res.status, body: null };
  return { status: res.status, body: await res.json() };
}

async function fetchGitHubFile(owner, repo, filePath) {
  const encoded = filePath.split("/").map(encodeURIComponent).join("/");
  const { status, body } = await githubJson(`/repos/${owner}/${repo}/contents/${encoded}`);
  if (status !== 200 || !body) return status === 403 || status === 429 ? RATE_LIMIT_HINT : null;
  if (body.encoding === "base64" && typeof body.content === "string") {
    return Buffer.from(body.content, "base64").toString("utf8");
  }
  if (typeof body.download_url === "string") {
    const raw = await fetchWithTimeout(body.download_url, { headers: { "User-Agent": USER_AGENT } });
    return raw.ok ? await raw.text() : null;
  }
  return null;
}

async function probeUrl(url, wantImage = false) {
  let res = await fetchWithTimeout(url, { method: "HEAD", headers: { "User-Agent": USER_AGENT } });
  if (res.status === 405 || res.status === 403 || res.status === 501) {
    res = await fetchWithTimeout(url, { headers: { "User-Agent": USER_AGENT } });
  }
  const type = res.headers.get("content-type") || "";
  const ok = res.status >= 200 && res.status < 400 && (!wantImage || /^image\//i.test(type));
  const detail = ok
    ? `HTTP ${res.status}${type ? ` (${type.split(";")[0]})` : ""}`
    : `HTTP ${res.status}${type ? ` (${type.split(";")[0]})` : ""}${wantImage ? ", expected an image" : ""}`;
  return { ok, detail };
}

/** Online verification against the GitHub API and the live URL. Always resolves; it never throws. */
export async function verifyProjectOnline(project) {
  const checks = [];
  const gh = parseGitHubRepo(project.repoUrl);
  if (!gh) return [{ name: "GitHub repository", ok: false, detail: "Invalid GitHub URL" }];

  // 1. Public repository
  let defaultBranch = "main";
  let repo = null;
  try {
    const r = await githubJson(`/repos/${gh.owner}/${gh.repo}`);
    if (r.status !== 200 || !r.body) {
      checks.push({ name: "Public GitHub repo", ok: false, detail: `GitHub API returned HTTP ${r.status}${r.status === 403 || r.status === 429 ? RATE_LIMIT_HINT : ""}` });
    } else {
      repo = r.body;
      defaultBranch = repo.default_branch || "main";
      if (repo.private) checks.push({ name: "Public GitHub repo", ok: false, detail: "Repository is private." });
      else checks.push({ name: "Public GitHub repo", ok: true, detail: `${repo.full_name} (${repo.stargazers_count} stars, branch ${defaultBranch})${repo.archived ? ", archived" : ""}` });
    }
  } catch (err) {
    checks.push({ name: "Public GitHub repo", ok: false, detail: `Request failed: ${err.message}` });
  }

  // 2. Open-source license: GitHub's detection first, the LICENSE file text as a fallback.
  const declared = project.license;
  try {
    const detected = repo?.license?.spdx_id;
    if (detected && detected !== "NOASSERTION" && OSI_LICENSES.has(detected)) {
      checks.push(
        detected === declared
          ? { name: "Open-source license", ok: true, detail: `GitHub reports ${detected}` }
          : { name: "Open-source license", ok: false, detail: `GitHub detects ${detected}, the entry says ${declared}.` },
      );
    } else {
      let text = null;
      for (const file of ["LICENSE", "LICENSE.md", "LICENSE.txt"]) {
        text = await fetchGitHubFile(gh.owner, gh.repo, file);
        if (text && text !== RATE_LIMIT_HINT) break;
      }
      const fromText = detectLicenseFromText(text);
      if (text === RATE_LIMIT_HINT) {
        checks.push({ name: "Open-source license", ok: false, detail: `GitHub reports ${detected ?? "no license"} and the LICENSE file could not be read${RATE_LIMIT_HINT}` });
      } else if (fromText === declared) {
        checks.push({ name: "Open-source license", ok: true, detail: `GitHub reports ${detected ?? "no license"}; the LICENSE file text is ${fromText}` });
      } else {
        checks.push({
          name: "Open-source license",
          ok: false,
          detail: `GitHub reports ${detected ?? "no license"} and the LICENSE file does not read as ${declared}${fromText ? ` (it reads as ${fromText})` : ""}. Add a standard ${declared} LICENSE file at the repository root.`,
        });
      }
    }
  } catch (err) {
    checks.push({ name: "Open-source license", ok: false, detail: `Request failed: ${err.message}` });
  }

  // 3. Live playable URL
  try {
    const live = await probeUrl(project.liveUrl);
    checks.push({ name: "Live playable URL", ok: live.ok, detail: `${live.detail} ${project.liveUrl}` });
  } catch (err) {
    checks.push({ name: "Live playable URL", ok: false, detail: `Unreachable: ${err.message}` });
  }

  // 4. Verifiable Cozy UI usage in the repository
  try {
    const candidates = [
      ...(project.cozyProofPath ? [project.cozyProofPath] : []),
      "package.json",
      "components.json",
      "index.html",
      "src/index.css",
      "src/styles/cozy.css",
      "styles/cozy.css",
      "app/globals.css",
    ];
    let proof = null;
    let rateLimited = false;
    for (const p of [...new Set(candidates)]) {
      const content = await fetchGitHubFile(gh.owner, gh.repo, p);
      if (content === RATE_LIMIT_HINT) rateLimited = true;
      const match = detectCozyProof(content);
      if (match) {
        proof = { path: p, match };
        break;
      }
    }
    if (!proof && !rateLimited) {
      const tree = await githubJson(`/repos/${gh.owner}/${gh.repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`);
      const files = (tree.body?.tree ?? []).filter((n) => n.type === "blob").map((n) => n.path);
      const cozyFile = files.find((p) => /(?:^|\/)cozy\.css$/i.test(p));
      if (cozyFile) proof = { path: cozyFile, match: "Cozy UI stylesheet file present in repo" };
      else {
        for (const pf of files.filter((p) => /(?:^|\/)package\.json$/.test(p) && !p.includes("node_modules/")).slice(0, 5)) {
          const match = detectCozyProof(await fetchGitHubFile(gh.owner, gh.repo, pf));
          if (match) {
            proof = { path: pf, match };
            break;
          }
        }
      }
    }
    checks.push(
      proof
        ? { name: "Cozy UI usage", ok: true, detail: `Verified ${proof.match} in \`${proof.path}\`` }
        : {
            name: "Cozy UI usage",
            ok: false,
            detail: `Could not find @0xtrou/cozy-ui, a Cozy UI registry item, cozy.css or cz-* usage in the repository${rateLimited ? RATE_LIMIT_HINT : ". Set cozyProofPath to the file that uses Cozy UI"}.`,
          },
    );
  } catch (err) {
    checks.push({ name: "Cozy UI usage", ok: false, detail: `Request failed: ${err.message}` });
  }

  // 5. Optional preview image
  if (project.previewImage) {
    try {
      const img = await probeUrl(project.previewImage, true);
      checks.push({ name: "Preview screenshot", ok: img.ok, detail: img.detail });
    } catch (err) {
      checks.push({ name: "Preview screenshot", ok: false, detail: `Unreachable: ${err.message}` });
    }
  }

  return checks;
}

// ---- reporting ---------------------------------------------------------------

/** Text copied from a submission into a bot comment: an "@" would notify the named account. */
const safe = (s) => String(s ?? "").replace(/@/g, "@\u200b");

export function formatMarkdownReport(results) {
  const allPassed = results.length > 0 && results.every((r) => r.ok);
  const lines = [
    `## ${allPassed ? "Verified" : "Verification failed"}: Awesome Cozy UI`,
    "",
    allPassed
      ? "Every automated check passed. A maintainer can now add the entry below."
      : "Some checks did not pass. The items marked with a cross say what to change; verification re-runs when the submission is edited.",
    "",
  ];
  for (const r of results) {
    lines.push(`### ${r.ok ? ":white_check_mark:" : ":x:"} ${safe(r.name || r.slug || "Submission")}`);
    if (r.schemaErrors.length) {
      for (const e of r.schemaErrors) lines.push(`- :x: **Schema**: ${safe(e)}`);
    } else {
      lines.push(`- :white_check_mark: **Schema**: valid entry (\`${safe(r.slug)}\`, \`${safe(r.category)}\`, \`${safe(r.cozyUsage)}\`)`);
    }
    for (const c of r.onlineChecks) {
      lines.push(`- ${c.ok ? ":white_check_mark:" : ":x:"} **${c.name}**: ${safe(c.detail)}`);
    }
    lines.push("");
    if (allPassed && r.entry) {
      lines.push("Ready to add to `data/projects.json`:", "", "```json", JSON.stringify(r.entry, null, 2), "```", "");
    }
  }
  return lines.join("\n").trim() + "\n";
}

async function verifyEntry(entry, { offline, withChecklist }) {
  const schemaErrors = validateProjectSchema(entry);
  if (withChecklist && withChecklist.checkedCount < withChecklist.required) {
    schemaErrors.push(`Tick all ${withChecklist.required} confirmation boxes in the Verification Checklist.`);
  }
  let onlineChecks = [];
  if (!offline && schemaErrors.length === 0) {
    try {
      onlineChecks = await verifyProjectOnline(entry);
    } catch (err) {
      onlineChecks = [{ name: "Verification", ok: false, detail: `The verifier stopped with an error: ${err.message}` }];
    }
  }
  return { slug: entry.slug, name: entry.name, category: entry.category, cozyUsage: entry.cozyUsage, schemaErrors, onlineChecks, ok: schemaErrors.length === 0 && onlineChecks.every((c) => c.ok) };
}

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes("--offline");
  const markdown = args.includes("--markdown");
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const issueFile = value("--issue-file");
  const targetSlug = value("--slug");

  if (issueFile || process.env.ISSUE_BODY) {
    const { entry, checklistCheckedCount } = parseIssueForm(issueFile ? readFileSync(issueFile, "utf8") : process.env.ISSUE_BODY, process.env.ISSUE_AUTHOR || "");
    const result = await verifyEntry(entry, { offline, withChecklist: { checkedCount: checklistCheckedCount, required: 3 } });
    if (markdown) {
      console.log(formatMarkdownReport([{ ...result, entry }]));
    } else {
      console.log(JSON.stringify({ ok: result.ok, entry, results: [result] }, null, 2));
    }
    if (!result.ok) process.exit(1);
    return;
  }

  const data = JSON.parse(readFileSync(join(root, "data/projects.json"), "utf8"));
  const projects = targetSlug ? data.projects.filter((p) => p.slug === targetSlug) : data.projects;
  if (targetSlug && !projects.length) {
    console.error(`Project slug not found: ${targetSlug}`);
    process.exit(1);
  }

  const seenSlugs = new Set();
  const results = [];
  for (const p of projects) {
    const schemaErrors = validateProjectSchema(p, seenSlugs);
    let onlineChecks = [];
    if (!offline && schemaErrors.length === 0) {
      try {
        onlineChecks = await verifyProjectOnline(p);
      } catch (err) {
        onlineChecks = [{ name: "Verification", ok: false, detail: `The verifier stopped with an error: ${err.message}` }];
      }
    }
    results.push({ slug: p.slug, name: p.name, category: p.category, cozyUsage: p.cozyUsage, schemaErrors, onlineChecks, ok: schemaErrors.length === 0 && onlineChecks.every((c) => c.ok) });
  }

  const allOk = results.every((r) => r.ok);
  if (markdown) {
    console.log(formatMarkdownReport(results));
  } else {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.slug} (${r.name})`);
      for (const e of r.schemaErrors) console.log(`  - [schema] ${e}`);
      for (const c of r.onlineChecks) console.log(`  - [${c.ok ? "ok" : "fail"}] ${c.name}: ${c.detail}`);
    }
    console.log(`\nVerified ${results.length} project(s) (${offline ? "offline" : "online"}): ${allOk ? "ALL PASSED" : "FAILED"}`);
  }
  if (!allOk) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
