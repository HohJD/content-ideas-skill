#!/usr/bin/env node
// Combine the agent's original ideas with the recorded evidence. No network access.
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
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

function postRow(post) {
  const { creator, baseline, views, likes, saves, postedAt, caption, platform: site } = post;
  const name = creator ? "@" + esc(creator) : "Open post";
  const lift = baseline?.status === "ok" && Number.isFinite(baseline.multiple)
    ? `<strong>${baseline.multiple.toFixed(2)}×</strong> usual views · ${n(baseline.comparators)} other videos` : "";
  const counters = [[views, "views"], [likes, "likes"], [saves, "saves"]]
    .filter(([value]) => Number.isFinite(value)).map(([value, name]) => `<span><b>${n(value)}</b> ${name}</span>`).join("");
  return `<article class="post" id="${post.id}" data-platform="${site === "tiktok" ? "tiktok" : "instagram"}">
    <div><div class="byline"><span class="tag">${post.id}</span> ${link(post.url, name)} <small>${platform(site)} · ${date(postedAt) || "Date unavailable"}</small></div>
    <p>${esc(caption?.slice(0, 180))}${caption?.length > 180 ? "…" : ""}</p></div>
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

export function buildReport(evidence, plan) {
  const data = evidence.research;
  const topic = text(plan.topic || evidence.topic, "topic");
  if (!Array.isArray(plan.ideas) || !plan.ideas.length) throw new Error("Include at least one original idea.");
  const excluded = new Set(plan.exclude ?? []);
  const posts = sources(data?.posts, "P").filter((p) => !excluded.has(p.id));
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
      <div><b>Why try it</b><p>${text(idea.why, "rationale")}</p>${cites}</div></div></article>`;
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
    FINDINGS: findings(data, posts),
    VOICES: section("What viewers asked or said", voiceRows),
    SOURCES: posts.length ? `<section id="posts"><div class="row"><h2>Popular posts in the sample</h2>${filters}</div>
      <p class="hint">Public counts at capture. Where available, “usual” means the median views of at least five other videos by that creator.</p>
      ${posts.map(postRow).join("")}
      <div class="pager" hidden><small role="status"></small><button type="button">Show more posts</button></div></section>` : "",
    SUMMARY: posts.length ? `${posts.length} source post${posts.length === 1 ? "" : "s"} · ${sites.map(platform).join(" + ")}` : data ? "No verified topic posts" : "Live research skipped",
    COVERAGE: coverage(data, missing),
    NOTE: esc(plan.note || ""),
  };
  return template.replace(/\{\{([A-Z]+)\}\}/g, (_, key) => fields[key] ?? "");
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [evidence, plan, output] = process.argv.slice(2);
    if (!output?.toLowerCase().endsWith(".html")) throw new Error("Usage: node scripts/report.mjs evidence.json ideas.json report.html");
    const read = (path) => JSON.parse(readFileSync(path, "utf8"));
    const html = buildReport(read(evidence), read(plan));
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, html);
    console.log(output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
