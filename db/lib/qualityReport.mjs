// Read-only "Prompt quality" numbers (used by db/stats.mjs; tests: tests/db/qualityReport.local.test.ts).
// Per document type and per prompt version, for 7 and 30 days: how many documents, what the automatic check said, how
// people rated them and why. Counts only: no account id, idea, answer or document is read (none is stored either).
// Documents come from "Trace" (columns of migration 0022, written by the server). NOT in these numbers: visitors who
// are not signed in, and records a user deleted with "clear my traces". Ratings come from "PromptRating".
export const IMPROVED_WARN = { share: 0.1, minDocuments: 20 }; // under 20 documents one bad one would already warn
export const MIN_RATINGS = 20;

// Both queries answer per type (kind 'type') and per prompt version (kind 'version') in one read of the table.
const KIND = `CASE WHEN GROUPING(target_type) = 0 THEN 'type' ELSE 'version' END AS kind,
    CASE WHEN GROUPING(target_type) = 0 THEN target_type ELSE coalesce(prompt_version, 'no version') END AS name`;
const GROUPS = 'GROUP BY GROUPING SETS ((target_type), (prompt_version))';

export const documentsSql = (days) => `
  SELECT ${KIND}, count(*) AS documents,
    count(*) FILTER (WHERE quality_status = 'passed') AS passed,
    count(*) FILTER (WHERE quality_status = 'improved') AS improved,
    count(*) FILTER (WHERE quality_status = 'needs_attention') AS needs_attention
  FROM "Trace"
  WHERE created_at >= (now() AT TIME ZONE 'UTC') - interval '${Number(days)} days' AND target_type IS NOT NULL
  ${GROUPS}`;

export const ratingsSql = (days) => `
  SELECT ${KIND}, count(*) AS ratings, count(*) FILTER (WHERE rating = 'up') AS up,
    ${['ignored_my_answer', 'too_generic', 'too_long', 'too_short', 'wrong_facts', 'not_what_i_meant']
    .map((r) => `count(*) FILTER (WHERE '${r}' = ANY(reasons)) AS ${r}`).join(',\n    ')}
  FROM "PromptRating"
  WHERE created_at >= now() - interval '${Number(days)} days'
  ${GROUPS}`;

export async function collectQualityReport(sql) {
  const out = { ready: false, windows: [], warnings: [] };
  const [{ ok }] = await sql.query(`SELECT to_regclass('public."PromptRating"') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'Trace' AND column_name = 'quality_status') AS ok`);
  if (!ok) return out;
  out.ready = true;

  for (const days of [7, 30]) {
    const groups = new Map();
    const group = (r) => {
      const key = `${r.kind}:${r.name}`;
      if (!groups.has(key)) groups.set(key, { kind: r.kind, name: r.name, documents: 0, passed: 0, improved: 0, needsAttention: 0, ratings: 0, up: 0, reasons: [] });
      return groups.get(key);
    };
    for (const r of await sql.query(documentsSql(days))) {
      Object.assign(group(r), { documents: Number(r.documents), passed: Number(r.passed), improved: Number(r.improved), needsAttention: Number(r.needs_attention) });
    }
    for (const { kind, name, ratings, up, ...reasons } of await sql.query(ratingsSql(days))) {
      Object.assign(group({ kind, name }), { ratings: Number(ratings), up: Number(up),
        reasons: Object.entries(reasons).map(([reason, n]) => ({ reason, count: Number(n) })).filter((x) => x.count > 0)
          .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)).slice(0, 3) });
    }
    const pick = (kind, order) => [...groups.values()].filter((g) => g.kind === kind).sort(order);
    out.windows.push({ days,
      types: pick('type', (a, b) => b.documents - a.documents || a.name.localeCompare(b.name)),
      versions: pick('version', (a, b) => b.name.localeCompare(a.name)) }); // newest version first
  }

  for (const w of out.windows) {
    for (const g of w.types) {
      const checked = g.passed + g.improved + g.needsAttention;
      if (checked >= IMPROVED_WARN.minDocuments && g.improved / checked > IMPROVED_WARN.share) {
        out.warnings.push(`Prompt quality, ${g.name}: ${g.improved} of ${checked} documents (${percent(g.improved, checked)}) in ${w.days} days needed a second AI run. `
          + 'That costs time and money: the prompt for this type should be better the first time.');
      }
    }
  }
  return out;
}

const percent = (n, of) => (of ? `${((n / of) * 100).toFixed(1)}%` : '-');

const line = (g) => {
  const checked = g.passed + g.improved + g.needsAttention;
  const unchecked = g.documents - checked;
  const documents = `${g.documents} document(s): passed ${percent(g.passed, checked)}, improved ${percent(g.improved, checked)}, `
    + `needs_attention ${percent(g.needsAttention, checked)}${unchecked ? ` (${unchecked} without a check result)` : ''}`;
  const share = g.ratings < MIN_RATINGS ? 'too few to judge' : `thumbs up ${percent(g.up, g.ratings)}`;
  const why = g.reasons.length ? `; reasons: ${g.reasons.map((r) => `${r.reason} ${r.count}`).join(', ')}` : '';
  return `    ${g.name.padEnd(18)} ${documents} | ${g.ratings} rating(s): ${share}${why}`;
};

export function qualityReportLines(report) {
  if (!report.ready) return ['Prompt quality: not measured yet (migration 0022 is not applied here).'];
  const lines = ['Prompt quality (documents of signed-in users):'];
  for (const w of report.windows) {
    if (!w.types.length && !w.versions.length) { lines.push(`  last ${w.days} days: no documents and no ratings`); continue; }
    lines.push(`  last ${w.days} days, per type:`, ...w.types.map(line), `  last ${w.days} days, per prompt version:`, ...w.versions.map(line));
  }
  return lines;
}
