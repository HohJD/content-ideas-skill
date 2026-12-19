import assert from "node:assert/strict";
import { test } from "node:test";
import { collectIdeaEvidence } from "../scripts/core.mjs";
import { analyzeOpenings, reviewQueue } from "../scripts/openings.mjs";
import { buildReport } from "../scripts/report.mjs";

const caption = "Can you beat this price? #ricebowls";
const response = (payload) => new Response(JSON.stringify(payload));
const date = new Date(Date.now() - 8 * 86400000).toISOString();
function video(id, name, views, text = caption) {
  return {
    url: "https://www.tiktok.com/@" + name + "/video/" + id, author: { username: name },
    posted_at: date, type: "video", caption: text, video_duration_seconds: 20, view_count: views, comment_count: 0,
    video_url: "https://v.tiktokcdn.com/" + id + "?private-token",
  };
}

async function example(t, options = {}) {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const counts = [600, 700, 800, 1300000, 1400000, 1500000];
  const posts = counts.map((n, i) => video(i + 1, "chef" + i, n));
  const calls = [];
  globalThis.fetch = async (endpoint, init) => {
    const { url, parseParams } = JSON.parse(init.body);
    const parser = parseParams?.parser;
    calls.push([parser, url]);
    const username = url.split("@")[1];
    const index = Number(username?.slice(4));
    if (!parser) return response({ bytes: { success: true, data: { base64: "Y2xpcA==", contentType: "video/mp4" } } });
    let data = {};
    if (url.includes("/tag/")) data = { videos: [
      ...posts, { ...video(11, "bonus", 1e9), collaborators: ["sponsor"] },
      { ...video(12, "extra", 1e9), is_pinned: true }, video(13, "ad", 1e9, caption + " #ad"),
    ] };
    else if (parser === "tiktok-feed") data = { videos: Array.from({ length: 6 }, (_, i) =>
      video(100 + index * 10 + i, username, index < 3 ? 1000 : 1000000, "Rice bowls with topping " + i)) };
    else if (parser === "tiktok-profile") data = {
      username: options.wrongName && !index ? "different" : username,
      follower_count: index < 3 ? 900 : 2500000,
    };
    return response({ parsed: { success: true, data } });
  };
  const files = new Map();
  const evidence = await collectIdeaEvidence("rice bowls", "fake", "", {
    platform: "tiktok", maxCalls: options.maxCalls,
    onOpeningVideo({ url, buf }) {
      assert.equal(buf.toString(), "clip");
      files.set(url, "/private/" + files.size + ".mp4");
    },
  });
  evidence.research.posts.forEach((p, i) => { p.id = "P" + (i + 1); p.localClip = files.get(p.url); });
  const queue = reviewQueue(evidence.research.posts);
  const openings = queue.map(({ clip }) => ({
    clip, basis: "frames", channel: "visual", pattern: "Price tag held over a finished bowl",
    observation: "A hand holds a price card above the rice.", at: 0.5,
  }));
  return { evidence, queue, openings, calls, posts: evidence.research.posts };
}

const plan = { intro: "Test a different opening.", ideas: [{ title: "Price test", hook: "What did this cost?",
  alternateHook: "I made lunch with three coins.", shoot: "Reveal the receipt.", why: "Test the opening.", sources: ["P1", "P5"], openingSource: "P1" }] };

test("from Context.dev responses to a report, an identical opening reverses between sizes", async (t) => {
  const { posts, openings, queue, evidence, calls } = await example(t);
  assert.equal(posts.length, 6);
  assert.equal(queue.length, 6);
  assert.equal(calls.filter(([parser]) => parser === "tiktok-profile").length, 6);
  assert.ok(queue.every((item) => Object.keys(item).join(",") === "clip,file"));
  assert.ok(posts.every((p) => p.matched.controls.length === 6));
  const { groups } = analyzeOpenings(posts, { openings });
  assert.deepEqual(groups.map((g) => g.channel), ["visual", "caption"]);
  assert.deepEqual(groups[0].tiers.map((row) => [row.tier, row.status, row.medianMultiple]),
    [["small", "weak", 0.7], ["large", "promising", 1.4]]);
  assert.match(groups[0].takeaway, /reverse/);
  const [large] = analyzeOpenings(posts, { openings, targetFollowers: { tiktok: 400000 } }).groups;
  assert.equal(large.target, "large");
  assert.match(large.takeaway, /weaker results at another size/);
  const html = buildReport(evidence, plan, { openings });
  for (const term of ["0.70× median", "1.40× median", "3 weak", "3 strong", "Under 10K", "100K+",
    "Second opening to test", "Results reverse", "Opening shot · 0.5s", "6 saved · 6 reviewed", "href=\"#comparison-1\""]) {
    assert.ok(html.includes(term), term);
  }
  assert.doesNotMatch(html, /private-token|\/private\/|Y2xpcA==/);
  assert.doesNotMatch(JSON.stringify(evidence), /private-token|Y2xpcA==/);
});

