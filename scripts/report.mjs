#!/usr/bin/env node
// Combine the agent's original ideas with the recorded evidence. No network access.
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { analyzeOpenings, tierLabel } from "./openings.mjs";
import { videoReference } from "./links.mjs";

const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);
const text = (value, field) => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing ${field}.`);
  return esc(value.trim());
};
const n = (value) => Number.isFinite(value) ? value.toLocaleString("en-US") : "—";
const date = (value) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString("en-GB",
  { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
const platform = (name) => name === "tiktok" ? "TikTok" : "Instagram";
const sources = (items, prefix) => (items ?? []).map((row, i) => ({ ...row, id: prefix + (i + 1) }));
const cite = (id) => `<a class="cite" href="#${id}">${id} ↓</a>`;
const voiceLabels = { C: "Comment on source post", D: "Reddit discussion", A: "Reddit reply" };

function link(raw, label, reddit = false) {
  let url = reddit ? null : videoReference(raw)?.url;
  if (reddit) {
    try {
      const u = new URL(raw);
      if (u.protocol === "https:" && /^(www\.)?reddit\.com$/.test(u.hostname) && !u.username && !u.password && !u.port &&
          /^\/(?:r\/\w+\/)?comments\/[a-z0-9]+(?:\/[^/]+(?:\/[a-z0-9]+)?)?\/?$/i.test(u.pathname)) {
        url = u.origin + u.pathname;
      }
    } catch {}
  }
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>` : label;
}

const channelLabel = { spoken: "Spoken opening", text: "On-screen text", visual: "Opening shot", caption: "Caption only" };

function history(post, note) {
  const { matched, followers } = post;
  const detail = note ? `<p class="observation"><b>${channelLabel[note.channel]} · ${n(note.at)}s</b>
    (${note.basis === "frames" ? "frames" : "video"}) · ${esc(note.observation)}</p>` : "";
  if (!matched) return detail;
  const reach = Number.isSafeInteger(followers) ? n(followers) + " followers" : "Followers unknown";
  const result = matched.status === "ok" && Number.isFinite(matched.multiple)
    ? matched.multiple.toFixed(2) + "× similar videos" : "No reliable match";
  const controls = (matched.controls ?? []).map((c) => link(c.url, n(c.views) + " views · " + n(c.seconds) + "s · " + date(c.postedAt))).join("<br>");
  return detail + `<details><summary>${reach} · ${result}</summary><small>${esc(matched.reason)}
    ${controls ? "<br>" + controls : ""}</small></details>`;
}

function openingFindings(checks, posts) {
  const { observations, selected, saved, groups } = checks;
  const known = posts.filter((p) => Number.isSafeInteger(p.followers)).length;
  const observed = groups.filter((g) => g.channel !== "caption");
  const captions = groups.filter((g) => g.channel === "caption");
  const statuses = { promising: "Promising", weak: "Weak", mixed: "Mixed", insufficient: "Too little evidence" };
  const rows = observed.map((group, index) => {
    const { platform: site, channel, pattern, tiers, target, supplied, takeaway } = group;
    const grid = tiers.map((row) => {
      const seen = row.measured >= 3 && Number.isFinite(row.medianMultiple);
      const summary = seen ? `${row.medianMultiple.toFixed(2)}× median · ${row.above} strong · ${row.below} weak` : "";
      return `<div class="tier"><div><b>${tierLabel[row.tier]}</b><small>${row.measured} of ${row.total} measured</small></div>
        <div><strong class="${row.status}">${statuses[row.status]}</strong><small>${row.incomplete ? "Opening review incomplete" : summary}</small></div>
        <div class="matches">${row.ids.map(cite).join("")}</div></div>`;
    }).join("");
    return `<article id="comparison-${index + 1}" class="comparison">
      <div class="byline"><span class="tag">${platform(site)}</span> ${channelLabel[channel]}</div>
      <h3>${esc(pattern)}</h3><p><b>${supplied ? "Your group" : "Default group"} · ${tierLabel[target]} followers</b><br>${esc(takeaway)}</p>
      ${grid}</article>`;
  }).join("");
  const lines = captions.map((g) => `<div class="matches">${platform(g.platform)} · “${esc(g.pattern)}” ${g.ids.map(cite).join("")}</div>`).join("");
  return `<section class="notes checks"><h2>How openings performed by account size</h2>
    <p class="hint">${known} of ${posts.length} posts with follower counts · ${selected} clips selected · ${saved} saved · ${observations.length} reviewed</p>
    ${rows || "<p>No opening was verified across multiple eligible creators on the same platform. Treat these hooks as ideas to test.</p>"}
    ${lines ? '<details><summary>Repeated caption wording · ' + captions.length + '</summary><p class="hint">Matching text alone cannot establish what viewers saw or heard.</p>' + lines + '</details>' : ""}
    <details><summary>How to read the comparisons</summary>
      <p>Each creator counts once per platform. Follower bands use public counts at research time. When the creator asking for ideas gives no size, the report checks accounts under 10K as a cautious starting point.</p>
      <p>We divide a post’s views by that creator’s median for at least five other videos. A second check uses at least three videos of similar age and length on the same topic. Each median must reach 100 views. A strong result reaches 1.25× on both checks. A weak result reaches 0.80× or less on both. The displayed median uses the second check.</p>
      <p>A directional result needs three measured creators, coverage of at least two thirds of that group and two-thirds agreement after removing a supporting creator. Ranked feeds, production, timing and existing audiences can still affect views. Public counts cannot isolate the opening’s effect or show retention.</p>
    </details></section>`;
}

