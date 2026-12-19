import assert from "node:assert/strict";
import { test } from "node:test";
import { collectIdeaEvidence } from "../scripts/core.mjs";

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const video = (id, views, extra = {}) => ({
  url: "https://www.tiktok.com/@chef" + id + "/video/" + id, type: "video", author: { username: "chef" + id },
  caption: "One-pan #RiceBowls", posted_at: daysAgo(7), view_count: views, comment_count: 0, ...extra,
});
const reel = (code, views, extra = {}) => ({
  url: "https://www.instagram.com/reel/" + code + "/", type: "reel", owner: { username: "cook" + code },
  caption: "One-pan #RiceBowls", posted_at: daysAgo(7), view_count: views, like_count: 36, comment_count: 1, ...extra,
});

function mock(t, routes) {
  const calls = [], previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async (endpoint, init) => {
    const { url, parseParams, formats } = JSON.parse(init.body);
    const parser = formats.bytes ? "bytes" : parseParams.parser;
    calls.push({ endpoint, parser, url });
    const data = routes[parser] ?? routes[url] ?? { videos: [], posts: [], latest_posts: [], comments: [] };
    if (data instanceof Error) throw data;
    const payload = parser === "bytes" ? { bytes: { success: true, data } } : { parsed: { success: true, data } };
    return new Response(JSON.stringify({ ...payload, key_metadata: { credits_consumed: 2 } }));
  };
  return calls;
}

test("one topic prefers each creator's latest example, then ranks by platform with no proxy for missing views", async (t) => {
  const hit = video(81, 9e6, { posted_at: daysAgo(110) });
  const newest = video(82, 8e6, { author: hit.author, url: "https://www.tiktok.com/@chef81/video/82" });
  const recent = Array.from({ length: 16 }, (_, i) => video(i + 1, i * 1000));
  const calls = mock(t, {
    "https://www.tiktok.com/tag/ricebowls": { videos: [
      ...recent, hit, newest, video(83, 10e6, { is_ad: true }),
      video(84, 11e6, { caption: "Another topic" }), video(85, 12e6, { type: "photo" }),
    ] },
    "instagram-feed": { posts: [reel("A", null, { like_count: 1e6 }), reel("B", 4300), reel("C", 9000)] },
  });
  const { research } = await collectIdeaEvidence("weeknight meals in one pan", "fake", "", { tags: ["#RiceBowls", "easy cooking"] });
  const [first, ...rest] = research.posts;
  assert.equal(first.url, newest.url);
  assert.equal(first.postedAt, newest.posted_at);
  assert.equal(first.eligible, true);
  assert.ok(!rest.some((p) => p.creator === "chef81"));
  assert.equal(first.matchedBy, "ricebowls");
  assert.equal(first.platformRank, 1);
  assert.equal(rest[0].views, 15000);
  assert.deepEqual(rest.filter((p) => p.platform === "instagram").map((p) => [p.views, p.platformRank]),
    [[9000, 1], [4300, 2], [null, null]]);
  assert.ok(calls.some((c) => c.url.endsWith("/tag/easycooking")));
  assert.ok(calls.some((c) => c.url.endsWith("/popular/easy-cooking/")));
});

test("distinct references are read first, with failures and both limits accounted for", async (t) => {
  const a = reel("Code", 1500), b = video(2, 300), c = reel("CODE", 200), d = video(4, 100), e = video(5, 10);
  const calls = mock(t, { [a.url]: a, [b.url]: new Error("sensitive details"), [c.url]: c });
  const refs = [a.url + "?tracking=x", a.url.replace("/reel/", "/p/"), b.url, c.url, d.url, e.url].join(",");
  const { research } = await collectIdeaEvidence("rice bowls", "fake", refs, { maxCalls: 3 });
  assert.deepEqual(calls.map((c) => c.url), [a.url, b.url, c.url]);
  assert.deepEqual(research.referencePosts.map((p) => p.url), [a.url, c.url]);
  assert.deepEqual(research.unfetchedReferences, [
    { url: b.url, reason: "unavailable" }, { url: d.url, reason: "request_limit" }, { url: e.url, reason: "reference_limit" },
  ]);
  assert.equal(research.incomplete, true);
  assert.equal(research.callsWithoutCreditReport, 1);
  assert.equal(research.credits, 4);
  assert.doesNotMatch(JSON.stringify(research), /tracking|sensitive/);
});

