// Content Ideas Skill core, usable from the CLI or a server function.
import { capPerCreator, creatorMultiple, dedupe, engagement, median } from "./analytics.mjs";
import { assessPotential, baseline, eligible, postKey, topicQueries } from "./potential.mjs";
import { videoReference } from "./links.mjs";

const num = (v) => {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const rows = (items) => Array.isArray(items) ? items.filter((item) => item && typeof item === "object") : [];
const str = (v) => (typeof v === "string" ? v : "");

function client(KEY, maxCalls = Infinity) {
  const BASE = "https://api.context.dev/v1";
  const budget = { calls: 0, skipped: [] };
  const ledger = [], requests = new Map(), pending = [];
  let active = 0, blocked = false;
  async function post(path, body, what) {
    if (budget.calls >= maxCalls) {
      budget.skipped.push(what);
      return null;
    }
    budget.calls++;
    if (active >= 3) await new Promise((resolve) => pending.push(resolve));
    else active++;
    const t = Date.now();
    try {
      if (blocked) return null;
      const r = await fetch(BASE + path, { redirect: "error", method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
      if ([401, 402, 403, 429].includes(r.status)) blocked = true;
      const j = (await r.json().catch(() => null)) ?? {};
      const ok = r.ok && (path !== "/web/scrape" ? Array.isArray(j.results) :
        body.formats?.parse ? j.parsed?.success === true && !!j.parsed.data : j.bytes?.success === true);
      const code = str(j.parsed?.error_code ?? j.error_code).match(/^[A-Z_]{2,60}$/)?.[0];
      ledger.push({
        what, ok, credits: num(j.key_metadata?.credits_consumed), cache: j.cache_metadata?.status ?? null,
        ms: Date.now() - t, ...(ok ? {} : { error: code ?? (r.ok ? "Missing data" : `HTTP ${r.status}`) }),
      });
      return ok ? j : null;
    } catch (e) {
      ledger.push({ what, ok: false, credits: null, cache: null, ms: Date.now() - t, error: e?.name === "TimeoutError" ? "TimeoutError" : "RequestError" });
      return null;
    } finally {
      if (pending.length) pending.shift()();
      else active--;
    }
  }
  const parse = async (url, parser, what, extra = {}, maxAgeMs = 0) => {
    const body = { url, formats: { parse: true }, parseParams: { type: "prebuilt", parser, ...extra }, maxAgeMs };
    const id = JSON.stringify(body);
    if (!requests.has(id)) requests.set(id, post("/web/scrape", body, what));
    const j = await requests.get(id);
    return j ? { data: j.parsed.data ?? {}, cache: j.cache_metadata?.status ?? null, age: num(j.cache_metadata?.age_ms) } : null;
  };
  function ref(platform, o, by, cache, age) {
    const a = o.author ?? o.owner ?? {};
    return {
      type: str(o.type) || null,
      promoted: !!(o.is_ad || o.is_paid_partnership || o.is_promotional_content || o.sponsors?.length),
      id: str(o.id) || str(o.shortcode), platform, url: str(o.url), creator: str(a.username).replace(/^@/, ""), caption: str(o.caption).slice(0, 800), postedAt: str(o.posted_at) || null,
      seconds: num(o.video_duration_seconds) == null ? null : Math.round(num(o.video_duration_seconds)), thumb: str(o.thumbnail_url) || null, videoUrl: str(o.video_url) || null, discoveredBy: by,
      snap: { capturedAt: new Date().toISOString(), cache, cacheAgeMs: age, views: num(o.view_count), likes: num(o.like_count), comments: num(o.comment_count), shares: num(o.share_count), saves: num(o.save_count) },
      topComments: rows(o.comments).sort((x, y) => (num(y.like_count) ?? 0) - (num(x.like_count) ?? 0)).map((c) => str(c.text).replace(/\s+/g, " ").slice(0, 200)).filter(Boolean).slice(0, 14),
    };
  }
  const C = {
    tiktokTag: async (t) => { const r = await parse(`https://www.tiktok.com/tag/${encodeURIComponent(t.replace(/^#/, ""))}`, "tiktok-feed", `tiktok #${t}`); return r ? rows(r.data.videos).map((v) => ref("tiktok", v, `tiktok #${t}`, r.cache, r.age)) : []; },
    tiktokProfile: async (h) => { const r = await parse(`https://www.tiktok.com/@${h}`, "tiktok-feed", `tiktok @${h} feed`); return r ? rows(r.data.videos).map((v) => ref("tiktok", v, `@${h} feed`, r.cache, r.age)) : []; },
    tiktokVideo: async (u, by = "link") => { const r = await parse(u, "tiktok-video", "tiktok video"); return r?.data?.url ? ref("tiktok", r.data, by, r.cache, r.age) : null; },
    tiktokComments: async (u) => { const r = await parse(u, "tiktok-comments", "tiktok comments"); return r ? rows(r.data.comments).map((c) => ({ text: str(c.text).replace(/\s+/g, " ").slice(0, 240), likes: num(c.like_count) })).filter((c) => c.text) : []; },
    igKeyword: async (k) => { const s = k.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, ""); const r = await parse(`https://www.instagram.com/popular/${encodeURIComponent(s)}/`, "instagram-feed", `instagram "${k}"`); return r ? rows(r.data.posts).map((p) => ref("instagram", p, `instagram "${k}"`, r.cache, r.age)) : []; },
    igPost: async (u, by = "link") => { const r = await parse(u, "instagram-post", "instagram post"); return r?.data?.url ? ref("instagram", r.data, by, r.cache, r.age) : null; },
    igProfile: async (h) => { const r = await parse(`https://www.instagram.com/${h}/`, "instagram-profile", `instagram @${h}`); return r ? rows(r.data.latest_posts).map((p) => ref("instagram", { ...p, owner: p.owner ?? { username: h } }, `@${h} feed`, r.cache, r.age)).filter((p) => videoReference(p.url)?.platform === "instagram") : []; },
    reddit: async (q, limit = 12) => { const r = await parse(`https://www.reddit.com/search?q=${encodeURIComponent(q)}&sort=relevance&t=year`, "reddit-search", "reddit search", { limit }, 86_400_000); return r ? rows(r.data.posts).map((p) => ({ title: str(p.title), body: str(p.body).slice(0, 400), url: str(p.url), subreddit: str(p.subreddit), score: num(p.score) })) : []; },
    search: async (q, domains) => { const j = await post("/search", { query: q, limit: 10, index: { id: "web", ...(domains ? { includeDomains: domains } : {}) } }, `search "${q}"`); return j ? rows(j.results).map((r) => str(r.url)) : []; },
    bytes: async (u) => { const j = await post("/web/scrape", { url: u, formats: { bytes: true }, maxAgeMs: 0 }, "media file"); return j?.bytes?.data?.base64 ? { buf: Buffer.from(j.bytes.data.base64, "base64"), type: j.bytes.data.contentType } : null; },
  };
  return { C, post, ledger, budget };
}
const isPost = (u) => !!videoReference(u);
const readWith = (C) => (url, by) => {
  const ref = videoReference(url);
  return ref?.platform === "tiktok" ? C.tiktokVideo(ref.url, by) : ref ? C.igPost(ref.url, by) : null;
};
const strip = ({ videoUrl, ...r }) => r;


const list = (v) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : Array.isArray(v) ? v : []);
const STOP = new Set("second seconds minute minutes min sec showing explain a an and are as at be but by for from how i in into is it its make my of on or our so that the their this to up video videos want with you your can will about using use show who what when people".split(" "));
const words = (t) => [...new Set(String(typeof t === "string" ? t : t?.name ?? "").toLowerCase().replace(/https?:\/\/\S+/g, " ").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+s?$/.test(w)))];
const stem = (w) => w.replace(/(ies|es|s|ing|ed)$/, "");
const urlsIn = (text) => [...String(text).matchAll(/https?:\/\/\S+/g)].map(([url]) => url.replace(/[),.]+$/, ""));
const postLinks = (urls) => [...new Set(urls.map((url) => videoReference(url)?.url).filter(Boolean))];
const totalCost = (ledger) => ({
  contextCredits: ledger.reduce((a, c) => a + (c.credits ?? 0), 0),
  calls: ledger.length,
  failed: ledger.filter((c) => !c.ok).map((c) => `${c.what}: ${c.error}`),
});


