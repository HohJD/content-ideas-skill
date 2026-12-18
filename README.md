# Content Ideas

**Give it a topic. Get a report of videos you could make.** Add a reference video if you want the ideas to follow a particular style.

## Try it

Select **Content Ideas** in your agent’s skill picker and type your topic.

> @Content Ideas · AI agents for small businesses

Or paste a video link or attach a clip alongside it.

> @Content Ideas · Quick lunches for university students. I like the overhead shots in this video. Give me ideas I can film in my kitchen.

That’s all you need to provide. In Codex you can also invoke the skill with `$content-ideas-skill`.

**Live research uses your own Context.dev API key and credits.** Deep research and automatic follow-ups are on by default. The skill has no default request cap, so a broad topic can use more than 100 calls. To set your own limit, add “Use at most 20 Context.dev calls” to your prompt.

## What you get

One HTML report you can open in your browser.

- **What to film first** and why it’s a good fit.
- **Five original ideas** by default, each with an opening line and what to show on camera.
- **Popular posts** on TikTok and Instagram, with source links and available views, likes, saves and creator comparisons.
- **Follow-up findings** showing which posts prompted more searches, what other creators tried and how those posts performed.
- **Reference style notes** when you share clips. See which details inspired the ideas and how to adapt them.

## How deep research works

The agent picks search terms for your topic. [Context.dev](https://www.context.dev) supplies public posts, creator histories and audience discussions. For a topic like student lunches, a popular meal-prep tutorial might prompt a second search for tutorials by other creators. The report shows how many beat their usual views, including cases where the pattern didn’t hold up.

| Research step | What the skill looks for |
| --- | --- |
| Find popular videos | Usually 8–10 relevant search terms and up to 56 initial posts across TikTok and Instagram |
| Check creator histories | Up to 30 initial profiles, comparing views with the median of at least five other videos where available |
| Follow promising leads | Up to two rounds, two leads per round and six new posts per lead, with additional creator checks |
| Find audience questions | Up to 15 TikTok comment threads from discovered posts, available Instagram comments, five Reddit searches and up to ten Reddit discussions including replies |

The skill stops following a lead when it runs out of new, relevant examples. Smaller topics may yield fewer sources. Ranked feeds favor popular posts, so these comparisons can help you choose what to film, but they can’t predict your odds of going viral.

## Install

Choose the command for your agent, then start a new chat.

**Codex**

```sh
git clone https://github.com/HohJD/content-ideas-skill.git ~/.codex/skills/content-ideas-skill
```

**Claude Code**

```sh
git clone https://github.com/HohJD/content-ideas-skill.git ~/.claude/skills/content-ideas-skill
```

Use Node.js 18.3 or newer. Each person sets their own `CONTEXT_DEV_API_KEY` in the environment that launches their agent. The repo includes no shared key or credits. Keep your key out of chat and version control. Without a key, the skill can still make a creative report from your topic and available clips, with the research gap marked.

<details>
<summary>Reference videos, research limits and local setup</summary>

Share up to four full public TikTok or Instagram video links, or attach a local clip. When the media is accessible, the agent can inspect the video or sample frames with FFmpeg and ffprobe. The frame sampler supports short clips up to three minutes. The report labels observations based on frames, captions or your description. Attached files stay out of Context.dev queries.

The optional `--max-calls 20` flag sets one request limit for the entire run, including reference lookups, clip reads, searches, follow-ups and discussions. A low limit can leave some steps incomplete. [Credit costs](https://docs.context.dev/account/credits) can vary by request. The report lists calls, reported credits and any gaps. Editing a report from saved evidence requires no further requests.

For a temporary key in a macOS zsh terminal, run the following and enter your key at the hidden prompt. Launch your agent from the same terminal so it inherits the variable.

```zsh
read -rs "CONTEXT_DEV_API_KEY?Context.dev API key: "
echo
export CONTEXT_DEV_API_KEY
```

The agent follows [SKILL.md](SKILL.md) to gather evidence, write original ideas and render the report. The Node helpers require no npm packages. Run `npm test` for offline checks.

</details>

[Try Vetaven](https://www.vetaven.com/#try) · [MIT license](LICENSE)
