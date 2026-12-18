import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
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
  assert.doesNotMatch(html, /Popular posts in the sample|reported credits|Follow-up searches|Research coverage/);
});

const samples = Array.from({ length: 80 }, (_, i) => {
  const tiktok = i % 2 === 0;
  return { platform: tiktok ? "tiktok" : "instagram", creator: "chef" + i,
    url: tiktok ? `https://www.tiktok.com/@chef${i}/video/${100 + i}` : `https://www.instagram.com/reel/cook${i}/` };
});
const search = { tag: "ricetest", format: "experiment", reason: "One creator tried it.", round: 2, completed: true,
  sourceUrls: [samples[0].url + "?tracking=yes"], newUrls: samples.slice(1, 7).map((p) => p.url),
  results: [{ platform: "tiktok", measured: 3, aboveUsual: 2, medianMultiple: 1.73 },
    { platform: "instagram", measured: 2, aboveUsual: 1, medianMultiple: 0.98 }] };
const deep = { topic: "Lunch", research: { posts: samples, calls: 131, credits: 194, followUps: [search],
  coverage: { keywords: 8, profiles: 41, commentThreads: 1, redditSearches: 5, redditThreads: 2 } } };
const oneIdea = { intro: "Lunch ideas", ideas: [{ ...idea, sources: ["P1", "P80"] }] };

test("follow-ups connect to the retained posts and keep platform samples separate", () => {
  const html = buildReport(deep, oneIdea);
  for (const label of ["8 keywords", "41 creator profiles", "1 TikTok comment thread", "5 Reddit searches", "2 Reddit threads",
    "131 calls · 194 reported credits", "Round 2", search.tag, search.reason, search.format, "6 new matches",
    "TikTok · 2 of 3 above usual views · 1.73×", "Instagram · 1 of 2 above usual views · 0.98×", "sample can’t predict"]) {
    assert.ok(html.includes(label), label);
  }
  const finding = html.match(/<article class="finding">[\s\S]*?<\/article>/)[0];
  for (let i = 1; i <= 7; i++) assert.ok(finding.includes(`href="#P${i}"`));
  assert.doesNotMatch(html, /tracking=|call limit/);
  const filtered = buildReport(deep, { ...oneIdea, exclude: ["P3"] });
  assert.match(filtered, /5 new matches/);
  assert.match(filtered, /TikTok · Comparison omitted after filtering/);
  assert.match(filtered, /Instagram · 1 of 2/);
  assert.doesNotMatch(filtered, /"P3"|"#P3"|1\.73×/);
  const withoutSeed = buildReport(deep, { ...oneIdea, ideas: [{ ...idea, sources: ["P2"] }], exclude: ["P1"] });
  assert.doesNotMatch(withoutSeed, /One creator tried it|"#P1"/);
});

test("distinguish failed, empty and too-small follow-ups while escaping research strings", () => {
  const html = buildReport({ ...deep, research: { ...deep.research, followUps: [
    { ...search, completed: false }, { ...search, newUrls: [] },
    { ...search, tag: "test<svg>", reason: "<script>alert(1)</script>", format: "tips & tricks",
      newUrls: [samples[1].url, "javascript:alert(1)"],
      results: [{ platform: "instagram", measured: 1, aboveUsual: 1, medianMultiple: 42 }] },
  ] } }, oneIdea);
  assert.match(html, /Search unavailable/);
  assert.match(html, /No new matches in this report/);
  assert.match(html, /1 new match /);
  assert.match(html, /Too few creator comparisons/);
  assert.match(html, /test&lt;svg&gt;/);
  assert.match(html, /tips &amp; tricks/);
  assert.doesNotMatch(html, /<script>alert|<svg>|javascript:|above usual views|42\.00×/);
});

test("only cited Reddit replies appear, and only discussion URLs are linked", () => {
  const url = "https://www.reddit.com/r/mealprep/comments/abc/_/xyz";
  const data = { ...deep, research: { ...deep.research, redditReplies: [
    { text: "Unused reply", url }, { text: "Rice < beans?", url: url + "?tracking=yes" },
    { text: "Bad URL?", url: "https://www.reddit.com/login" }, { text: "Fake host?", url: "https://reddit.com.evil.com/r/x/comments/abc" },
  ] } };
  const html = buildReport(data, { ...oneIdea, ideas: [{ ...idea, sources: ["P1", "A2", "A3", "A4"] }] });
  assert.match(html, /href="#A2"/);
  assert.match(html, /id="A2"/);
  assert.ok(html.includes(`href="${url}"`));
  assert.match(html, /Reddit reply ↗/);
  assert.match(html, /Rice &lt; beans\?/);
  assert.doesNotMatch(html, /tracking=|Unused reply|\/login|evil\.com/);
  assert.throws(() => buildReport(data, { ...oneIdea, ideas: [{ ...idea, sources: ["P1", "A5"] }] }), /Unknown source/);
});

test("the embedded source browser reveals citations, handles deep links and keeps every post printable", () => {
  const html = buildReport(deep, oneIdea);
  assert.match(html, /@media print[^\n]+\.post\[hidden\]\{display:grid!important/);
  const element = (dataset = {}) => ({ dataset, addEventListener(type, fn) { this[type] = fn; },
    setAttribute(key, value) { this[key] = value; }, scrollIntoView() { this.scrolled = true; } });
  const posts = [...html.matchAll(/class="post" id="(P\d+)" data-platform="(\w+)"/g)]
    .map(([, id, platform]) => ({ ...element({ platform }), id }));
  assert.equal(posts.length, 80);
  const filters = ["all", "tiktok", "instagram"].map((site) => element({ site }));
  const status = {}, more = element(), section = element();
  const pager = { querySelector: (s) => s === "button" ? more : status };
  const citation = { ...element(), hash: "#P80" };
  const document = {
    querySelector: (s) => s === ".pager" && pager,
    querySelectorAll: (s) => ({ "[data-platform]": posts, "[data-site]": filters, ".cite": [citation] })[s],
    getElementById: (id) => id === "posts" ? section : posts.find((post) => post.id === id),
  };
  const window = element(), location = { hash: "#P25" };
  runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1], { document, window, location });
  assert.equal(posts[24].scrolled, true);
  filters[1].click();
  assert.equal(status.textContent, "8 of 40 posts");
  more.click();
  assert.equal(status.textContent, "16 of 40 posts");
  assert.ok(posts.filter((p) => !p.hidden).every((p) => p.dataset.platform === "tiktok"));
  citation.click();
  assert.equal(filters[0]["aria-pressed"], "true");
  assert.equal(posts[79].hidden, false);
  assert.equal(posts[79].scrolled, undefined);
  more.click();
  assert.equal(status.textContent, "8 of 80 posts");
  assert.equal(section.scrolled, true);
  filters[2].click();
  location.hash = "#P64";
  window.hashchange();
  assert.equal(posts[63].hidden, false);
  assert.equal(posts[63].scrolled, true);
  assert.equal(filters[2]["aria-pressed"], "true");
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
