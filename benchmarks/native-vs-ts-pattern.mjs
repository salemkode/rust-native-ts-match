import { performance } from 'node:perf_hooks';
import { match, P } from 'ts-pattern';

const RUNS = Number(process.env.RUNS ?? 25);
const ITEMS = Number(process.env.ITEMS ?? 200_000);

function makeRng(seed) {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 0x100000000;
  };
}

function makeDigits(n) {
  const rand = makeRng(0x51f15e);
  return Array.from({ length: n }, () => Math.floor(rand() * 10));
}

function makeResults(n) {
  const rand = makeRng(0xc0ffee);
  const out = [];
  for (let i = 0; i < n; i++) {
    if (rand() < 0.34) {
      out.push({ type: 'error', error: { foo: [1, 2, i] }, nice: `n${i}` });
    } else if (rand() < 0.67) {
      out.push({ type: 'ok', data: { type: 'text', content: `Text ${i}` } });
    } else {
      out.push({ type: 'ok', data: { type: 'img', src: `img-${i}.jpg` } });
    }
  }
  return out;
}

const digitNames = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

function tsPatternDigit(digit) {
  return match(digit)
    .with(0, () => 'zero')
    .with(1, () => 'one')
    .with(2, () => 'two')
    .with(3, () => 'three')
    .with(4, () => 'four')
    .with(5, () => 'five')
    .with(6, () => 'six')
    .with(7, () => 'seven')
    .with(8, () => 'eight')
    .with(9, () => 'nine')
    .exhaustive();
}

function nativeDigit(digit) {
  switch (digit) {
    case 0: return 'zero';
    case 1: return 'one';
    case 2: return 'two';
    case 3: return 'three';
    case 4: return 'four';
    case 5: return 'five';
    case 6: return 'six';
    case 7: return 'seven';
    case 8: return 'eight';
    case 9: return 'nine';
    default: throw new Error(`Pattern matching error: no pattern matches value ${digit}`);
  }
}

function tsPatternNested(result) {
  return match(result)
    .with({ type: 'error', error: { foo: [1, 2, P._] } }, () => '<p>error</p>')
    .with({ type: 'ok', data: { type: 'text', content: P.select() } }, (content) => `<p>${content}</p>`)
    .with({ type: 'ok', data: { type: 'img', src: P.select() } }, (src) => `<img src="${src}" />`)
    .otherwise(() => 'idk');
}

function nativeNested(result) {
  if (
    result?.type === 'error' &&
    Array.isArray(result?.error?.foo) &&
    result.error.foo.length === 3 &&
    Object.is(result.error.foo[0], 1) &&
    Object.is(result.error.foo[1], 2)
  ) {
    return '<p>error</p>';
  }
  if (result?.type === 'ok' && result?.data?.type === 'text') {
    const content = result.data.content;
    return `<p>${content}</p>`;
  }
  if (result?.type === 'ok' && result?.data?.type === 'img') {
    const src = result.data.src;
    return `<img src="${src}" />`;
  }
  return 'idk';
}

function bench(label, data, fn) {
  let checksum = 0;
  const times = [];
  for (let r = 0; r < RUNS; r++) {
    const t0 = performance.now();
    for (const item of data) checksum += fn(item).length;
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const p50 = times[Math.floor(times.length * 0.5)];
  const p90 = times[Math.floor(times.length * 0.9)];
  return { label, mean, p50, p90, checksum };
}

const digits = makeDigits(ITEMS);
const results = makeResults(ITEMS);

// Warm up JITs before measuring.
for (let i = 0; i < 5; i++) {
  for (const d of digits) {
    tsPatternDigit(d);
    nativeDigit(d);
  }
  for (const r of results) {
    tsPatternNested(r);
    nativeNested(r);
  }
}

const rows = [
  bench('ts-pattern digit', digits, tsPatternDigit),
  bench('native digit', digits, nativeDigit),
  bench('ts-pattern nested/select', results, tsPatternNested),
  bench('native nested/select', results, nativeNested),
];

console.table(rows.map(({ label, mean, p50, p90, checksum }) => ({
  label,
  mean_ms: mean.toFixed(3),
  p50_ms: p50.toFixed(3),
  p90_ms: p90.toFixed(3),
  checksum,
})));

const digitTs = rows[0].mean;
const digitNative = rows[1].mean;
const nestedTs = rows[2].mean;
const nestedNative = rows[3].mean;
console.log(`digit speedup: ${(digitTs / digitNative).toFixed(2)}x`);
console.log(`nested/select speedup: ${(nestedTs / nestedNative).toFixed(2)}x`);
