#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { collectIdeaEvidence } from "./core.mjs";
import { videoReference } from "./links.mjs";

const help = `Content Ideas · Gather evidence for one topic

  node scripts/vvs.mjs "topic" [reference-url ...] [--out evidence.json]

Options
  --tags tag1,tag2                     Up to ten search terms for one topic
  --platform tiktok|instagram|both      Default both
  --media-dir DIR                      Save references and up to 16 public clips for opening review
  --max-calls N                        Optional request limit, uncapped by default

Set CONTEXT_DEV_API_KEY for live research. To get a finished report in
chat, select Content Ideas and give it your topic and optional clips.`;

function videoWriter(dir, files) {
  return async ({ url, buf, type }) => {
    if (!buf?.length || buf.length > 50 * 1024 * 1024) return false;
    const mp4 = buf.toString("ascii", 4, 8) === "ftyp";
    const webm = buf.subarray(0, 4).toString("hex") === "1a45dfa3";
    if ((!mp4 && !webm) || (type && !/^(video\/|application\/octet-stream)/i.test(type))) return false;
    const file = join(dir, `clip-${files.size + 1}.${mp4 ? "mp4" : "webm"}`);
    files.set(url, file);
    try {
      await writeFile(file, buf, { flag: "wx", mode: 0o600 });
      return true;
    } catch {
      files.delete(url);
      return false;
    }
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" }, platform: { type: "string", default: "both" },
      like: { type: "string" }, tags: { type: "string" }, out: { type: "string" },
      "media-dir": { type: "string" }, "max-calls": { type: "string" },
    },
  });
  if (values.help || !process.argv.slice(2).length || positionals[0] === "help") return console.log(help);
  // Keep older callers working without exposing extra modes in the skill.
  const compare = positionals[0] === "compare";
  if (compare || (positionals[0] === "ideas" && positionals.length > 1)) positionals.shift();
  const args = positionals.map((arg) => arg.trim());
  if (!args.length || args.some((arg) => !arg || arg.startsWith("-")) ||
      (compare && (args.length < 2 || args.length > 3))) throw new Error("Give a topic and optional public video links.");
  const refs = [...(compare ? [] : args.slice(1)), values.like].filter(Boolean);
  if (refs.some((ref) => !/^(?:https?:\/\/|@)/i.test(ref))) throw new Error("Use public links for references. Inspect attached files locally.");
  const tags = values.tags?.split(",").map((tag) => tag.trim()).filter(Boolean);
  const files = new Map();
  if (values.out) await mkdir(dirname(values.out), { recursive: true, mode: 0o700 });
  if (values["media-dir"]) await mkdir(values["media-dir"], { recursive: true, mode: 0o700 });
  const writer = values["media-dir"] ? videoWriter(values["media-dir"], files) : undefined;
  const result = await collectIdeaEvidence(compare ? args : args[0], process.env.CONTEXT_DEV_API_KEY, refs.join(" "),
    { platform: values.platform, maxCalls: values["max-calls"] === undefined ? undefined : Number(values["max-calls"]), tags,
      onReferenceVideo: writer, onOpeningVideo: writer });
  if (!compare) {
    const data = result.research;
    for (const [field, prefix] of [["posts", "P"], ["referencePosts", "R"], ["comments", "C"], ["discussions", "D"], ["redditReplies", "A"]]) {
      (data?.[field] ?? []).forEach((row, i) => { row.id = prefix + (i + 1); });
    }
    for (const post of [...(data?.referencePosts ?? []), ...(data?.posts ?? [])]) {
      if (files.has(post.url)) post.localClip = files.get(post.url);
    }
    if (!data && refs.length) {
      result.references = refs.map((url) => videoReference(url)?.url).filter(Boolean);
    }
  }
  const json = JSON.stringify(result, null, 2);
  if (values.out) await writeFile(values.out, json + "\n", { mode: 0o600 });
  else console.log(json);
}

main().catch((error) => {
  console.error((error.code?.startsWith("ERR_PARSE_ARGS") ? "Invalid command options." : error.message) + " Run node scripts/vvs.mjs --help.");
  process.exitCode = 1;
});
