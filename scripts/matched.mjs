import { median } from "./analytics.mjs";
import { eligible, postKey } from "./potential.mjs";
import { videoReference } from "./links.mjs";

// Conservative editorial cutoffs for comparing public snapshots.
export const MIN_BASELINE_VIEWS = 100;
const DAY = 86_400_000;
const fold = (text) => typeof text === "string" ? text.normalize("NFKC").toLowerCase() : "";
const words = (text) => text.replace(/['’]/gu, "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const unsegmented = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;

// First 12 words of the opening clause. Caption text alone cannot identify a spoken or visual hook.
export function captionOpener(caption) {
  const cleaned = fold(caption).replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|@[\p{L}\p{M}\p{N}_.]+|#[\p{L}\p{M}\p{N}_]+/gu, " ");
  const first = cleaned.trim().split(/[!?。！？:;…\n]+|\.(?!\d)/u).find((part) => /[\p{L}\p{N}]/u.test(part));
  const tokens = words(first ?? "").slice(0, 12);
  const line = tokens.join(" ");
  if (!/\p{L}/u.test(line) || (tokens.length < 3 && (line.match(unsegmented)?.length ?? 0) < 6)) return "";
  return line;
}

const handle = (post) => fold(post.creator).replace(/^@/, "").trim();
const excluded = (post) => post.promoted || post.pinned || post.collaboration ||
  (post.type && !/^(?:video|reel|clips?)$/i.test(post.type));

function validVideo(post, now) {
  if (!post || excluded(post) || !eligible(post, now) || !/^[\w.]{1,30}$/.test(handle(post))) return false;
  if (post.platform === "tiktok" && videoReference(post.url).url.split("/")[3].toLowerCase() !== "@" + handle(post)) return false;
  return now - Date.parse(post.postedAt) >= 2 * DAY && Number.isSafeInteger(post.snap?.views) && post.snap.views >= 0;
}

function result(status, reason, controls = [], center = null, multiple = null) {
  return { status, multiple, median: center, comparators: controls.length, reason, controls };
}

// A narrower check alongside the broader creator history. Matching uses only
// preselected characteristics. Neither high nor low view counts influence selection.
export function matchedBaseline(post, feed, now, matches) {
  if (!validVideo(post, now)) return result("ineligible", "Needs an unpinned, organic solo video aged 2–90 days with public views.");
  if (!Number.isFinite(post.seconds) || post.seconds <= 0) return result("insufficient", "Video duration unavailable.");
  const onTopic = (caption) => typeof caption === "string" && caption.trim() && matches(caption);
  if (typeof matches !== "function" || !onTopic(post.caption)) {
    return result("insufficient", "Topic match unavailable.");
  }
  const target = postKey(post), age = now - Date.parse(post.postedAt);
  const opener = captionOpener(post.caption), caption = words(fold(post.caption)).join(" ");
  const items = Array.isArray(feed) ? feed.filter(Boolean) : [];
  // A profile can reveal a pinned post or a sponsorship omitted by the discovery feed.
  const blocked = new Set(items.filter(excluded).map(postKey));
  if (blocked.has(target)) return result("ineligible", "Creator history disqualifies this post.");

  const candidates = new Map();
  for (const item of items) {
    if (item.platform !== post.platform || handle(item) !== handle(post) || !validVideo(item, now)) continue;
    const key = postKey(item);
    if (key === target || blocked.has(key) || candidates.has(key)) continue;
    const time = Date.parse(item.postedAt);
    const ageRatio = (now - time) / age, lengthRatio = item.seconds / post.seconds;
    if (ageRatio < 0.5 || ageRatio > 2 || !Number.isFinite(item.seconds) || lengthRatio < 2 / 3 || lengthRatio > 1.5) continue;
    if (!onTopic(item.caption) || words(fold(item.caption)).join(" ") === caption ||
        (opener && captionOpener(item.caption) === opener)) continue;
    const control = { url: videoReference(item.url).url, views: item.snap.views, postedAt: new Date(time).toISOString(), seconds: item.seconds };
    candidates.set(key, { control, distance: Math.abs(Math.log(ageRatio)) + Math.abs(Math.log(lengthRatio)) });
  }
  const controls = [...candidates.values()].sort((a, b) => a.distance - b.distance || a.control.url.localeCompare(b.control.url))
    .slice(0, 12).map(({ control }) => control);
  if (controls.length < 3) return result("insufficient", "Fewer than three comparable videos.", controls);
  const views = controls.map((c) => c.views), center = median(views);
  if (center < MIN_BASELINE_VIEWS) {
    return result("insufficient", `Comparable videos have a median below ${MIN_BASELINE_VIEWS} views.`, controls, center);
  }
  // A small, uneven history can make a single post decisive. Recheck every omission.
  for (let i = 0; i < views.length; i++) {
    const alternative = median(views.filter((_, j) => j !== i));
    if (alternative < MIN_BASELINE_VIEWS || alternative < center / 1.5 || alternative > center * 1.5) {
      return result("unstable", "Removing a single video changes the baseline too much.", controls, center);
    }
  }
  return result("ok", "Matched on creator, platform, topic, age and duration.", controls, center, post.snap.views / center);
}
