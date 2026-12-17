import assert from "node:assert/strict";
import { test } from "node:test";
import { collectIdeaEvidence } from "../scripts/core.mjs";

const reel = (code) => `https://www.instagram.com/reel/${code}/`;
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

async function scan(t, { caption, paid = false, stale = false } = {}) {
  const routes = new Map();
  for (const [topic, codes] of [["tofu", ["Ab", "ab", "C"]], ["chicken", ["D", "E", "F"]]]) {
    if (stale && topic === "tofu") codes.push("G");
    const posts = codes.map((code, i) => {
      const username = topic + i;
      const feed = { url: reel(code), shortcode: code, caption: topic, owner: { username },
        view_count: topic === "tofu" ? 4000 : 1000 };
      // Discovery shows plays, while dates and likes are only visible on the post.
      const detail = { ...feed, type: "reel", posted_at: daysAgo(stale && code === "Ab" ? 100 : 7),
        caption: code === "Ab" && caption ? caption : topic, view_count: null, like_count: 80, comment_count: 4 };
      routes.set(feed.url, detail);
      const others = Array.from({ length: 5 }, (_, j) => ({
        url: reel(username + "_" + j), owner: { username }, type: "reel", posted_at: daysAgo(10 + j), view_count: 1000,
      }));
      routes.set(`https://www.instagram.com/${username}/`, { latest_posts: [
        ...others, { ...detail, url: feed.url.replace("/reel/", "/p/"), view_count: feed.view_count,
          is_paid_partnership: paid && code === "Ab" },
      ] });
      return feed;
    });
    routes.set(`https://www.instagram.com/popular/${topic}/`, { posts });
  }
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (_, init) => {
    const { url, parseParams } = JSON.parse(init.body);
    const data = parseParams.parser === "reddit-search" ? { posts: [] } : routes.get(url);
    return new Response(JSON.stringify({ parsed: { success: !!data, data }, key_metadata: { credits_consumed: 1 } }));
  };
  const { research } = await collectIdeaEvidence(["tofu", "chicken"], "fixture", "", { platform: "instagram" });
  assert.deepEqual(research.failed, []);
  return research;
}

test("Instagram combines feed plays, post details and profile medians without folding shortcode case", async (t) => {
  const { potential, posts } = await scan(t);
  assert.equal(potential.winner, "tofu");
  const [ig] = potential.byPlatform;
  assert.equal(ig.metric, "viewMultiple");
  assert.deepEqual(ig.results.map((r) => [r.topic, r.creators, r.median]), [["tofu", 3, 4], ["chicken", 3, 1]]);
  assert.deepEqual(new Set(ig.results[0].samples.map((s) => s.url)), new Set(["Ab", "ab", "C"].map(reel)));
  assert.ok(posts.every((p) => p.likes === 80 && p.baseline.comparators === 5));
});

for (const [reason, change] of [
  ["a refreshed caption matches both topics", { caption: "Tofu versus chicken" }],
  ["the profile discloses a paid partnership", { paid: true }],
]) {
  test("Instagram drops a candidate when " + reason, async (t) => {
    const { potential, posts } = await scan(t, change);
    assert.ok(!posts.some((p) => p.url === reel("Ab") && p.eligible));
    assert.equal(potential.winner, null);
    assert.equal(potential.byPlatform[0].status, "insufficient");
  });
}

test("Instagram replaces a stale top result with an available fourth creator", async (t) => {
  const { potential } = await scan(t, { stale: true });
  assert.equal(potential.winner, "tofu");
  const samples = potential.byPlatform[0].results[0].samples;
  assert.deepEqual(new Set(samples.map((s) => s.url)), new Set(["ab", "C", "G"].map(reel)));
});
