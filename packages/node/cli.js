#!/usr/bin/env node
const fs = require('node:fs');
const { transformSync } = require('./index');

const file = process.argv[2];
const source = file && file !== '--stdin'
  ? fs.readFileSync(file, 'utf8')
  : fs.readFileSync(0, 'utf8');

process.stdout.write(transformSync(source).code);
