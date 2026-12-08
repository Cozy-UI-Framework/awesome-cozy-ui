import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectCozyProof,
  detectLicenseFromText,
  formatMarkdownReport,
  isPublicHttpsUrl,
  parseGitHubRepo,
  validateProjectSchema,
} from "../scripts/verify-awesome.mjs";
import { parseIssueForm } from "../scripts/parse-issue.mjs";
import { renderReadme } from "../scripts/sync-readme.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("validateProjectSchema accepts valid entries and rejects bad URLs, licenses, or duplicate slugs", () => {
  const valid = {
    slug: "cozy-dungeon",
    name: "Cozy Dungeon",
    tagline: "Open-source roguelike built with Cozy UI GameShell, Inventory and SkillTree.",
    category: "2d-games",
    repoUrl: "https://github.com/example-dev/cozy-dungeon",
    liveUrl: "https://cozy-dungeon.example.com",
    license: "MIT",
    cozyUsage: "npm-package",
    author: { name: "Example Dev", github: "example-dev" },
    tags: ["roguelike", "rpg"],
  };

  const seen = new Set();
  assert.deepEqual(validateProjectSchema(valid, seen), []);
  assert.ok(validateProjectSchema(valid, seen).some((e) => /Duplicate slug/i.test(e)));

  const bad = {
    ...valid,
    slug: "bad-entry",
    liveUrl: "http://localhost:3000",
    license: "Proprietary",
    cozyProofPath: "../secret",
  };
  const errs = validateProjectSchema(bad, new Set());
  assert.ok(errs.some((e) => /liveUrl/i.test(e)));
  assert.ok(errs.some((e) => /OSI open-source/i.test(e)));
  assert.ok(errs.some((e) => /cozyProofPath/i.test(e)));
});

test("isPublicHttpsUrl blocks localhost, link-local, LAN IPs and plain HTTP", () => {
  assert.equal(isPublicHttpsUrl("https://game.example.com/play"), true);
  assert.equal(isPublicHttpsUrl("http://game.example.com"), false);
  assert.equal(isPublicHttpsUrl("https://localhost:5173"), false);
  assert.equal(isPublicHttpsUrl("https://127.0.0.1:8080"), false);
  assert.equal(isPublicHttpsUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isPublicHttpsUrl("https://192.168.1.5"), false);
  assert.equal(isPublicHttpsUrl("https://10.0.0.2"), false);
});

test("parseGitHubRepo parses standard GitHub URLs and rejects others", () => {
  assert.deepEqual(parseGitHubRepo("https://github.com/Cozy-UI-Framework/cozy-ui"), { owner: "Cozy-UI-Framework", repo: "cozy-ui" });
  assert.deepEqual(parseGitHubRepo("https://github.com/0xtrou/cozy-ui/"), { owner: "0xtrou", repo: "cozy-ui" });
  assert.equal(parseGitHubRepo("https://gitlab.com/Cozy-UI-Framework/cozy-ui"), null);
  assert.equal(parseGitHubRepo("https://github.com/Cozy-UI-Framework/cozy-ui/tree/main"), null);
});

test("detectCozyProof identifies npm, spatial, canonical and legacy GitHub Registry, and CSS-only usage", () => {
  assert.ok(detectCozyProof(`{"dependencies":{"@0xtrou/cozy-ui":"^0.7.2"}}`));
  assert.ok(detectCozyProof(`import { SpatialButton } from "@0xtrou/cozy-ui/spatial"`));
  assert.ok(detectCozyProof(`npx shadcn@latest add Cozy-UI-Framework/cozy-ui/button`));
  assert.ok(detectCozyProof(`npx shadcn@latest add 0xtrou/cozy-ui/button`));
  assert.ok(detectCozyProof(`@import "./styles/cozy.css";`));
  assert.ok(detectCozyProof(`<button class="cz-button cz-button--reward">Go</button>`));
  assert.equal(detectCozyProof(`{"dependencies":{"react":"19.0.0"}}`), null);
});

