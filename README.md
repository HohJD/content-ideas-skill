# Content Ideas Skill

**Decide what to film next.** Give Codex or Claude Code your audience and a few ideas. The skill uses [Context.dev](https://www.context.dev) to compare public TikTok and Instagram videos, then turns the strongest idea into a hook and a short script.

## Try it in chat

Once the skill is installed, paste this prompt into Codex or Claude Code.

> Use Content Ideas Skill. I make TikToks for busy founders. Compare #aiagents and #aitools. Which should I film first? Show me how the videos performed against each creator’s usual views, link the examples, and write a 20-second script. Limit Context.dev research to 10 calls.

For a visual report, add this sentence.

> Turn the same research into a standalone HTML report. Let me switch between raw views and performance relative to each creator’s usual views. Link each source video.

You can also start with just a niche or a reference.

- **Find an idea** — “I make budget cooking videos for students with one pan. Research two angles on Instagram Reels and give me one recipe video to film tonight.”
- **Build on a reference** — “I teach beginner photography. Use this creator’s public posts as inspiration for a tutorial on shooting in low light. Give me an original hook and a shot list.” Include the profile URL.
- **Work offline** — “Use only my brief. Give me three ways to open a video about building my first app.”

## Install

Choose the command for your agent. If you already cloned the repo, you can point your agent to [SKILL.md](SKILL.md) in that folder.

**Codex**

```sh
git clone https://github.com/HohJD/content-ideas-skill.git ~/.codex/skills/content-ideas-skill
```

**Claude Code**

```sh
git clone https://github.com/HohJD/content-ideas-skill.git ~/.claude/skills/content-ideas-skill
```

Start a new chat and ask for **Content Ideas Skill**. You can get a creative recommendation from a brief alone.

### Enable live research

Install Node.js 18.3 or newer and set `CONTEXT_DEV_API_KEY` in your agent’s environment. Get a key from [Context.dev](https://www.context.dev). Keep it out of prompts and version control.

For a terminal session on macOS with zsh, enter the following commands. Paste your key at the hidden prompt, then launch your agent from that same terminal.

```zsh
read -rs "CONTEXT_DEV_API_KEY?Context.dev API key: "
echo
export CONTEXT_DEV_API_KEY
```

A desktop app opened separately may have a different environment. Without a key the helper returns `research: null` and makes no requests.

## Example comparison

A TikTok scan on 17 December 2026 found a different leader depending on how we measured performance.

| Topic | Creators compared | Median views | Median views relative to usual | Videos reaching 2× usual |
| --- | ---: | ---: | ---: | ---: |
| #aiagents | 3 | 34,100 | **9.28×** | 2 of 3 |
| #aitools | 3 | **46,600** | 1.83× | 1 of 3 |

**Film an AI agent demo first.** AI tools had higher raw views, but the agent videos more often outperformed their creators’ usual posts. One possible hook is “Would you trust an AI agent to quote a customer?” Show a pricing page set to annual billing, ask the agent for a monthly quote for five seats, then check the math on camera.

The scan used 10 calls and 10 credits for two hashtag feeds, six creator profiles and two comment threads. The call limit skipped Reddit. This small sample illustrates how to make a decision. Ranked feeds favor popular videos, and these results cannot predict the probability of going viral.

## Run the research helper directly

Run from the skill folder. The first command uses the exact inputs from the example. Live results change over time. The helper prints JSON with the evidence and comparison. Your agent writes the script or builds the report from that JSON.

```sh
node scripts/vvs.mjs compare "#aiagents" "#aitools" --platform tiktok --max-calls 10
node scripts/vvs.mjs compare "tofu meal prep" "chicken meal prep" --platform instagram
node scripts/vvs.mjs "budget skincare" --like "@creator"
```

| Option | What it does |
| --- | --- |
| `compare` | Checks two or three distinct search phrases or hashtags. Give each idea a specific angle. For a single idea, omit `compare`. |
| `--platform` | Selects `tiktok`, `instagram` or `both` (default). Each platform gets its own comparison. |
| `--like` | Adds a creator handle, profile URL or public post as inspiration. The original positional reference syntax also works. |
| `--max-calls` | Caps Context.dev requests at a positive integer. The default is 48. Calls and billed credits can differ. |

The helper reuses identical requests within a run. Check `research.credits`, `research.callsWithoutCreditReport`, `research.failed` and `research.skippedSources` for costs and gaps. Ask the agent to reuse existing research for follow-ups.

## How the ranking works

1. **Find comparable videos.** Each creator contributes at most one video per topic per platform. The comparison excludes posts matching multiple ideas, known promotions, photos and videos outside the 1–90 day window.
2. **Measure performance against the same creator.** For up to three creators per topic and platform, divide the video's views by the median views of at least five other eligible videos from that creator. Compare the median of those multiples across topics.
3. **Use a common measure.** When view baselines are sparse, try saves plus shares per 100 views on TikTok, then likes plus comments per 100 views on either platform. Rates require at least 500 views. Engagement alone cannot establish reach.
4. **Check the gap.** Every idea needs at least three creators with the same measure. A lead requires a positive median at least 20% above the runner-up. A smaller gap yields `close`, too little data yields `insufficient`, and opposing platform winners yield `split`. These thresholds are guidelines for deciding what to test.
5. **Write for the audience.** Viewer comments and Reddit discussions can suggest a question to answer. They do not affect the numerical ranking.

Run `npm test` offline. No package installation is required.

[Context.dev parser documentation](https://docs.context.dev/scrape/prebuilt-parsers) · [Try Vetaven](https://www.vetaven.com/#try) · [MIT license](LICENSE)
