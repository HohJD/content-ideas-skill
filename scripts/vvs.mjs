#!/usr/bin/env node
import { parseArgs } from "node:util";
import { collectIdeaEvidence } from "./core.mjs";

const help = `Content Ideas Skill · Context.dev research for your next video

  node scripts/vvs.mjs "topic" ["@creator or public post URL"]
  node scripts/vvs.mjs compare "idea A" "idea B" ["idea C"]

Options
  --platform tiktok|instagram|both     Default both
  --like "@creator or post URL"        Use as inspiration only
  --max-calls N                        Maximum Context.dev requests (default 48)

Use short public search phrases. Set CONTEXT_DEV_API_KEY for live research.
The JSON reports relative evidence. The agent writes the hook and script.`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" }, platform: { type: "string", default: "both" },
      like: { type: "string" }, "max-calls": { type: "string", default: "48" },
    },
  });
  if (values.help || !process.argv.slice(2).length || positionals[0] === "help") return console.log(help);
  const compare = positionals[0] === "compare";
  if (compare || (positionals[0] === "ideas" && positionals.length > 1)) positionals.shift();
  const args = positionals.map((arg) => arg.trim());
  if (args.some((arg) => !arg || arg.startsWith("-")) || (compare ? args.length < 2 || args.length > 3 :
    !args.length || args.length > 2 || (args.length === 2 && values.like != null))) {
    throw new Error("Pass a topic and optional reference, or compare two or three ideas.");
  }
  const reference = (values.like ?? (compare ? "" : args[1]) ?? "").trim();
  const result = await collectIdeaEvidence(compare ? args : args[0], process.env.CONTEXT_DEV_API_KEY, reference,
    { platform: values.platform, maxCalls: Number(values["max-calls"]) });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error((error.code?.startsWith("ERR_PARSE_ARGS") ? "Invalid command options." : error.message) + " Run node scripts/vvs.mjs --help.");
  process.exitCode = 1;
});
