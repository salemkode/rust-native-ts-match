const { transformSync } = require('../node');

module.exports = function nativeTsMatchBabelPlugin() {
  return {
    name: 'native-ts-match',
    visitor: {
      Program(path, state) {
        const source = state.file.code;
        if (!source || !source.includes('ts-pattern') || !source.includes('match')) {
          return;
        }
        const result = transformSync(source, {
          filename: state.filename,
          cwd: process.cwd(),
        });
        if (result.code !== source) {
          const babel = require('@babel/core');
          const ast = babel.parseSync(result.code, {
            filename: state.filename,
            sourceType: 'module',
            parserOpts: {
              plugins: ['typescript', 'jsx'],
            },
          });
          path.replaceWith(ast.program);
          path.stop();
        }
      },
    },
  };
};
