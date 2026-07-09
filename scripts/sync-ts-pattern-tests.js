const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const sourceTests = path.join(root, 'third_party/ts-pattern-main/tests');
const sourceSrc = path.join(root, 'third_party/ts-pattern-main/src');
const targetRoot = path.join(root, 'tests/compat');
const targetOriginal = path.join(targetRoot, 'original');
const targetSrc = path.join(targetRoot, 'src');

function rm(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function mkdir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function copyFile(from, to, rewrite = (input) => input) {
  mkdir(path.dirname(to));
  fs.writeFileSync(to, rewrite(fs.readFileSync(from, 'utf8')));
}

function rewriteTestImports(input) {
  return input
    .replace(/from\s+(['"])\.\.\/src\1/g, "from 'ts-pattern'")
    .replace(/from\s+(['"])\.\.\/src\/types\/helpers\1/g, "from '../src/types/helpers'")
    .replace(/from\s+(['"])\.\.\/src\/types\/([^'"]+)\1/g, "from '../src/types/$2'");
}

rm(targetOriginal);
rm(targetSrc);
mkdir(targetOriginal);
mkdir(targetSrc);

for (const file of walk(sourceTests)) {
  const rel = path.relative(sourceTests, file);
  if (!rel.endsWith('.ts') && !rel.endsWith('.json')) continue;
  copyFile(file, path.join(targetOriginal, rel), rewriteTestImports);
}

for (const file of walk(path.join(sourceSrc, 'types'))) {
  const rel = path.relative(path.join(sourceSrc, 'types'), file);
  if (!rel.endsWith('.ts')) continue;
  const moduleName = rel.replace(/\.ts$/, '');
  const target = path.join(targetSrc, 'types', rel);
  mkdir(path.dirname(target));
  fs.writeFileSync(
    target,
    `export type * from '../../../../node_modules/ts-pattern/dist/types/${moduleName}';\nexport * from '../../../../node_modules/ts-pattern/dist/types/${moduleName}';\n`
  );
}

for (const file of ['errors.ts', 'internals/symbols.ts']) {
  copyFile(path.join(sourceSrc, file), path.join(targetSrc, file));
}

const testCount = walk(targetOriginal).filter((file) => file.endsWith('.test.ts')).length;
if (testCount !== 48) {
  throw new Error(`Expected 48 copied test files, found ${testCount}`);
}

const badImports = walk(targetOriginal)
  .filter((file) => file.endsWith('.ts'))
  .filter((file) => fs.readFileSync(file, 'utf8').includes("from '../src'"));
if (badImports.length > 0) {
  throw new Error(`Found unnormalized runtime imports:\n${badImports.join('\n')}`);
}

console.log(`Synced ${testCount} ts-pattern compatibility tests.`);
