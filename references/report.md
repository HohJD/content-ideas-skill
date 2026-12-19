# Writing the report

## Record openings before looking at results

Write `work/review.json` using the private clip IDs from the first run of `openings.mjs`. This example is illustrative.

```json
{
  "openings": [
    {
      "clip": "M1",
      "basis": "frames",
      "channel": "visual",
      "at": 0.3,
      "pattern": "Turn a sealed lunch jar upside down over a towel",
      "observation": "A hand flips the closed jar above a white towel."
    }
  ]
}
```

Use `video` or `frames` as the basis. The channel can be `visual`, `text` (on-screen) or `spoken` (audio required). Use the earliest observed timestamp in seconds from 0 through 3. Record the main opening once per clip. Use identical pattern labels only for the same concrete device or wording. Avoid umbrella labels like “tutorial”. Note unreadable media in the report and leave it out of the observations. A skipped clip blocks a directional verdict for its group. Never fill a gap from a caption.

If the user volunteers their current size, add a top-level field such as `"targetFollowers": {"tiktok": 2400}` in this private file. Omit unknown platforms. Use `"exclude": ["P3"]` for an irrelevant or duplicate source after the IDs are joined. Keep weaker results. Recompute the comparison with the final exclusions before writing the recommendation.

## Write the ideas

The renderer adds public metrics, source links, comparisons, research date and credit disclosure. Write creative content in plain text. Replace the illustrative text and IDs below with actual findings.

```json
{
  "topic": "Easy lunches for commuters",
  "intro": "Start with a leak test. It gives viewers a reason to watch the full lunch build.",
  "ideas": [
    {
      "title": "The upside-down lunch test",
      "hook": "Would you put this next to your laptop?",
      "alternateHook": "This towel will show the first drop.",
      "shoot": "Open on a sealed jar held over a clean towel. Rewind to show the layers, then turn it over again and lift the towel to reveal the result.",
      "why": "The popular lunch demo shows how to pack a jar. A viewer asked about leaks. This version tests that concern using the reference’s result-first opening.",
      "sources": ["P1", "C2", "R1"]
    }
  ],
  "references": [
    {
      "source": "R1",
      "basis": "frames",
      "observation": "The finished dish fills the first frame. An overhead ingredient layout follows.",
      "adapt": "Open on the upside-down jar before showing what went inside."
    }
  ]
}
```

- Lead with the idea to film first. Include an `alternateHook` on the lead idea that changes only the opening for a fair test. Give the other ideas distinct concepts. Write hooks without surrounding quotation marks. Show a real result or a test to run. Do not invent outcomes.
- When an idea adapts an observed opening from a discovered post, set its `openingSource` to a cited P ID with a reviewed clip. This links the idea to the relevant comparison. When the comparison is weak, explain the change you made. A new line is always a proposal. Omit this field for pure caption inspiration or reference-only adaptations.
- `P` means a discovered post, `R` a reference post, `C` a social comment, `D` a Reddit discussion and `A` a Reddit reply. Use exact IDs from the evidence. Cite at least one matching P per idea when topic posts exist. Cite C, D or A only when it directly informs the idea. The report quotes those audience sources. Keep private or sensitive comments out.
- The renderer summarizes follow-up searches automatically. When a recurring pattern informs an idea, cite the original post and a relevant P from `newUrls`. Mention mixed results or small samples in the rationale when they affect the recommendation. Compare views within each platform and avoid claims about unseen footage.
- Use optional top-level `exclude` (e.g. `["P3", "P6"]`) to drop off-topic posts. The remaining IDs do not change. With no suitable evidence, use empty source arrays and describe the ideas as suggestions.
- Omit `references` without clips. For public references, use the matching `source` ID. For attachments, use a neutral `label` like `Clip 1` in place of `source` and describe the adaptation in the idea itself. Never include a file path. Set `basis` to `video`, `frames`, `caption`, `brief` or `unavailable`. Include `observation` and `adapt` for all usable examples.
- Use optional top-level `note` for material limitations the counters cannot explain, such as one platform yielding no relevant examples. When working from older evidence, say so.