/** Research an idea, draft script, or up to four links. */
export async function research(idea, opts) {
  if (!opts?.key) throw new Error("CONTEXT_DEV_API_KEY is missing.");
  const { C, ledger } = client(opts.key);
  const read = readWith(C);
  const p = opts.platform ?? "both";
  const explicit = list(opts.links);
  if (explicit.some((link) => !isPost(link))) throw new Error("Use full public TikTok or Instagram post links.");
  const links = postLinks([...explicit, ...urlsIn(idea)]).slice(0, 4);
  if (!idea.trim() && !links.length) throw new Error("Add an idea, draft script, or public post link.");
  const supplied = dedupe((await Promise.all(links.map((u) => read(u, "your link")))).filter(Boolean));
  const briefText = idea.replace(/https?:\/\/\S+/g, " ").trim();
  if (!briefText && !supplied.length) throw new Error("Couldn’t read the references. Check that they are public, or add your idea.");
  const kw = words(briefText || supplied.map((r) => r.caption).join(" "));
  // Default hashtags: the idea's two strongest keywords, joined and alone (pass --tags for better ones).
  const tags = [...new Set(list(opts.tags).length ? list(opts.tags) : [kw.slice(0, 2).join(""), kw[0]])].filter(Boolean).slice(0, 2);
  const keyword = typeof opts.keyword === "string" ? opts.keyword : tags[0]; // Instagram treats a hashtag and a keyword the same
  const [tt, ig, web] = await Promise.all([
    p === "instagram" ? [] : Promise.all(tags.map(C.tiktokTag)),
    p === "tiktok" || !keyword ? [] : C.igKeyword(keyword),
    kw.length ? C.search(`${kw.slice(0, 5).join(" ")} video`, p === "tiktok" ? ["tiktok.com"] : p === "instagram" ? ["instagram.com"] : ["tiktok.com", "instagram.com"]) : [],
  ]);
  const extra = (await Promise.all(postLinks(web).filter((u) => !links.includes(u)).slice(0, 3).map((u) => read(u, "web search")))).filter(Boolean);
  const candidates = dedupe([...tt.flat(), ...ig, ...extra]).filter((r) => !supplied.some((s) => s.platform === r.platform && ((s.id && s.id === r.id) || s.url === r.url)));
  const all = [...supplied, ...candidates];
  // Relevance before popularity: caption must share the idea's keywords (your links always count).
  const stems = kw.map(stem);
  const score = (r) => (supplied.some((s) => s.url === r.url) ? 99 : stems.filter((w) => r.caption.toLowerCase().includes(w)).length);
  // Relevance is a bar to clear (2 shared keywords when anything reaches 2), then the stronger posts lead.
  const top = Math.max(0, ...candidates.map(score));
  const bar = Math.min(2, Math.max(1, top));
  const pop = (r) => r.snap.views ?? (r.snap.likes != null ? r.snap.likes * 20 : 0);
  const rel = capPerCreator(candidates.filter((r) => score(r) >= bar).sort((x, y) => pop(y) - pop(x)), 2);
  const half = Math.floor((8 - supplied.length) / 2);
  const pick = p === "both" ? [...rel.filter((r) => r.platform === "tiktok").slice(0, half), ...rel.filter((r) => r.platform === "instagram").slice(0, half)] : [];
  let refs = [...supplied, ...pick, ...rel.filter((r) => !pick.includes(r))].slice(0, 8).map((r, i) => ({ ...r, key: `R${i + 1}` }));
  const merge = (base, fresh) => (fresh ? { ...fresh, key: base.key, discoveredBy: base.discoveredBy, snap: Object.fromEntries(Object.entries(fresh.snap).map(([k, v]) => [k, v ?? base.snap[k] ?? null])) } : base);
  const igReads = new Map(supplied.filter((r) => r.platform === "instagram").map((r) => [videoReference(r.url)?.url, r]));
  async function readInstagram(url, by) {
    const normalized = videoReference(url)?.url;
    if (!normalized) return null;
    if (!igReads.has(normalized)) igReads.set(normalized, C.igPost(normalized, by));
    return igReads.get(normalized);
  }
  refs = await Promise.all(refs.map(async (r) => r.platform === "instagram" && r.snap.likes == null ? merge(r, await readInstagram(r.url, r.discoveredBy)) : r));
  const tC = [...new Set(refs.filter((r) => r.platform === "tiktok" && r.creator).map((r) => r.creator))].slice(0, 4);
  const iC = [...new Set(refs.filter((r) => r.platform === "instagram" && r.creator).map((r) => r.creator))].slice(0, 2);
  const [feeds, igFeeds] = await Promise.all([
    Promise.all(tC.map(async (c) => [c, await C.tiktokProfile(c)])).then((x) => new Map(x)),
    Promise.all(iC.map(async (c) => {
      return [c, (await C.igProfile(c)).slice(0, 10)];
    })).then((x) => new Map(x)),
  ]);
  const references = refs.map((r) => {
    const f = r.platform === "tiktok" ? feeds.get(r.creator) : undefined;
    const g = r.platform === "instagram" ? igFeeds.get(r.creator) : undefined;
    const baseline = f
      ? creatorMultiple({ id: r.id, value: r.snap.views }, f.map((v) => ({ id: v.id, value: v.snap.views })), { window: `latest ${f.length} TikTok videos` })
      : g
        ? creatorMultiple({ id: r.id, value: r.snap.likes }, g.map((v) => ({ id: v.id, value: v.snap.likes })), { window: `likes on latest ${g.length} Instagram posts`, metric: "likes" })
        : { metric: r.platform === "instagram" ? "likes" : "views", multiple: null, status: "insufficient_baseline", comparators: 0, median: null, window: "not read" };
    return { ...strip(r), hasVideo: !!r.videoUrl, relevance: score(r), baseline, rates: engagement(r.snap) };
  });
  const { audience, inspected } = await audienceSample(C, references, kw.length ? `how to ${kw.slice(0, 5).join(" ")}` : "");
  const result = { idea, links, searched: { tiktokTags: p === "instagram" ? [] : tags, instagramKeyword: p === "tiktok" ? null : keyword }, found: all.length, relevant: rel.length + supplied.length, references, audience, inspected, capturedAt: new Date().toISOString(), cost: totalCost(ledger) };
  return { result, brief: researchBrief(result) };
}

