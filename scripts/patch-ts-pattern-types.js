const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const typeDir = path.join(root, 'node_modules/ts-pattern/dist/types');

function replaceOnce(text, from, to, label) {
  if (text.includes(to)) return text;
  if (!text.includes(from)) throw new Error(`Patch target not found: ${label}`);
  return text.replace(from, to);
}

function patchMatch(file, suffix) {
  const full = path.join(typeDir, file);
  let text = fs.readFileSync(full, 'utf8');

  text = replaceOnce(
    text,
    `import type { Union, GuardValue, IsNever } from './helpers${suffix}';`,
    `import type { Union, GuardValue, IsNever, ValueOf, Primitives } from './helpers${suffix}';`,
    `${file} helper import`
  );

  text = replaceOnce(
    text,
    `handler: (value: value) => PickReturnValue<o, c>): [`,
    `handler: (selections: FindSelectedForPatterns<i, [p1, p2]>, value: value) => PickReturnValue<o, c>): [`,
    `${file} two-pattern handler`
  );

  text = replaceOnce(
    text,
    `handler: (value: value) => PickReturnValue<o, c>
    ]): [`,
    `handler: (selections: FindSelectedForPatterns<i, [p1, p2, p3, ...ps]>, value: value) => PickReturnValue<o, c>
    ]): [`,
    `${file} many-pattern handler`
  );

  text = replaceOnce(
    text,
    `? Exhaustive<o, inferredOutput>`,
    `? IsSingleBrandedPrimitiveCase<handledCases> extends true ? NonExhaustiveError<handledCases[0]> : Exhaustive<o, inferredOutput>`,
    `${file} branded primitive exhaustive gate`
  );

  text = replaceOnce(
    text,
    `type MakeTuples<ps extends readonly any[], value> = {
    -readonly [index in keyof ps]: InvertPatternForExclude<ps[index], value>;
};`,
    `type MakeTuples<ps extends readonly any[], value> = {
    -readonly [index in keyof ps]: InvertPatternForExclude<ps[index], value>;
};
type FindSelectedForPatterns<i, ps extends readonly any[]> = ValueOf<{
    [index in keyof ps]: ps[index] extends infer p extends Pattern<i> ? FindSelected<MatchedValue<i, InvertPattern<p, i>>, p> : never;
}>;
type IsSingleBrandedPrimitiveCase<handledCases extends any[]> = handledCases extends [infer handled] ? handled extends object ? handled extends Primitives ? true : false : false : false;`,
    `${file} FindSelectedForPatterns`
  );

  fs.writeFileSync(full, text);
}

patchMatch('Match.d.ts', '.js');
patchMatch('Match.d.cts', '.cjs');

console.log('Patched installed ts-pattern type declarations.');
