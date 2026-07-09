const { spawnSync } = require('node:child_process');
const path = require('node:path');

function transformSync(source, options = {}) {
  const cwd = options.cwd || path.resolve(__dirname, '../..');
  const bin = path.join(cwd, 'target', 'debug', 'native-ts-match');
  let result = spawnSync(bin, ['--stdin'], {
    cwd,
    input: source,
    encoding: 'utf8',
  });

  if (result.error && result.error.code === 'ENOENT') {
    const build = spawnSync('cargo', ['build'], { cwd, encoding: 'utf8' });
    if (build.status !== 0) {
      throw new Error(build.stderr || build.stdout || 'failed to build native-ts-match');
    }
    result = spawnSync(bin, ['--stdin'], {
      cwd,
      input: source,
      encoding: 'utf8',
    });
  }

  if (result.status !== 0) {
    throw new Error(result.stderr || 'native-ts-match transform failed');
  }

  return { code: result.stdout, map: null };
}

module.exports = { transformSync };
