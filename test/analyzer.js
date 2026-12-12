const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const url = require("node:url");
const puppeteer = require("puppeteer");
const Logger = require("../src/Logger");
const { getViewerData } = require("../src/analyzer");
const { parseBundle } = require("../src/parseUtils");
const { isZstdSupported } = require("../src/sizeUtils");

let browser;

function generateReportFrom(statsFilename, additionalOptions = "") {
  childProcess.execSync(
    `../lib/bin/analyzer.js ${additionalOptions} -m static -r output/report.html -O stats/${statsFilename}`,
    {
      cwd: __dirname,
    },
  );
}

async function getTitleFromReport() {
  const page = await browser.newPage();
  await page.goto(
    url.pathToFileURL(path.resolve(__dirname, "./output/report.html")),
  );
  return await page.title();
}

function forEachChartItem(chartData, cb) {
  for (const item of chartData) {
    cb(item);

    if (item.groups) {
      forEachChartItem(item.groups, cb);
    }
  }
}

async function getChartData() {
  const page = await browser.newPage();
  await page.goto(
    url.pathToFileURL(path.resolve(__dirname, "./output/report.html")),
  );
  return await page.evaluate(() => globalThis.chartData);
}

async function getCompressionAlgorithm() {
  const page = await browser.newPage();
  await page.goto(
    url.pathToFileURL(path.resolve(__dirname, "./output/report.html")),
  );
  return await page.evaluate(() => globalThis.compressionAlgorithm);
}

async function getDefaultSizes() {
  const page = await browser.newPage();
  await page.goto(
    url.pathToFileURL(path.resolve(__dirname, "./output/report.html")),
  );
  return await page.evaluate(() => globalThis.defaultSizes);
}

async function expectValidReport(opts) {
  const { bundleLabel = "bundle.js", statSize = 141 } = opts || {};

  expect(fs.existsSync(path.resolve(__dirname, "./output/report.html"))).toBe(
    true,
  );
  const chartData = await getChartData();
  expect(chartData[0]).toMatchObject({
    label: bundleLabel,
    statSize,
  });
}

function generateJSONReportFrom(statsFilename) {
  childProcess.execSync(
    `../lib/bin/analyzer.js -m json -r output/report.json stats/${statsFilename}`,
    {
      cwd: __dirname,
    },
  );
}