async function audienceSample(C, references, topic) {
  const tFor = references.filter((r) => r.platform === "tiktok" && isPost(r.url))
    .sort((x, y) => Number(y.discoveredBy === "your link") - Number(x.discoveredBy === "your link") || (y.snap.comments ?? 0) - (x.snap.comments ?? 0)).slice(0, 2);
  const [tc, rd] = await Promise.all([Promise.all(tFor.map((r) => C.tiktokComments(r.url))), topic ? C.reddit(topic) : []]);
  const audience = [
    ...tc.flatMap((cs, i) => cs.slice(0, 20).map((c) => ({ kind: "TikTok comment", on: tFor[i].key, text: c.text, url: tFor[i].url }))),
    ...references.filter((r) => r.platform === "instagram").flatMap((r) => r.topComments.map((t) => ({ kind: "Instagram comment", on: r.key, text: t, url: r.url }))),
    ...rd.map((x) => ({ kind: "Reddit", on: `r/${x.subreddit}`, text: x.title, url: x.url })),
  ].map((x, i) => ({ id: `Q${i + 1}`, ...x }));
  const inspected = { tiktokComments: tFor.map((r, i) => `${Math.min(20, tc[i].length)} of ${r.snap.comments ?? "?"} on ${r.key}`), instagramComments: references.filter((r) => r.platform === "instagram").reduce((n, r) => n + r.topComments.length, 0), redditPosts: rd.length };
  return { audience, inspected };
}

