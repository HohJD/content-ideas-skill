import { test } from "node:test";
import assert from "node:assert/strict";
import { collectIdeaEvidence } from "../scripts/core.mjs";

const date = new Date(Date.now() - 8 * 86400000).toISOString();
const topic = "rice bowls";
const tags = ["ricebowls", "ricebowlideas", "donburi", "bibimbap", "chickenricebowl", "poke bowls",
  "tofuricebowl", "salmonricebowl", "easyricebowls", "ricebowlmealprep"];

const tt = (id, creator, caption, views = 2000) => ({
  url: `https://www.tiktok.com/@${creator}/video/${id}`, author: { username: creator }, caption,
  posted_at: date, view_count: views, type: "video", comment_count: 15,
});
const ig = (id, creator, details) => ({
  url: `https://www.instagram.com/reel/${id}/`, owner: { username: creator }, caption: topic, view_count: 9000,
  ...(details ? { posted_at: date, like_count: 100, comment_count: 5, type: "reel" } : {}),
});

function mock(t, route) {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const calls = [];
  globalThis.fetch = async (endpoint, init) => {
    const { url, parseParams: { parser } } = JSON.parse(init.body);
    calls.push({ url, parser, auth: init.headers.authorization, endpoint });
    const data = route(url, parser);
    return data instanceof Response ? data : new Response(JSON.stringify({
      parsed: { success: true, data: data ?? {} }, key_metadata: { credits_consumed: 2 },
    }));
  };
  return calls;
}

function rich(url, parser) {
  if (url.includes("tiktok.com/tag/")) {
    return { videos: Array.from({ length: 28 }, (_, i) => tt(100 + i, "chef" + i, topic, 30000 - i)) };
  }
  if (parser === "tiktok-feed") {
    const creator = url.split("@")[1];
    return { videos: Array.from({ length: 6 }, (_, i) => tt(800 + i, creator, "other")) };
  }
  if (parser === "instagram-feed") return { posts: Array.from({ length: 28 }, (_, i) => ig(i, "ig" + i, false)) };
  if (parser === "instagram-post") {
    const id = url.split("/")[4];
    return ig(id, "ig" + id, true);
  }
  if (parser === "instagram-profile") {
    const creator = url.split("/")[3];
    return { latest_posts: Array.from({ length: 6 }, (_, i) => ig(i + 200, creator, true)) };
  }
  if (parser === "tiktok-comments") return { comments: [{ text: "What kind of rice?" }] };
  if (parser === "reddit-search") return { posts: Array.from({ length: 12 }, (_, i) => ({
    url: "https://www.reddit.com/r/cooking/comments/" + i, title: "rice bowls for " + i, comment_count: i,
  })) };
  if (parser === "reddit-post") return { post: { url }, comments: [{ body: "Can I freeze rice bowls?" }] };
}

test("deep research has no 48 or 100 call ceiling and never borrows another user's key", async (t) => {
  const calls = mock(t, rich);
  const { research: r } = await collectIdeaEvidence(topic, "first-user", "", { tags });
  assert.ok(r.calls > 100);
  assert.equal(r.calls, calls.length);
  assert.equal(r.credits, 2 * calls.length);
  assert.equal(r.skippedByLimit, 0);
  assert.equal(r.posts.length, 56);
  assert.deepEqual(r.coverage, { keywords: 10, profiles: 56, commentThreads: 15, redditSearches: 5, redditThreads: 10 });
  assert.equal(calls.filter((c) => c.parser === "tiktok-profile").length, 28);
  assert.equal(calls.filter((c) => c.parser === "instagram-profile").length, 28);
  assert.deepEqual(r.redditReplies.map((item) => item.text), ["Can I freeze rice bowls?"]);
  assert.equal(new Set(calls.map((c) => [c.parser, c.url].join(" "))).size, calls.length);
  assert.ok(calls.every((c) => c.auth === "Bearer first-user" && c.endpoint === "https://api.context.dev/v1/web/scrape"));
  assert.ok(!JSON.stringify(r).includes("first-user"));
  const { research: next } = await collectIdeaEvidence(topic, "second-user", "", { maxCalls: 7, tags });
  assert.equal(next.calls, 7);
  assert.equal(next.credits, 14);
  assert.ok(next.skippedByLimit > 0);
  assert.equal(calls.length, r.calls + 7);
  assert.ok(calls.slice(r.calls).every((c) => c.auth === "Bearer second-user"));
  await collectIdeaEvidence(topic, "", "", { tags });
  assert.equal(calls.length, r.calls + 7);
});