test("caption evidence, missing media, filtered creators and unknown sizes cannot validate the hook", async (t) => {
  const { posts, evidence, openings } = await example(t, { wrongName: true });
  assert.equal(posts.find((p) => p.creator === "chef0").followers, null);
  const captions = analyzeOpenings(posts).groups;
  assert.deepEqual(captions.map((g) => g.channel), ["caption"]);
  assert.equal(captions[0].tiers, undefined);
  assert.throws(() => buildReport(evidence, plan), /reviewed clip/);
  const without = analyzeOpenings(posts, { openings, exclude: ["P2"] });
  assert.ok(without.groups[0].tiers.every((r) => r.status === "insufficient"));
  assert.ok(!JSON.stringify(without).includes('"P2"'));
  const small = analyzeOpenings(posts, { openings }).groups[0];
  assert.match(small.takeaway, /Transfer is unproven/);
  const partial = analyzeOpenings(posts.concat({ ...posts[0], id: "P7", reviewId: "M7", mediaStatus: "unavailable" }), { openings });
  assert.equal(partial.groups[0].tiers.find((r) => r.tier === "large").status, "insufficient");
});

test("actual review needs distinct saved media, an early timestamp, and evidence for the claimed channel", async (t) => {
  const { posts, openings, evidence } = await example(t);
  for (const invalid of [{ channel: "spoken" }, { at: 4 }, { clip: "P4" }, { clip: "M999" }, { basis: "caption" }, { observation: "" }]) {
    assert.throws(() => analyzeOpenings(posts, { openings: [{ ...openings[0], ...invalid }] }));
  }
  assert.throws(() => analyzeOpenings(posts, { openings: [openings[0], openings[0]] }));
  const changed = openings.map((item, i) => ({ ...item, pattern: "<svg onload=alert(1)>", channel: i % 2 ? "visual" : "text" }));
  assert.equal(analyzeOpenings(posts, { openings: changed }).groups.length, 3);
  const html = buildReport(evidence, plan, { openings: changed });
  assert.match(html, /&lt;svg/);
  assert.doesNotMatch(html, /<svg/);
});

test("personal request limits include follower lookups and opening media", async (t) => {
  const { calls, posts, evidence } = await example(t, { maxCalls: 15 });
  assert.equal(calls.length, 15);
  assert.equal(evidence.research.calls, 15);
  assert.equal(posts.filter((p) => p.mediaStatus === "saved").length, 1);
  assert.equal(evidence.research.incomplete, true);
});

test("Instagram follower counts come from the same profile read used for its history", async (t) => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const reel = { url: "https://www.instagram.com/reel/ABC/", caption, view_count: 2000, like_count: 20, comment_count: 1,
    video_duration_seconds: 20, posted_at: date, owner: { username: "chef" }, type: "reel" };
  let count = 0;
  globalThis.fetch = async (_, init) => {
    const { parseParams: { parser } } = JSON.parse(init.body);
    if (parser === "instagram-profile") count++;
    const data = parser === "instagram-feed" ? { posts: [reel] } :
      parser === "instagram-profile" ? { username: "chef", follower_count: 4200, latest_posts: [] } : {};
    return response({ parsed: { success: true, data } });
  };
  const { research } = await collectIdeaEvidence("rice bowls", "fake", "", { platform: "instagram" });
  assert.equal(research.posts[0].followers, 4200);
  assert.equal(research.posts[0].matched.status, "insufficient");
  assert.equal(count, 1);
});
