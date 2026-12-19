import { captionOpener } from "./matched.mjs";
import { videoReference } from "./links.mjs";
import { postKey } from "./potential.mjs";
import { followerTier } from "./transfer.mjs";

const byKey = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// Resolve duplicate links and handles before using any view ranks. Unknown Instagram
// owners stay distinct until the individual post lookups can identify them.
function newestPerCreator(posts, forReview = false) {
  const seen = new Set(), creators = new Set();
  return posts.map((post, index) => ({
    post, index, id: postKey(post), date: Date.parse(post.postedAt) || 0,
    handle: (post.creator ?? "").trim().replace(/^@/, "").toLowerCase(),
  })).filter(({ post, id, handle }) => id && !post.promoted && !post.pinned && !post.collaboration &&
    !["photo", "image", "carousel"].includes(post.type) && !post.url.includes("/photo/") &&
    (post.platform !== "tiktok" || videoReference(post.url).url.split("/")[3].toLowerCase() === "@" + handle) &&
    (handle || (!forReview && post.platform === "instagram")))
    .sort((a, b) => b.date - a.date || byKey(a.id, b.id) || Number(!a.handle) - Number(!b.handle))
    .filter(({ post, id, handle }) => {
      const owner = handle && post.platform + ":" + handle;
      if (seen.has(id)) return false;
      seen.add(id);
      if (owner && creators.has(owner)) return false;
      if (owner) creators.add(owner);
      return true;
    });
}

// Input is ranked by views. Keep a third of the slots for top examples, then
// sample evenly through the remaining ranks, including the last one.
export function spreadCreators(posts, limit) {
  if (!Number.isInteger(limit) || limit < 1) return [];
  const ranked = newestPerCreator(posts).sort((a, b) => a.index - b.index).map(({ post }) => post);
  if (ranked.length <= limit) return ranked;
  const head = Math.ceil(limit / 3);
  const selected = ranked.slice(0, head);
  for (let i = 1; i <= limit - head; i++) {
    selected.push(ranked[head - 1 + Math.round(i * (ranked.length - head) / (limit - head))]);
  }
  return selected;
}

// Repeated caption leads help decide which openings to inspect. Only the
// subsequent media review can establish what was actually said or shown.
export function openingSample(posts, limit = 16) {
  if (!Number.isInteger(limit) || limit < 1) return [];
  const groups = new Map(), queues = new Map();
  for (const { post } of newestPerCreator(posts, true)) {
    const { platform, followers, caption, matched, baseline } = post;
    const tier = followerTier(followers);
    const opener = captionOpener(caption ?? "");
    const key = platform + ":" + opener;
    const group = groups.get(key) ?? { tiers: new Set(), measured: 0, size: 0 };
    const measured = matched?.status === "ok" && baseline?.status === "ok";
    if (opener) {
      if (tier !== "unknown") group.tiers.add(tier);
      if (measured) group.measured++;
      group.size++;
      groups.set(key, group);
    }
    const band = platform + ":" + tier;
    if (!queues.has(band)) queues.set(band, { platform, tier, entries: [], count: 0 });
    queues.get(band).entries.push({ post, group, opener, measured });
  }
  // No view counts, multiples or feed order enter this ranking. Stable ties
  // preserve the newest-first ordering and keep matching captions together.
  const byCoverage = (a, b) => b.measured - a.measured ||
    b.group.tiers.size - a.group.tiers.size || b.group.measured - a.group.measured ||
    b.group.size - a.group.size;
  for (const { entries } of queues.values()) {
    entries.sort((a, b) => byCoverage(a, b) || (a.group.size > 1 ? byKey(a.opener, b.opener) : 0));
  }

  const result = [], perPlatform = { tiktok: 0, instagram: 0 };
  const priority = ["small", "large", "mid", "unknown"];
  // Fill each known band up to three times before distributing extra slots
  // across platforms. Accounts of unknown size fill spare slots last.
  while (result.length < limit) {
    const [queue] = [...queues.values()].filter((q) => q.count < q.entries.length)
      .sort((a, b) => Number(a.tier === "unknown") - Number(b.tier === "unknown") ||
        Math.min(a.count, 3) - Math.min(b.count, 3) ||
        perPlatform[a.platform] - perPlatform[b.platform] ||
        a.count - b.count || byCoverage(a.entries[a.count], b.entries[b.count]) ||
        priority.indexOf(a.tier) - priority.indexOf(b.tier));
    if (!queue) break;
    result.push(queue.entries[queue.count++].post);
    perPlatform[queue.platform]++;
  }
  return result;
}
