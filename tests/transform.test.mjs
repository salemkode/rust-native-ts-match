import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const cli = 'target/debug/native-ts-match';

function transform(source) {
  return execFileSync(cli, ['--stdin'], { input: source, encoding: 'utf8' });
}

function runTransformed(source, context) {
  const transformed = transform(source)
    .replace(/import\s+\{[^}]+\}\s+from\s+['"]ts-pattern['"];?\n?/g, '');
  const script = new vm.Script(transformed);
  const box = { ...context };
  vm.createContext(box);
  script.runInContext(box);
  return box;
}

{
  const source = `
    import { match } from 'ts-pattern';
    result = match(input)
      .with(0, () => 'zero')
      .with(1, () => 'one')
      .otherwise(() => 'many');
  `;
  assert.equal(runTransformed(source, { input: 1 }).result, 'one');
  assert.equal(runTransformed(source, { input: 9 }).result, 'many');
}

{
  const source = `
    import { match, P } from 'ts-pattern';
    result = match(input)
      .with({ type: 'ok', data: { type: 'text', content: P.select() } }, (content) => content)
      .with({ type: 'error', code: P.select('code') }, ({ code }) => 'E' + code)
      .otherwise(() => 'none');
  `;
  assert.equal(runTransformed(source, { input: { type: 'ok', data: { type: 'text', content: 'hello' } } }).result, 'hello');
  assert.equal(runTransformed(source, { input: { type: 'error', code: 500 } }).result, 'E500');
  assert.equal(runTransformed(source, { input: { type: 'other' } }).result, 'none');
}

console.log('transform integration tests passed');
