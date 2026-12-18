import assert from "node:assert/strict";
import { test } from "node:test";
import { followUpTerms, matchesFormat, seedTerms } from "../scripts/discovery.mjs";

const post = (id, caption, views, multiple) => ({
  platform: "tiktok", creator: "chef" + id, url: `https://www.tiktok.com/@chef${id}/video/${id}`,
  caption, snap: { views }, baseline: multiple == null ? undefined : { status: "ok", multiple },
});

test("explicit search terms lead, normalize once and keep useful alternatives from the topic", () => {
  assert.deepEqual(seedTerms("rice"), ["rice"]);
  assert.deepEqual(seedTerms("TikTok"), ["tiktok"]);
  assert.deepEqual(seedTerms("Instagram", ["Reels"]), ["reels", "instagram"]);
  assert.deepEqual(seedTerms("rice bowls", ["#RiceBowls", "rice bowls"]), ["ricebowls", "rice"]);
  assert.deepEqual(seedTerms("AI agents", ["#AgenticAI"]), ["agenticai", "aiagents"]);
  assert.deepEqual(seedTerms("早餐", ["＃简单早餐"]), ["简单早餐", "早餐"]);
  assert.deepEqual(seedTerms("easy meals for two"), ["easymealsfortwo", "mealsfortwo", "easymeals"]);
  const terms = Array.from({ length: 10 }, (_, i) => "rice" + i);
  assert.deepEqual(seedTerms("rice bowls", terms), terms);
  for (const unsafe of ["https://example.org", "rice?key", "hack\nthis", "@chef", "a;b"]) {
    assert.throws(() => seedTerms("rice", [unsafe]));
  }
});

test("follow-up searches cite distinct strong posts and match the actual caption cue", () => {
  const a = post(1, "How to make rice bowls #mealprep #fyp", 12000, 4);
  const b = post(2, "Step by step #RiceBowls #meal_prep #viral", 9000, 2);
  const c = post(3, "Rice bowl review #sponsored", 8e6, 0.5);
  const leads = followUpTerms("rice bowls", [a, a, b, c], ["ricebowls"]);
  assert.deepEqual(new Set(leads.map((t) => t.tag)), new Set(["mealprep", "ricebowlstutorial"]));
  for (const lead of leads) {
    assert.deepEqual(lead.sourceUrls, [a.url, b.url]);
    assert.match(lead.reason, /4×/);
    assert.ok([a, b].every((p) => matchesFormat(p.caption, lead.format)));
    assert.ok(!matchesFormat("rice bowls with chicken", lead.format));
  }
  assert.deepEqual(followUpTerms("rice bowls", [a, b], ["#Meal_Prep", "rice bowls tutorial"]), []);
});

test("a platform leader can support a narrower search in its own language", () => {
  const lead = post(1, "早餐做法 #早餐 #热门", 30000);
  const leads = followUpTerms("早餐", [lead, post(2, "早餐排行", 200)], ["早餐"]);
  assert.deepEqual(leads.map((t) => t.tag), ["早餐做法"]);
  assert.ok(matchesFormat("早餐食谱", leads[0].format));
  assert.match(leads[0].reason, /30,000/);
});

test("verified topic aliases and repeated co-tags remain usable without creator histories", () => {
  const a = { ...post(1, "#Donburi #MealPrep", 79000), matchedBy: "donburi" };
  const b = post(2, "Rice bowls #mealprep", 65000);
  assert.equal(followUpTerms("rice bowls", [a, b], ["donburi"])[0].tag, "mealprep");
  assert.deepEqual(followUpTerms("rice bowls", [a, b], []), []);
});

test("empty, irrelevant, paid, unsafe, or zero-view leads cannot trigger spending", () => {
  assert.deepEqual(followUpTerms("rice", [], []), []);
  const examples = [post(1, "How to cook pasta", 1e7), post(2, "Rice tips", 0), post(3, "Rice tips", null),
    post(4, "Rice tips #freecash", 1e7), { ...post(5, "Rice tips", 1e7), promoted: true },
    { ...post(6, "Rice tips", 1e7), url: "https://example.org/clip" }, post(7, "Rice #fyp #trending #unrelated", 1e7)];
  assert.deepEqual(followUpTerms("rice", examples, ["rice"]), []);
});

test("duplicate creators cannot manufacture repeated co-tags or flood the next round", () => {
  const a = post(1, "Rice tips, tutorials, and mistakes #lunchboxes #riceideas", 1000, 3);
  const b = { ...post(2, "Rice #lunchboxes", 1200, 2), creator: a.creator.toUpperCase() };
  const leads = followUpTerms("rice", [a, b], ["rice"]);
  assert.equal(leads.length, 2);
  assert.ok(!leads.some((l) => l.tag === "lunchboxes"));
});
