# Writing the report

Read the saved evidence first. The renderer takes care of public metrics, source links, filter buttons, research date and credit disclosure. Write the creative content in plain text. Below is one illustrative record. Replace the text and IDs with the actual findings.

```json
{
  "topic": "Easy lunches for commuters",
  "intro": "Start with a leak test. It gives viewers a reason to watch the full lunch build.",
  "ideas": [
    {
      "title": "The upside-down lunch test",
      "hook": "Would you put this next to your laptop?",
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

- The first idea is the recommendation. Make the others different concepts, not rewrites of the same hook. Write hooks without surrounding quotation marks. Show a real result or a test to run. Do not invent outcomes.
- `P` means a discovered post, `R` a reference post, `C` a social comment, `D` a Reddit discussion and `A` a Reddit reply. Use exact IDs from the evidence. Cite at least one matching P per idea when topic posts exist. Cite C, D or A only when it directly informs the idea. The report quotes those audience sources. Keep private or sensitive comments out.
- The renderer summarizes follow-up searches automatically. When a recurring pattern informs an idea, cite the original post and a relevant P from `newUrls`. Mention mixed results or small samples in the rationale when they affect the recommendation. Compare views within each platform and avoid claims about unseen footage.
- Use optional top-level `exclude` (e.g. `["P3", "P6"]`) to drop off-topic posts. The remaining IDs do not change. With no suitable evidence, use empty source arrays and describe the ideas as suggestions.
- Omit `references` without clips. For public references, use the matching `source` ID. For attachments, use a neutral `label` like `Clip 1` in place of `source` and describe the adaptation in the idea itself. Never include a file path. Set `basis` to `video`, `frames`, `caption`, `brief` or `unavailable`. Include `observation` and `adapt` for all usable examples.
- Use optional top-level `note` for material limitations the counters cannot explain, such as one platform yielding no relevant examples. When working from older evidence, say so.