export async function questions(topic, { key, links } = {}) {
  if (!key) throw new Error("CONTEXT_DEV_API_KEY is missing.");
  const requested = list(links);
  if (requested.some((link) => !isPost(link))) throw new Error("Use full public TikTok or Instagram post links.");
  const urls = postLinks(requested).slice(0, 4);
  if (!topic.trim() && !urls.length) throw new Error("Add a topic or public post link.");
  const { C, ledger } = client(key);
  const read = readWith(C);
  const references = (await Promise.all(urls.map((url) => read(url, "your link")))).filter(Boolean).map((r, i) => ({ ...strip(r), key: `R${i + 1}` }));
  return { topic, references, ...(await audienceSample(C, references, topic.trim())), cost: totalCost(ledger) };
}

function researchBrief(result) {
  const { idea, references, audience, inspected } = result;
  // Brief for the agent: compact, every number from the data above.
  const n = (x) => (x == null ? "–" : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(x));
  const lines = [
    `# Plan a video: ${idea || "your reference posts"}`,
    `Searched TikTok ${result.searched.tiktokTags.map((tag) => `#${tag}`).join(", ") || "–"} · Instagram ${result.searched.instagramKeyword ?? "–"}. Found ${result.found}, relevant ${result.relevant}, using ${references.length}. Context.dev credits: ${result.cost.contextCredits}.`,
    "",
    "| Ref | Creator | Views | Likes | Comments | Saves | vs their usual | Video |",
    "|---|---|---|---|---|---|---|---|",
    ...references.map((r) => `| ${r.key} | ${r.platform} @${r.creator} | ${n(r.snap.views)} | ${n(r.snap.likes)} | ${n(r.snap.comments)} | ${n(r.snap.saves)} | ${r.baseline.status === "ok" ? `${r.baseline.multiple}× ${r.baseline.metric} (n=${r.baseline.comparators})` : "no baseline"} | ${r.hasVideo ? "yes" : "no"} |`),
    "",
    ...references.map((r) => `${r.key}: ${r.url}\n   ${r.caption.replace(/\s+/g, " ").slice(0, 160)}`),
    "",
    `## Audience sample (${inspected.tiktokComments.join(", ") || "no TikTok comments"}; ${inspected.instagramComments} Instagram comments; ${inspected.redditPosts} Reddit posts)`,
    ...audience.slice(0, 40).map((q) => `${q.id} [${q.kind} ${q.on}] ${q.text.slice(0, 160)} · ${q.url}`),
    "",
  ];
  return lines.join("\n");
}