test("detectLicenseFromText classifies standard texts and leaves unknown texts alone", () => {
  assert.equal(detectLicenseFromText("MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files...\n\n---\nExtra font note."), "MIT");
  assert.equal(detectLicenseFromText("Apache License\nLicensed under the Apache License, Version 2.0"), "Apache-2.0");
  assert.equal(detectLicenseFromText("Redistribution and use in source and binary forms, with or without modification, are permitted..."), "BSD-2-Clause");
  assert.equal(detectLicenseFromText("Redistribution and use in source and binary forms, with or without modification... Neither the name of Acme nor the names of its contributors may be used to endorse..."), "BSD-3-Clause");
  assert.equal(detectLicenseFromText("GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3"), "AGPL-3.0");
  assert.equal(detectLicenseFromText("All rights reserved. Proprietary."), null);
});

test("parseIssueForm parses GitHub Issue Form markdown into a valid project entry", () => {
  const issueBody = `
### Project Name

Pump Station XR

### Short Description / Tagline

Interactive 3D and WebXR industrial pump simulator built with Cozy Spatial and GameShell.

### Category

3D / VR / AR & Spatial

### Open-Source GitHub Repository URL

https://github.com/example-dev/pump-station-xr

### Live Playable / Demo URL

https://pump-xr.example.com

### OSI Open-Source License (SPDX)

MIT

### How does it use Cozy UI?

Cozy Spatial (@0xtrou/cozy-ui/spatial)

### Cozy UI Proof File Path (optional)

package.json

### Preview Screenshot / GIF URL (optional)

_No response_

### Tags (comma-separated)

3d, webxr, simulation

### Author Display Name (optional)

_No response_

### Verification Checklist

- [x] The repository is public and uses an OSI-approved open-source license.
- [x] The live URL is playable/accessible over HTTPS without paywalls or login blockers.
- [x] The project genuinely uses Cozy UI (verifiable in the repository source or manifests).
`;
  const { entry, checklistCheckedCount } = parseIssueForm(issueBody, "example-dev");
  assert.equal(checklistCheckedCount, 3);
  assert.equal(entry.slug, "pump-station-xr");
  assert.equal(entry.category, "3d-spatial");
  assert.equal(entry.cozyUsage, "spatial");
  assert.equal(entry.author.github, "example-dev");
  assert.deepEqual(entry.tags, ["3d", "webxr", "simulation"]);
  assert.deepEqual(validateProjectSchema(entry, new Set()), []);
});

test("formatMarkdownReport neutralises bare @-mentions and renders JSON block on pass", () => {
  const md = formatMarkdownReport([
    {
      slug: "demo",
      name: "Demo by @someone",
      category: "2d-games",
      cozyUsage: "npm-package",
      schemaErrors: [],
      onlineChecks: [{ name: "Public GitHub repo", ok: true, detail: "owner/repo" }],
      ok: true,
      entry: { slug: "demo" },
    },
  ]);
  assert.ok(!md.includes("@someone"), "bare @mention must be broken so bot comments cannot ping anyone");
  assert.ok(md.includes("```json"), "passing issue report includes a ready-to-paste JSON entry");
});

test("data/projects.json validates offline, README.md matches generated output, and pipe characters are escaped", () => {
  const data = JSON.parse(readFileSync(join(root, "data/projects.json"), "utf8"));
  const seen = new Set();
  for (const p of data.projects) {
    assert.deepEqual(validateProjectSchema(p, seen), [], `Invalid project ${p.slug}`);
  }
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.equal(readme, renderReadme(data), "README.md is out of sync — run pnpm readme:sync");

  const withPipe = renderReadme({
    categories: [{ id: "2d-games", title: "Games", description: "Desc." }],
    projects: [{ ...data.projects[0], category: "2d-games", tagline: "Part A | Part B in one game" }],
  });
  assert.ok(withPipe.includes("Part A \\| Part B"), "pipes in taglines must be escaped in the Markdown table");
});
