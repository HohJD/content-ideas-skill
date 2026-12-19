import assert from "node:assert/strict";
import { test } from "node:test";
import { spreadCreators, openingSample } from "../scripts/selection.mjs";

function video(id, followers = 9999, platform = "tiktok", extra = {}) {
  const creator = "cook" + id;
  return Object.freeze({
    platform, creator, followers, postedAt: "2026-02-04", snap: { views: 100000 - id },
    url: platform === "tiktok" ? `https://www.tiktok.com/@${creator}/video/${id}` :
      `https://www.instagram.com/reel/food${id}/`,
    ...extra,
  });
}

test("the ranked shortlist retains popular, middle and low-view examples, in order", () => {
  const posts = Object.freeze(Array.from({ length: 22 }, (_, i) => video(i)));
  const picks = spreadCreators(posts, 6);
  assert.deepEqual(picks.map((p) => posts.indexOf(p)), [0, 1, 6, 11, 16, 21]);
  assert.deepEqual(spreadCreators(posts, 1), [posts[0]]);
  assert.deepEqual(spreadCreators(posts, 0), []);
  assert.deepEqual(spreadCreators(posts, 23), posts);
});

test("the latest post wins over an older breakout, and unowned reels can still be enriched", () => {
  const older = video(1, 100, "instagram", { creator: "CHEF" });
  const newer = video(2, 100, "instagram", { creator: "@chef", postedAt: "2026-02-06" });
  const a = video(3, null, "instagram", { creator: "" });
  const b = video(4, null, "instagram", { creator: null });
  const alias = { ...b, url: b.url.replace("/reel/", "/p/") + "?tracking=1" };
  const posts = [older, newer, a, b, alias];
  assert.deepEqual(spreadCreators(posts, 4), [newer, a, b]);
  assert.deepEqual(openingSample(posts), [newer]);
});

test("review balances both platforms and size bands without sorting by outcome", () => {
  const posts = [];
  for (const platform of ["tiktok", "instagram"]) {
    for (const followers of [null, 100000, 10000, 9999]) {
      for (let i = 0; i < 5; i++) posts.push(video(posts.length + 1, followers, platform));
    }
  }
  const chosen = openingSample(Object.freeze(posts));
  assert.equal(chosen.length, 16);
  for (const platform of ["tiktok", "instagram"]) {
    const band = chosen.filter((p) => p.platform === platform);
    assert.equal(band.length, 8);
    assert.deepEqual([9999, 10000, 100000, null].map((f) => band.filter((p) => p.followers === f).length), [3, 2, 3, 0]);
  }
  const reversed = posts.map((p, i) => ({ ...p, snap: { views: i }, baseline: { multiple: i * 5 } })).reverse();
  assert.deepEqual(openingSample(reversed).map((p) => p.url), chosen.map((p) => p.url));
  assert.ok(chosen.every((p) => posts.includes(p)));
  assert.equal(openingSample(posts, 0).length, 0);
});

test("shared caption leads on one platform and usable comparisons guide media review", () => {
  const ready = { matched: { status: "ok" }, baseline: { status: "ok" } };
  const prompt = "Would you eat this?";
  const cold = video(1, 1, "tiktok", { ...ready, caption: "A different meal" });
  const a = video(2, 10, "tiktok", { ...ready, caption: prompt + " #cheap", snap: { views: 0 } });
  const b = video(3, 100000, "tiktok", { ...ready, caption: prompt + " Rice bowl" });
  const c = video(4, 9, "tiktok", { caption: prompt, snap: { views: 9e6 } });
  const alt = video(5, 10, "instagram", { ...ready, caption: "A different meal" });
  assert.equal(openingSample([cold, a, b, c, alt], 1)[0], a);
  assert.deepEqual(openingSample([cold, a, b, c], 3), [a, b, cold]);
  assert.deepEqual(openingSample([cold, a, b, c, alt], 3), [a, alt, b]);
});

test("no sponsored, pinned, collab or duplicate clips, with unknown size kept separate", () => {
  const small = video(1);
  const unknown = video(2, null);
  const filtered = [{ promoted: true }, { pinned: true }, { collaboration: true },
    { type: "image" }, { creator: "wrongAuthor" }, { url: small.url + "?a=b" }, { url: "https://example.org" }];
  const examples = [unknown, small, ...filtered.map((o, i) => video(i + 10, 1e6, "tiktok", o))];
  assert.deepEqual(openingSample(examples), [small, unknown]);
});