/** Download a post's video (TikTok via context.dev, whose play links only work from its side). */
export async function videoFile(url, key) {
  const { C } = client(key);
  const r = await readWith(C)(url, "link");
  if (!r?.videoUrl) return null;
  if (r.platform === "tiktok") return C.bytes(r.videoUrl);
  const response = await fetch(r.videoUrl, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) return null;
  return { buf: Buffer.from(await response.arrayBuffer()), type: response.headers.get("content-type") ?? "video/mp4" };
}
export { isPost };

/**
 * Your own public pulse: latest posts on a TikTok or Instagram profile, each compared with your median
 * (that post excluded), plus best posts and posting rhythm. TikTok = views; Instagram = likes (views hidden).
 */
export async function pulse(profileUrl, opts) {
  if (!opts?.key) throw new Error("CONTEXT_DEV_API_KEY is missing.");
  const { C, ledger } = client(opts.key);
  const tt = profileUrl.match(/tiktok\.com\/@([\w.]{1,30})/i), ig = profileUrl.match(/instagram\.com\/([\w.]{1,30})\/?$/i) ?? profileUrl.match(/instagram\.com\/([\w.]{1,30})(?:[/?]|$)/i);
  let posts = [], metric = "views", platform;
  if (tt) { platform = "tiktok"; posts = await C.tiktokProfile(tt[1]); }
  else if (ig && !["p", "reel", "reels", "explore"].includes(ig[1].toLowerCase())) {
    platform = "instagram"; metric = "likes";
    posts = (await C.igProfile(ig[1])).slice(0, opts.igPosts ?? 8);
  } else throw Object.assign(new Error("Use a TikTok (tiktok.com/@name) or Instagram (instagram.com/name) profile link."), { status: 400 });
  const val = (p) => (metric === "views" ? p.snap.views : p.snap.likes);
  const rows = posts.map((p) => {
    const { videoUrl, topComments, ...rest } = p;
    return { ...rest, vsUsual: creatorMultiple({ id: p.id, value: val(p) }, posts.map((o) => ({ id: o.id, value: val(o) })), { window: `your latest ${posts.length} posts`, metric }), rates: engagement(p.snap) };
  });
  const dates = rows.map((r) => Date.parse(r.postedAt)).filter(Number.isFinite).sort((a, b) => b - a);
  const spanDays = dates.length > 1 ? (dates[0] - dates[dates.length - 1]) / 864e5 : null;
  const values = rows.map(val).filter((v) => v != null);
  return {
    platform, metric, capturedAt: new Date().toISOString(),
    posts: rows,
    median: median(values),
    best: [...rows].filter((r) => r.vsUsual.status === "ok").sort((a, b) => b.vsUsual.multiple - a.vsUsual.multiple).slice(0, 3).map((r) => r.key ?? r.id),
    perWeek: spanDays && spanDays > 0 ? Math.round(((dates.length - 1) / spanDays) * 7 * 10) / 10 : null,
    lastPostDaysAgo: dates.length ? Math.round((Date.now() - dates[0]) / 864e5) : null,
    cost: totalCost(ledger),
  };
}

/**
 * Viral content aligned to a creator's direction. For each pillar: TikTok hashtag + Instagram keyword feeds,
 * on-topic only (caption shares the pillar's keywords), one post per creator, strongest first.
 * opts: { key, platform?, perPillar? }. ~2-3 credits per pillar.
 */
export async function viralFeed(pillars, opts) {
  if (!opts?.key) throw new Error("CONTEXT_DEV_API_KEY is missing.");
  const { C, ledger } = client(opts.key);
  const p = opts.platform ?? "both";
  const out = await Promise.all(pillars.slice(0, 3).map(async (pillar) => {
    const kw = words(pillar);
    const tags = (pillar.tags?.length ? pillar.tags : [kw.slice(0, 2).join(""), kw[0]]).filter(Boolean).slice(0, 2);
    const name = typeof pillar === "string" ? pillar : pillar.name;
    const [tt, igs] = await Promise.all([p === "instagram" ? [] : Promise.all(tags.map(C.tiktokTag)), p === "tiktok" ? [] : Promise.all((tags.length ? tags : [kw.join(" ")]).map(C.igKeyword))]);
    // Both tags (some Instagram keywords have no public page); if neither has one, fall back to the pillar's words.
    const ig = igs.flat().length || p === "tiktok" ? igs.flat() : (await Promise.all([kw.slice(0, 2).join(" "), kw[0]].filter(Boolean).map(C.igKeyword))).flat();
    const stems = [...kw, ...tags.map((t) => t.toLowerCase())].map(stem).filter((w) => w.length > 2);
    const onTopic = dedupe([...tt.flat(), ...ig]).filter((r) => stems.some((w) => r.caption.toLowerCase().includes(w)));
    const strength = (r) => r.snap.views ?? (r.snap.likes != null ? r.snap.likes * 20 : 0);
    const ranked = capPerCreator(onTopic.sort((a, b) => strength(b) - strength(a)), 1);
    // TikTok view counts run larger, so pick each platform's best first (half each), then fill by strength.
    const per = opts.perPillar ?? 6, half = p === "both" ? Math.floor(per / 2) : per;
    const first = p === "both" ? [...ranked.filter((r) => r.platform === "tiktok").slice(0, half), ...ranked.filter((r) => r.platform === "instagram").slice(0, half)] : [];
    const picked = [...first, ...ranked.filter((r) => !first.includes(r))].slice(0, per).sort((a, b) => strength(b) - strength(a));
    return { pillar: name, searched: tags, found: onTopic.length, posts: picked.map(({ videoUrl, topComments, ...r }) => ({ ...r, rates: engagement(r.snap) })) };
  }));
  return { pillars: out, capturedAt: new Date().toISOString(), cost: totalCost(ledger) };
}

