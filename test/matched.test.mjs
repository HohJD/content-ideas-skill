import assert from "node:assert/strict";
import { test } from "node:test";
import { captionOpener, matchedBaseline } from "../scripts/matched.mjs";
import { topicQueries } from "../scripts/potential.mjs";

const now = Date.UTC(2026, 11, 17);
const ago = (days) => new Date(now - days * 86_400_000).toISOString();
const matches = topicQueries(["rice bowls"])[0].matches;
const video = (id, views = 1000, extra = {}) => ({
  platform: "tiktok", type: "video", url: `https://www.tiktok.com/@chef/video/${id}`,
  creator: "chef", caption: `Rice bowls with topping ${id}`, postedAt: ago(10), seconds: 30, snap: { views }, ...extra,
});
const subject = video(1, 2000, { caption: "Why pack this? Try rice bowls." });
const check = (feed, post = subject) => matchedBaseline(post, feed, now, matches);
const pool = (...views) => views.map((value, i) => video(i + 2, value));

test("caption opening normalization ignores tags, URLs and mentions, with a 12-word ceiling", () => {
  assert.equal(captionOpener("@cook #lunch WHY pack THIS?! Try rice bowls."), "why pack this");
  assert.equal(captionOpener("Why pack this https://example.org?x=test #ricebowls"), "why pack this");
  assert.equal(captionOpener("One two three four five six seven eight nine ten eleven twelve thirteen"),
    "one two three four five six seven eight nine ten eleven twelve");
  assert.equal(captionOpener("今天的午餐怎么做？米饭"), "今天的午餐怎么做");
  for (const text of ["@chef #rice_bowls #recipe", "http://example.org/p?q=1", "", null, "Lunch ideas", "Try! Full instructions below.", "午饭怎么做", "1 2 3"]) {
    assert.equal(captionOpener(text), "");
  }
});

test("the same raw view total can be a breakout or a weak result for different creator histories", () => {
  const small = check(pool(500, 600, 700));
  const large = check(pool(8500, 9500, 10000));
  assert.equal(small.status, "ok");
  assert.equal(small.multiple, 2000 / 600);
  assert.equal(large.status, "ok");
  assert.equal(large.multiple, 2000 / 9500);
  assert.equal(check(pool(500, 600, 700), { ...subject, snap: { views: 0 } }).multiple, 0);
});

test("a single outlier is harmless in a stable history, but fragile or tiny medians are withheld", () => {
  const stable = check(pool(800, 900, 1000, 1100, 10_000_000));
  assert.equal(stable.status, "ok");
  assert.equal(stable.median, 1000);
  assert.equal(stable.multiple, 2);
  for (const [views, status] of [
    [[800, 1000, 10_000_000], "unstable"], [[0, 100, 100], "unstable"],
    [[1, 2, 3], "insufficient"], [[0, 0, 0], "insufficient"], [[300, 300], "insufficient"],
  ]) {
    const result = check(pool(...views));
    assert.equal(result.status, status);
    assert.equal(result.multiple, null);
  }
  assert.equal(check(pool(100, 100, 100)).multiple, 20);
});

test("require known lengths, recent dates, matching exposure times and the same creator and topic", () => {
  const valid = [
    video(2, 1100, { creator: "Chef", seconds: 45, postedAt: ago(5) }),
    video(3, 900, { seconds: 20, postedAt: ago(20) }),
    video(4),
  ];
  const invalid = [
    { postedAt: ago(4.99) }, { postedAt: ago(20.01) }, { postedAt: null }, { postedAt: "invalid" },
    { seconds: 19.99 }, { seconds: 45.01 }, { seconds: null }, { seconds: Infinity },
    { type: "photo" }, { type: "carousel" }, { pinned: true }, { promoted: true }, { collaboration: true },
    { creator: "chef2" }, { url: "https://www.tiktok.com/@another/video/981" },
    { url: "https://www.tiktok.com/@chef/photo/982" }, { url: "https://example.com/clip" },
    { platform: "instagram", type: "reel", url: "https://www.instagram.com/reel/a1/" },
    { caption: "Pasta ideas" }, { caption: "Why pack this? Rice bowls #recipe" }, { caption: {} },
    { snap: { views: null } }, { snap: { views: -1 } }, { snap: { views: Infinity } }, { snap: null },
  ].map((extra, index) => video(index + 10, 100, extra));
  const result = check([...valid, ...invalid, null]);
  assert.equal(result.status, "ok");
  assert.equal(result.comparators, valid.length);
  assert.equal(result.median, 1000);
  assert.deepEqual(result.controls.map((c) => c.seconds).sort((a, b) => a - b), [20, 30, 45]);
});

test("missing information and repeated caption openings cannot pass as a strict comparison", () => {
  const feed = pool(1000, 1100, 1200);
  for (const update of [{ promoted: true }, { pinned: true }, { collaboration: true }, { type: "image" }, { creator: "" },
    { snap: {} }, { postedAt: ago(1.99) }, { postedAt: ago(91) }, { postedAt: ago(-1) }]) {
    assert.equal(check(feed, { ...subject, ...update }).status, "ineligible");
  }
  for (const update of [{ seconds: null }, { seconds: 0 }, { caption: "Pasta" }]) {
    assert.equal(check(feed, { ...subject, ...update }).status, "insufficient");
  }
  assert.equal(check(null).multiple, null);
  for (const caption of ["#ricebowls", "Rice bowls", subject.caption]) {
    const result = check(feed.map((v) => ({ ...v, caption })), { ...subject, caption });
    assert.equal(result.status, "insufficient");
    assert.equal(result.comparators, 0);
  }
});

test("use canonical URLs for aliases and audit links, disqualifying pinned or paid duplicates", () => {
  const reel = (id, extra = {}) => video(id, 1000, {
    platform: "instagram", type: "reel", url: `https://instagram.com/reel/${id}/`, ...extra,
  });
  const target = reel(1, { caption: subject.caption });
  const feed = [reel(1, { url: "https://instagram.com/p/1/" }), reel(2, {
    url: "https://instagram.com/chef/reels/2/?tracking=secret#time", videoUrl: "secret", privateData: "secret",
  }), reel(2), reel(3), reel(4), reel(5), reel(5, { pinned: true }), reel(6, { promoted: true }), reel(6)];
  const result = check(feed, target);
  assert.equal(result.status, "ok");
  assert.equal(result.comparators, 3);
  assert.equal(result.controls[0].url, "https://www.instagram.com/reel/2/");
  assert.deepEqual(Object.keys(result.controls[0]).sort(), ["postedAt", "seconds", "url", "views"]);
  assert.doesNotMatch(JSON.stringify(result), /tracking|secret|#time/);
  assert.equal(check([...feed, reel(1, { pinned: true })], target).status, "ineligible");
});

test("choose at most 12 controls by proximity before looking at views", () => {
  const similar = Array.from({ length: 12 }, (_, i) => video(i + 2));
  const others = [video(21, 100000, { seconds: 42 }), video(22, 1, { postedAt: ago(19) })];
  const selected = check([...others, ...similar]);
  assert.equal(selected.comparators, 12);
  assert.deepEqual(selected.controls, check([...similar, ...others].reverse()).controls);
  assert.ok(selected.controls.every((c) => c.views === 1000));
});
