# Native TS Match MVP

This repository now contains a working Rust MVP for compiling safe `ts-pattern` match chains to native JavaScript.

## What Works

The Rust CLI rewrites chains like:

```ts
match(value)
  .with({ type: 'ok', id: P.select('id') }, ({ id }) => id)
  .otherwise(() => null)
```

into an IIFE with plain `if` checks, `Object.is` literal comparisons, property checks, and direct handler calls.

Supported in this MVP:

- `match(...)`
- `.with(...)`
- `.otherwise(...)`
- `.exhaustive()`
- `.run()`
- multiple patterns in one `.with`
- guard callback as the second `.with` argument
- literals: string, number, boolean, bigint, `null`, `undefined`, `NaN`
- object patterns
- fixed-length array/tuple patterns
- `P._`, `P.any`, `P.unknown`
- `P.string`, `P.number`, `P.boolean`, `P.bigint`, `P.symbol`, `P.nullish`
- `P.select()`, `P.select(name)`, and `P.select(subpattern)` forms

Unsupported patterns are intentionally left uncompiled by failing the chain parser. The next hardening step should make this bailout explicit per chain and add diagnostics.

## Commands

```sh
npm test
npm run build:rust
node packages/node/cli.js path/to/file.ts
node packages/node/cli.js --stdin < path/to/file.ts
```

## Integration Surfaces

- Rust library: [src/lib.rs](/Users/salmshmakh/Documents/rust-native-ts-match/src/lib.rs)
- Rust CLI: [src/main.rs](/Users/salmshmakh/Documents/rust-native-ts-match/src/main.rs)
- Node wrapper: [packages/node/index.js](/Users/salmshmakh/Documents/rust-native-ts-match/packages/node/index.js)
- CLI wrapper: [packages/node/cli.js](/Users/salmshmakh/Documents/rust-native-ts-match/packages/node/cli.js)
- Babel plugin wrapper: [packages/babel-plugin/index.js](/Users/salmshmakh/Documents/rust-native-ts-match/packages/babel-plugin/index.js)
- Metro transformer wrapper: [packages/metro-transformer/index.js](/Users/salmshmakh/Documents/rust-native-ts-match/packages/metro-transformer/index.js)

## Metro Usage Sketch

```js
// metro.config.js
module.exports = {
  transformer: {
    babelTransformerPath: require.resolve('./packages/metro-transformer'),
  },
};
```

This wrapper runs the Rust transform before Metro's normal Babel transformer.

## Next Implementation Steps

1. Replace the current string parser with SWC AST parsing and codegen.
2. Add exact bailout diagnostics and source maps.
3. Add fixture tests from the unpacked `ts-pattern` suite.
4. Add `P.optional`, `P.not`, `P.union`, `P.intersection`, and `P.when`.
5. Replace CLI spawning in the Node wrapper with `napi-rs` native bindings.
