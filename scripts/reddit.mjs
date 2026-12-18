// Keep the creator's query in its original language; change the ranking and date range.
const searches = [["relevance", "year"], ["comments", "year"], ["top", "month"], ["new", "month"], ["hot", "week"]];
const list = (value) => Array.isArray(value) ? value : [];
const score = (value) => Number.isFinite(value) ? value : 0;
const key = (text) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const question = /[?？؟]+$/u;

// Never forward the search result's raw URL, slug, tracking parameters or link_url.
function threadLink(raw) {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const link = new URL(raw);
    if (!["http:", "https:"].includes(link.protocol) || link.username || link.password || link.port ||
        !/^(?:(?:www|old|new|m|np)\.)?reddit\.com$/.test(link.hostname)) return null;
    const path = link.pathname.match(/^\/r\/([a-z0-9_]{1,21})\/comments\/([a-z0-9]{1,20})(?:\/[^/]+(?:\/([a-z0-9]{1,20}))?)?\/?$/i);
    if (!path) return null;
    const id = path[2].toLowerCase();
    return { id, url: "https://www.reddit.com/r/" + path[1] + "/comments/" + id, reply: path[3]?.toLowerCase() };
  } catch { return null; }
}

// Return short public excerpts, excluding contact details, pasted links, code and instructions.
function excerpt(raw) {
  if (typeof raw !== "string") return "";
  const text = raw.slice(0, 2000).replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  if (/^\[(?:removed|deleted)\]$/i.test(text) || /@|https?:|www\.|:\/\/|\]\(|[<>\x60]|(?:^|\s)\/?u\/|\d(?:[ ().+-]*\d){8}/i.test(text)) return "";
  if (/\b[\w-]+\.[a-z]{2,}(?:[\/?#]|\s|$)|\$\(|\b(?:bash|zsh|sh|node|python3?|rm|chmod)\s+-/iu.test(text)) return "";
  if (/\b(?:javascript:|data:|curl |wget |sudo |powershell |api[_ -]?key|password|bearer |ignore (?:all |the )?(?:previous|prior) instructions)/i.test(text)) return "";
  return text;
}

function threadQuestions(thread, comments, matches) {
  // Walk nested replies even when a parent is deleted. Bound malformed or cyclic trees.
  const queue = list(comments).slice(0, 1000), candidates = [];
  for (const node of queue) {
    if (!node || typeof node !== "object") continue;
    queue.push(...list(node.replies).slice(0, 1000 - queue.length));
    const link = threadLink(node.url);
    if (link && link.id !== thread.id) continue;
    const url = link?.reply ? thread.url + "/_/" + link.reply : thread.url;
    const sentences = excerpt(node.body).split(/(?<=[.!?؟])\s+|(?<=[。！？])/u);
    for (const sentence of sentences) {
      const text = sentence.trim();
      if (!question.test(text) || text.length > 240 || key(text).length < (/\p{Script=Han}/u.test(text) ? 3 : 5)) continue;
      candidates.push({ text, url, direct: !!matches(text), linked: !!link?.reply, score: score(node.score) });
    }
  }
  return candidates.sort((a, b) => b.direct - a.direct || b.linked - a.linked || b.score - a.score);
}

async function attempt(read) {
  try { return await read(); } catch { return null; }
}

export async function researchReddit(C, topic, matches, options = {}) {
  const pages = await Promise.all(searches.map(([sort, time]) => attempt(() => C.reddit(topic, 20, sort, time))));
  const terms = topic.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const threads = new Map();
  for (const page of pages) {
    for (const item of list(page).slice(0, 20)) {
      const link = threadLink(item?.url);
      const title = excerpt(item?.title);
      if (!link || !title || title.length > 300) continue;
      const direct = !!matches(title + " " + excerpt(item.body));
      // A broader question can inform the brief when exact results are empty, but gets no deep read.
      const words = new Set(title.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu));
      if (!direct && !(terms.length > 1 && question.test(title) && terms.some((t) => t.length >= 4 && words.has(t)))) continue;
      const candidate = { ...link, direct, text: title, comments: score(item.comments), score: score(item.score) };
      const previous = threads.get(link.id);
      if (!previous || direct > previous.direct || (direct === previous.direct && candidate.comments > previous.comments)) {
        threads.set(link.id, candidate);
      }
    }
  }
  const ranked = [...threads.values()].sort((a, b) => b.comments - a.comments || b.score - a.score);
  const selected = ranked.filter((item) => item.direct).slice(0, 10);
  const titles = selected.length || options.allowRelated === false ? selected : ranked.slice(0, 3);
  const discussions = titles.map(({ text, url }) => ({ text, url }));
  const reads = await Promise.all(selected.map(({ url }) => attempt(() => C.redditPost(url))));
  const seen = new Set(discussions.map(({ text }) => key(text)));
  const redditReplies = [];
  let redditThreadsRead = 0;
  reads.forEach((data, index) => {
    const thread = selected[index];
    if (!data?.post || typeof data.post !== "object" || Array.isArray(data.post)) return;
    if (data.post.url && threadLink(data.post.url)?.id !== thread.id) return;
    redditThreadsRead++;
    let kept = 0;
    for (const { text, url } of threadQuestions(thread, data.comments, matches)) {
      const id = key(text);
      if (seen.has(id)) continue;
      seen.add(id);
      redditReplies.push({ text, url });
      if (++kept === 3) break;
    }
  });
  return { discussions, redditReplies, redditThreadsRead };
}
