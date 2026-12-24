const fs = require("node:fs");
const path = require("node:path");

const { parseBundle } = require("../src/parseUtils");
const { forEachWebpackVersion, makeWebpackConfig } = require("./helpers");

const BUNDLES_DIR = path.resolve(__dirname, "./bundles");
const OUTPUT_DIR = path.resolve(__dirname, "./output");

describe("parseBundle", () => {
  const bundles = fs
    .readdirSync(BUNDLES_DIR)
    .filter((filename) => filename.endsWith(".js"))
    .map((filename) => filename.replace(/\.js$/u, ""));

  for (const bundleName of bundles.filter((bundleName) =>
    bundleName.startsWith("valid"),
  )) {
    it(`should parse ${bundleName.toLocaleLowerCase()}`, () => {
      const bundleFile = `${BUNDLES_DIR}/${bundleName}.js`;
      const bundle = parseBundle(bundleFile);
      const expectedModules = JSON.parse(
        fs.readFileSync(`${BUNDLES_DIR}/${bundleName}.modules.json`),
      );

      expect(bundle.src).toBe(fs.readFileSync(bundleFile, "utf8"));
      expect(bundle.modules).toEqual(expectedModules.modules);
    });
  }

  for (const [description, expectedModuleIds] of [
    ["without module id hints", undefined],
    ["with partial module id hints", [447]],
    ["with tied partial module id hints", [447, 999]],
    ["with non-matching module id hints", ["missing"]],
  ]) {
    it(`should ignore empty and decoy IIFEs ${description}`, () => {
      const bundleName = "webpack5UmdBundleWithDecoyIIFE";
      const bundleFile = `${BUNDLES_DIR}/${bundleName}.js`;
      const expectedModules = JSON.parse(
        fs.readFileSync(`${BUNDLES_DIR}/${bundleName}.modules.json`),
      );
      const bundle = parseBundle(
        bundleFile,
        expectedModuleIds ? { expectedModuleIds } : undefined,
      );

      expect(bundle.modules).toEqual(expectedModules.modules);
    });
  }

  it("should preserve the top-level Webpack 5 module-map fallback", () => {
    const bundleName = "webpack5TopLevelModulesWithoutRuntime";
    const bundleFile = `${BUNDLES_DIR}/${bundleName}.js`;
    const expectedModules = JSON.parse(
      fs.readFileSync(`${BUNDLES_DIR}/${bundleName}.modules.json`),
    );

    expect(parseBundle(bundleFile).modules).toEqual(expectedModules.modules);
  });

  it("should ignore nested module maps without a Webpack runtime", () => {
    const bundleFile = `${BUNDLES_DIR}/webpack5NestedModulesWithoutRuntime.js`;

    expect(parseBundle(bundleFile).modules).toEqual({});
    expect(
      parseBundle(bundleFile, { expectedModuleIds: [123] }).modules,
    ).toEqual({});
  });

  it("should parse invalid bundle and return it's content and empty modules hash", () => {
    const bundleFile = `${BUNDLES_DIR}/invalidBundle.js`;
    const bundle = parseBundle(bundleFile);
    expect(bundle.src).toBe(fs.readFileSync(bundleFile, "utf8"));
    expect(bundle.modules).toEqual({});
  });

  it("should ignore a Webpack 4 library bundled inside a module", async () => {
    const bundleFile = `${OUTPUT_DIR}/bundle.js`;

    await fs.promises.mkdir(OUTPUT_DIR, { recursive: true });
    await fs.promises.writeFile(
      bundleFile,
      "var __webpack_modules__={5:(module)=>{module.exports=(function(m){return m[0]()})([function(){},function(){}])}};",
    );

    const { modules } = parseBundle(bundleFile);

    await fs.promises.rm(OUTPUT_DIR, { force: true, recursive: true });

    expect(modules).toEqual({});
  });

  for (const position of ["before", "after"]) {
    it(`should prefer Webpack 5 modules to a Webpack 4 library assigned ${position} them`, async () => {
      const library =
        "window.Lib=(function(m){return m[0]()})([function(){return 1}]);";
      const webpack5Bundle = await fs.promises.readFile(
        `${BUNDLES_DIR}/validWebpack5ModernBundle.js`,
        "utf8",
      );
      const { modules: expectedModules } = JSON.parse(
        await fs.promises.readFile(
          `${BUNDLES_DIR}/validWebpack5ModernBundle.modules.json`,
          "utf8",
        ),
      );
      const bundleFile = `${OUTPUT_DIR}/bundle.js`;

      await fs.promises.mkdir(OUTPUT_DIR, { recursive: true });
      await fs.promises.writeFile(
        bundleFile,
        position === "before"
          ? `${library}\n${webpack5Bundle}`
          : `${webpack5Bundle}\n;${library}`,
      );

      const { modules } = parseBundle(bundleFile);

      await fs.promises.rm(OUTPUT_DIR, { force: true, recursive: true });

      expect(modules).toEqual(expectedModules);
    });
  }

  describe("output.libraryTarget", () => {
    const removeOutput = () =>
      fs.promises.rm(OUTPUT_DIR, { force: true, recursive: true });

    beforeEach(removeOutput);

    afterEach(removeOutput);

    /* eslint jest/no-standalone-expect: ["error", { additionalTestBlockFunctions: ["forEachWebpackVersion"] }] */
    forEachWebpackVersion(["4"], ({ it, webpackCompile }) => {
      for (const libraryTarget of [
        "var",
        "assign",
        "this",
        "window",
        "self",
        "global",
        "commonjs",
        "commonjs2",
        "commonjs-module",
        "amd",
        "amd-require",
        "umd",
        "umd2",
        "jsonp",
        "system",
      ]) {
        it(`should find modules when it is "${libraryTarget}"`, async () => {
          const config = makeWebpackConfig({
            analyzerOpts: { analyzerMode: "disabled" },
          });

          config.output.library = "MyLibrary";
          config.output.libraryTarget = libraryTarget;
          config.optimization.runtimeChunk = false;

          await webpackCompile(config);

          const { modules } = parseBundle(`${OUTPUT_DIR}/bundle.js`);

          expect(Object.keys(modules)).toContain("./src/index.js");
        });
      }
    });
  });
});
