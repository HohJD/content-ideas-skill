import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { collectIdeaEvidence } from "../scripts/core.mjs";

const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/vvs.mjs", import.meta.url)), ...args],
  { encoding: "utf8", env: { CONTEXT_DEV_API_KEY: "" } });

test("CLI preserves offline briefs and validates topics, platform and budget before research", () => {
  const topic = "AI agents";
  assert.deepEqual(JSON.parse(cli("ideas", topic).stdout), { topic, research: null });
  const offline = cli("compare", topic, "AI tools", "--like", "@creator", "--max-calls", "4");
  assert.deepEqual(JSON.parse(offline.stdout), { topics: [topic, "AI tools"], research: null });
  for (const args of [["compare", topic], ["compare", "rice bowls", "tofu rice bowls"], ["compare", topic, "#aiagents"],
    [topic, "--max-calls", "0"], [topic, "--platform", "other"], ["compare", "a", "b", "c", "d"]]) {
    assert.equal(cli(...args).status, 1);
  }
});

function intercept(t, respond) {
  const original = globalThis.fetch;
  const calls = [];
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (_, init) => {
    const { url, parseParams: { parser } } = JSON.parse(init.body);
    calls.push(url);
    const data = respond(parser, url);
    if (data instanceof Response) return data;
    return new Response(JSON.stringify({ parsed: { success: true, data }, key_metadata: { credits_consumed: 2 } }));
  };
  return calls;
}

const post = (id, author, caption, views = 1000) => ({
  url: `https://www.tiktok.com/@${author}/video/${id}`, id: String(id), author: { username: author },
  posted_at: new Date(Date.now() - 5 * 864e5).toISOString(), caption, view_count: views, comment_count: 8,
});

test("one shared search, independent samples, no early rounding, and a hard request cap", async (t) => {
  const videos = [post(1, "one", "chicken meal prep", 1960), post(2, "two", "chicken meal prep", 1999),
    post(3, "three", "#ChickenMealPrep", 4000), post(4, "four", "tofu #mealprep"),
    post(5, "five", "tofu meal prep"), post(6, "six", "#TofuMealPrep"),
    post(7, "repeat", "chicken and tofu meal prep", 3e8), post(8, "six", "tofu meal prep", 2e8),
    { ...post(9, "sponsored", "tofu meal prep", 4e8), is_paid_partnership: true }];
  const calls = intercept(t, (_, url) => {
    if (url.includes("/tag/")) return { videos: [...videos, videos[0]] };
    const name = url.split("@")[1];
    return { videos: Array.from({ length: 5 }, (v, i) => post(100 + i, name, "other")) };
  });
  const { research } = await collectIdeaEvidence(["tofu meal prep", "chicken meal prep"], "fixture", "",
    { platform: "tiktok", maxCalls: 9 });
  assert.equal(calls.length, 9);
  assert.equal(calls.filter((u) => u.endsWith("/tag/mealprep")).length, 1);
  assert.equal(research.credits, 18);
  assert.equal(research.skippedByLimit, 4);
  assert.equal(research.incomplete, true);
  assert.deepEqual(research.searches.map((s) => s.sharedExcluded), [1, 1]);
  assert.equal(research.posts.length, 6);
  const [best] = research.potential.byPlatform[0].results;
  assert.equal(best.topic, "chicken meal prep");
  assert.equal(best.median, 1.999);
  assert.equal(best.atLeast2x, 1);
});

test("a failed lookup preserves valid examples and reports only safe errors", async (t) => {
  intercept(t, (parser, url) => url.endsWith("/tag/tofu") ? new Response("invalid JSON", { status: 503 }) :
    parser === "tiktok-feed" ? { videos: [null, post(1, "chef", "chicken")] } : { posts: [], comments: [] });
  const { research } = await collectIdeaEvidence(["tofu", "chicken"], "fake-secret", "", { platform: "tiktok" });
  assert.equal(research.posts[0].creator, "chef");
  assert.equal(research.potential.status, "insufficient");
  assert.ok(research.incomplete);
  assert.deepEqual(research.failed, ["tiktok #tofu: HTTP 503"]);
  assert.equal(research.callsWithoutCreditReport, 1);
  assert.ok(!JSON.stringify(research).includes("fake-secret"));
});
