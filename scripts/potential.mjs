import { creatorMultiple, engagement, median } from "./analytics.mjs";
import { videoReference } from "./links.mjs";

// Editorial thresholds for a small, ranked public sample. These are not fitted probabilities.
const DAY = 86_400_000;
const WINDOW_DAYS = 90;
const MIN_CREATORS = 3;
const MIN_RATE_VIEWS = 500;
const MARGIN = 1.2;

const stop = new Set("a an and are as at be but by for from how i in into is it its make my of on or our so that the their this to up video videos want with you your can will about using use show who what when people".split(" "));
const tokens = (text) => text.normalize("NFKC").toLowerCase().replace(/https?:\/\/\S+/g, " ").match(/[\p{L}\p{N}]+/gu) ?? [];
const singular = (term) => term.length > 3 && !term.endsWith("ss") ? term.replace(/s$/, "") : term;

function searchTerms(topic) {
  return [...new Set(tokens(topic).filter((word) => !stop.has(word)))];
}

export function topicQueries(topics) {
  const groups = topics.map(searchTerms);
  const phrases = groups.map((terms) => terms.map(singular));
  const nested = phrases.some((terms, i) => phrases.some((other, j) =>
    i !== j && terms.every((word) => other.includes(word))));
  if (nested || groups.some((terms) => !terms.length) ||
      new Set(groups.map((terms) => singular(terms.join("")))).size !== topics.length) {
    throw new Error("Use distinct topic phrases with a specific angle for each idea.");
  }
  return groups.map((terms, i) => {
    const others = new Set(phrases.flatMap((group, j) => i === j ? [] : group));
    const distinct = terms.filter((term) => !others.has(singular(term)));
    const common = terms.filter((term) => others.has(singular(term)));
    const second = common.length >= 2 ? common.slice(0, 2).join("") : distinct[0] ?? terms[0];
    const tags = [...new Set([terms.slice(0, 3).join(""), second])];
    return {
      topic: topics[i], tags,
      matches(caption) {
        const words = new Set(tokens(caption).map(singular));
        // Match whole words and joined hashtags, including #AIagents and #mealprep.
        const hits = new Set();
        for (let start = 0; start < terms.length; start++) {
          for (let end = start + 1; end <= Math.min(start + 4, terms.length); end++) {
            const part = terms.slice(start, end);
            if (words.has(singular(part.join("")))) part.forEach((word) => hits.add(word));
          }
        }
        return hits.size >= Math.min(3, terms.length) && (!distinct.length || distinct.some((term) => hits.has(term)));
      },
    };
  });
}

// Feed, post and profile responses can disagree on id or URL spelling.
export function postKey(post) {
  const link = videoReference(post.url);
  return link && link.platform === post.platform ? post.platform + ":" + link.url.split("/").filter(Boolean).at(-1) : null;
}

export function eligible(post, now) {
  const age = now - Date.parse(post.postedAt);
  return !!post.creator && !!postKey(post) && !post.promoted && !post.pinned && !post.collaboration &&
    !["image", "carousel", "photo"].includes(post.type) && !post.url.includes("/photo/") &&
    age >= DAY && age <= WINDOW_DAYS * DAY;
}

export function baseline(post, feed, now) {
  const others = new Map();
  for (const item of feed) {
    if (item.platform !== post.platform || item.creator.toLowerCase() !== post.creator.toLowerCase() ||
        !eligible(item, now) || item.snap.views == null) continue;
    const id = postKey(item);
    others.set(id, { id, value: item.snap.views });
  }
  return creatorMultiple({ id: postKey(post), value: post.snap.views }, [...others.values()],
    { digits: null, window: "other public videos aged 1–" + WINDOW_DAYS + " days" });
}

function summarize(topic, posts, metric) {
  const samples = posts.map((post) => ({
    url: post.url, creator: post.creator,
    value: metric === "viewMultiple" ? post.baseline?.multiple :
      post.snap.views >= MIN_RATE_VIEWS ? engagement(post.snap, null)[metric] : null,
  })).filter((sample) => Number.isFinite(sample.value));
  return {
    topic, creators: samples.length, median: median(samples.map((sample) => sample.value)),
    ...(metric === "viewMultiple" ? { atLeast2x: samples.filter((sample) => sample.value >= 2).length } : {}),
    samples,
  };
}

function comparePlatform(groups, platform) {
  // Use the same measure for every idea, without mixing reach and engagement.
  const metrics = platform === "tiktok" ? ["viewMultiple", "savesSharesPerView", "likesCommentsPerView"] : ["viewMultiple", "likesCommentsPerView"];
  const attempts = metrics.map((metric) => ({
    metric, results: groups.map(({ topic, posts }) => summarize(topic, posts.filter((p) => p.platform === platform), metric)),
  }));
  const common = attempts.find(({ results }) => results.every((row) => row.creators >= MIN_CREATORS));
  if (!common) return { platform, status: "insufficient", winner: null,
    coverage: attempts.map(({ metric, results }) => ({ metric, counts: results.map(({ topic, creators }) => ({ topic, creators })) })) };
  const { metric, results } = common;
  results.sort((a, b) => b.median - a.median);
  const [first, second] = results;
  const clear = second && first.median > 0 && first.median >= second.median * MARGIN;
  return {
    platform, metric, status: !second ? "observed" : clear ? "lead" : "close",
    winner: clear ? first.topic : null, results,
  };
}

// Call with at most one eligible video per creator per topic and platform.
export function assessPotential(groups, platforms) {
  const byPlatform = platforms.map((platform) => comparePlatform(groups, platform));
  const leaders = new Set(byPlatform.map((p) => p.winner).filter(Boolean));
  const conflict = leaders.size > 1;
  return {
    winner: leaders.size === 1 ? [...leaders][0] : null,
    status: conflict ? "split" : leaders.size ? "lead" : byPlatform.find((p) => p.status !== "insufficient")?.status ?? "insufficient",
    byPlatform,
    method: {
      ageDays: [1, WINDOW_DAYS], minCreators: MIN_CREATORS, minViewsForRates: MIN_RATE_VIEWS, leadRatio: MARGIN,
      measure: "Median across distinct creators in ranked public feeds. View multiples compare each video to its creator's other videos. Per-view rates are percentages.",
      limitation: "Selected examples can overstate lift. These are relative signals, not viral probabilities.",
    },
  };
}
