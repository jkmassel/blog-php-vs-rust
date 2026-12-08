#!/usr/bin/env node
// Load-tests each app and records requests per second, latency, CPU time and memory.
//
//   node bench/run.mjs                 five rounds of every app and scenario
//   ROUNDS=1 DURATION=5 node bench/run.mjs
//   APPS=php,rust SCENARIOS=show node bench/run.mjs
//
// Writes results/delay-<MySQL delay>.json and .md, for example results/delay-1ms.md.
// OUT=<name> picks another name.
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = new URL('..', import.meta.url).pathname;

const ROUNDS = Number(process.env.ROUNDS ?? 5);
const DURATION = Number(process.env.DURATION ?? 15);
const WARMUP = Number(process.env.WARMUP ?? 3);
const CONNECTIONS = Number(process.env.CONNECTIONS ?? 64);

const ALL_APPS = {
  php: { label: 'PHP, new MySQL connection per request', url: 'http://php', port: 8301, processes: 'php-fpm*|nginx' },
  'php-persistent': { label: 'PHP, persistent MySQL connections', url: 'http://php-persistent', port: 8302, processes: 'php-fpm*|nginx' },
  rust: { label: 'Rust, default memory allocator', url: 'http://rust:3000', port: 8303, processes: 'blog' },
  'rust-mimalloc': { label: 'Rust, mimalloc memory allocator', url: 'http://rust-mimalloc:3000', port: 8304, processes: 'blog' },
};

const BASIC_AUTH = 'Authorization: Basic ' + Buffer.from('dhh:secret').toString('base64');
const COMMENT = new URLSearchParams({
  'comment[commenter]': 'Load test',
  'comment[body]': 'A comment written by the load generator.',
  'comment[status]': 'public',
});

// Article ids 1-99 all exist in the seed data.
const ANY_ARTICLE = '/articles/[1-9][0-9]?';

const ALL_SCENARIOS = {
  form: {
    label: 'New article form',
    work: 'no database',
    expect: '200',
    args: (app) => ['-H', BASIC_AUTH, `${app.url}/articles/new`],
  },
  show: {
    label: 'Article page',
    work: '2 queries',
    expect: '200',
    args: (app) => ['--rand-regex-url', app.url + ANY_ARTICLE],
  },
  index: {
    label: 'Article list',
    work: '2 queries, 100 rows',
    expect: '200',
    args: (app) => [`${app.url}/`],
  },
  comment: {
    label: 'Post a comment',
    work: '1 query, 1 insert',
    expect: '302',
    args: (app, token) => [
      '-m', 'POST',
      '-T', 'application/x-www-form-urlencoded',
      '-d', `${COMMENT}&authenticity_token=${token}`,
      '-H', `Cookie: csrf_token=${token}`,
      '--rand-regex-url', `${app.url}${ANY_ARTICLE}/comments`,
    ],
  },
};

const pick = (all, names) =>
  Object.fromEntries(Object.entries(all).filter(([name]) => !names || names.split(',').includes(name)));
const APPS = pick(ALL_APPS, process.env.APPS);
const SCENARIOS = pick(ALL_SCENARIOS, process.env.SCENARIOS);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const compose = (...args) => run('docker', ['compose', ...args], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
const inContainer = async (service, ...command) => (await compose('exec', '-T', service, ...command)).stdout;

/** How long the delay proxy holds MySQL's replies, such as "1ms", or "off" when the apps connect straight to MySQL. */
async function databaseDelay() {
  const host = (await inContainer('php', 'printenv', 'DB_HOST')).trim();
  return host === 'db' ? 'off' : (await inContainer('db-delay', 'printenv', 'DB_DELAY')).trim();
}

/** Median time of a `SELECT 1` sent from the PHP container, in milliseconds. */
async function databaseRoundTripMs() {
  const code = `
    $pdo = new PDO('mysql:host=' . getenv('DB_HOST') . ';dbname=' . getenv('DB_NAME'), getenv('DB_USER'), getenv('DB_PASSWORD'));
    $times = [];
    for ($i = 0; $i < 201; $i++) {
        $start = hrtime(true);
        $pdo->query('SELECT 1')->fetchAll();
        $times[] = hrtime(true) - $start;
    }
    sort($times);
    echo $times[100] / 1e6;`;
  return Number(await inContainer('php', 'php', '-r', code));
}

async function resetDatabase() {
  const load = 'for f in /docker-entrypoint-initdb.d/*.sql; do mysql -ublog -pblog blog < "$f" 2>/dev/null || exit 1; done';
  await inContainer('db', 'sh', '-c', load);
}

/** CPU time the container has used since it started, in microseconds. */
async function cpuMicros(service) {
  const stat = await inContainer(service, 'cat', '/sys/fs/cgroup/cpu.stat');
  return Number(stat.match(/usage_usec (\d+)/)[1]);
}

/**
 * Memory the app's processes hold, in megabytes. This is proportional set size: memory shared
 * between PHP-FPM workers is counted once, not once per worker.
 */
async function memoryMb(service, processes) {
  const script = `total=0
for dir in /proc/[0-9]*; do
  case "$(cat $dir/comm 2>/dev/null)" in
    ${processes})
      kb=$(awk '/^Pss:/ { print $2 }' $dir/smaps_rollup 2>/dev/null)
      total=$((total + \${kb:-0}))
      ;;
  esac
done
echo $total`;
  return Number(await inContainer(service, 'sh', '-c', script)) / 1024;
}

async function restart(name, app) {
  await compose('restart', name);
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`http://localhost:${app.port}/`)).status === 200) return;
    } catch {
      // Not listening yet.
    }
    await sleep(200);
  }
  throw new Error(`${name} did not come back after a restart`);
}

