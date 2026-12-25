const fs = require("node:fs");
const path = require("node:path");

const { parseBundle } = require("../src/parseUtils");

const BUNDLES_DIR = path.resolve(__dirname, "./bundles");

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

  it("should ignore an assigned helper call before a Webpack 5 UMD bundle", () => {
    const bundleName = "validWebpack5UmdBundleWithAssignedObjectAssignDecoy";
    const bundleFile = `${BUNDLES_DIR}/${bundleName}.js`;
    const expectedModules = JSON.parse(
      fs.readFileSync(`${BUNDLES_DIR}/${bundleName}.modules.json`),
    );
    const expectedModuleIds = [447, 956];

    expect(parseBundle(bundleFile).modules).toEqual(expectedModules.modules);
    expect(parseBundle(bundleFile, { expectedModuleIds }).modules).toEqual(
      expectedModules.modules,
    );
  });

  it("should ignore an assigned one-argument IIFE before a Webpack 5 DLL bundle", () => {
    const bundleName = "validWebpack5DllBundleWithAssignedOneArgIIFEDecoy";
    const bundleFile = `${BUNDLES_DIR}/${bundleName}.js`;
    const expectedModules = JSON.parse(
      fs.readFileSync(`${BUNDLES_DIR}/${bundleName}.modules.json`),
    );
    const expectedModuleIds = [15, 60, 97, 996];

    expect(parseBundle(bundleFile).modules).toEqual(expectedModules.modules);
    expect(parseBundle(bundleFile, { expectedModuleIds }).modules).toEqual(
      expectedModules.modules,
    );
  });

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
});
