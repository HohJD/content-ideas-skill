import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReport } from "../scripts/report.mjs";

const post = { platform: "tiktok", creator: "cook", views: 12000, saves: 920, caption: "Lunch </p><script>malicious()</script>",
  url: "https://www.tiktok.com/@cook/video/234?tracking=123", postedAt: "2026-12-09T10:00:00Z" };
const reference = { url: "https://www.instagram.com/reel/A2/", platform: "instagram", localClip: "/private/video.mp4" };
const evidence = { topic: "Rice bowls", research: { capturedAt: "2026-12-11T00:00:00Z",
  posts: [post, { ...post, caption: "Irrelevant" }], referencePosts: [reference], comments: [
    { text: "Can I freeze this?", url: post.url }, { text: "hidden comment", url: "javascript:alert(1)" }],
  calls: 8, credits: 9, callsWithoutCreditReport: 1, skippedByLimit: 2 } };
const idea = { title: "Freezer test", hook: "Just as good next week?", shoot: "Split a bowl.", why: "A viewer asked." };
const plan = { intro: "Try a taste test.", exclude: ["P2"], ideas: [{ ...idea, sources: ["P1", "R1", "C1"] }],
  references: [{ source: "R1", basis: "frames", observation: "Overhead shot.", adapt: "Show two bowls." }] };

test("the report pairs each idea with sources and keeps unsafe or unused material out", () => {
  const html = buildReport(evidence, plan);
  for (const id of ["P1", "C1", "R1"]) {
    assert.ok(html.includes(`href="#${id}"`));
    assert.ok(html.includes(`id="${id}"`));
  }
  for (const label of ["12,000", "920", "Overhead shot.", "Sampled frames", "9 reported credits (partial)", "Can I freeze this?", "&lt;script&gt;"]) {
    assert.ok(html.includes(label));
  }
  assert.doesNotMatch(html, /<script>malicious|tracking=|Irrelevant|hidden comment|javascript:alert|private\/video/);
  assert.throws(() => buildReport(evidence, { ...plan, ideas: [{ ...idea, sources: ["P1", "C3"] }] }), /Unknown source/);
  assert.throws(() => buildReport(evidence, { ...plan, ideas: [idea] }), /needs an on-topic/);
});

test("an offline report keeps local style observations without claiming research or disclosing paths", () => {
  const html = buildReport({ topic: "Lunch", research: null }, {
    intro: "Try this", references: [{ label: "Clip 1", basis: "brief", observation: "No voiceover.", adapt: "Use text." }], ideas: [idea],
  });
  assert.match(html, /No live research/);
  assert.match(html, /Clip 1/);
  assert.doesNotMatch(html, /Popular posts in the sample|reported credits/);
});

test("topic and two pasted references go through both helpers with no network or dependencies", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ideas-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (file, ...args) => spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/" + file, import.meta.url)), ...args],
    { cwd: dir, encoding: "utf8", env: { CONTEXT_DEV_API_KEY: "" } });
  const scan = run("vvs.mjs", "rice bowls", post.url, reference.url.replace("/reel/", "/reels/"), "--tags", "ricebowls,quicklunch", "--out", "data.json");
  assert.equal(scan.status, 0, scan.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "data.json"))).references, [post.url.split("?")[0], reference.url]);
  writeFileSync(join(dir, "ideas.json"), JSON.stringify({ intro: "Bring your lunch.", ideas: [idea] }));
  const result = run("report.mjs", "data.json", "ideas.json", "output.html");
  assert.equal(result.status, 0, result.stderr);
  const html = readFileSync(join(dir, "output.html"), "utf8");
  assert.match(html, /2 reference links unavailable/);
  assert.match(html, /Freezer test/);
});
