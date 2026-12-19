#!/usr/bin/env node
// The first pass deliberately hides outcome metrics. Join observations to posts only after review.
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { captionOpener } from "./matched.mjs";
import { compareCreators, followerTier } from "./transfer.mjs";

const saved = (post) => post.mediaStatus === "saved" && /^M[1-9]\d*$/.test(post.reviewId);
export function reviewQueue(posts) {
  return posts.filter((p) => saved(p) && p.localClip)
    .map((p) => ({ clip: p.reviewId, file: p.localClip }))
    .sort((a, b) => Number(a.clip.slice(1)) - Number(b.clip.slice(1)));
}

function observations(posts, openings) {
  if (!Array.isArray(openings)) throw new Error("Supply an array of opening observations.");
  const byClip = new Map(posts.filter(saved).map((p) => [p.reviewId, p]));
  const notes = new Map();
  for (const item of openings) {
    const { clip, basis, channel, pattern, observation, at } = item ?? {};
    const post = byClip.get(clip);
    if (!post || notes.has(post.id)) throw new Error("Each observation needs a distinct saved M clip.");
    if (!["video", "frames"].includes(basis) || !["spoken", "text", "visual"].includes(channel) ||
        (basis === "frames" && channel === "spoken")) throw new Error("Spoken hooks require video review with audio.");
    if (!Number.isFinite(at) || at < 0 || at > Math.min(3, post.seconds ?? 3)) {
      throw new Error("Record a timestamp in the first three seconds.");
    }
    if (typeof pattern !== "string" || !pattern.trim() || pattern.length > 120 ||
        typeof observation !== "string" || !observation.trim() || observation.length > 350) {
      throw new Error("Describe the specific opening pattern and what was observed.");
    }
    notes.set(post.id, { source: post.id, channel, at, basis, pattern: pattern.trim(), observation: observation.trim() });
  }
  return notes;
}

export const tierLabel = {
  small: "Under 10K", mid: "10K to under 100K", large: "100K+", unknown: "Unknown size",
};

function takeaway(tiers, target) {
  const status = (name) => tiers.find((r) => r.tier === name)?.status;
  const focus = status(target);
  const others = tiers.filter((r) => r.tier !== target && r.tier !== "unknown");
  if (focus === "weak") return others.some((r) => r.status === "promising")
    ? "Results reverse across account sizes. Try a different opening for this audience."
    : "Weak results in this group. Change the opening before testing it.";
  if (focus === "promising") return others.some((r) => r.status === "weak")
    ? "Promising in this group, with weaker results at another size. Test locally."
    : "Promising in this group. Test the opening on your account.";
  if (focus === "mixed") return "Mixed results in this group. Compare two openings.";
  if (others.some((r) => r.status === "promising")) return "Only other account sizes show promise. Transfer is unproven.";
  return "Too little evidence in this group. Treat the opening as an experiment.";
}

// A caption can suggest a question. Only a recorded first-three-second observation
// can put a post in a spoken, on-screen text or visual comparison.
export function analyzeOpenings(posts, { openings = [], exclude = [], targetFollowers = {} } = {}) {
  const notes = observations(posts, openings);
  const kept = posts.filter((p) => !exclude.includes(p.id));
  const buckets = new Map();
  function add(post, channel, pattern) {
    const key = JSON.stringify([post.platform, channel, pattern.normalize("NFKC").replace(/\s+/g, " ").toLowerCase()]);
    if (!buckets.has(key)) buckets.set(key, { platform: post.platform, channel, pattern, examples: [] });
    buckets.get(key).examples.push(post);
  }
  for (const p of kept) {
    const note = notes.get(p.id);
    if (note) add(p, note.channel, note.pattern);
    const line = captionOpener(p.caption);
    if (line) add(p, "caption", line);
  }
  const groups = [];
  for (const { platform, channel, pattern, examples } of buckets.values()) {
    const tiers = compareCreators(examples);
    const ids = tiers.flatMap((r) => r.ids);
    if (ids.length < 2) continue;
    if (channel === "caption") {
      groups.push({ platform, channel, pattern, ids, takeaway: "Repeated caption wording only. The video opening may differ." });
      continue;
    }
    // Skipping a clip after learning its performance must not improve the verdict.
    for (const row of tiers) {
      const incomplete = kept.some((p) => p.platform === platform && followerTier(p.followers) === row.tier &&
        p.reviewId && !notes.has(p.id));
      if (incomplete) Object.assign(row, { status: "insufficient", incomplete: true });
    }
    const size = followerTier(targetFollowers?.[platform]);
    const target = size === "unknown" ? "small" : size;
    groups.push({
      platform, channel, pattern, tiers, ids, target, supplied: size !== "unknown",
      takeaway: takeaway(tiers, target),
    });
  }
  groups.sort((a, b) => Number(a.channel === "caption") - Number(b.channel === "caption") || b.ids.length - a.ids.length);
  return {
    selected: kept.filter((p) => p.reviewId).length, saved: kept.filter(saved).length,
    observations: kept.flatMap((p) => notes.has(p.id) ? [notes.get(p.id)] : []), groups,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [input, review] = process.argv.slice(2);
    if (!input) throw new Error("Usage: node scripts/openings.mjs evidence.json [review.json]");
    const read = (path) => JSON.parse(readFileSync(path, "utf8"));
    const posts = (read(input).research?.posts ?? []).map((p, i) => ({ ...p, id: "P" + (i + 1) }));
    const result = review ? analyzeOpenings(posts, read(review)) : reviewQueue(posts);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof SyntaxError ? "Check the input JSON." : error.message);
    process.exitCode = 1;
  }
}
