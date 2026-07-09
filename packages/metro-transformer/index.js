const upstream = require('@react-native/metro-babel-transformer');
const { transformSync } = require('../node');

module.exports.transform = function transform({ src, filename, options }) {
  const firstPass = transformSync(src, { filename, cwd: process.cwd() }).code;
  return upstream.transform({ src: firstPass, filename, options });
};
