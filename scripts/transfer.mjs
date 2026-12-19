import { median, MIN_COMPARATORS } from "./analytics.mjs";
import { MIN_BASELINE_VIEWS } from "./matched.mjs";
import { postKey } from "./potential.mjs";

export function followerTier(followers) {
  if (!Number.isSafeInteger(followers) || followers < 0) return "unknown";
  return followers < 10_000 ? "small" : followers < 100_000 ? "mid" : "large";
}

function usable(check, minimum, views) {
  return check?.status === "ok" && Number.isSafeInteger(check.comparators) && check.comparators >= minimum &&
    Number.isFinite(check.median) && check.median >= MIN_BASELINE_VIEWS && check.multiple === views / check.median;
}

function summarize(tier, rows) {
  const measuredRows = rows.filter(({ baseline, matched, views }) =>
    usable(baseline, MIN_COMPARATORS, views) && usable(matched, 3, views));
  const total = rows.length, measured = measuredRows.length;
  const above = measuredRows.filter((p) => p.baseline.multiple >= 1.25 && p.matched.multiple >= 1.25).length;
  const below = measuredRows.filter((p) => p.baseline.multiple <= 0.8 && p.matched.multiple <= 0.8).length;
  // Removing one supporter is the hardest leave-one-out check for a directional vote.
  const robust = (votes) => 3 * (votes - 1) >= 2 * (measured - 1);
  const status = measured < 3 || measured * 3 < total * 2 ? "insufficient" :
    robust(above) ? "promising" : robust(below) ? "weak" : "mixed";
  return {
    tier, total, measured, above, below, medianMultiple: median(measuredRows.map((p) => p.matched.multiple)),
    status, ids: rows.map((p) => p.id), measuredIds: measuredRows.map((p) => p.id),
  };
}

// One shared opener on one platform. Select once per creator before splitting by follower count.
export function compareCreators(posts = []) {
  const candidates = [];
  for (const post of posts) {
    if (post?.eligible !== true || post.matched?.status === "ineligible" || post.promoted || post.pinned || post.collaboration ||
        !Number.isSafeInteger(post.views) || post.views < 0 || typeof post.id !== "string" || !/^P[1-9]\d*$/.test(post.id) ||
        ["image", "carousel", "photo"].includes(post.type)) continue;
    const creator = typeof post.creator === "string" ? post.creator.trim().replace(/^@/, "").toLowerCase() : "";
    const key = postKey(post);
    if (!key || post.url.includes("/photo/") || !/^[\w.]{1,30}$/.test(creator)) continue;
    candidates.push({ post, key, creator, date: Date.parse(post.postedAt) || 0 });
  }
  if (new Set(candidates.map((row) => row.post.platform)).size > 1) return [];

  // Ranked feeds put the biggest hit first. Prefer the newest eligible example even if it flopped.
  candidates.sort((a, b) => b.date - a.date || a.key.localeCompare(b.key));
  const tiers = { small: [], mid: [], large: [], unknown: [] };
  const creators = new Set(), keys = new Set(), ids = new Set();
  for (const { post, key, creator } of candidates) {
    if (keys.has(key) || ids.has(post.id)) continue;
    keys.add(key);
    ids.add(post.id);
    if (creators.has(creator)) continue;
    creators.add(creator);
    tiers[followerTier(post.followers)].push(post);
  }
  return Object.entries(tiers).filter(([, rows]) => rows.length).map(([tier, rows]) => summarize(tier, rows));
}
