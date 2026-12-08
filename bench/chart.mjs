#!/usr/bin/env node
// Turns result files into results/chart.html, a self-contained page of bar charts.
//
//   node bench/chart.mjs                       compares results/delay-off.json and results/delay-1ms.json
//   node bench/chart.mjs delay-off delay-5ms   compares the runs you name
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const names = process.argv.length > 2 ? process.argv.slice(2) : ['delay-off', 'delay-1ms'];

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const conditions = names.map((name) => {
  const { meta, summary, runs } = JSON.parse(readFileSync(`${ROOT}results/${name}.json`, 'utf8'));
  return {
    label: meta.databaseDelay === 'off' ? 'MySQL on the same host' : `MySQL ${meta.databaseDelay.replace(/(\d)(\D)/, '$1 $2')} away`,
    detail: `a query round trip takes ${meta.databaseRoundTripMs.toFixed(2)} ms`,
    summary,
    idleMemory: Object.fromEntries(
      [...new Set(runs.map((run) => run.app))].map((app) => [app, median(runs.filter((run) => run.app === app).map((run) => run.idleMemoryMb))]),
    ),
  };
});

const data = {
  apps: [
    { id: 'php', name: 'PHP', detail: 'new MySQL connection per request' },
    { id: 'php-persistent', name: 'PHP persistent', detail: 'MySQL connections kept open' },
    { id: 'rust', name: 'Rust', detail: 'connection pool, default memory allocator' },
    { id: 'rust-mimalloc', name: 'Rust mimalloc', detail: 'the same app with the mimalloc allocator' },
  ],
  scenarios: [
    { id: 'form', name: 'New article form', work: 'no database' },
    { id: 'show', name: 'Article page', work: '2 queries' },
    { id: 'index', name: 'Article list', work: '2 queries, 100 rows' },
    { id: 'comment', name: 'Post a comment', work: '1 query, 1 insert' },
  ],
  conditions,
};