function ideaCheck(idea, ids, checks) {
  let result = "";
  if (idea.openingSource != null) {
    const id = idea.openingSource;
    if (!ids.includes(id) || !checks.observations.some((o) => o.source === id)) {
      throw new Error("An opening source needs a citation and a reviewed clip.");
    }
    const groups = checks.groups.filter((g) => g.channel !== "caption");
    const index = groups.findIndex((g) => g.ids.includes(id));
    const group = groups[index];
    result = group ? `<p><a href="#comparison-${index + 1}">${platform(group.platform)} · ${tierLabel[group.target]} followers</a> · ${esc(group.takeaway)}</p>`
      : "<p>Only one observed example. Test this opening before adopting it.</p>";
  }
  if (idea.alternateHook) result += `<p><b>Second opening to test</b>“${text(idea.alternateHook, "second opening")}”</p>`;
  return result ? '<div class="idea-check">' + result + '</div>' : "";
}

function postRow(post, note) {
  const { creator, baseline, views, likes, saves, postedAt, caption, platform: site } = post;
  const name = creator ? "@" + esc(creator) : "Open post";
  const lift = baseline?.status === "ok" && Number.isFinite(baseline.multiple)
    ? `<strong>${baseline.multiple.toFixed(2)}×</strong> usual views · ${n(baseline.comparators)} other videos` : "";
  const counters = [[views, "views"], [likes, "likes"], [saves, "saves"]]
    .filter(([value]) => Number.isFinite(value)).map(([value, name]) => `<span><b>${n(value)}</b> ${name}</span>`).join("");
  return `<article class="post" id="${post.id}" data-platform="${site === "tiktok" ? "tiktok" : "instagram"}">
    <div><div class="byline"><span class="tag">${post.id}</span> ${link(post.url, name)} <small>${platform(site)} · ${date(postedAt) || "Date unavailable"}</small></div>
    <p>${esc(caption?.slice(0, 180))}${caption?.length > 180 ? "…" : ""}</p>${history(post, note)}</div>
    <div class="numbers"><div>${counters || "Counters unavailable"}</div>${lift ? `<small>${lift}</small>` : ""}</div>
  </article>`;
}

function styles(refs, observations) {
  const types = { video: "Video reviewed", frames: "Sampled frames", caption: "Caption only", brief: "Your description", unavailable: "Unavailable" };
  const notes = observations ?? [];
  for (const note of notes) {
    if (!Object.hasOwn(types, note.basis)) throw new Error("Choose a reference basis from video, frames, caption, brief or unavailable.");
    if (note.source && !refs.some((r) => r.id === note.source)) throw new Error(`Unknown reference ${note.source}.`);
  }
  const linked = refs.map((ref) => {
    const note = notes.find((r) => r.source === ref.id);
    const label = ref.creator ? "@" + esc(ref.creator) : platform(ref.platform) + " post";
    return { note, label: link(ref.url, label), id: ref.id };
  });
  const local = notes.filter((r) => !r.source).map((note, i) =>
    ({ note, label: text(note.label, "reference label"), id: "V" + (i + 1) }));
  return [...linked, ...local].map(({ note, label, id }) => {
    const body = note && note.basis !== "unavailable"
      ? `<p>${text(note.observation, "style observation")}</p><p><b>Try this</b> · ${text(note.adapt, "style adaptation")}</p>`
      : "<p>Style could not be verified for this reference.</p>";
    return `<article id="${id}"><div class="byline"><span class="tag">${id}</span> ${label}<small>${types[note?.basis ?? "unavailable"]}</small></div>${body}</article>`;
  }).join("");
}