/**
 * Inspiration: creators you look up to (links or @handles) and reference videos (post links).
 * Creators: their latest posts, each vs their own median, standouts first. Videos: read with counters.
 * A bare @handle is tried on TikTok, then Instagram. Bounded: 3 creators, 4 videos.
 */
export async function inspiration(text, opts) {
  if (!opts?.key) throw new Error("CONTEXT_DEV_API_KEY is missing.");
  const { C, ledger } = opts.session ?? client(opts.key);
  const read = readWith(C);
  const urls = urlsIn(text);
  const videos = postLinks(urls).slice(0, Math.min(4, opts.maxVideos ?? 4));
  const handles = [
    ...urls.filter((u) => !isPost(u)).map((raw) => {
      try {
        const url = new URL(raw);
        const handle = url.pathname.match(/^\/@?([\w.]{1,30})\/?$/)?.[1];
        if (!handle || url.username || url.password || url.port) return null;
        if (/^(www\.|m\.)?tiktok\.com$/.test(url.hostname) && url.pathname.startsWith("/@")) return { platform: "tiktok", handle };
        if (/^(www\.)?instagram\.com$/.test(url.hostname) && !/^(p|reel|reels|explore|stories)$/i.test(handle)) return { platform: "instagram", handle };
      } catch {}
      return null;
    }),
    ...[...String(text).replace(/https?:\/\/\S+/g, " ").matchAll(/@([\w.]{1,30})/g)].map((m) => ({ platform: null, handle: m[1] })),
  ].filter(Boolean).filter((h, i, a) => a.findIndex((x) => x.handle.toLowerCase() === h.handle.toLowerCase()) === i).slice(0, Math.min(3, opts.maxCreators ?? 3));
  // A bare @handle is read on both platforms (same name can be big on one, small on the other).
  const jobs = handles.flatMap((h) => (h.platform ? [h] : [{ ...h, platform: "tiktok" }, { ...h, platform: "instagram" }]));
  const creators = (await Promise.all(jobs.filter((j) => !opts.platform || opts.platform === "both" || j.platform === opts.platform).map(async ({ platform: plat, handle }) => {
    const posts = plat === "tiktok" ? await C.tiktokProfile(handle) : await C.igProfile(handle);
    const metric = plat === "tiktok" ? "views" : "likes";
    const val = (p) => (metric === "views" ? p.snap.views : p.snap.likes);
    const rows = posts.map(({ videoUrl, ...p }) => ({ ...p, vsUsual: creatorMultiple({ id: p.id, value: val(p) }, posts.map((o) => ({ id: o.id, value: val(o) })), { window: `their latest ${posts.length} posts`, metric }) }));
    // Every recent post in date order, for a "vs their usual" chart.
    const ordered = [...rows].sort((a, b) => String(a.postedAt).localeCompare(String(b.postedAt)));
    const series = ordered.map((r) => ({ id: r.id, value: val(r), multiple: r.vsUsual.multiple, postedAt: r.postedAt, url: r.url }));
    return { handle, platform: plat, metric, usual: median(rows.map(val)), found: rows.length, series, recent: ordered.slice(-2).reverse(), top: rows.filter((r) => r.vsUsual.status === "ok").sort((a, b) => b.vsUsual.multiple - a.vsUsual.multiple).slice(0, 3) };
  }))).filter((c) => c.found > 0);
  const refs = (await Promise.all(videos.map((u) => read(u, "your reference")))).filter(Boolean).map(({ videoUrl, ...r }) => ({ ...r, rates: engagement(r.snap) }));
  return { creators, videos: refs, cost: totalCost(ledger) };
}

/** First ~20 comments of TikTok posts (a sample, not all). 1 credit each. */
export async function tiktokComments(urls, key) {
  return (await readTikTokComments(urls, key)).threads;
}

