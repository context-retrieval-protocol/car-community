/**
 * The N1 load test: RATE requests a second (50 by default) for DURATION seconds (60), against a registry filled by
 * seed-load.ts. Requests start on schedule whether or not earlier ones finished (an open model), as independent agents
 * would send them, and come from a pool of caller addresses, as many agents would (the registry must trust one proxy,
 * TRUST_PROXY=1, to see them). Half are discovery calls, a text search or a domain filter; half are single lookups.
 * It prints the 95th percentile of each and exits 1 when either misses N1 (300 ms discovery, 100 ms lookup) or any
 * request failed.
 *
 *   BASE_URL=http://localhost:8490 npx tsx tests/load/run-load.ts
 */
const BASE = process.env.BASE_URL ?? "http://localhost:8490";
const RATE = Number(process.env.RATE ?? 50);
const DURATION = Number(process.env.DURATION ?? 60);
const COUNT = Number(process.env.COUNT ?? 10_000);
const TARGET = { discovery: 300, lookup: 100 } as const;
const WORDS = ["retention", "contracts", "privacy", "security", "pricing", "suppliers", "assets", "payroll", "policies", "standards", "risk", "billing"];
const DOMAINS = ["urn:car:domain:architecture", "urn:car:domain:security", "urn:car:domain:data", "urn:car:domain:operations", "urn:car:domain:payments"];

type Kind = keyof typeof TARGET;
const times: Record<Kind, number[]> = { discovery: [], lookup: [] };
const failures: string[] = [];

function request(i: number): { kind: Kind; url: string } {
  const r = i % 4;
  if (r === 0) return { kind: "discovery", url: `${BASE}/v1/authorities?q=${WORDS[i % WORDS.length]}&limit=25` };
  if (r === 1) return { kind: "discovery", url: `${BASE}/v1/authorities?domain=${encodeURIComponent(DOMAINS[i % DOMAINS.length]!)}&limit=25` };
  const n = (i * 7919) % COUNT;
  return { kind: "lookup", url: `${BASE}/v1/authorities/${encodeURIComponent(`urn:car:ns${n % Math.ceil(COUNT / 5)}.load.example:authority-${n}`)}` };
}

async function send(i: number): Promise<void> {
  const { kind, url } = request(i);
  const start = performance.now();
  try {
    const res = await fetch(url, { headers: { "X-Forwarded-For": `198.51.100.${i % 200}` } });
    await res.arrayBuffer();
    if (!res.ok) failures.push(`${res.status} ${url}`);
  } catch (error) {
    failures.push(`${String(error)} ${url}`);
  }
  times[kind].push(performance.now() - start);
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN;
};

async function main(): Promise<void> {
  const total = RATE * DURATION;
  const pending: Promise<void>[] = [];
  const started = performance.now();
  for (let i = 0; i < total; i++) {
    const due = started + (i * 1000) / RATE;
    const wait = due - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    pending.push(send(i));
  }
  await Promise.all(pending);
  const seconds = (performance.now() - started) / 1000;
  let missed = failures.length > 0;
  print(`${total} requests in ${seconds.toFixed(1)} s (${(total / seconds).toFixed(1)} a second), ${failures.length} failed`);
  for (const kind of Object.keys(TARGET) as Kind[]) {
    const p50 = percentile(times[kind], 50);
    const p95 = percentile(times[kind], 95);
    const ok = p95 <= TARGET[kind];
    if (!ok) missed = true;
    print(`${kind}: ${times[kind].length} requests, p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, p99 ${percentile(times[kind], 99).toFixed(1)} ms (N1: p95 within ${TARGET[kind]} ms: ${ok ? "met" : "MISSED"})`);
  }
  for (const failure of failures.slice(0, 5)) print(`failed: ${failure}`);
  process.exit(missed ? 1 : 0);
}

/** The report is for a person at a terminal, so it goes to standard output as plain lines, not to the logger. */
function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

void main();
