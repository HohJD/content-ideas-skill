import { postKey, topicQueries } from "./potential.mjs";

const lower = (s) => typeof s === "string" ? s.normalize("NFKC").trim().toLowerCase() : "";
const compact = (s) => lower(s).replace(/^#/, "").replace(/[ _-]/g, "");
const safe = (s) => s.length <= 52 && /\p{L}/u.test(s) && /^[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[ _-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*$/u.test(s);
const noise = /^(?:fyp.*|foryou.*|viral(?:videos?|reels?|post|tiktok)?|trends?|trending(?:videos?|now)?|reels?|explore(?:page)?|tiktok(?:viral|reels?|fyp)?|insta(?:gram|good)|shorts|xyzbca|follow.*|like4like|popular|content|videos?|추천|热门|おすすめ|destacados|parati|masukberanda)\d*$/u;
const spam = /(?:giveaway|freefollowers|linkinbio|cashapp|telegram|whatsapp|onlyfans|dmme|easycash|freecash|makemoneyfast|betting|casino|airdrop|forexsignals|guaranteedprofit|ignore(?:all|previous)|systemprompt|稳赚)/u;

// Keep explicit discovery terms first. Only derive phrases present in the public topic.
export function seedTerms(topic, tags = []) {
  if (!Array.isArray(tags) || tags.length > 10) throw new Error("Use up to ten public search terms.");
  const seeds = new Map();
  function add(term, explicit = false) {
    const key = compact(term);
    if (safe(term) && !seeds.has(key) && (explicit || !noise.test(key))) seeds.set(key, term);
  }
  for (const tag of tags) {
    const term = lower(tag).replace(/^#/, "");
    if (!safe(term)) throw new Error("Use public keywords or hashtags for discovery.");
    add(term, true);
  }
  const words = clean(topic).replace(/^how to /, "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const connector = /^(?:a|an|the|at|and|on|or|to|for|with|from|of|in|de|con|para|dan|dengan|untuk)$/u;
  if (words.length <= 5) add(words.join(""), true);
  for (let n = Math.min(3, words.length); n >= 2; n--) {
    for (let i = 0; i + n <= words.length && seeds.size < 10; i++) {
      const part = words.slice(i, i + n);
      if (!connector.test(part[0]) && !connector.test(part.at(-1))) add(part.join(""));
    }
  }
  if (words.length === 2 && words[0].length >= 3 && !connector.test(words[0]) &&
      !/^(?:easy|how|quick|simple|best|cheap|top|new|free|daily|fast|great|good|budget)$/.test(words[0])) add(words[0]);
  if (!seeds.size) throw new Error("Use a specific public search phrase.");
  return [...seeds.values()].slice(0, 10);
}

// Caption cues describe the wording we observed. They do not imply we watched the clip.
// A captured local-language cue can be reused instead of appending an English suffix.
const patterns = [
  ["tutorial", /\b(?:how[ -]?to|step[ -]?by[ -]?step|tutorials?)\b|(教程|教學|教学|作り方|만드는법|\bcara\b|\bcómo hacer\b)/u, "tutorial"],
  ["comparison", /\b(?:vs\.?|versus|compared?|comparison)\b|(对比|對比|比較|比べて|비교|\bbandingkan\b)/u, "comparison"],
  ["before and after", /\bbefore\s*(?:and|&|vs|\/)\s*after\b|(前后对比|前後對比|ビフォーアフター|\bantes y después\b)/u, "beforeandafter"],
  ["experiment", /\b(?:i tried|i tested|we tested|experiment|testing)\b|(实测|實測|試してみた|\bsaya cuba\b)/u, "test"],
  ["mistakes", /\b(?:mistakes?|stop doing|what not to do)\b|(误区|誤區|\berrores\b|\bkesilapan\b)/u, "mistakes"],
  ["tips", /\b(?:tips?|hacks?|tricks?)\b|(技巧|小窍门|コツ|\bconsejos\b|\bpetua\b)/u, "tips"],
  ["recipe", /\brecipes?\b|(食谱|食譜|做法|レシピ|레시피|\b(?:resep|resipi|resepi)\b|\brecetas?\b)/u, "recipe"],
  ["review", /\breviews?\b|(测评|評測|レビュー|리뷰|\bulasan\b|\breseña\b)/u, "review"],
  ["routine", /\broutines?\b|(日常|ルーティン|\brutina\b)/u, "routine"],
  ["challenge", /\bchallenges?\b|(挑战|挑戰|チャレンジ|\bcabaran\b)/u, "challenge"],
  ["ranking", /\b(?:top\s*\d+|rank(?:ing|ed)|tier list)\b|(排行|ランキング)/u, "ranking"],
  ["POV", /\bpov\b/u, "pov"],
];
const clean = (s) => lower(s).replace(/(?:[a-z]+:\/\/|www\.|@)\S+/g, " ");
function hashtags(text) {
  return new Set([...text.matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)].map((m) => m[1])
    .filter((tag) => safe(tag) && !noise.test(compact(tag)) && !spam.test(compact(tag))));
}
function cues(text, tags) {
  const result = new Map();
  for (const [label, re, suffix] of patterns) {
    const hit = re.exec(text);
    if (hit || [...tags].some((tag) => compact(tag).endsWith(suffix) || compact(tag).endsWith(suffix + "s"))) {
      result.set(label, compact(hit?.[1] ?? suffix));
    }
  }
  return result;
}

export function matchesFormat(caption, format) {
  const text = clean(caption), tags = hashtags(text);
  return format?.startsWith("#") ? [...tags].some((tag) => compact(tag) === compact(format)) : cues(text, tags).has(format);
}

// Require an on-topic caption and positive views. Known underperformers never
// become leads just because their creators have large audiences.
export function followUpTerms(topic, posts, searched = []) {
  if (!posts.length) return [];
  const base = clean(topic).replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  if (!safe(base)) return [];
  const used = new Set([base, ...searched.map(compact)]);
  const query = topicQueries([topic])[0];
  const seen = new Set(), leads = new Map(), byPlatform = new Map();
  for (const post of posts) {
    const id = postKey(post), creator = lower(post.creator), views = post.snap?.views;
    const text = clean(post.caption);
    if (!id || !creator || seen.has(id) || post.promoted || !Number.isFinite(views) || views <= 0 ||
        /\/photo\//.test(post.url) || ["image", "carousel", "photo"].includes(post.type) || spam.test(compact(text))) continue;
    const tags = hashtags(text);
    const alias = compact(post.matchedBy);
    if (!query.matches(text) && !(alias && used.has(alias) && compact(text).includes(alias)) &&
        ![...tags].some((tag) => compact(tag).startsWith(base))) continue;
    seen.add(id);
    const lift = post.baseline?.status === "ok" ? post.baseline.multiple : null;
    if (lift != null && (!Number.isFinite(lift) || lift <= 1)) continue;
    if (!byPlatform.has(post.platform)) byPlatform.set(post.platform, []);
    byPlatform.get(post.platform).push(views);
    function offer(tag, format, observed) {
      const key = compact(tag);
      if (!safe(tag) || used.has(key) || noise.test(key) || spam.test(key)) return;
      if (!leads.has(key)) leads.set(key, { tag, format, observed, creators: new Map() });
      const lead = leads.get(key);
      if (!observed) Object.assign(lead, { tag, format, observed });
      const previous = lead.creators.get(creator);
      if (!previous || (lift ?? 0) > (previous.lift ?? 0) || (lift === previous.lift && views > previous.views)) {
        lead.creators.set(creator, { creator, lift, views, platform: post.platform, url: post.url.split(/[?#]/)[0] });
      }
    }
    const formats = cues(text, tags);
    for (const [label, suffix] of formats) {
      if (!base.endsWith(suffix)) offer(base + suffix, label, false);
    }
    for (const tag of tags) {
      const key = compact(tag);
      if ([...formats.values()].includes(key) || /^(?:howto|tutorials?|hacks?|tricks?|top\d+|reviews?|diy|tips|lifestyle|love|funny|motivation|art|music|memes?|sponsored|ads?|scams?)$/.test(key)) continue;
      offer(tag, "#" + tag, true);
    }
  }

  const candidates = [];
  // For unbenchmarked posts keep the top half plus the middle rank, including ties.
  for (const views of byPlatform.values()) views.sort((a, b) => b - a);
  for (const { tag, format, creators, observed } of leads.values()) {
    const sources = [...creators.values()].filter((s) => {
      const ranked = byPlatform.get(s.platform);
      return s.lift || s.views >= ranked[Math.floor(ranked.length / 2)];
    })
      .sort((a, b) => (b.lift ?? 0) - (a.lift ?? 0) || b.views - a.views);
    const first = sources[0];
    const repeats = sources.length;
    if (!first || (repeats < 2 && (!compact(tag).includes(base) ||
        (!first.lift && first.views < byPlatform.get(first.platform)[0])))) continue;
    const cue = observed ? format : `“${format}” cues`;
    const evidence = first.lift ? `${Number(first.lift.toPrecision(3))}× usual views` : `${first.views.toLocaleString("en")} views`;
    const platform = first.platform === "tiktok" ? "TikTok" : "Instagram";
    const reason = `${repeats} ${repeats === 1 ? "creator" : "creators"} used ${cue}. One ${platform} post reached ${evidence}.`;
    const sourceUrls = sources.map((s) => s.url);
    candidates.push({ tag, format, reason, sourceUrls, observed, lifted: sources.filter((s) => s.lift).length, best: first.lift ?? 0 });
  }
  candidates.sort((a, b) => b.lifted - a.lifted || b.sourceUrls.length - a.sourceUrls.length || b.observed - a.observed || b.best - a.best);
  const result = [], counts = new Map();
  for (const { tag, format, reason, sourceUrls } of candidates) {
    if (sourceUrls.every((url) => counts.get(url) >= 2)) continue;
    result.push({ tag, format, reason, sourceUrls });
    for (const url of sourceUrls) counts.set(url, (counts.get(url) ?? 0) + 1);
    if (result.length === 4) break;
  }
  return result;
}
