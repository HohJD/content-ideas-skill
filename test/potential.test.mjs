import assert from "node:assert/strict";
import { test } from "node:test";
import { assessPotential, baseline, eligible, topicQueries } from "../scripts/potential.mjs";

const now = Date.UTC(2026, 11, 17);
const daysAgo = (days) => new Date(now - days * 86_400_000).toISOString();
const video = (id, views = 1000) => ({
  platform: "tiktok", creator: "chef", url: `https://www.tiktok.com/@chef/video/${id}`,
  postedAt: daysAgo(7), snap: { views },
});

test("shared keywords alone cannot support both ideas, even in joined hashtags", () => {
  const [tofu, chicken] = topicQueries(["meal prep tofu", "meal prep chicken"]);
  assert.ok(tofu.matches("Easy tofu #MealPrep"));
  assert.ok(chicken.matches("#MealPrepChicken"));
  assert.ok(!tofu.matches("chicken meal prep"));
  assert.ok(!chicken.matches("#mealprep"));
  const [ai] = topicQueries(["AI agents"]);
  assert.ok(ai.matches("#AIAgents"));
  assert.ok(!ai.matches("Travel agents explain deals"));
  assert.throws(() => topicQueries(["AI agents", "AI agent"]));
});

test("keep only recent, public, organic video examples", () => {
  const post = video(1);
  for (const age of [1, 90]) assert.ok(eligible({ ...post, postedAt: daysAgo(age) }, now));
  for (const change of [{ postedAt: null }, { postedAt: daysAgo(0.5) }, { postedAt: daysAgo(91) },
    { promoted: true }, { type: "carousel" }, { creator: "" }, { url: "https://example.com/" }]) {
    assert.ok(!eligible({ ...post, ...change }, now));
  }
});

test("baseline needs five distinct other videos by the same creator on the same platform", () => {
  const post = video(1, 5000);
  const feed = [2, 3, 4, 5].map((id) => video(id));
  feed.push({ ...post, id: "alias", url: post.url + "?utm=abc" }, video(2),
    { ...video(6), creator: "other" }, { ...video(7), promoted: true },
    { ...video(8), platform: "instagram", url: "https://www.instagram.com/reel/8/" }, video(9, null));
  assert.equal(baseline(post, feed, now).multiple, null);
  feed.push({ ...video(10), creator: "Chef" });
  const result = baseline(post, feed, now);
  assert.equal(result.comparators, 5);
  assert.equal(result.multiple, 5);
});

const group = (topic, multiples, platform = "tiktok") => ({
  topic, posts: multiples.map((multiple, i) => ({
    platform, creator: topic + i, url: platform === "tiktok" ? `https://www.tiktok.com/@${topic}${i}/video/${i}` :
      `https://www.instagram.com/reel/${topic}${i}/`,
    baseline: { multiple }, snap: { views: 1000, likes: 30, comments: 10, saves: 15, shares: 5 },
  })),
});
const compare = (...groups) => assessPotential(groups, ["tiktok"]);

test("one extreme hit does not outweigh repeat performance across creators", () => {
  const result = compare(group("tofu", [1, 1, 750]), group("chicken", [1.5, 2, 3]));
  assert.equal(result.winner, "chicken");
  assert.deepEqual(result.byPlatform[0].results.map((r) => [r.median, r.atLeast2x]), [[2, 2], [1, 1]]);
});

test("fallback uses one common rate and excludes missing counts or tiny denominators", () => {
  const a = group("tofu", [10, 12, 11]), b = group("chicken", [null, null, null]);
  for (const post of b.posts) post.snap.shares = 25;
  const first = compare(a, b);
  assert.equal(first.byPlatform[0].metric, "savesSharesPerView");
  assert.equal(first.winner, "chicken");
  b.posts[0].snap.saves = null;
  assert.equal(compare(a, b).byPlatform[0].metric, "likesCommentsPerView");
  b.posts[0].snap.views = 499;
  assert.equal(compare(a, b).status, "insufficient");
});

test("ties, narrow gaps, sparse samples and solo ideas do not produce a winner", () => {
  const a = group("tofu", [1, 1, 1]);
  for (const [values, status] of [[[1, 1, 1], "close"], [[1, 1.1, 2], "close"], [[3, 4], "insufficient"]]) {
    const result = compare(a, group("chicken", values));
    assert.equal(result.status, status);
    assert.equal(result.winner, null);
  }
  assert.equal(compare(a).status, "observed");
  assert.equal(compare(a).winner, null);
});

test("opposing platform leaders remain separate", () => {
  const a = group("tofu", [3, 3, 3]), b = group("chicken", [1, 1, 1]);
  a.posts.push(...group("tofu", [1, 1, 1], "instagram").posts);
  b.posts.push(...group("chicken", [2, 2, 2], "instagram").posts);
  const result = assessPotential([a, b], ["tiktok", "instagram"]);
  assert.equal(result.status, "split");
  assert.equal(result.winner, null);
  assert.deepEqual(result.byPlatform.map((p) => p.winner), ["tofu", "chicken"]);
});
