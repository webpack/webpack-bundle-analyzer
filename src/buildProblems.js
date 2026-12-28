const { stripVTControlCharacters } = require("node:util");

/** @typedef {import("webpack").StatsCompilation} StatsCompilation */
/** @typedef {import("webpack").StatsError} StatsError */

/**
 * @typedef {object} BuildProblem
 * @property {string} message message
 * @property {string=} source module, file or chunk the problem was reported for, with its location when it is known
 */

/**
 * @typedef {object} BuildProblems
 * @property {BuildProblem[]} errors errors
 * @property {BuildProblem[]} warnings warnings
 */

/**
 * @param {StatsError | string} problem error or warning from stats
 * @returns {BuildProblem} build problem
 */
function toBuildProblem(problem) {
  // Webpack 4 reports problems as strings that already include the module name
  if (typeof problem === "string") {
    return { message: stripVTControlCharacters(problem) };
  }

  const name = problem.moduleName || problem.file || problem.chunkName;
  const source = [name, problem.loc].filter(Boolean).join(" ");

  return {
    message: stripVTControlCharacters(problem.message || ""),
    ...(source && { source }),
  };
}

/**
 * Collects errors and warnings of the build, including the ones from child compilations.
 * @param {StatsCompilation | StatsCompilation[] | null | undefined} bundleStats bundle stats
 * @returns {BuildProblems} build problems
 */
function getBuildProblems(bundleStats) {
  /** @type {Map<string, BuildProblem>} */
  const errors = new Map();
  /** @type {Map<string, BuildProblem>} */
  const warnings = new Map();

  /**
   * @param {Map<string, BuildProblem>} result where to add problems
   * @param {(StatsError | string)[] | undefined} problems errors or warnings from stats
   */
  function add(result, problems) {
    for (const problem of problems || []) {
      const buildProblem = toBuildProblem(problem);
      // Some plugins copy problems of a child compilation to its parent
      result.set(JSON.stringify(buildProblem), buildProblem);
    }
  }

  /**
   * @param {StatsCompilation | null | undefined} stats stats
   */
  function collect(stats) {
    if (!stats) return;

    add(errors, stats.errors);
    add(warnings, stats.warnings);

    for (const child of stats.children || []) {
      collect(child);
    }
  }

  for (const stats of Array.isArray(bundleStats)
    ? bundleStats
    : [bundleStats]) {
    collect(stats);
  }

  return { errors: [...errors.values()], warnings: [...warnings.values()] };
}

module.exports = { getBuildProblems };
