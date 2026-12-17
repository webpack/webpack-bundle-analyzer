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

  it("should read bundle from a custom outputFileSystem", () => {
    const bundleName = "validWebpack5ModernBundle";
    const diskBundleFile = `${BUNDLES_DIR}/${bundleName}.js`;
    const expectedModules = JSON.parse(
      fs.readFileSync(`${BUNDLES_DIR}/${bundleName}.modules.json`, "utf8"),
    );
    const bundleSource = fs.readFileSync(diskBundleFile, "utf8");
    const files = new Map([["/virtual/bundle.js", bundleSource]]);

    const memoryFs = {
      readFileSync(filePath) {
        if (!files.has(filePath)) {
          throw Object.assign(new Error(`ENOENT: ${filePath}`), {
            code: "ENOENT",
          });
        }
        return files.get(filePath);
      },
    };

    const bundle = parseBundle("/virtual/bundle.js", {
      outputFileSystem: memoryFs,
    });

    expect(bundle.src).toBe(bundleSource);
    expect(bundle.modules).toEqual(expectedModules.modules);
    expect(() =>
      parseBundle("/virtual/missing.js", { outputFileSystem: memoryFs }),
    ).toThrow(/ENOENT/u);
  });

  it("should decode Buffer content returned by a custom outputFileSystem", () => {
    const bundleName = "validWebpack5ModernBundle";
    const diskBundleFile = `${BUNDLES_DIR}/${bundleName}.js`;
    const bundleSource = fs.readFileSync(diskBundleFile, "utf8");
    const expectedModules = JSON.parse(
      fs.readFileSync(`${BUNDLES_DIR}/${bundleName}.modules.json`, "utf8"),
    );

    const customFs = {
      readFileSync: jest.fn(() => Buffer.from(bundleSource, "utf8")),
    };

    const bundle = parseBundle("/virtual/bundle.js", {
      outputFileSystem: customFs,
    });

    expect(customFs.readFileSync).toHaveBeenCalledWith(
      "/virtual/bundle.js",
      "utf8",
    );
    expect(bundle.src).toBe(bundleSource);
    expect(bundle.modules).toEqual(expectedModules.modules);
  });
});
