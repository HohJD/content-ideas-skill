// Deterministic analytics for Viral Video Skills. Every number in a report comes from here, never from a model.
// null always means "not available", never zero.

export const MIN_COMPARATORS = 5;
const round = (x, d = 1) => d === null ? x : Math.round(x * 10 ** d) / 10 ** d;

export function median(xs) {
  const a = xs.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** candidate metric / median of the creator's OTHER posts; needs `min` comparators and a positive baseline. */
export function creatorMultiple(candidate, others, { window = "", min = MIN_COMPARATORS, metric = "views", digits = 1 } = {}) {
  const pool = others.filter((o) => o.id !== candidate.id && o.value != null).map((o) => o.value);
  const med = median(pool);
  if (candidate.value == null) return { metric, multiple: null, status: "no_value", comparators: pool.length, median: med, window };
  if (pool.length < min || !med || med <= 0) return { metric, multiple: null, status: "insufficient_baseline", comparators: pool.length, median: med, window };
  return { metric, multiple: round(candidate.value / med, digits), status: "ok", comparators: pool.length, median: med, window };
}

/** Named rates (percent). Each needs positive views and every input it uses. */
export function engagement(s, digits = 2) {
  const v = s.views != null && s.views > 0 ? s.views : null;
  const pct = (n) => round((n / v) * 100, digits);
  return {
    likesCommentsPerView: v != null && s.likes != null && s.comments != null ? pct(s.likes + s.comments) : null,
    savesSharesPerView: v != null && s.saves != null && s.shares != null ? pct(s.saves + s.shares) : null,
    commentsPerView: v != null && s.comments != null ? pct(s.comments) : null,
  };
}

export const canonical = (u) => u.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
export function dedupe(refs) {
  const seen = new Map();
  for (const r of refs) {
    const k = `${r.platform}:${r.id || canonical(r.url)}`;
    const prev = seen.get(k);
    if (!prev) seen.set(k, { ...r });
    else if (!prev.discoveredBy.includes(r.discoveredBy)) prev.discoveredBy += `, ${r.discoveredBy}`;
  }
  return [...seen.values()];
}
export function capPerCreator(xs, n = 2) {
  const c = new Map();
  return xs.filter((x) => { const k = (x.creator || "").toLowerCase(); c.set(k, (c.get(k) ?? 0) + 1); return c.get(k) <= n; });
}

/** Views/hour between the last two FRESH captures (cache "miss"); cached captures never count as growth. */
export function momentum(snaps) {
  const fresh = snaps.filter((s) => s.cache === "miss" && s.views != null).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  if (fresh.length < 2) return { perHour: null, status: "needs_two_fresh", observations: fresh.length };
  const [a, b] = fresh.slice(-2);
  const h = (Date.parse(b.capturedAt) - Date.parse(a.capturedAt)) / 3.6e6;
  if (h <= 0) return { perHour: null, status: "needs_two_fresh", observations: fresh.length };
  if (b.views < a.views) return { perHour: null, status: "counter_corrected", observations: fresh.length };
  return { perHour: round((b.views - a.views) / h), status: "ok", observations: fresh.length };
}

/** Feature presence in stronger vs ordinary examples; present in both = not the difference. */
export function featureContrast(strong, ordinary) {
  const labels = [...new Set([...strong.flat(), ...ordinary.flat()])];
  return labels.map((label) => {
    const s = strong.filter((f) => f.includes(label)).length, o = ordinary.filter((f) => f.includes(label)).length;
    const d = strong.length && ordinary.length && s / strong.length - o / ordinary.length >= 0.5;
    return { label, strong: `${s}/${strong.length}`, ordinary: `${o}/${ordinary.length}`, distinguishes: !!d };
  });
}