const html = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PHP vs Rust blog benchmark</title>
<style>
  .viz {
    --series-php: var(--chart-1, #257de0);
    --series-php-persistent: var(--chart-2, #f47230);
    --series-rust: var(--chart-3, #00b894);
    --series-rust-mimalloc: var(--chart-4, #f2a600);
    --text: var(--foreground, #191919);
    --text-2: var(--muted-foreground, #666666);
    --mysql: color-mix(in srgb, var(--text) 30%, transparent);
    --hairline: var(--border, color-mix(in srgb, var(--text) 14%, transparent));
    color: var(--text);
    font: 13px/1.4 var(--font-sans, system-ui, sans-serif);
  }
  .viz h3 { font-size: 14px; font-weight: 600; margin: 26px 0 2px; }
  .viz h3:first-of-type { margin-top: 14px; }
  .viz .sub { color: var(--text-2); margin: 0 0 4px; }
  .legend { display: flex; flex-wrap: wrap; gap: 4px 18px; color: var(--text-2); }
  .legend span { display: inline-flex; align-items: center; gap: 6px; }
  .swatch { width: 10px; height: 10px; border-radius: 2px; flex: none; }
  .block { border-top: 1px solid var(--hairline); margin-top: 10px; padding-top: 8px; }
  .block-title { font-weight: 600; }
  .block-title small { font-weight: 400; font-size: 13px; color: var(--text-2); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 6px 28px; }
  .panel-title { color: var(--text-2); margin: 4px 0 2px; }
  .row { display: grid; grid-template-columns: 104px 1fr; align-items: center; height: 24px; outline: none; }
  .row-label { color: var(--text-2); white-space: nowrap; }
  .track { display: flex; align-items: center; gap: 2px; min-width: 0; }
  .bar { height: 14px; flex: none; }
  .bar:last-of-type { border-radius: 0 4px 4px 0; }
  .value { margin-left: 6px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .row:hover .bar, .row:focus-visible .bar { filter: brightness(1.12); }
  .row:focus-visible { box-shadow: 0 0 0 2px var(--ring, #257de0); border-radius: 4px; }
  #tip {
    position: fixed; z-index: 10; pointer-events: none; display: none; max-width: 260px;
    background: var(--popover, #fff); color: var(--popover-foreground, var(--text));
    border: 1px solid var(--hairline); border-radius: var(--radius, 8px); padding: 8px 10px;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.18); font: 12px/1.45 var(--font-sans, system-ui, sans-serif);
  }
  #tip b { display: block; font-size: 13px; }
  #tip .dim { opacity: 0.7; }
</style>
<div class="viz">
  <div class="legend" id="legend"></div>

  <h3>Requests per second</h3>
  <p class="sub">Higher is better. Each app had four CPU cores and at most 32 MySQL connections. Each request type has its own scale.</p>
  <div id="throughput"></div>

  <h3>CPU time per request</h3>
  <p class="sub">Lower is better. Coloured: the app's own CPU time. Grey: MySQL's CPU time for the same request. Microseconds, on one scale throughout.</p>
  <div id="cpu"></div>

  <h3>Memory</h3>
  <p class="sub">Lower is better. Memory held by the app's processes while serving article pages.</p>
  <div id="memory"></div>
</div>
<div id="tip" role="status"></div>
<script>
  const data = ${JSON.stringify(data)};
  const tip = document.getElementById('tip');
  const whole = (value) => Math.round(value).toLocaleString('en-US');
  const find = (condition, scenario, app) => condition.summary.find((row) => row.scenario === scenario && row.app === app);

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function showTip(event, title, lines) {
    tip.replaceChildren(element('b', '', title), ...lines.map((line) => element('div', line.dim ? 'dim' : '', line.text)));
    tip.style.display = 'block';
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX ?? box.left + 110;
    const y = event.clientY ?? box.bottom;
    tip.style.left = Math.min(x + 14, window.innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = Math.min(y + 14, window.innerHeight - tip.offsetHeight - 8) + 'px';
  }

  // One labelled row: a bar made of one or more segments, with a single value at its tip.
  function row(app, segments, scaleMax, valueText, title, lines) {
    const node = element('div', 'row');
    node.tabIndex = 0;
    node.setAttribute('aria-label', app.name + ': ' + valueText);
    node.append(element('div', 'row-label', app.name));
    const track = element('div', 'track');
    for (const segment of segments) {
      const bar = element('div', 'bar');
      // The value label needs room at the tip, so bars fill at most 66% of the track.
      bar.style.width = Math.max(0.8, (segment.value / scaleMax) * 66) + '%';
      bar.style.background = segment.color;
      track.append(bar);
    }
    track.append(element('span', 'value', valueText));
    node.append(track);
    for (const type of ['pointermove', 'focus']) node.addEventListener(type, (event) => showTip(event, title, lines));
    for (const type of ['pointerleave', 'blur']) node.addEventListener(type, () => (tip.style.display = 'none'));
    return node;
  }

  // A titled block holding one panel of rows for each condition, side by side when there is room.
  function block(container, title, detail, rowsFor) {
    const node = element('div', 'block');
    if (title) {
      const heading = element('div', 'block-title', title + ' ');
      heading.append(element('small', '', detail));
      node.append(heading);
    }
    const grid = element('div', 'grid');
    for (const condition of data.conditions) {
      const panel = element('div');
      panel.append(element('div', 'panel-title', condition.label), ...rowsFor(condition));
      grid.append(panel);
    }
    node.append(grid);
    container.append(node);
  }

  const legend = document.getElementById('legend');
  const key = (color, text) => {
    const item = element('span');
    const swatch = element('i', 'swatch');
    swatch.style.background = color;
    item.append(swatch, element('span', '', text));
    legend.append(item);
  };
  for (const app of data.apps) key('var(--series-' + app.id + ')', app.name + ' (' + app.detail + ')');
  key('var(--mysql)', 'MySQL');

  const everyRow = data.conditions.flatMap((condition) => condition.summary);
  const cpuMax = Math.max(...everyRow.map((entry) => entry.appCpuMicrosPerRequest + entry.dbCpuMicrosPerRequest));

  for (const scenario of data.scenarios) {
    const results = (condition) =>
      data.apps.map((app) => ({ app, result: find(condition, scenario.id, app.id) })).filter((entry) => entry.result);
    if (!data.conditions.some((condition) => results(condition).length)) continue;

    const throughputMax = Math.max(...everyRow.filter((entry) => entry.scenario === scenario.id).map((entry) => entry.requestsPerSecond));
    block(document.getElementById('throughput'), scenario.name, scenario.work, (condition) =>
      results(condition).map(({ app, result }) =>
        row(app, [{ value: result.requestsPerSecond, color: 'var(--series-' + app.id + ')' }], throughputMax, whole(result.requestsPerSecond), whole(result.requestsPerSecond) + ' requests/s', [
          { text: app.name + ' · ' + scenario.name + ' · ' + condition.label, dim: true },
          { text: 'Median response ' + result.p50Ms.toFixed(2) + ' ms, 99th percentile ' + result.p99Ms.toFixed(2) + ' ms' },
          { text: 'App used ' + result.appCores.toFixed(1) + ' of 4 cores' },
          { text: 'MySQL used ' + result.dbCores.toFixed(1) + ' of 4 cores' },
        ]),
      ),
    );

    block(document.getElementById('cpu'), scenario.name, scenario.work, (condition) =>
      results(condition).map(({ app, result }) => {
        const total = result.appCpuMicrosPerRequest + result.dbCpuMicrosPerRequest;
        const segments = [{ value: result.appCpuMicrosPerRequest, color: 'var(--series-' + app.id + ')' }];
        if (result.dbCpuMicrosPerRequest >= 1) segments.push({ value: result.dbCpuMicrosPerRequest, color: 'var(--mysql)' });
        return row(app, segments, cpuMax, whole(total) + ' µs', whole(total) + ' µs of CPU per request', [
          { text: app.name + ' · ' + scenario.name + ' · ' + condition.label, dim: true },
          { text: 'App: ' + whole(result.appCpuMicrosPerRequest) + ' µs' },
          { text: 'MySQL: ' + whole(result.dbCpuMicrosPerRequest) + ' µs' },
        ]);
      }),
    );
  }

  const memoryScenario = everyRow.some((entry) => entry.scenario === 'show') ? 'show' : everyRow[0].scenario;
  const memoryMax = Math.max(...everyRow.filter((entry) => entry.scenario === memoryScenario).map((entry) => entry.memoryMb));
  block(document.getElementById('memory'), '', '', (condition) =>
    data.apps
      .map((app) => ({ app, result: find(condition, memoryScenario, app.id) }))
      .filter((entry) => entry.result)
      .map(({ app, result }) =>
        row(app, [{ value: result.memoryMb, color: 'var(--series-' + app.id + ')' }], memoryMax, whole(result.memoryMb) + ' MB', whole(result.memoryMb) + ' MB under load', [
          { text: app.name + ' · ' + condition.label, dim: true },
          { text: 'With no traffic: ' + condition.idleMemory[app.id].toFixed(1) + ' MB' },
        ]),
      ),
  );
</script>
`;

writeFileSync(`${ROOT}results/chart.html`, html);
console.log('Wrote results/chart.html');
