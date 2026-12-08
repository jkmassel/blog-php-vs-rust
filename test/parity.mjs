#!/usr/bin/env node
// Checks that the PHP and Rust apps behave the same: every route is exercised on each app from
// the same starting data, and the status, redirect target and page content must match.
import { execFileSync } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
const APPS = { php: 8301, 'php-persistent': 8302, rust: 8303, 'rust-mimalloc': 8304 };
const AUTH = { authorization: 'Basic ' + Buffer.from('dhh:secret').toString('base64') };

function resetDatabase() {
  const load = 'for f in /docker-entrypoint-initdb.d/*.sql; do mysql -ublog -pblog blog < "$f" || exit 1; done';
  execFileSync('docker', ['compose', 'exec', '-T', 'db', 'sh', '-c', load], { cwd: ROOT, stdio: ['ignore', 'ignore', 'ignore'] });
}

// The apps may differ in whitespace, in how they spell an escaped character and in the random
// CSRF token. Nothing else may differ.
function normalize(body) {
  return body
    .replace(/[0-9a-f]{32}\.[0-9a-f]{64}/g, 'TOKEN')
    .replace(/&(amp|#38);/g, '&')
    .replace(/&(lt|#60);/g, '<')
    .replace(/&(gt|#62);/g, '>')
    .replace(/&(quot|#34);/g, '"')
    .replace(/&(apos|#39|#039|#x27);/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .trim();
}

async function exercise(port) {
  const base = `http://localhost:${port}`;
  const steps = [];
  let cookie = '';
  let token = '';

  async function request(name, method, path, { auth = false, form = null, csrf = true } = {}) {
    const headers = { ...(auth ? AUTH : {}), ...(cookie ? { cookie } : {}) };
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams({ ...form, ...(csrf ? { authenticity_token: token } : {}) }).toString();
    }

    const response = await fetch(base + path, { method, headers, body, redirect: 'manual' });
    const text = await response.text();

    const setCookie = response.headers.getSetCookie().find((value) => value.startsWith('csrf_token='));
    if (setCookie) {
      cookie = setCookie.split(';')[0];
      token = cookie.slice('csrf_token='.length);
    }

    steps.push({
      name,
      status: response.status,
      location: response.headers.get('location') ?? '',
      type: (response.headers.get('content-type') ?? '').toLowerCase(),
      body: normalize(text),
    });
    return text;
  }

  const article = (title, body, status) => ({ 'article[title]': title, 'article[body]': body, 'article[status]': status });
  const comment = (commenter, body, status) => ({ 'comment[commenter]': commenter, 'comment[body]': body, 'comment[status]': status });

  await request('home page', 'GET', '/');
  await request('article list', 'GET', '/articles');
  await request('article with characters to escape', 'GET', '/articles/3');
  await request('archived article', 'GET', '/articles/20');
  await request('missing article', 'GET', '/articles/99999');
  await request('unknown path', 'GET', '/nope');
  await request('new article form without credentials', 'GET', '/articles/new');
  await request('new article form', 'GET', '/articles/new', { auth: true });
  await request('create article without credentials', 'POST', '/articles', { form: article('A title', 'Long enough body', 'public') });
  await request('create article without CSRF token', 'POST', '/articles', { auth: true, csrf: false, form: article('A title', 'Long enough body', 'public') });
  await request('create invalid article', 'POST', '/articles', { auth: true, form: article('  ', 'short', 'nonsense') });
  await request('create article with blank body', 'POST', '/articles', { auth: true, form: article('<Title> & "more"', '', 'private') });
  await request('create article', 'POST', '/articles', { auth: true, form: article('Hello <Rails> & "friends"', "It's a body with ünïcödé & <tags>", 'public') });
  await request('show created article', 'GET', '/articles/101');
  await request('edit form without credentials', 'GET', '/articles/101/edit');
  await request('edit form', 'GET', '/articles/101/edit', { auth: true });
  await request('edit form for missing article', 'GET', '/articles/99999/edit', { auth: true });
  await request('update with invalid data', 'POST', '/articles/101', { auth: true, form: { _method: 'patch', ...article('', 'tiny', 'archived') } });
  await request('update article', 'POST', '/articles/101', { auth: true, form: { _method: 'patch', ...article('Updated title', 'Updated body text', 'private') } });
  await request('post to article without a method', 'POST', '/articles/101', { auth: true, form: article('x', 'y', 'public') });
  await request('add comment without CSRF token', 'POST', '/articles/101/comments', { csrf: false, form: comment('Eve', 'No token', 'public') });
  await request('add comment', 'POST', '/articles/101/comments', { form: comment("O'Neil <b>", 'Nice & "useful" post', 'public') });
  await request('add archived comment', 'POST', '/articles/101/comments', { form: comment('Hidden', 'Not shown', 'archived') });
  await request('add comment with invalid status', 'POST', '/articles/101/comments', { form: comment('Bad', 'Not saved', 'nonsense') });
  await request('add comment to missing article', 'POST', '/articles/99999/comments', { form: comment('A', 'B', 'public') });
  await request('show article with comments', 'GET', '/articles/101');
  await request('delete comment without credentials', 'POST', '/articles/101/comments/1001', { form: { _method: 'delete' } });
  await request('delete comment', 'POST', '/articles/101/comments/1001', { auth: true, form: { _method: 'delete' } });
  await request('show article after deleting comment', 'GET', '/articles/101');
  await request('delete article without credentials', 'POST', '/articles/101', { form: { _method: 'delete' } });
  await request('delete article', 'POST', '/articles/101', { auth: true, form: { _method: 'delete' } });
  await request('show deleted article', 'GET', '/articles/101');
  await request('home page after changes', 'GET', '/');

  return steps;
}

const results = {};
for (const [app, port] of Object.entries(APPS)) {
  resetDatabase();
  results[app] = await exercise(port);
}
resetDatabase();

const reference = results.php;
let failures = 0;

reference.forEach((expected, index) => {
  const differences = [];
  for (const app of Object.keys(APPS).slice(1)) {
    const actual = results[app][index];
    // A redirect has no body, so its Content-Type means nothing. PHP sends one anyway.
    const fields = expected.location ? ['status', 'location', 'body'] : ['status', 'location', 'type', 'body'];
    for (const field of fields) {
      if (actual[field] !== expected[field]) {
        differences.push(`${app} ${field}: ${JSON.stringify(String(actual[field]).slice(0, 300))} vs php ${JSON.stringify(String(expected[field]).slice(0, 300))}`);
      }
    }
  }
  failures += differences.length ? 1 : 0;
  console.log(`${differences.length ? 'FAIL' : 'ok  '}  ${String(expected.status).padEnd(4)} ${expected.name}`);
  differences.forEach((difference) => console.log(`        ${difference}`));
});

console.log(failures ? `\n${failures} of ${reference.length} steps differ.` : `\nAll ${reference.length} steps match on ${Object.keys(APPS).join(', ')}.`);
process.exit(failures ? 1 : 0);