function coverage(data, missing) {
  const notes = [];
  if (!data) notes.push("No live research. These ideas come from the brief and any available references.");
  else {
    const partial = data.callsWithoutCreditReport ? " (partial)" : "";
    notes.push(`Context.dev · ${n(data.calls)} calls · ${n(data.credits)} reported credits${partial}.`);
    if (data.failed?.length) notes.push(`${data.failed.length} requests failed.`);
    if (data.skippedByLimit) notes.push(`${n(data.skippedByLimit)} requests skipped at the call limit.`);
  }
  if (missing) notes.push(`${missing} reference link${missing === 1 ? "" : "s"} unavailable.`);
  return notes.join(" ");
}

function findings(data, posts) {
  const scope = [["keywords", "keyword"], ["profiles", "creator profile"], ["commentThreads", "TikTok comment thread"],
    ["redditSearches", "Reddit search", "Reddit searches"], ["redditThreads", "Reddit thread"]]
    .map(([key, label, plural = label + "s"]) => {
      const count = data?.coverage?.[key];
      return Number.isFinite(count) ? `${n(count)} ${count === 1 ? label : plural}` : "";
    }).filter(Boolean).join(" · ");
  const searches = data?.followUps ?? [];
  if (!scope && !searches.length) return "";

  // Resolve only kept posts, including when a source was saved with tracking parameters.
  const byUrl = new Map(posts.map((post) => [videoReference(post.url)?.url, post.id]));
  const links = (urls) => (urls ?? []).map(videoReference).filter(Boolean);
  const ids = (links) => links.map(({ url }) => byUrl.get(url)).filter(Boolean);
  const rows = searches.map(({ round, tag, reason, format, sourceUrls, newUrls, results, completed }) => {
    const seeds = ids(links(sourceUrls));
    const rationale = seeds.length < (sourceUrls?.length ?? 0) ? "Some source posts were filtered out." : reason;
    const urls = completed === false ? [] : links(newUrls);
    const fresh = ids(urls);
    const sites = new Set(urls.map((link) => link.platform));
    if (urls.length) for (const result of results ?? []) sites.add(result.platform);
    const comparisons = [...sites].map((site) => {
      const sample = urls.filter((link) => link.platform === site);
      const result = results?.find((r) => r.platform === site);
      const { measured, aboveUsual, medianMultiple } = result ?? {};
      let summary = sample.length ? "Too few creator comparisons." : "No new matches in this report.";
      if (sample.some(({ url }) => !byUrl.has(url))) {
        summary = "Comparison omitted after filtering.";
      } else if (Number.isInteger(measured) && measured >= 2 && measured <= sample.length &&
          Number.isInteger(aboveUsual) && aboveUsual >= 0 && aboveUsual <= measured) {
        summary = `${n(aboveUsual)} of ${n(measured)} above usual views`;
        if (Number.isFinite(medianMultiple)) summary += ` · ${medianMultiple.toFixed(2)}× median`;
      }
      return `<small>${platform(site)} · ${summary}</small>`;
    }).join("");
    const outcome = completed === false ? "Search unavailable" :
      fresh.length ? `${n(fresh.length)} new match${fresh.length === 1 ? "" : "es"}` : "No new matches in this report";
    return `<article class="finding">
      <div><div class="byline"><span class="tag">Round ${n(round)}</span><b>${esc(tag)}</b></div>
      <p>${esc(rationale)}</p>${seeds.length ? `<div class="matches">From ${seeds.map(cite).join("")}</div>` : ""}</div>
      <div>Caption cue · <b>${esc(format)}</b><div class="matches">${outcome} ${fresh.map(cite).join("")}</div>${comparisons}</div>
    </article>`;
  }).join("");
  return `<section class="notes"><h2>${rows ? "Follow-up searches" : "Research coverage"}</h2>
    ${scope ? `<p class="hint">Across all searches · ${scope}</p>` : ""}
    ${rows ? `<p class="hint">New matches share caption wording or a hashtag across different creators. When possible, we compare each post with its creator’s usual views. Ranked feeds favour hits, so this sample can’t predict viral odds.</p>${rows}` : ""}
  </section>`;
}

