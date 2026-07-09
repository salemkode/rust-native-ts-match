const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const outputFile = path.join(root, 'target/compat-jest-results.json');
const expectedPath = path.join(__dirname, 'expected-failures.json');
const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function isExpectedFailure(filePath, fullName) {
  const patterns = expected[path.basename(filePath)] || [];
  return patterns.some((pattern) => new RegExp(pattern).test(fullName));
}

const copiedTestsDir = path.join(__dirname, 'original');
const copiedTests = fs.existsSync(copiedTestsDir)
  ? walk(copiedTestsDir).filter((file) => file.endsWith('.test.ts'))
  : [];

if (copiedTests.length !== 48) {
  console.error(`Expected 48 copied compatibility tests, found ${copiedTests.length}. Run npm run sync:ts-pattern-tests.`);
  process.exit(1);
}

const badImport = walk(copiedTestsDir)
  .filter((file) => file.endsWith('.ts'))
  .find((file) => fs.readFileSync(file, 'utf8').includes("from '../src'"));
if (badImport) {
  console.error(`Found unnormalized runtime import in ${badImport}. Run npm run sync:ts-pattern-tests.`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.rmSync(outputFile, { force: true });

const patchTypes = spawnSync(process.execPath, ['scripts/patch-ts-pattern-types.js'], {
  cwd: root,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
});
if (patchTypes.status !== 0) {
  process.stdout.write(patchTypes.stdout || '');
  process.stderr.write(patchTypes.stderr || '');
  console.error('Failed to patch installed ts-pattern declarations.');
  process.exit(1);
}

const tsc = path.join(root, 'node_modules/.bin/tsc');
const typecheck = spawnSync(tsc, ['--project', 'tsconfig.compat.json'], {
  cwd: root,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
});
if (typecheck.status !== 0) {
  process.stdout.write(typecheck.stdout || '');
  process.stderr.write(typecheck.stderr || '');
  console.error('Compatibility type check failed.');
  process.exit(1);
}

const jest = path.join(root, 'node_modules/.bin/jest');
const result = spawnSync(jest, [
  '--config',
  'jest.compat.config.cjs',
  '--runInBand',
  '--no-cache',
  '--json',
  '--outputFile',
  outputFile,
], {
  cwd: root,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
});

if (!fs.existsSync(outputFile)) {
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  console.error('Jest did not produce a compatibility result file.');
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(outputFile, 'utf8'));
const unexpectedFailures = [];
const unexpectedPasses = [];
let expectedFailures = 0;
let supportedPasses = 0;

for (const suite of report.testResults) {
  for (const assertion of suite.assertionResults || []) {
    const fullName = assertion.fullName || assertion.title;
    const expectedFailure = isExpectedFailure(suite.name, fullName);
    if (assertion.status === 'failed') {
      if (expectedFailure) {
        expectedFailures++;
      } else {
        unexpectedFailures.push(`${path.basename(suite.name)} > ${fullName}`);
      }
    } else if (assertion.status === 'passed') {
      if (expectedFailure) {
        unexpectedPasses.push(`${path.basename(suite.name)} > ${fullName}`);
      } else {
        supportedPasses++;
      }
    }
  }
}

console.log(`Compatibility matrix: ${supportedPasses} supported pass(es), ${expectedFailures} expected failure(s).`);

if (unexpectedFailures.length > 0 || unexpectedPasses.length > 0) {
  if (unexpectedFailures.length > 0) {
    console.error('\nUnexpected compatibility failures:');
    unexpectedFailures.slice(0, 50).forEach((line) => console.error(`- ${line}`));
    if (unexpectedFailures.length > 50) console.error(`...and ${unexpectedFailures.length - 50} more`);
  }
  if (unexpectedPasses.length > 0) {
    console.error('\nExpected-failure tests that now pass; tighten tests/compat/expected-failures.json:');
    unexpectedPasses.slice(0, 50).forEach((line) => console.error(`- ${line}`));
    if (unexpectedPasses.length > 50) console.error(`...and ${unexpectedPasses.length - 50} more`);
  }
  process.exit(1);
}
