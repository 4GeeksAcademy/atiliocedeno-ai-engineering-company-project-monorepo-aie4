/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  transform: {
    "^.+\\.tsx?$": ["ts-jest", {
      tsconfig: {
        target: "ES2020",
        lib: ["ES2020", "DOM"],
        esModuleInterop: true,
        types: ["node", "jest"],
      },
    }],
  },
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/jest/**/*.test.ts"],
  collectCoverageFrom: [
    "src/utils/**/*.ts",
    "uis/talent-pipeline-tracker/app/auth/session.ts",
    "!**/*.d.ts",
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov"],
  clearMocks: true,
  restoreMocks: true,
};