export function buildReport(evidence, plan, review = {}) {
  const data = evidence.research;
  const topic = text(plan.topic || evidence.topic, "topic");
  if (!Array.isArray(plan.ideas) || !plan.ideas.length) throw new Error("Include at least one original idea.");
  const excluded = new Set([...(plan.exclude ?? []), ...(review.exclude ?? [])]);
  const all = sources(data?.posts, "P");
  const posts = all.filter((p) => !excluded.has(p.id));
  const checks = analyzeOpenings(all, { ...review, exclude: [...excluded] });
  const notes = new Map(checks.observations.map((row) => [row.source, row]));
  const refs = sources(data?.referencePosts, "R");
  const voices = [...sources(data?.comments, "C"), ...sources(data?.discussions, "D"), ...sources(data?.redditReplies, "A")];
  const rows = new Map([...posts, ...refs, ...voices].map((p) => [p.id, p]));
  const used = new Set();
  const ideas = plan.ideas.map((idea, i) => {
    const ids = [...new Set(idea.sources ?? [])];
    if (posts.length && !ids.some((id) => posts.some((p) => p.id === id))) {
      throw new Error(`Idea ${i + 1} needs an on-topic post source.`);
    }
    const cites = ids.map((id) => {
      if (!rows.has(id)) throw new Error(`Unknown source ${id} in idea ${i + 1}.`);
      used.add(id);
      return cite(id);
    }).join("");
    const number = String(i + 1).padStart(2, "0");
    return `<article class="idea${i ? "" : " lead"}">
      <div class="eyebrow"><span>${number}</span>${i ? "Idea" : "Film this first"}</div>
      <h2>${text(idea.title, "idea title")}</h2>
      <blockquote>“${text(idea.hook, "hook")}”</blockquote>
      <div class="brief"><div><b>What to film</b><p>${text(idea.shoot, "filming direction")}</p></div>
      <div><b>Why try it</b><p>${text(idea.why, "rationale")}</p>${cites}</div></div>${ideaCheck(idea, ids, checks)}</article>`;
  }).join("");
  const voiceRows = voices.filter((v) => used.has(v.id)).map((v) =>
    `<article id="${v.id}"><div class="byline"><span class="tag">${v.id}</span> ${link(v.url, voiceLabels[v.id[0]], !v.id.startsWith("C"))}</div><p>“${esc(v.text)}”</p></article>`).join("");
  const refRows = styles(refs, plan.references);
  const missing = data?.unfetchedReferences?.length ?? evidence.references?.length ?? 0;
  const sites = [...new Set(posts.map((p) => p.platform))];
  const filters = sites.length > 1 ? `<div class="filters"><button data-site="all" aria-pressed="true">All</button><button data-site="tiktok" aria-pressed="false">TikTok</button><button data-site="instagram" aria-pressed="false">Instagram</button></div>` : "";
  const section = (title, html) => html ? `<section class="notes"><h2>${title}</h2>${html}</section>` : "";
  const fields = {
    TOPIC: topic, DATE: date(data?.capturedAt) || "Creative draft",
    COUNT: plan.ideas.length + (plan.ideas.length === 1 ? " idea" : " ideas"),
    DESC: text(plan.intro, "short recommendation"), IDEAS: ideas,
    REFERENCES: section("Style from your references", refRows),
    CHECKS: posts.length && (data?.openingCoverage || checks.observations.length) ? openingFindings(checks, posts) : "",
    TEST: plan.ideas.some((i) => i.alternateHook) ? section("Test the first three seconds",
      "<p>Keep the rest of the video, cover and audience the same. Use a randomized split if available. Compare the share of starts still watching at three seconds over the same time window, then check completion. Two separate organic posts can give a clue, but timing and distribution can change the result.</p>") : "",
    FINDINGS: findings(data, posts),
    VOICES: section("What viewers asked or said", voiceRows),
    SOURCES: posts.length ? `<section id="posts"><div class="row"><h2>Posts in the sample</h2>${filters}</div>
      <p class="hint">Public counts at capture. Where available, “usual” means the median views of at least five other videos by that creator.</p>
      ${posts.map((post) => postRow(post, notes.get(post.id))).join("")}
      <div class="pager" hidden><small role="status"></small><button type="button">Show more posts</button></div></section>` : "",
    SUMMARY: posts.length ? `${posts.length} source post${posts.length === 1 ? "" : "s"} · ${sites.map(platform).join(" + ")}` : data ? "No verified topic posts" : "Live research skipped",
    COVERAGE: coverage(data, missing),
    NOTE: esc(plan.note || ""),
  };
  return template.replace(/\{\{([A-Z]+)\}\}/g, (_, key) => fields[key] ?? "");
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [evidence, plan, output, review] = process.argv.slice(2);
    if (!output?.toLowerCase().endsWith(".html")) throw new Error("Usage: node scripts/report.mjs evidence.json ideas.json report.html [review.json]");
    const read = (path) => JSON.parse(readFileSync(path, "utf8"));
    const html = buildReport(read(evidence), read(plan), review ? read(review) : {});
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, html);
    console.log(output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