async function csrfToken(app) {
  const response = await fetch(`http://localhost:${app.port}/articles/1`);
  return response.headers.getSetCookie()[0].split(';')[0].slice('csrf_token='.length);
}

const oha = async (seconds, args) =>
  JSON.parse(await inContainer('loadgen', 'oha', '-z', `${seconds}s`, '-c', String(CONNECTIONS), '--no-tui', '--output-format', 'json', ...args));

async function measure(name, app, scenario, token) {
  const args = scenario.args(app, token);
  await oha(WARMUP, args);

  const before = await Promise.all([cpuMicros(name), cpuMicros('db'), cpuMicros('loadgen')]);
  const load = oha(DURATION, args);

  const memory = [];
  for (const fraction of [0.5, 0.85]) {
    await sleep(DURATION * 1000 * (fraction - (memory.length ? 0.5 : 0)));
    memory.push(await memoryMb(name, app.processes));
  }

  const result = await load;
  const after = await Promise.all([cpuMicros(name), cpuMicros('db'), cpuMicros('loadgen')]);

  const seconds = result.summary.total;
  const responses = Object.values(result.statusCodeDistribution).reduce((sum, count) => sum + count, 0);
  const expected = result.statusCodeDistribution[scenario.expect] ?? 0;
  const errors = Object.entries(result.errorDistribution)
    .filter(([message]) => !message.includes('deadline'))
    .reduce((sum, [, count]) => sum + count, 0);
  const cores = (index) => (after[index] - before[index]) / (seconds * 1e6);

  return {
    requestsPerSecond: expected / seconds,
    p50Ms: result.latencyPercentiles.p50 * 1000,
    p99Ms: result.latencyPercentiles.p99 * 1000,
    appCores: cores(0),
    dbCores: cores(1),
    loadgenCores: cores(2),
    appCpuMicrosPerRequest: (after[0] - before[0]) / responses,
    dbCpuMicrosPerRequest: (after[1] - before[1]) / responses,
    memoryMb: Math.max(...memory),
    unexpectedResponses: responses - expected,
    errors,
  };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const delay = await databaseDelay();
const roundTripMs = await databaseRoundTripMs();
const OUT = process.env.OUT ?? `delay-${delay}`;
console.log(`MySQL delay: ${delay}. A SELECT 1 round trip takes ${roundTripMs.toFixed(2)} ms.`);

const runs = [];
const appNames = Object.keys(APPS);

for (let round = 1; round <= ROUNDS; round++) {
  // Rotate the order each round, so no app always runs first or last.
  const order = appNames.map((_, index) => appNames[(index + round - 1) % appNames.length]);

  for (const name of order) {
    const app = APPS[name];
    await resetDatabase();
    await restart(name, app);
    const token = await csrfToken(app);
    await sleep(2000);
    const idleMemoryMb = await memoryMb(name, app.processes);

    for (const [scenarioName, scenario] of Object.entries(SCENARIOS)) {
      const result = await measure(name, app, scenario, token);
      runs.push({ round, app: name, scenario: scenarioName, idleMemoryMb, ...result });
      console.log(
        `round ${round}  ${name.padEnd(15)} ${scenarioName.padEnd(8)} ` +
          `${Math.round(result.requestsPerSecond).toLocaleString().padStart(8)} req/s  ` +
          `app ${result.appCores.toFixed(2)} cores  db ${result.dbCores.toFixed(2)} cores  ` +
          `loadgen ${result.loadgenCores.toFixed(2)} cores  ${result.memoryMb.toFixed(0)} MB` +
          (result.errors || result.unexpectedResponses ? `  !! ${result.errors} errors, ${result.unexpectedResponses} unexpected responses` : ''),
      );
    }
  }
}
await resetDatabase();

const metrics = Object.keys(runs[0]).filter((key) => typeof runs[0][key] === 'number' && key !== 'round');
const summary = [];
for (const scenario of Object.keys(SCENARIOS)) {
  for (const app of appNames) {
    const matching = runs.filter((entry) => entry.app === app && entry.scenario === scenario);
    const throughput = matching.map((entry) => entry.requestsPerSecond);
    summary.push({
      scenario,
      app,
      ...Object.fromEntries(metrics.map((metric) => [metric, median(matching.map((entry) => entry[metric]))])),
      // The slowest and fastest round show how far the median can be trusted.
      requestsPerSecondMin: Math.min(...throughput),
      requestsPerSecondMax: Math.max(...throughput),
      // Errors are summed, not averaged: one failed round must stay visible.
      errors: matching.reduce((sum, entry) => sum + entry.errors, 0),
      unexpectedResponses: matching.reduce((sum, entry) => sum + entry.unexpectedResponses, 0),
    });
  }
}

const firstLine = (service, ...command) =>
  execFileSync('docker', ['compose', 'exec', '-T', service, ...command], { cwd: ROOT }).toString().trim().split('\n')[0];

const meta = {
  date: new Date().toISOString(),
  rounds: ROUNDS,
  durationSeconds: DURATION,
  connections: CONNECTIONS,
  databaseDelay: delay,
  databaseRoundTripMs: roundTripMs,
  fpmWorkers: Number(firstLine('php', 'printenv', 'FPM_WORKERS')),
  poolSize: Number(firstLine('rust', 'printenv', 'DB_POOL_SIZE')),
  php: firstLine('php', 'php', '-r', 'echo PHP_VERSION;'),
  mysql: firstLine('db', 'mysqld', '--version'),
  oha: firstLine('loadgen', 'oha', '--version'),
};

const number = (value, digits = 0) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const lines = [
  '# Results',
  '',
  (delay === 'off' ? 'The apps connect straight to MySQL.' : `Every reply from MySQL is held back for ${delay.replace(/(\d)(\D)/, '$1 $2')}.`) +
    ` A \`SELECT 1\` round trip from the PHP container takes ${number(roundTripMs, 2)} ms.` +
    ` PHP-FPM runs ${meta.fpmWorkers} workers and the Rust app's pool holds up to ${meta.poolSize} MySQL connections.`,
  '',
  `Median of ${ROUNDS} rounds. Each run is ${DURATION} seconds of load on ${CONNECTIONS} connections, after a ${WARMUP}-second warm-up.`,
  `Run on ${new Date(meta.date).toLocaleDateString('en-CA')} with PHP ${meta.php}, ${meta.mysql.replace(/^.*Ver /, 'MySQL ').replace(/ for .*/, '')} and ${meta.oha}.`,
  '',
  '"Slowest to fastest" is the requests per second of the slowest and the fastest round.',
  '"Cores" is CPU time divided by run time, so 4.0 means four cores were fully busy. Each app may use at most four.',
  '',
];

for (const [scenarioName, scenario] of Object.entries(SCENARIOS)) {
  lines.push(`## ${scenario.label} (${scenario.work})`, '');
  lines.push('| App | Requests/s | Slowest to fastest | p50 | p99 | App cores | MySQL cores | App CPU per request | Memory | Failed |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const row of summary.filter((entry) => entry.scenario === scenarioName)) {
    lines.push(
      `| ${APPS[row.app].label} | ${number(row.requestsPerSecond)} | ${number(row.requestsPerSecondMin)} to ${number(row.requestsPerSecondMax)} | ` +
        `${number(row.p50Ms, 2)} ms | ${number(row.p99Ms, 2)} ms | ` +
        `${number(row.appCores, 2)} | ${number(row.dbCores, 2)} | ${number(row.appCpuMicrosPerRequest)} µs | ${number(row.memoryMb)} MB | ${row.errors + row.unexpectedResponses} |`,
    );
  }
  lines.push('');
}

lines.push('## Memory with no traffic', '', '| App | Memory |', '|---|---:|');
for (const app of appNames) {
  lines.push(`| ${APPS[app].label} | ${number(median(runs.filter((entry) => entry.app === app).map((entry) => entry.idleMemoryMb)), 1)} MB |`);
}
lines.push('');

mkdirSync(`${ROOT}results`, { recursive: true });
writeFileSync(`${ROOT}results/${OUT}.json`, JSON.stringify({ meta, summary, runs }, null, 2) + '\n');
writeFileSync(`${ROOT}results/${OUT}.md`, lines.join('\n'));
console.log(`\nWrote results/${OUT}.json and results/${OUT}.md`);