export async function readTikTokComments(urls, key) {
  const { C, ledger } = client(key);
  const out = await Promise.all(postLinks(urls).filter((u) => videoReference(u)?.platform === "tiktok").slice(0, 3).map(async (url) => ({ url, comments: await C.tiktokComments(url) })));
  return { threads: out.filter((x) => x.comments.length), cost: totalCost(ledger) };
}

// Discovery feeds are ranked by each platform. Sample by date within those feeds,
// before looking at performance. Keep the same post out of competing samples.
async function discover(C, queries, platforms) {
  const feeds = await Promise.all(queries.flatMap(({ tags }) => platforms.flatMap((platform) =>
    tags.map(platform === "tiktok" ? C.tiktokTag : C.igKeyword))));
  const groups = queries.map(({ topic, tags }) => ({ topic, tags, matches: [], shared: 0 }));
  const seen = new Set();
  for (const post of feeds.flat()) {
    const link = videoReference(post.url);
    const id = postKey(post);
    if (!link || link.platform !== post.platform || !id || seen.has(id) || post.promoted) continue;
    seen.add(id);
    post.url = link.url;
    const matches = groups.filter((_, index) => queries[index].matches(post.caption));
    if (matches.length === 1) matches[0].matches.push(post);
    else for (const group of matches) group.shared++;
  }
  return groups;
}

async function withPostDetails(C, post) {
  if (post.platform !== "instagram" || (post.postedAt && post.snap.likes != null && post.snap.comments != null)) return post;
  const fresh = await C.igPost(post.url, post.discoveredBy);
  if (!fresh || postKey(fresh) !== postKey(post)) return post;
  // A feed may show plays that are hidden on the individual post.
  const snap = { ...post.snap };
  for (const [field, value] of Object.entries(fresh.snap)) if (value != null) snap[field] = value;
  return { ...post, ...fresh, snap, creator: fresh.creator || post.creator, caption: fresh.caption || post.caption,
    postedAt: fresh.postedAt ?? post.postedAt, type: fresh.type ?? post.type };
}

async function sampleGroup(C, group, platforms, now, queries) {
  const samples = await Promise.all(platforms.map(async (platform) => {
    const matches = group.matches.filter((post) => post.platform === platform);
    const date = (post) => Date.parse(post.postedAt) || 0;
    const ordered = matches.sort((a, b) => Number(eligible(b, now)) - Number(eligible(a, now)) || date(b) - date(a));
    if (platform === "tiktok") {
      const examples = capPerCreator(ordered, 1).slice(0, 12);
      return { examples, posts: examples.filter((post) => eligible(post, now)) };
    }

    // Instagram keyword feeds often lack dates and sometimes the creator.
    // Resolve three, then up to two replacements if the first batch is unusable.
    const examples = [], posts = [], creators = new Set();
    let offset = 0;
    while (offset < Math.min(5, ordered.length) && posts.length < 3) {
      const batch = ordered.slice(offset, Math.min(5, offset + 3 - posts.length));
      offset += batch.length;
      const resolved = await Promise.all(batch.map((post) => withPostDetails(C, post)));
      for (const post of resolved) {
        const targets = queries.filter((q) => q.matches(post.caption));
        if (post.promoted || targets.length !== 1 || targets[0].topic !== group.topic) continue;
        examples.push(post);
        const creator = post.creator.toLowerCase();
        if (!eligible(post, now) || post.snap.views == null || creators.has(creator)) continue;
        creators.add(creator);
        posts.push(post);
      }
    }
    return { examples, posts };
  }));
  return { ...group, posts: samples.flatMap((s) => s.posts), examples: samples.flatMap((s) => s.examples) };
}

async function addBaselines(C, groups, platforms, now) {
  // Round robin, so a small call budget covers the ideas evenly.
  const queues = platforms.flatMap((platform) => groups.map((group) =>
    group.posts.filter((post) => post.platform === platform && post.snap.views != null && /^[\w.]{1,30}$/.test(post.creator)).slice(0, 3)));
  const ordered = [0, 1, 2].flatMap((i) => queues.map((queue) => queue[i]).filter(Boolean));
  await Promise.all(ordered.map(async (post) => {
    const feed = await (post.platform === "tiktok" ? C.tiktokProfile : C.igProfile)(post.creator);
    if (feed.some((item) => postKey(item) === postKey(post) && item.promoted)) post.promoted = true;
    else post.baseline = baseline(post, feed, now);
  }));
  for (const group of groups) {
    group.posts = group.posts.filter((p) => !p.promoted);
    group.examples = group.examples.filter((p) => !p.promoted);
  }
}