test("unreadable references stay separate from discovery, including when a parser returns another post", async (t) => {
  const ref = video(13, 12e6), alternate = video(14, 1300);
  const hidden = reel("New", 2200, { caption: "", posted_at: null });
  const calls = mock(t, {
    [ref.url]: alternate, "tiktok-feed": { videos: [ref, alternate] },
    "instagram-feed": { posts: [hidden] }, [hidden.url]: reel("New", null),
  });
  const { research } = await collectIdeaEvidence("rice bowls", "fake", ref.url + " https://example.org/private?secret");
  assert.deepEqual(research.unfetchedReferences, [
    { url: ref.url, reason: "unavailable" }, { url: null, reason: "unsupported" },
  ]);
  assert.deepEqual(research.referencePosts, []);
  assert.deepEqual(research.posts.map((p) => [p.url, p.views]), [[alternate.url, 1300], [hidden.url, 2200]]);
  assert.doesNotMatch(JSON.stringify([calls, research]), /example\.org|secret/);
});

test("reference metadata and sampled comments survive discovery without exposing or downloading media", async (t) => {
  const a = video(21, 5000, { video_duration_seconds: 21, video_url: "https://v.tiktokcdn.com/secret",
    thumbnail_url: "https://v.tiktokcdn.com/secret-image", comment_count: 17, save_count: 45, share_count: 5 });
  const b = reel("Cake", 420, { comments: [{ text: "Any substitutions?" }] });
  const calls = mock(t, { [a.url]: a, [b.url]: b, "tiktok-feed": { videos: [a] },
    "tiktok-comments": { comments: [{ text: "Can I freeze this?" }] } });
  const { research } = await collectIdeaEvidence("rice bowls", "fake", a.url + " " + b.url);
  const [first, second] = research.referencePosts;
  assert.equal(first.seconds, 21);
  assert.equal(first.hasVideo, true);
  assert.equal(first.caption, a.caption);
  assert.equal(first.rates.savesSharesPerView, 1);
  assert.deepEqual(first.sampleComments, ["Can I freeze this?"]);
  assert.deepEqual(second.sampleComments, ["Any substitutions?"]);
  assert.deepEqual(research.posts, []);
  assert.ok(!calls.some((c) => c.parser === "bytes"));
  assert.doesNotMatch(JSON.stringify(research), /secret/);
});

test("opt-in video retrieval uses Context.dev after primary feeds and validates the parser's CDN", async (t) => {
  const a = video(44, 100, { video_url: "https://v.tiktokcdn.com/secret" });
  const b = reel("B", 200, { video_url: "https://scontent.cdninstagram.com/secret" });
  const c = video(45, 300, { video_url: "https://tiktokcdn.com.invalid/secret" });
  const d = reel("D", 400, { video_url: "http://scontent.cdninstagram.com/secret" });
  const refs = [a, b, c, d];
  const calls = mock(t, { ...Object.fromEntries(refs.map((p) => [p.url, p])),
    bytes: { base64: "Y2xpcA==", contentType: "video/mp4" } });
  const received = [];
  const { research } = await collectIdeaEvidence("rice", "fake", refs.map((p) => p.url).join(" "), {
    maxCalls: 8, onReferenceVideo: ({ url, type, buf }) => {
      received.push([url, type, buf.toString()]);
      return url === a.url;
    },
  });
  assert.deepEqual(calls.map((c) => c.parser), ["tiktok-video", "instagram-post", "tiktok-video", "instagram-post",
    "tiktok-feed", "instagram-feed", "bytes", "bytes"]);
  assert.ok(calls.every((c) => c.endpoint === "https://api.context.dev/v1/web/scrape"));
  assert.deepEqual(received, [[a.url, "video/mp4", "clip"], [b.url, "video/mp4", "clip"]]);
  assert.deepEqual(research.referencePosts.map((p) => p.mediaStatus), ["saved", "unavailable", "unavailable", "unavailable"]);
  assert.equal(research.credits, 16);
  assert.doesNotMatch(JSON.stringify(research), /secret|Y2xpcA==|clip/);
});