function tutorialFeed(url, parser) {
  if (!url.includes("/tag/")) return rich(url, parser);
  const seed = tt(1, "chef", "How to make rice bowls", 8000);
  if (url.endsWith("/ricebowls")) return { videos: [seed] };
  if (url.endsWith("/ricebowlstutorial")) return { videos: [
    seed, tt(2, "chef", "Another rice bowls tutorial"), tt(3, "other", "Smoothie tutorial"),
    tt(4, "b", "Rice bowls tutorial", 6000), tt(5, "c", "Rice bowls tutorial", 1000),
    tt(6, "d", "Rice bowls only"), tt(7, "e", "Rice bowls tutorial", 3000),
  ] };
  return { videos: [] };
}

test("a standout triggers independent searches, including evidence against the pattern", async (t) => {
  const calls = mock(t, tutorialFeed);
  const { research: r } = await collectIdeaEvidence(topic, "key", "", { platform: "tiktok" });
  assert.ok(calls.some((c) => c.url.endsWith("/tag/ricebowlstutorial")));
  const [follow] = r.followUps;
  assert.equal(follow.format, "tutorial");
  assert.equal(follow.completed, true);
  assert.equal(follow.round, 1);
  assert.equal(follow.sourceUrls.length, 1);
  assert.deepEqual(follow.newUrls.map((url) => url.split("/").at(-1)).sort(), ["4", "5", "7"]);
  assert.deepEqual(follow.results, [{ platform: "tiktok", measured: 3, aboveUsual: 2, medianMultiple: 1.5 }]);
  assert.deepEqual(r.posts.map((p) => p.creator), ["chef", "b", "e", "c"]);
  assert.equal(r.followUps.length, 1);
  assert.equal(r.coverage.profiles, 4);
  assert.equal(r.calls, calls.length);
});

test("round two requires fresh leads and stops even if it uncovers more tags", async (t) => {
  const calls = mock(t, (url, parser) => {
    if (url.endsWith("/ricebowlstutorial")) return { videos: [
      tt(31, "one", "Rice bowls tutorial #lunchboxes", 6000),
      tt(32, "two", "Rice bowls tutorial #lunchboxes", 4000),
    ] };
    if (url.endsWith("/lunchboxes")) return { videos: [
      tt(33, "one", "Rice bowls #lunchboxes", 10000),
      tt(34, "three", "Rice bowls #lunchboxes #quickmeals", 7000),
      tt(35, "four", "Rice bowls #lunchboxes #quickmeals", 6000),
      tt(36, "five", "Pasta #lunchboxes #quickmeals", 9000),
    ] };
    return tutorialFeed(url, parser);
  });
  const { research: r } = await collectIdeaEvidence(topic, "key", "", { platform: "tiktok" });
  assert.deepEqual(r.followUps.map((f) => [f.round, f.tag]), [[1, "ricebowlstutorial"], [2, "lunchboxes"]]);
  assert.deepEqual(r.followUps[1].sourceUrls, r.followUps[0].newUrls);
  assert.deepEqual(r.followUps[1].newUrls.map((url) => url.split("/").at(-1)), ["34", "35"]);
  assert.equal(calls.some((c) => c.url.includes("quickmeals")), false);
  assert.equal(new Set(calls.map((c) => [c.parser, c.url].join(" "))).size, calls.length);
});

test("a small explicit cap applies to follow-ups and lower-priority reads too", async (t) => {
  const calls = mock(t, tutorialFeed);
  const { research } = await collectIdeaEvidence(topic, "key", "", { platform: "tiktok", maxCalls: 4 });
  assert.equal(calls.length, 4);
  assert.equal(research.calls, 4);
  assert.equal(research.credits, 8);
  assert.ok(research.skippedByLimit);
  assert.equal(research.followUps[0].results[0].measured, 0);
});

test("a rate-limit response stops queued work, even with an uncapped default", async (t) => {
  const calls = mock(t, () => new Response("slow down", { status: 429 }));
  const { research } = await collectIdeaEvidence(topic, "key", "", { tags });
  assert.ok(calls.length <= 3);
  assert.equal(research.calls, calls.length);
  assert.equal(research.incomplete, true);
  assert.deepEqual(research.followUps, []);
  assert.ok(research.failed.some((failure) => failure.endsWith("HTTP 429")));
});