function describe({ platform, creator, caption, url, snap, postedAt, vsUsual, baseline }) {
  return {
    platform, creator, caption: caption.slice(0, 300), url, postedAt,
    views: snap.views, likes: snap.likes, comments: snap.comments, saves: snap.saves, shares: snap.shares,
    ...(baseline ? { baseline } : {}),
    ...(vsUsual ? { multipleOfUsual: vsUsual.multiple, comparedBy: vsUsual.metric } : {}),
  };
}

async function collectAudience(C, groups, references) {
  const mostDiscussed = (list) => list.filter((p) => p.platform === "tiktok" && p.snap.comments > 0)
    .sort((a, b) => b.snap.comments - a.snap.comments);
  const targets = groups.length === 1 ? mostDiscussed([...groups[0].examples, ...references]).slice(0, 2) :
    groups.flatMap(({ examples }) => mostDiscussed(examples).slice(0, 1));
  const urls = postLinks(targets.map((p) => p.url));
  const [threads, reddit] = await Promise.all([
    Promise.all(urls.map(async (url) => (await C.tiktokComments(url)).slice(0, 8).map(({ text }) => ({ text, url })))),
    Promise.all(groups.map(async ({ topic }) => (await C.reddit(topic)).filter((item) => item.title && item.url).slice(0, 5)
      .map(({ title, url }) => ({ text: title, url, ...(groups.length > 1 ? { topic } : {}) })))),
  ]);
  const instagram = dedupe([...groups.flatMap((g) => g.examples), ...references].filter((p) => p.platform === "instagram"));
  const comments = [...threads.flat(), ...instagram.flatMap(({ url, topComments }) => topComments.slice(0, 3).map((text) => ({ text, url })))];
  return { comments, discussions: reddit.flat() };
}

export async function collectIdeaEvidence(input, key, reference = "", { platform = "both", maxCalls = 48 } = {}) {
  const topics = Array.isArray(input) ? input : [input];
  if (topics.length < 1 || topics.length > 3 || topics.some((topic) => typeof topic !== "string" || !topic.trim())) {
    throw new Error("Supply one to three topics.");
  }
  if (!["both", "tiktok", "instagram"].includes(platform) || !Number.isSafeInteger(maxCalls) || maxCalls < 1) {
    throw new Error("Invalid platform or call limit.");
  }
  const brief = topics.length === 1 ? { topic: topics[0] } : { topics };
  const queries = topicQueries(topics);
  if (!key?.trim()) return { ...brief, research: null };

  const session = client(key.trim(), maxCalls);
  const { C, ledger, budget } = session;
  const platforms = platform === "both" ? ["tiktok", "instagram"] : [platform];
  const now = Date.now();
  const matches = await discover(C, queries, platforms);
  const groups = await Promise.all(matches.map((group) => sampleGroup(C, group, platforms, now, queries)));
  await addBaselines(C, groups, platforms, now);
  const potential = assessPotential(groups, platforms);

  const examples = reference ? await inspiration(reference, { key, session, platform, maxCreators: 1, maxVideos: 1 }) : null;
  const creators = (examples?.creators ?? []).map((creator) => ({ ...creator, sample: creator.top.length ? creator.top : creator.recent }));
  const referencePosts = [...(examples?.videos ?? []), ...creators.flatMap((creator) => creator.sample)];
  const audience = await collectAudience(C, groups, referencePosts);
  const cost = totalCost(ledger);
  return {
    ...brief,
    research: {
      capturedAt: new Date(now).toISOString(), potential,
      searches: groups.map(({ topic, tags, matches, shared, posts }) => ({
        topic, tags, matched: matches.length, sharedExcluded: shared, eligible: posts.length,
      })),
      posts: groups.flatMap(({ topic, examples, posts }) => examples.map((post) => ({
        topic, ...describe(post), eligible: posts.includes(post),
      }))),
      creators: creators.map(({ handle, platform, metric, usual, sample }) => ({ handle, platform, metric, usual, posts: sample.map(describe) })),
      referencePosts: (examples?.videos ?? []).map(describe),
      ...audience,
      credits: cost.contextCredits, callsWithoutCreditReport: ledger.filter((c) => c.credits == null).length,
      calls: cost.calls, failed: cost.failed, skippedByLimit: budget.skipped.length, skippedSources: budget.skipped,
      incomplete: cost.failed.length > 0 || budget.skipped.length > 0,
    },
  };
}

/** A short video as a data URI a multimodal model can watch (TikTok via context.dev, Instagram direct). Null if too big. */
export async function videoData(url, key, maxBytes = 15e6) {
  const f = await videoFile(url, key).catch(() => null);
  if (!f?.buf?.length || f.buf.length > maxBytes || !String(f.type).startsWith("video/")) return null;
  return `data:${f.type};base64,${f.buf.toString("base64")}`;
}
