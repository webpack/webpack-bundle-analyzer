const fs = require("node:fs");
const path = require("node:path");
const url = require("node:url");
const puppeteer = require("puppeteer");
const BundleAnalyzerPlugin = require("../src/BundleAnalyzerPlugin");
const Logger = require("../src/Logger");
const { isZstdSupported } = require("../src/sizeUtils");
const {
  forEachWebpackVersion,
  makeWebpackConfig,
  webpackCompile,
} = require("./helpers");

function getChartDataFromJSONReport(reportFilename = "report.json") {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, `output/${reportFilename}`),
      "utf8",
    ),
  );
}

describe("Plugin options", () => {
  describe("options", () => {
    it("should be optional", () => {
      expect(() => new BundleAnalyzerPlugin()).not.toThrow();
    });
  });
});

describe("Plugin", () => {
  let browser;

  async function getTitleFromReport(reportFilename = "report.html") {
    const page = await browser.newPage();
    await page.goto(
      url.pathToFileURL(path.resolve(__dirname, `./output/${reportFilename}`)),
    );
    return await page.title();
  }

  async function getChartDataFromReport(reportFilename = "report.html") {
    const page = await browser.newPage();
    await page.goto(
      url.pathToFileURL(path.resolve(__dirname, `./output/${reportFilename}`)),
    );
    return await page.evaluate(() => globalThis.chartData);
  }

  async function expectValidReport(opts) {
    const {
      bundleFilename = "bundle.js",
      reportFilename = "report.html",
      bundleLabel = "bundle.js",
      statSize = 141,
      parsedSize = 2821,
      gzipSize,
    } = { gzipSize: 770, ...opts };

    expect(
      fs.existsSync(path.resolve(__dirname, `./output/${bundleFilename}`)),
    ).toBe(true);
    expect(
      fs.existsSync(path.resolve(__dirname, `./output/${reportFilename}`)),
    ).toBe(true);
    const chartData = await getChartDataFromReport(reportFilename);

    const expected = {
      label: bundleLabel,
      statSize,
      parsedSize,
    };

    if (typeof gzipSize !== "undefined") {
      expected.gzipSize = gzipSize;
    }

    if (typeof opts.brotliSize !== "undefined") {
      expected.brotliSize = opts.brotliSize;
    }

    if (typeof opts.zstdSize !== "undefined") {
      expected.zstdSize = opts.zstdSize;
    }

    expect(chartData[0]).toMatchObject(expected);
  }

  beforeEach(async () => {
    browser = await puppeteer.launch();
    await fs.promises.rm(path.resolve(__dirname, "./output"), {
      force: true,
      recursive: true,
    });
  });

  afterEach(async () => {
    await browser.close();
    await fs.promises.rm(path.resolve(__dirname, "./output"), {
      force: true,
      recursive: true,
    });
  });

  forEachWebpackVersion(["4"], ({ it, webpackCompile }) => {
    // Webpack 5 doesn't support `jsonpFunction` option
    it("should support webpack config with custom `jsonpFunction` name", async () => {
      const config = makeWebpackConfig({
        multipleChunks: true,
      });

      config.output.jsonpFunction = "somethingCompletelyDifferent";

      await webpackCompile(config);

      await expectValidReport({
        parsedSize: 1349,
        gzipSize: 358,
      });
    });
  });

  /* eslint jest/no-standalone-expect: ["error", { additionalTestBlockFunctions: ["forEachWebpackVersion"] }] */
  forEachWebpackVersion(({ it, webpackCompile }) => {
    it("should allow to generate json report", async () => {
      const config = makeWebpackConfig({
        analyzerOpts: {
          analyzerMode: "json",
        },
      });

      await webpackCompile(config);

      const chartData = await getChartDataFromJSONReport();
      expect(chartData).toBeDefined();
    });

    it("should start a server without opening a browser", async () => {
      const analyzerUrl = jest.fn(() => "http://analyzer.test");
      const config = makeWebpackConfig({
        analyzerOpts: {
          analyzerMode: "server",
          analyzerPort: "auto",
          analyzerUrl,
          openAnalyzer: false,
        },
      });
      const [plugin] = config.plugins;

      try {
        await webpackCompile(config);
        const server = await plugin.server;
        expect(server.http.listening).toBe(true);
        expect(analyzerUrl).toHaveBeenCalledWith(
          expect.objectContaining({
            listenHost: "127.0.0.1",
            listenPort: 0,
            boundAddress: expect.objectContaining({
              address: "127.0.0.1",
              port: expect.any(Number),
            }),
          }),
        );
      } finally {
        if (plugin.server) {
          try {
            const server = await plugin.server;
            server.ws.close();
            await new Promise((resolve) => {
              server.http.close(resolve);
            });
          } catch {
            // Ignore server cleanup error
          }
        }
      }
    });

    it("should update chart data when a plugin instance is reused in server mode", async () => {
      const plugin = new BundleAnalyzerPlugin({
        analyzerMode: "server",
        analyzerPort: "auto",
        openAnalyzer: false,
        logLevel: "error",
      });
      const firstConfig = makeWebpackConfig();
      const secondConfig = makeWebpackConfig();

      firstConfig.output.path = path.resolve(__dirname, "./output/first");
      firstConfig.plugins = [plugin];
      secondConfig.output.path = path.resolve(__dirname, "./output/second");
      secondConfig.plugins = [plugin];

      try {
        await webpackCompile(firstConfig);
        const server = await plugin.server;
        const updateChartDataSpy = jest.spyOn(server, "updateChartData");

        await webpackCompile(secondConfig);

        expect(updateChartDataSpy).toHaveBeenCalledTimes(1);
        expect(updateChartDataSpy).toHaveBeenCalledWith(
          expect.any(Object),
          path.resolve(__dirname, "./output/second"),
          expect.anything(),
        );
      } finally {
        if (plugin.server) {
          try {
            const server = await plugin.server;
            server.ws.close();
            await new Promise((resolve) => {
              server.http.close(resolve);
            });
          } catch {
            // Ignore server cleanup error
          }
        }
      }
    });

    it("should use each compiler output path when a plugin instance is reused", async () => {
      const plugin = new BundleAnalyzerPlugin({
        analyzerMode: "json",
        logLevel: "error",
      });
      const firstConfig = makeWebpackConfig();
      const secondConfig = makeWebpackConfig();

      firstConfig.output.path = path.resolve(__dirname, "./output/first");
      firstConfig.plugins = [plugin];
      secondConfig.output.path = path.resolve(__dirname, "./output/second");
      secondConfig.plugins = [plugin];

      await webpackCompile([firstConfig, secondConfig]);

      for (const output of ["first", "second"]) {
        const reportPath = path.resolve(
          __dirname,
          `./output/${output}/report.json`,
        );
        expect(fs.existsSync(reportPath)).toBe(true);
        expect(JSON.parse(fs.readFileSync(reportPath, "utf8"))).not.toEqual([]);
      }
    });

    it("should support webpack config with `multi` module", async () => {
      const config = makeWebpackConfig();

      config.entry.bundle = ["./src/a.js", "./src/b.js"];

      await webpackCompile(config);

      const chartData = await getChartDataFromReport();
      const bundleGroup = chartData.find(
        (group) => group.label === "bundle.js",
      );

      expect(bundleGroup.groups).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            label: "src",
            path: "./src",
            groups: expect.arrayContaining([
              expect.objectContaining({
                label: "a.js",
                path: "./src/a.js",
              }),
              expect.objectContaining({
                label: "b.js",
                path: "./src/b.js",
              }),
            ]),
          }),
        ]),
      );
    });

    it("should parse bundles from an in-memory compiler.outputFileSystem", async () => {
      const files = new Map();
      const memoryFs = {
        join: path.join,
        mkdirp(_dir, callback) {
          callback(null);
        },
        mkdir(_dir, optionsOrCallback, callback) {
          const cb =
            typeof optionsOrCallback === "function"
              ? optionsOrCallback
              : callback;
          cb(null);
        },
        rmdir(_dir, callback) {
          callback(null);
        },
        unlink(filePath, callback) {
          files.delete(filePath);
          callback(null);
        },
        stat(filePath, callback) {
          if (!files.has(filePath)) {
            callback(
              Object.assign(new Error(`ENOENT: ${filePath}`), {
                code: "ENOENT",
              }),
            );
            return;
          }
          const data = files.get(filePath);
          callback(null, {
            isFile: () => true,
            isDirectory: () => false,
            size: data.length,
          });
        },
        writeFile(filePath, data, callback) {
          files.set(
            filePath,
            Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8"),
          );
          callback(null);
        },
        readFile(filePath, optionsOrCallback, callback) {
          const cb =
            typeof optionsOrCallback === "function"
              ? optionsOrCallback
              : callback;
          if (!files.has(filePath)) {
            cb(
              Object.assign(new Error(`ENOENT: ${filePath}`), {
                code: "ENOENT",
              }),
            );
            return;
          }
          const data = files.get(filePath);
          const encoding =
            typeof optionsOrCallback === "string"
              ? optionsOrCallback
              : optionsOrCallback?.encoding;
          cb(null, encoding ? data.toString(encoding) : data);
        },
        readFileSync(filePath, encoding) {
          if (!files.has(filePath)) {
            throw Object.assign(new Error(`ENOENT: ${filePath}`), {
              code: "ENOENT",
            });
          }
          const data = files.get(filePath);
          return encoding ? data.toString(encoding) : data;
        },
      };

      const config = makeWebpackConfig({
        analyzerOpts: {
          analyzerMode: "json",
        },
      });
      const [analyzerPlugin] = config.plugins;
      const warnSpy = jest.fn();
      const originalApply = analyzerPlugin.apply.bind(analyzerPlugin);
      analyzerPlugin.apply = (compiler) => {
        originalApply(compiler);
        analyzerPlugin.logger = {
          debug: jest.fn(),
          info: jest.fn(),
          warn: warnSpy,
          error: jest.fn(),
        };
      };
      config.plugins = [
        {
          apply(compiler) {
            compiler.outputFileSystem = memoryFs;
          },
        },
        analyzerPlugin,
      ];

      await webpackCompile(config);

      expect(fs.existsSync(path.resolve(__dirname, "./output/bundle.js"))).toBe(
        false,
      );
      expect(warnSpy).not.toHaveBeenCalled();

      const chartData = getChartDataFromJSONReport();
      const bundleChartData = chartData.find(
        (asset) => asset.label === "bundle.js",
      );
      expect(bundleChartData).toMatchObject({
        label: "bundle.js",
        parsedSize: expect.any(Number),
        gzipSize: expect.any(Number),
      });
      expect(bundleChartData.parsedSize).toBeGreaterThan(0);
      expect(bundleChartData.gzipSize).toBeGreaterThan(0);
    });
  });

  describe("getBundleDirFromCompiler", () => {
    it("should return null for async-only outputFileSystem without readFileSync", () => {
      const plugin = new BundleAnalyzerPlugin();
      const outputPath = "/virtual/dist";

      expect(
        plugin.getBundleDirFromCompiler({
          outputPath,
          outputFileSystem: {
            readFile: jest.fn(),
          },
        }),
      ).toBeNull();
    });

    it("should return outputPath when outputFileSystem supports readFileSync or is disk-only", () => {
      const plugin = new BundleAnalyzerPlugin();
      const outputPath = "/virtual/dist";

      expect(
        plugin.getBundleDirFromCompiler({
          outputPath,
          outputFileSystem: {
            readFile: jest.fn(),
            readFileSync: jest.fn(),
          },
        }),
      ).toBe(outputPath);

      expect(
        plugin.getBundleDirFromCompiler({
          outputPath,
          outputFileSystem: {
            writeFile: jest.fn(),
          },
        }),
      ).toBe(outputPath);

      expect(
        plugin.getBundleDirFromCompiler({
          outputPath,
          outputFileSystem: null,
        }),
      ).toBe(outputPath);
    });
  });

  describe("options", () => {
    describe("excludeAssets", () => {
      forEachWebpackVersion(({ it, webpackCompile }) => {
        it("should filter out assets from the report", async () => {
          const config = makeWebpackConfig({
            multipleChunks: true,
            analyzerOpts: {
              excludeAssets: "manifest",
            },
          });

          await webpackCompile(config);

          const chartData = await getChartDataFromReport();
          expect(chartData.map((i) => i.label)).toEqual(["bundle.js"]);
        });
      });
    });

    describe("generateStatsFile", () => {
      function readStats(statsFilename = "stats.json") {
        return JSON.parse(
          fs.readFileSync(
            path.resolve(__dirname, `./output/${statsFilename}`),
            "utf8",
          ),
        );
      }

      forEachWebpackVersion(({ it, webpackCompile }) => {
        it("should generate a stats file", async () => {
          const config = makeWebpackConfig({
            analyzerOpts: {
              analyzerMode: "disabled",
              generateStatsFile: true,
            },
          });

          await webpackCompile(config);

          expect(readStats().assets.map((asset) => asset.name)).toContain(
            "bundle.js",
          );
        });
      });

      it("should not generate a stats file by default", async () => {
        const config = makeWebpackConfig({
          analyzerOpts: {
            analyzerMode: "disabled",
          },
        });

        await webpackCompile(config, "4");

        expect(
          fs.existsSync(path.resolve(__dirname, "./output/stats.json")),
        ).toBe(false);
      });

      it("should support a custom `statsFilename`", async () => {
        const config = makeWebpackConfig({
          analyzerOpts: {
            analyzerMode: "disabled",
            generateStatsFile: true,
            statsFilename: "custom-stats.json",
          },
        });

        await webpackCompile(config, "4");

        expect(readStats("custom-stats.json").assets).toBeDefined();
      });

      it("should create missing directories for a nested `statsFilename`", async () => {
        const config = makeWebpackConfig({
          analyzerOpts: {
            analyzerMode: "disabled",
            generateStatsFile: true,
            statsFilename: "nested/dir/stats.json",
          },
        });

        await webpackCompile(config, "4");

        expect(readStats("nested/dir/stats.json").assets).toBeDefined();
      });

      it("should support an absolute `statsFilename`", async () => {
        const statsFilepath = path.resolve(
          __dirname,
          "./output/absolute/stats.json",
        );
        const config = makeWebpackConfig({
          analyzerOpts: {
            analyzerMode: "disabled",
            generateStatsFile: true,
            statsFilename: statsFilepath,
          },
        });

        await webpackCompile(config, "4");

        expect(fs.existsSync(statsFilepath)).toBe(true);
      });
    });

    describe("reportTitle", () => {
      it("should have a sensible default", async () => {
        const config = makeWebpackConfig();
        await webpackCompile(config, "4");
        const generatedReportTitle = await getTitleFromReport();
        expect(generatedReportTitle).toMatch(
          /^webpack-bundle-analyzer \[.* at \d{2}:\d{2}\]/u,
        );
      });

      it("should support a string value", async () => {
        const reportTitle = "A string report title";
        const config = makeWebpackConfig({
          analyzerOpts: {
            reportTitle,
          },
        });
        await webpackCompile(config, "4");
        const generatedReportTitle = await getTitleFromReport();
        expect(generatedReportTitle).toBe(reportTitle);
      });

      it("should support a function value", async () => {
        const reportTitleResult = "A string report title";
        const config = makeWebpackConfig({
          analyzerOpts: {
            reportTitle: () => reportTitleResult,
          },
        });
        await webpackCompile(config, "4");
        const generatedReportTitle = await getTitleFromReport();
        expect(generatedReportTitle).toBe(reportTitleResult);
      });

      it("should propagate an error in a function", async () => {
        const reportTitleError = new Error("test");
        const config = makeWebpackConfig({
          analyzerOpts: {
            reportTitle: () => {
              throw reportTitleError;
            },
          },
        });

        let error = null;
        try {
          await webpackCompile(config, "4");
        } catch (err) {
          error = err;
        }

        expect(error).toBe(reportTitleError);
      });
    });

    describe("compressionAlgorithm", () => {
      it("should default to gzip", async () => {
        const config = makeWebpackConfig({ analyzerOpts: {} });
        await webpackCompile(config, "4");
        await expectValidReport({ parsedSize: 1317, gzipSize: 341 });
      });

      it("should support gzip", async () => {
        const config = makeWebpackConfig({
          analyzerOpts: { compressionAlgorithm: "gzip" },
        });
        await webpackCompile(config, "4");
        await expectValidReport({ parsedSize: 1317, gzipSize: 341 });
      });

      it("should support brotli", async () => {
        const config = makeWebpackConfig({
          analyzerOpts: { compressionAlgorithm: "brotli" },
        });
        await webpackCompile(config, "4");
        await expectValidReport({
          gzipSize: undefined,
          parsedSize: 1317,
          brotliSize: 295,
        });
      });

      if (isZstdSupported) {
        it("should support zstd", async () => {
          const config = makeWebpackConfig({
            analyzerOpts: { compressionAlgorithm: "zstd" },
          });
          await webpackCompile(config, "4");
          await expectValidReport({
            parsedSize: 1317,
            gzipSize: undefined,
            brotliSize: undefined,
            zstdSize: 345,
          });
        });
      }

      describe("logLevel", () => {
        it("should use compiler.getInfrastructureLogger directly when logLevel is not provided", () => {
          const plugin = new BundleAnalyzerPlugin();
          const mockInfraLogger = {
            warn: jest.fn(),
            info: jest.fn(),
            error: jest.fn(),
          };
          const mockCompiler = {
            getInfrastructureLogger: jest.fn(() => mockInfraLogger),
            hooks: {
              done: { tapAsync: jest.fn() },
            },
          };

          plugin.apply(mockCompiler);

          expect(mockCompiler.getInfrastructureLogger).toHaveBeenCalledWith(
            "webpack-bundle-analyzer",
          );
          expect(plugin.logger).toBe(mockInfraLogger);
        });

        it("should wrap infrastructure logger and emit deprecation warning when logLevel is provided", () => {
          const plugin = new BundleAnalyzerPlugin({ logLevel: "info" });
          const mockInfraLogger = {
            warn: jest.fn(),
            info: jest.fn(),
            error: jest.fn(),
          };
          const mockCompiler = {
            getInfrastructureLogger: jest.fn(() => mockInfraLogger),
            hooks: {
              done: { tapAsync: jest.fn() },
            },
          };

          plugin.apply(mockCompiler);

          expect(mockCompiler.getInfrastructureLogger).toHaveBeenCalledWith(
            "webpack-bundle-analyzer",
          );
          expect(mockInfraLogger.warn).toHaveBeenCalledWith(
            expect.stringContaining("The 'logLevel' option is deprecated"),
          );
          expect(plugin.logger).not.toBe(mockInfraLogger);
        });

        it("should fall back to Logger when compiler.getInfrastructureLogger is undefined", () => {
          const plugin = new BundleAnalyzerPlugin({ logLevel: "warn" });
          const mockCompiler = {
            hooks: {
              done: { tapAsync: jest.fn() },
            },
          };

          plugin.apply(mockCompiler);

          expect(plugin.logger).toBeInstanceOf(Logger);
          expect(plugin.logger.activeLevels.has("warn")).toBe(true);
          expect(plugin.logger.activeLevels.has("info")).toBe(false);
        });
      });
    });
  });
});
