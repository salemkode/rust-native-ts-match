const { spawnSync } = require('node:child_process');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');
const rustBin = path.join(root, 'target/debug/native-ts-match');
let rustBinReady = false;

function ensureRustBin() {
  if (rustBinReady) return;
  const result = spawnSync('cargo', ['build'], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'failed to build native-ts-match');
  }
  rustBinReady = true;
}

module.exports = {
  canInstrument: false,
  getCacheKey(sourceText, sourcePath, transformOptions) {
    return `${sourcePath}:${sourceText.length}:${transformOptions.configString}:native-ts-match`;
  },
  process(sourceText, sourcePath) {
    ensureRustBin();
    const transformed = spawnSync(rustBin, ['--stdin'], {
      cwd: root,
      input: sourceText,
      encoding: 'utf8',
    });
    if (transformed.status !== 0) {
      throw new Error(transformed.stderr || 'native-ts-match transform failed');
    }
    const output = ts.transpileModule(transformed.stdout, {
      fileName: sourcePath,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        moduleResolution: ts.ModuleResolutionKind.Node10,
        esModuleInterop: true,
        sourceMap: true,
      },
    });
    return {
      code: output.outputText,
      map: output.sourceMapText ? JSON.parse(output.sourceMapText) : null,
    };
  },
};
