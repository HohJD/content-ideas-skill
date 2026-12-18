# Content Ideas

**Give it a topic. Get a report of videos you could make.** Add a reference video if you want the ideas to follow a particular style.

## Try it

Select **Content Ideas** in your agent’s skill picker and type your topic.

> @Content Ideas · AI agents for small businesses

Or paste a video link or attach a clip alongside it.

> @Content Ideas · Quick lunches for university students. I like the overhead shots in this video. Give me ideas I can film in my kitchen.

That’s all you need to provide. In Codex you can also invoke the skill with `$content-ideas-skill`.

## What you get

One HTML report you can open in your browser.

- **What to film first** and why it’s a good fit.
- **Five original ideas** by default, each with an opening line and what to show on camera.
- **Popular posts** on TikTok and Instagram, with source links and available views, likes, saves and creator comparisons.
- **Reference style notes** when you share clips. See which details inspired the ideas and how to adapt them.

The skill searches public posts through [Context.dev](https://www.context.dev), checks relevant comments and Reddit questions, and uses those findings to shape the ideas. Post counts describe a sample. They cannot predict your chances of going viral.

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

Use Node.js 18.3 or newer. For live research, set `CONTEXT_DEV_API_KEY` in the environment that launches your agent. Keep your key out of chat and version control. Without a key, the skill can still make a creative report from your topic and available clips, with the research gap marked.

<details>
<summary>Reference videos, research limits and local setup</summary>

Share up to four full public TikTok or Instagram video links, or attach a local clip. When the media is accessible, the agent can inspect the video or sample frames with FFmpeg and ffprobe. The frame sampler supports short clips up to three minutes. The report labels observations based on frames, captions or your description. Attached files stay out of Context.dev queries.

[Context.dev requests](https://docs.context.dev/scrape/prebuilt-parsers) consume credits. Tell the agent if you want a lower request limit than the default of 48. A request can cost more than one credit. References, topic searches and optional media reads share the same limit. The report shows reported costs and gaps.

For a temporary key in a macOS zsh terminal, run the following and enter your key at the hidden prompt. Launch your agent from the same terminal so it inherits the variable.

```zsh
read -rs "CONTEXT_DEV_API_KEY?Context.dev API key: "
echo
export CONTEXT_DEV_API_KEY
```

The agent follows [SKILL.md](SKILL.md) to gather evidence, write original ideas and render the report. The Node helpers require no npm packages. Run `npm test` for offline checks.

</details>

[Try Vetaven](https://www.vetaven.com/#try) · [MIT license](LICENSE)
