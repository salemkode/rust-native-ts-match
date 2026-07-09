module.exports = {
  testEnvironment: 'node',
  testMatch: [
    '<rootDir>/tests/compat/original/**/*.test.ts',
    '<rootDir>/tests/compat/local/**/*.test.ts',
  ],
  transform: {
    '^.+\\.tsx?$': '<rootDir>/tests/compat/ts-jest-native-transformer.cjs',
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'json'],
  testPathIgnorePatterns: ['/node_modules/'],
};