describe("Analyzer", () => {
  beforeAll(async () => {
    browser = await puppeteer.launch();
    await fs.promises.rm(path.resolve(__dirname, "./output"), {
      force: true,
      recursive: true,
    });
  });

  afterEach(async () => {
    await fs.promises.rm(path.resolve(__dirname, "./output"), {
      force: true,
      recursive: true,
    });
  });

  afterAll(async () => {
    await browser.close();
  });

  it("should support stats files with all the information in `children` array", async () => {
    generateReportFrom("with-children-array.json");
    await expectValidReport();
  });

  it("should generate report containing worker bundles", async () => {
    generateReportFrom("with-worker-loader/stats.json");
    const chartData = await getChartData();
    expect(chartData[1]).toMatchObject({
      label: "bundle.worker.js",
    });
  });

  it("should generate report for array webpack.config.js", async () => {
    generateReportFrom("with-array-config/stats.json");
    const chartData = await getChartData();
    expect(chartData).toHaveLength(2);
    expect(chartData[0]).toMatchObject({
      label: "config-1-main.js",
    });
    expect(chartData[1]).toMatchObject({
      label: "config-2-main.js",
    });
  });

  it("should generate report when worker bundles have dynamic imports", async () => {
    generateReportFrom("with-worker-loader-dynamic-import/stats.json");
    const chartData = await getChartData();
    expect(chartData[1]).toMatchObject({
      label: "1.bundle.worker.js",
    });
  });

  it("should not attribute parsed sources across assets that reuse module IDs", () => {
    const statsDir = path.resolve(
      __dirname,
      "./stats/with-worker-loader-dynamic-import",
    );
    // `getViewerData` changes the stats it receives, so read a new copy of them.
    const stats = JSON.parse(
      fs.readFileSync(path.join(statsDir, "stats.json"), "utf8"),
    );

    // Two compilations number their modules from `0`. Module ID `0` is a different module in
    // each asset.
    const moduleId = "0";
    const rootSource = parseBundle(path.join(statsDir, "bundle.js")).modules[
      moduleId
    ];
    const workerSource = parseBundle(path.join(statsDir, "bundle.worker.js"))
      .modules[moduleId];

    expect(rootSource).toEqual(expect.any(String));
    expect(workerSource).not.toBe(rootSource);

    const chartData = getViewerData(stats, statsDir);
    const rootAsset = chartData.find((asset) => asset.label === "bundle.js");

    // `parsedSize` is the length of the parsed source.
    expect(rootAsset.groups).toHaveLength(1);
    expect(rootAsset.groups[0].parsedSize).toBe(rootSource.length);
  });

  it("should not attribute parsed sources across assets that share a module", () => {
    const statsDir = path.resolve(
      __dirname,
      "./stats/with-module-in-multiple-assets",
    );
    // `getViewerData` changes the stats it receives, so read a new copy of them.
    const stats = JSON.parse(
      fs.readFileSync(path.join(statsDir, "stats.json"), "utf8"),
    );

    // `messages.js` is one source module used by two bundles. Each bundle uses a different
    // export, so Webpack creates a different factory for the module in each bundle.
    const sharedModuleId = "906";
    const expectedParsedSizes = {
      "long-message.js": parseBundle(path.join(statsDir, "long-message.js"))
        .modules[sharedModuleId].length,
      "short-message.js": parseBundle(path.join(statsDir, "short-message.js"))
        .modules[sharedModuleId].length,
    };

    expect(expectedParsedSizes["long-message.js"]).not.toBe(
      expectedParsedSizes["short-message.js"],
    );

    const chartData = getViewerData(stats, statsDir);
    const parsedSizes = Object.fromEntries(
      chartData.map((asset) => [
        asset.label,
        asset.groups[0].groups.find((group) => group.label === "messages.js")
          .parsedSize,
      ]),
    );

    expect(parsedSizes).toEqual(expectedParsedSizes);
  });

  it("should show only stat sizes when no bundle can be parsed", () => {
    const statsDir = path.resolve(
      __dirname,
      "./stats/with-module-in-multiple-assets",
    );
    const stats = JSON.parse(
      fs.readFileSync(path.join(statsDir, "stats.json"), "utf8"),
    );
    const logger = new Logger("silent");
    const warn = jest.spyOn(logger, "warn");

    // No asset file is in this directory, so every asset fails to parse.
    const chartData = getViewerData(stats, path.join(statsDir, "src"), {
      logger,
    });

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("No bundles were parsed"),
    );

    for (const asset of chartData) {
      expect(asset.parsedSize).toBeUndefined();
      expect(asset.statSize).toBeGreaterThan(0);
    }
  });

  it("should update the treemap when a chunk is deselected", async () => {
    generateReportFrom("with-worker-loader-dynamic-import/stats.json");
    const page = await browser.newPage();
    try {
      await page.goto(
        url.pathToFileURL(path.resolve(__dirname, "./output/report.html")),
      );

      const chunkLabel = await page.evaluate(
        () => globalThis.chartData[0].label,
      );

      await page.type('input[placeholder="Enter regexp"]', ".");
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        (label) =>
          [
            ...document.querySelectorAll('[class*="foundModulesChunkName"]'),
          ].some((node) => node.textContent.trim() === label),
        {},
        chunkLabel,
      );

      const checkboxChecked = await page.evaluate((label) => {
        const checkboxLabel = [...document.querySelectorAll("label")].find(
          (node) => node.textContent.trim().startsWith(`${label} (`),
        );
        const checkbox = checkboxLabel.querySelector('input[type="checkbox"]');
        checkbox.click();
        return checkbox.checked;
      }, chunkLabel);

      await page.waitForFunction(
        (label) =>
          ![
            ...document.querySelectorAll('[class*="foundModulesChunkName"]'),
          ].some((node) => node.textContent.trim() === label),
        {},
        chunkLabel,
      );

      const visibleChunkLabels = await page.$$eval(
        '[class*="foundModulesChunkName"]',
        (nodes) => nodes.map((node) => node.textContent.trim()),
      );

      expect(checkboxChecked).toBe(false);
      expect(visibleChunkLabels).not.toContain(chunkLabel);
    } finally {
      await page.close();
    }
  });

  it("should list found modules for a search that also matches an empty string", async () => {
    generateReportFrom("with-worker-loader-dynamic-import/stats.json");
    const page = await browser.newPage();
    try {
      await page.goto(
        url.pathToFileURL(path.resolve(__dirname, "./output/report.html")),
      );

      await page.type('input[placeholder="Enter regexp"]', ".*");
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () =>
          document.querySelectorAll('[class*="foundModulesChunkName"]').length >
          0,
      );
      const found = await page.$$('[class*="foundModulesChunkName"]');
      expect(found.length).toBeGreaterThan(0);
    } finally {
      await page.close();
    }
  });

  it("should support stats files with modules inside `chunks` array", async () => {
    generateReportFrom("with-modules-in-chunks/stats.json");
    const chartData = await getChartData();
    expect(chartData).toMatchObject(
      require("./stats/with-modules-in-chunks/expected-chart-data"),
    );
  });

  it("should preserve module order and deduplicate modules for multi-chunk assets", () => {
    const chartData = getViewerData(
      {
        assets: [
          {
            name: "multi-chunk.js",
            size: 5,
            chunks: ["string-chunk", 1],
          },
        ],
        chunks: [],
        entrypoints: {},
        modules: [
          {
            id: 1,
            identifier: "./numeric.js",
            name: "./numeric.js",
            size: 1,
            chunks: [1],
          },
          {
            id: 2,
            identifier: "./shared.js",
            name: "./shared.js",
            size: 1,
            chunks: [1, "string-chunk"],
          },
          {
            id: 3,
            identifier: "./string.js",
            name: "./string.js",
            size: 1,
            chunks: ["string-chunk"],
          },
          {
            id: 4,
            identifier: "./unchunked.js",
            name: "./unchunked.js",
            size: 1,
            chunks: [],
          },
          {
            id: 1,
            identifier: "./duplicate-id.js",
            name: "./duplicate-id.js",
            size: 1,
            chunks: ["string-chunk"],
          },
          {
            id: 5,
            identifier: "webpack/runtime/test",
            name: "webpack/runtime/test",
            moduleType: "runtime",
            size: 1,
            chunks: [1],
          },
        ],
      },
      null,
    );

    expect(chartData[0].groups.map((group) => group.label)).toEqual([
      "numeric.js",
      "shared.js",
      "string.js",
    ]);
  });

  it("should record accurate byte lengths for sources with special chars", async () => {
    generateReportFrom("with-special-chars/stats.json");
    const chartData = await getChartData();
    expect(chartData).toMatchObject(
      require("./stats/with-special-chars/expected-chart-data"),
    );
  });

  it("should support bundles with invalid dynamic require calls", async () => {
    generateReportFrom("with-invalid-dynamic-require.json");
    await expectValidReport({ statSize: 136 });
  });

  it("should use information about concatenated modules generated by webpack 4", async () => {
    generateReportFrom("with-module-concatenation-info/stats.json");
    const chartData = await getChartData();
    expect(chartData[0].groups[0]).toMatchObject(
      require("./stats/with-module-concatenation-info/expected-chart-data"),
    );
  });

  it("should handle stats with minimal configuration", async () => {
    generateReportFrom("minimal-stats/stats.json");
    const chartData = await getChartData();
    expect(chartData).toHaveLength(0);
  });

  // eslint-disable-next-line jest/no-disabled-tests
  it.skip("should not filter out modules that we couldn't find during parsing", async () => {
    generateReportFrom("with-missing-parsed-module/stats.json");
    const chartData = await getChartData();
    let unparsedModules = 0;
    forEachChartItem(chartData, (item) => {
      if (typeof item.parsedSize !== "number") {
        unparsedModules++;
      }
    });
    expect(unparsedModules).toBe(1);
  });

  // eslint-disable-next-line jest/no-disabled-tests
  it.skip("should gracefully parse invalid chunks", async () => {
    generateReportFrom("with-invalid-chunk/stats.json");
    const chartData = await getChartData();
    const invalidChunk = chartData.find((i) => i.label === "invalid-chunk.js");
    expect(invalidChunk.groups).toMatchObject([
      {
        id: 1,
        label: "invalid.js",
        path: "./invalid.js",
        statSize: 24,
      },
    ]);
    expect(invalidChunk.statSize).toBe(24);
    expect(invalidChunk.parsedSize).toBe(30);
  });

  // eslint-disable-next-line jest/no-disabled-tests
  it.skip("should gracefully process missing chunks", async () => {
    generateReportFrom("with-missing-chunk/stats.json");
    const chartData = await getChartData();
    const invalidChunk = chartData.find((i) => i.label === "invalid-chunk.js");
    expect(invalidChunk).toBeDefined();
    expect(invalidChunk.statSize).toBe(24);
    forEachChartItem([invalidChunk], (item) => {
      expect(typeof item.statSize).toBe("number");
      expect(item.parsedSize).toBeUndefined();
    });
    const validChunk = chartData.find((i) => i.label === "valid-chunk.js");
    forEachChartItem([validChunk], (item) => {
      expect(typeof item.statSize).toBe("number");
      expect(typeof item.parsedSize).toBe("number");
    });
  });

  // eslint-disable-next-line jest/no-disabled-tests
  it.skip("should gracefully process missing module chunks", async () => {
    generateReportFrom("with-missing-module-chunks/stats.json");
    const chartData = await getChartData();
    const invalidChunk = chartData.find((i) => i.label === "invalid-chunk.js");
    expect(invalidChunk).toBeDefined();
    expect(invalidChunk.statSize).toBe(568);
    forEachChartItem([invalidChunk], (item) => {
      expect(typeof item.statSize).toBe("number");
      expect(item.parsedSize).toBeUndefined();
    });
    const validChunk = chartData.find((i) => i.label === "valid-chunk.js");
    forEachChartItem([validChunk], (item) => {
      expect(typeof item.statSize).toBe("number");
      expect(typeof item.parsedSize).toBe("number");
    });
  });

  it("should support stats files with js modules chunk", async () => {
    generateReportFrom("with-modules-chunk.json");
    await expectValidReport({ bundleLabel: "bundle.mjs" });
  });

  it("should support stats files with cjs chunk", async () => {
    generateReportFrom("with-cjs-chunk.json");
    await expectValidReport({ bundleLabel: "bundle.cjs" });
  });

  it("should properly parse extremely optimized bundle from webpack 5", async () => {
    generateReportFrom("extremely-optimized-webpack-5-bundle/stats.json");
    const chartData = await getChartData();
    expect(chartData).toMatchObject(
      require("./stats/extremely-optimized-webpack-5-bundle/expected-chart-data"),
    );
  });

  it("should properly parse webpack 5 bundle with single entry", async () => {
    generateReportFrom("webpack-5-bundle-with-single-entry/stats.json");
    const chartData = await getChartData();
    expect(chartData).toMatchObject(
      require("./stats/webpack-5-bundle-with-single-entry/expected-chart-data"),
    );
  });

  it("should properly parse webpack 5 bundle with multiple entries", async () => {
    generateReportFrom("webpack-5-bundle-with-multiple-entries/stats.json");
    const chartData = await getChartData();
    expect(chartData).toMatchObject(
      require("./stats/webpack-5-bundle-with-multiple-entries/expected-chart-data"),
    );
  });

  it("should properly parse webpack 5 bundle with an entry module that is a concatenated module", async () => {
    generateReportFrom(
      "webpack-5-bundle-with-concatenated-entry-module/stats.json",
    );
    const chartData = await getChartData();
    expect(chartData).toMatchObject(
      require("./stats/webpack-5-bundle-with-concatenated-entry-module/expected-chart-data.json"),
    );
  });

  it("should support generating JSON output for the report", async () => {
    generateJSONReportFrom("with-modules-in-chunks/stats.json");

    const chartData = require(path.resolve(__dirname, "output/report.json"));

    expect(chartData).toMatchObject(
      require("./stats/with-modules-in-chunks/expected-chart-data"),
    );
  });

  it("should support stats files with non-asset asset", async () => {
    generateReportFrom("with-non-asset-asset/stats.json");
    await expectValidReport({ bundleLabel: "bundle.js" });
  });

  it("should map chunks correctly to entrypoints", async () => {
    generateReportFrom("with-multiple-entrypoints/stats.json");
    const chartData = await getChartData();
    expect(chartData).toMatchObject(
      require("./stats/with-multiple-entrypoints/expected-chart-data"),
    );
  });

  it("should return empty chartData if there are no entrypoints", async () => {
    generateReportFrom("with-no-entrypoints/stats.json");
    const chartData = await getChartData();
    expect(chartData).toHaveLength(0);
  });

  describe("options", () => {
    describe("title", () => {
      it("should take the --title option", async () => {
        const reportTitle = "A string report title";
        generateReportFrom(
          "with-modules-chunk.json",
          `--title "${reportTitle}"`,
        );

        const generatedReportTitle = await getTitleFromReport();

        expect(generatedReportTitle).toBe(reportTitle);
      });

      it("should take the -t option", async () => {
        const reportTitle = "A string report title";

        generateReportFrom("with-modules-chunk.json", `-t "${reportTitle}"`);

        const generatedReportTitle = await getTitleFromReport();

        expect(generatedReportTitle).toBe(reportTitle);
      });

      it("should use a suitable default title", async () => {
        generateReportFrom("with-modules-chunk.json");

        const generatedReportTitle = await getTitleFromReport();

        expect(generatedReportTitle).toMatch(
          /^webpack-bundle-analyzer \[.* at \d{2}:\d{2}\]/u,
        );
      });
    });

    describe("compression algorithm", () => {
      it("should accept --compression-algorithm brotli", async () => {
        generateReportFrom(
          "with-modules-chunk.json",
          "--compression-algorithm brotli",
        );
        expect(await getCompressionAlgorithm()).toBe("brotli");
      });

      it("should accept --compression-algorithm gzip", async () => {
        generateReportFrom(
          "with-modules-chunk.json",
          "--compression-algorithm gzip",
        );
        expect(await getCompressionAlgorithm()).toBe("gzip");
      });

      if (isZstdSupported) {
        it("should accept --compression-algorithm zstd", async () => {
          generateReportFrom(
            "with-modules-chunk.json",
            "--compression-algorithm zstd",
          );
          expect(await getCompressionAlgorithm()).toBe("zstd");
        });
      }

      it("should default to gzip", async () => {
        generateReportFrom("with-modules-chunk.json");
        expect(await getCompressionAlgorithm()).toBe("gzip");
      });
    });

    describe("default sizes", () => {
      it("should keep an explicit --compression-algorithm", async () => {
        generateReportFrom(
          "with-modules-chunk.json",
          "--compression-algorithm gzip --default-sizes brotli",
        );
        expect(await getCompressionAlgorithm()).toBe("gzip");
      });

      it("should use the --default-sizes algorithm when --compression-algorithm is not given", async () => {
        generateReportFrom("with-modules-chunk.json", "--default-sizes brotli");
        expect(await getCompressionAlgorithm()).toBe("brotli");
        expect(await getDefaultSizes()).toBe("brotli");
      });
    });
  });
});
