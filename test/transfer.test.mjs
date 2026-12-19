import { test } from "node:test";
import assert from "node:assert/strict";
import { compareCreators, followerTier } from "../scripts/transfer.mjs";

function video(id, views, followers = 500, ordinary = 1000, similar = ordinary) {
  const check = (median, comparators) => ({ status: "ok", comparators, median, multiple: views / median });
  return {
    id: "P" + id, creator: "chef" + id, platform: "tiktok", url: "https://www.tiktok.com/@chef" + id + "/video/" + id,
    postedAt: "2026-12-01", views, followers, eligible: true, baseline: check(ordinary, 5), matched: check(similar, 3),
  };
}

test("the same opening can lag on small accounts and outperform on large accounts", () => {
  const posts = [
    video(1, 1_400_000, 2_000_000, 1_000_000), video(2, 1_500_000, 1_000_000, 1_000_000),
    video(3, 1_250_000, 100_000, 1_000_000), video(4, 650), video(5, 800), video(6, 400),
  ];
  const [small, large] = compareCreators(posts);
  assert.deepEqual(small, {
    tier: "small", total: 3, measured: 3, above: 0, below: 3, medianMultiple: 0.65, status: "weak",
    ids: ["P4", "P5", "P6"], measuredIds: ["P4", "P5", "P6"],
  });
  assert.equal(large.status, "promising");
  assert.equal(large.above, 3);
  assert.equal(large.medianMultiple, 1.4);
});

test("unknown follower counts stay separate even for a million-view post", () => {
  assert.deepEqual([0, 9999, 10000, 99999, 100000].map(followerTier), ["small", "small", "mid", "mid", "large"]);
  for (const missing of [null, undefined, -1, NaN, 0.5, "1000"]) assert.equal(followerTier(missing), "unknown");
  const result = compareCreators([video(1, 2_000_000, null), video(2, 1500, 20000), video(3, 2000, 20000)]);
  assert.deepEqual(result.map((t) => [t.tier, t.status]), [["mid", "insufficient"], ["unknown", "insufficient"]]);
});

test("a single viral outlier, a one-vote edge and near-usual values cannot drive the verdict", () => {
  const verdict = (...values) => compareCreators(values.map((views, i) => video(i + 1, views)))[0].status;
  assert.equal(verdict(10_000_000, 990, 1010), "mixed");
  assert.equal(verdict(1250, 1250, 750), "mixed");
  assert.equal(verdict(800, 800, 1250), "mixed");
  assert.equal(verdict(1250, 1250, 1250, 750), "promising");
  assert.equal(verdict(0, 800, 800, 1250), "weak");
  assert.equal(verdict(1249, 1249, 1249), "mixed");
  assert.equal(verdict(801, 801, 801), "mixed");
});

test("both checks must agree and the reported median uses matched views", () => {
  const [row] = compareCreators([
    video(1, 1000, 500, 500, 2000), video(2, 2000, 500, 2000, 1000), video(3, 4500, 500, 1000, 1500),
  ]);
  assert.equal(row.medianMultiple, 2);
  assert.equal(row.above, 1);
  assert.equal(row.below, 0);
  assert.equal(row.status, "mixed");
});

test("unstable, tiny, sparse and missing histories count against coverage", () => {
  const good = [video(1, 1300), video(2, 1400), video(3, 1500), video(4, 1600)];
  const missing = [video(5, 1000, 500, 99), video(6, 1000, 500, 1000, 99)];
  assert.equal(compareCreators([...good, ...missing])[0].status, "promising");
  for (const invalid of [
    { matched: { ...good[0].matched, status: "unstable" } }, { matched: null }, { baseline: undefined },
    { matched: { ...good[0].matched, comparators: 2 } }, { baseline: { ...good[0].baseline, comparators: 4 } },
    { baseline: { ...good[0].baseline, multiple: Infinity } },
  ]) {
    const [row] = compareCreators([...good, ...missing, { ...video(7, 1300), ...invalid }]);
    assert.equal(row.total, 7);
    assert.equal(row.measured, 4);
    assert.deepEqual(row.measuredIds, ["P1", "P2", "P3", "P4"]);
    assert.equal(row.status, "insufficient");
  }
});

test("votes are independent of hit order and collapse canonical aliases, creators and source IDs", () => {
  const hit = video(1, 1_000_000);
  const flop = { ...video(2, 250), creator: "CHEF1", postedAt: "2026-12-02" };
  const posts = [hit, flop, { ...video(3, 1500), url: flop.url + "?ref=copy" }, { ...video(4, 2000), id: flop.id }];
  const [row] = compareCreators(posts);
  assert.deepEqual(row.ids, ["P2"]);
  assert.equal(row.medianMultiple, 0.25);
  assert.deepEqual(compareCreators(posts.reverse()), [row]);
});

test("invalid posts and ineligible boosts are excluded and platform samples never pool", () => {
  const excluded = [{ eligible: false }, { matched: { status: "ineligible" } }, { promoted: true }, { pinned: true }, { collaboration: true },
    { views: null }, { type: "image" }, { creator: "" }, { url: "https://example.org/" }, { id: "R1" }];
  assert.deepEqual(compareCreators(excluded.map((fields, i) => ({ ...video(i + 1, 5000), ...fields }))), []);
  const ig = { ...video(1, 200), platform: "instagram", url: "https://www.instagram.com/reel/ABC/" };
  const alias = { ...ig, id: "P3", url: "https://www.instagram.com/p/ABC/", creator: "someoneelse" };
  assert.equal(compareCreators([ig, alias])[0].total, 1);
  assert.deepEqual(compareCreators([ig, video(2, 1500)]), []);
});
