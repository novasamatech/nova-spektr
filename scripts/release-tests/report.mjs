#!/usr/bin/env node
/**
 * Builds a self-contained HTML report (index.html + copied screenshots) from
 * the Playwright JSON results of a release test run.
 *
 * Usage: node scripts/release-tests/report.mjs --input <run dir> [--input <run
 * dir> …] [--output <report dir>] [--title "..."]. Output: index.html and
 * img/*.png in --output (default: <first input>/report).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const readOption = (name, fallback) => {
  const index = args.indexOf(`--${name}`);

  return index === -1 ? fallback : args[index + 1];
};

const readOptions = (name) =>
  args.flatMap((value, index) => (value === `--${name}` && args[index + 1] ? [args[index + 1]] : []));

// Several runs (e.g. one per area) can be combined: repeat --input.
const inputs = (readOptions('input').length ? readOptions('input') : ['release-test-results']).map((value) =>
  resolve(value),
);
const title = readOption('title', 'Release system tests');
const reportDir = resolve(readOption('output', join(inputs[0], 'report')));
const imageDir = join(reportDir, 'img');

mkdirSync(imageDir, { recursive: true });

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

// Playwright error messages carry ANSI colour codes.
// eslint-disable-next-line no-control-regex
const stripAnsi = (value) => String(value ?? '').replace(/\u001b\[[0-9;]*m/g, '');

const runs = inputs
  .map((input) => join(input, 'results.json'))
  .filter((resultsPath) => existsSync(resultsPath))
  .map((resultsPath) => JSON.parse(readFileSync(resultsPath, 'utf8')));

if (!runs.length) {
  writeFileSync(
    join(reportDir, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title><h1>${escapeHtml(title)}</h1><p>No results.json in ${escapeHtml(inputs.join(', '))} (the run did not start).</p>`,
  );
  process.exit(0);
}

const isImage = (attachment) =>
  attachment.contentType === 'image/png' && ((attachment.path && existsSync(attachment.path)) || attachment.body);

const cases = [];
const walk = (suite, titles) => {
  const suiteTitles = suite.title && !suite.title.endsWith('.ts') ? [...titles, suite.title] : titles;
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      const result = test.results?.at(-1) ?? {};
      const annotation = (type) => test.annotations?.find((item) => item.type === type)?.description ?? '';
      cases.push({
        file: spec.file,
        group: suiteTitles.join(' › '),
        title: spec.title,
        id: annotation('case'),
        pr: annotation('pr'),
        expected: annotation('expected'),
        status: result.status ?? test.status ?? 'unknown',
        duration: result.duration ?? 0,
        errors: (result.errors ?? []).map((error) => stripAnsi(error.message ?? error.value ?? '')),
        attachments: (result.attachments ?? []).filter(isImage),
      });
    }
  }
  for (const child of suite.suites ?? []) {
    walk(child, suiteTitles);
  }
};
for (const results of runs) {
  for (const suite of results.suites ?? []) {
    walk(suite, []);
  }
}

cases.sort((left, right) => (left.id || left.title).localeCompare(right.id || right.title, 'en', { numeric: true }));

let imageCounter = 0;
const copyImage = (attachment) => {
  imageCounter += 1;
  const stem = attachment.path ? basename(attachment.path, extname(attachment.path)) : attachment.name;
  const name = `${String(imageCounter).padStart(4, '0')}-${stem.replace(/[^a-z0-9-]+/gi, '-').slice(0, 60)}.png`;
  if (attachment.path && existsSync(attachment.path)) {
    copyFileSync(attachment.path, join(imageDir, name));
  } else {
    // Attachments made with `testInfo.attach(name, { body })` arrive inline, base64-encoded.
    writeFileSync(join(imageDir, name), Buffer.from(attachment.body, 'base64'));
  }

  return `img/${name}`;
};

const counts = cases.reduce((accumulator, item) => {
  accumulator[item.status] = (accumulator[item.status] ?? 0) + 1;

  return accumulator;
}, {});

const statusClass = (status) =>
  ({ passed: 'pass', failed: 'fail', timedOut: 'fail', interrupted: 'fail', skipped: 'skip' })[status] ?? 'skip';

const rows = cases
  .map(
    (item) =>
      `<tr><td><a href="#${escapeHtml(item.id || item.title)}">${escapeHtml(item.id)}</a></td><td>${escapeHtml(item.pr)}</td><td>${escapeHtml(item.title)}</td><td class="${statusClass(item.status)}">${escapeHtml(item.status)}</td><td>${(item.duration / 1000).toFixed(1)} s</td></tr>`,
  )
  .join('\n');

const sections = cases
  .map((item) => {
    const images = item.attachments
      .map((attachment) => {
        const source = copyImage(attachment);
        const label = attachment.name.replace(/^evidence: /, '');

        return `<figure><img loading="lazy" src="${source}" alt="${escapeHtml(label)}"><figcaption>${escapeHtml(label === 'screenshot' ? 'final state' : label)}</figcaption></figure>`;
      })
      .join('\n');
    const errors = item.errors.length ? `<pre class="error">${escapeHtml(item.errors.join('\n\n'))}</pre>` : '';

    return `<section id="${escapeHtml(item.id || item.title)}">
<h2><span class="${statusClass(item.status)}">${escapeHtml(item.status)}</span> ${escapeHtml(item.id)} ${escapeHtml(item.title)}</h2>
<p class="meta">${escapeHtml(item.pr)} · ${escapeHtml(item.group)} · <code>${escapeHtml(item.file)}</code></p>
<p><b>Expected:</b> ${escapeHtml(item.expected)}</p>
${errors}
<div class="shots">${images}</div>
</section>`;
  })
  .join('\n');

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;margin:24px auto;max-width:1200px;padding:0 16px;color:#1d1d1f}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:4px 8px;text-align:left}
.pass{color:#137333;font-weight:600}.fail{color:#b3261e;font-weight:600}.skip{color:#7a6400;font-weight:600}
section{border-top:2px solid #eee;margin-top:24px;padding-top:8px}.meta{color:#666}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px}
figure{margin:0}img{width:100%;border:1px solid #ccc}figcaption{color:#555;font-size:12px}
pre.error{background:#fdecea;padding:8px;white-space:pre-wrap;overflow:auto;max-height:240px}
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<p>Runs ${escapeHtml(runs.map((results) => results.stats?.startTime ?? '').join(', '))}: ${cases.length} cases — ${Object.entries(
  counts,
)
  .map(([status, count]) => `${count} ${escapeHtml(status)}`)
  .join(', ')}.</p>
<table><thead><tr><th>Case</th><th>PR</th><th>Test</th><th>Status</th><th>Time</th></tr></thead><tbody>
${rows}
</tbody></table>
${sections}
</body></html>`;

writeFileSync(join(reportDir, 'index.html'), html);
console.log(`Release report: ${join(reportDir, 'index.html')} (${cases.length} cases, ${imageCounter} screenshots)`);
