#!/usr/bin/env node
// CI only. Reports automated test results against the Azure Test Plans test cases they
// check. A test names its test case as [TC<id>]. Usage, with --junit once per report:
//   node publish-test-results.mjs --junit <file> [--junit <file>] [--run-name <name>] [--build-url <url>] [--dry-run]
// Reads AZDO_ORGANIZATION, AZDO_PROJECT, AZDO_TEST_PLAN_ID and AZDO_TOKEN, a personal
// access token with Test Management (Read & write), from the environment.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function createClient({ organization, project, token, fetchImpl = fetch }) {
  const projectUrl = `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(project)}`;
  const auth = `Basic ${Buffer.from(`:${token}`).toString('base64')}`;

  async function request(method, path, { body, query = {} } = {}) {
    const url = new URL(`${projectUrl}/_apis/${path}`);
    for (const [name, value] of Object.entries({ 'api-version': '7.1', ...query })) {
      if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
    }
    const response = await fetchImpl(url, {
      method,
      headers: { Authorization: auth, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${url.pathname} answered HTTP ${response.status}: ${text.slice(0, 300)}`);
    // A rejected token gets HTTP 203 with a sign-in page rather than an error.
    if (text && !(response.headers.get('content-type') ?? '').includes('json')) {
      throw new Error(`${method} ${url.pathname} did not return JSON; check AZDO_TOKEN.`);
    }
    return { data: text ? JSON.parse(text) : null, continuationToken: response.headers.get('x-ms-continuationtoken') };
  }

  /** Follows continuation tokens and returns every item of a paged `value` list. */
  async function list(path, options = {}) {
    const items = [];
    let continuationToken;
    do {
      const { data, continuationToken: next } = await request('GET', path, { query: { ...(options.query ?? {}), continuationToken } });
      items.push(...(data?.value ?? []));
      continuationToken = next || undefined;
    } while (continuationToken);
    return items;
  }

  return { request, list, projectUrl };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code) => {
    if (code[0] === '#') {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    }
    return ENTITIES[code] ?? whole;
  });
}

function attributes(text) {
  const result = {};
  for (const match of text.matchAll(/([\w:-]+)="([^"]*)"/g)) result[match[1]] = decodeXml(match[2]);
  return result;
}

// An opening tag's attributes; quoted values may contain a raw ">", which Node's JUnit
// reporter leaves unescaped in failure messages.
const ATTRS = '((?:[^>"]|"[^"]*")*?)';

/** Every test case in a JUnit XML report, with its outcome. */
export function parseJUnit(xml) {
  const tests = [];
  for (const match of xml.matchAll(new RegExp(`<testcase\\b${ATTRS}(?:\\/>|>([\\s\\S]*?)<\\/testcase>)`, 'g'))) {
    const attrs = attributes(match[1]);
    const body = match[2] ?? '';
    const failure = new RegExp(`<(failure|error)\\b${ATTRS}(?:\\/>|>([\\s\\S]*?)<\\/\\1>)`).exec(body);
    const skipped = /<skipped\b/.test(body);
    tests.push({
      name: attrs.name ?? '',
      file: attrs.file ?? attrs.classname ?? '',
      durationMs: Math.round(Number(attrs.time ?? 0) * 1000),
      outcome: failure ? 'failed' : skipped ? 'skipped' : 'passed',
      message: failure ? (attributes(failure[2]).message ?? decodeXml(failure[3] ?? '')).trim() : '',
    });
  }
  return tests;
}

export function testCaseIds(name) {
  return [...name.matchAll(/\[TC\s*(\d+)\]/gi)].map((match) => Number(match[1]));
}

/**
 * One outcome per test case: Failed when any of its tests failed, Passed when at least
 * one passed and none failed, NotExecuted when all of them were skipped.
 */
export function summarise(tests) {
  const byCase = new Map();
  for (const test of tests) {
    for (const id of testCaseIds(test.name)) {
      const entry = byCase.get(id) ?? { tests: [], durationMs: 0, failures: [] };
      entry.tests.push(test);
      entry.durationMs += test.durationMs;
      if (test.outcome === 'failed') entry.failures.push(`${test.name}: ${test.message}`.slice(0, 500));
      byCase.set(id, entry);
    }
  }
  for (const entry of byCase.values()) {
    entry.outcome = entry.failures.length ? 'Failed' : entry.tests.some((t) => t.outcome === 'passed') ? 'Passed' : 'NotExecuted';
  }
  return byCase;
}

function parseArgs(argv) {
  const args = { dryRun: false, junit: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--junit') args.junit.push(argv[++i]);
    else if (arg.startsWith('--')) args[arg.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
  }
  return args;
}

async function testPointsByCase(client, planId) {
  const points = new Map();
  const suites = await client.list(`testplan/Plans/${planId}/suites`);
  for (const suite of suites) {
    for (const point of await client.list(`testplan/Plans/${planId}/Suites/${suite.id}/TestPoint`)) {
      const caseId = Number(point.testCaseReference?.id);
      if (!points.has(caseId)) points.set(caseId, []);
      points.get(caseId).push(point.id);
    }
  }
  return points;
}

/** Reports one run for every test case named in any of the reports; `junit` is a path or a list of paths. */
export async function publish({ junit, organization, project, plan, token, runName, buildUrl, dryRun, log = console.log }) {
  const files = [junit].flat();
  const results = summarise(files.flatMap((file) => parseJUnit(readFileSync(file, 'utf8'))));
  const report = [...results].map(([id, r]) => `${id}\t${r.outcome}\t${r.tests.length} test(s)`);
  log(`Test cases found in ${files.join(', ')}: ${results.size}`);
  for (const line of report) log(`  TC${line}`);
  if (results.size === 0) return { published: false, reason: 'No test names carry [TC<id>].' };
  if (dryRun) return { published: false, reason: 'Dry run.' };

  const client = createClient({ organization, project, token });
  const pointsByCase = await testPointsByCase(client, plan);
  const missing = [...results.keys()].filter((id) => !pointsByCase.has(id));
  if (missing.length) log(`Not in test plan ${plan}, so not reported: ${missing.map((id) => `TC${id}`).join(', ')}`);
  const pointIds = [...results.keys()].flatMap((id) => pointsByCase.get(id) ?? []);
  if (pointIds.length === 0) return { published: false, reason: `None of the test cases are in test plan ${plan}.` };

  const { data: run } = await client.request('POST', 'test/runs', {
    body: {
      name: runName ?? `Automated tests ${new Date().toISOString()}`,
      plan: { id: String(plan) },
      pointIds,
      automated: true,
      state: 'InProgress',
      ...(buildUrl ? { comment: buildUrl } : {}),
    },
  });
  try {
    const runResults = await client.list(`test/Runs/${run.id}/results`, { query: { $top: 1000 } });
    const updates = runResults.map((result) => {
      const entry = results.get(Number(result.testCase?.id));
      return {
        id: result.id,
        state: 'Completed',
        outcome: entry.outcome,
        durationInMs: entry.durationMs,
        comment: entry.tests.map((t) => t.name).join('\n').slice(0, 1000),
        ...(entry.failures.length ? { errorMessage: entry.failures.join('\n').slice(0, 4000) } : {}),
      };
    });
    await client.request('PATCH', `test/Runs/${run.id}/results`, { body: updates });
  } finally {
    await client.request('PATCH', `test/runs/${run.id}`, { body: { state: 'Completed' } });
  }
  const url = `${client.projectUrl}/_testManagement/runs?_a=resultQuery&runId=${run.id}`;
  log(`Published test run ${run.id}: ${url}`);
  return { published: true, runId: run.id, url, missing };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = parseArgs(process.argv.slice(2));
  const env = process.env;
  const options = {
    junit: args.junit,
    organization: env.AZDO_ORGANIZATION,
    project: env.AZDO_PROJECT,
    plan: env.AZDO_TEST_PLAN_ID,
    token: env.AZDO_TOKEN,
    runName: args.runName,
    buildUrl: args.buildUrl,
    dryRun: args.dryRun,
  };
  const required = { junit: '--junit', organization: 'AZDO_ORGANIZATION', project: 'AZDO_PROJECT', plan: 'AZDO_TEST_PLAN_ID', token: 'AZDO_TOKEN' };
  const missing = Object.entries(required)
    .filter(([key]) => (key === 'junit' ? options.junit.length === 0 : !options[key] && !options.dryRun))
    .map(([, name]) => name);
  if (missing.length) {
    process.stderr.write(`Missing: ${missing.join(', ')}\n`);
    process.exit(2);
  }
  publish(options)
    .then((result) => {
      if (!result.published) console.log(`Nothing published: ${result.reason}`);
    })
    .catch((error) => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    });
}
