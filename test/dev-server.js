const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "./dev-server");
const WEBPACK_CONFIG_PATH = `${ROOT}/webpack.config.js`;

const webpackConfig = require(WEBPACK_CONFIG_PATH);

const timeout = 15000;

async function deleteOutputDirectory() {
  await fs.promises.rm(webpackConfig.output.path, {
    force: true,
    recursive: true,
  });
}

describe("Webpack Dev Server", () => {
  beforeAll(deleteOutputDirectory);

  afterEach(deleteOutputDirectory);

  it("should save report file to the output directory without bundle parse errors", (done) => {
    const startedAt = Date.now();
    const reportPath = path.resolve(webpackConfig.output.path, "./report.html");
    let stderr = "";
    let finished = false;

    const devServer = spawn(
      path.resolve(__dirname, "../node_modules/.bin/webpack-dev-server"),
      ["--config", WEBPACK_CONFIG_PATH, "--port", "0"],
      {
        cwd: ROOT,
        env: { ...process.env, NO_COLOR: "1" },
      },
    );

    devServer.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    function finish(errorMessage) {
      if (finished) return;
      finished = true;
      // eslint-disable-next-line no-use-before-define
      clearInterval(reportCheckIntervalId);
      devServer.kill();
      if (errorMessage) {
        done(new Error(errorMessage));
        return;
      }
      devServer.once("close", () => {
        try {
          const reportHtml = fs.readFileSync(reportPath, "utf8");
          const chartDataMatch = reportHtml.match(
            /window\.chartData = (.*?);/u,
          );
          expect(stderr).not.toContain("Error parsing bundle asset");
          expect(stderr).not.toContain("No bundles were parsed");
          expect(chartDataMatch).not.toBeNull();

          const chartData = JSON.parse(chartDataMatch[1]);
          expect(chartData[0]).toMatchObject({
            label: "bundle.js",
            parsedSize: expect.any(Number),
            gzipSize: expect.any(Number),
          });
          expect(chartData[0].parsedSize).toBeGreaterThan(0);
          expect(chartData[0].gzipSize).toBeGreaterThan(0);
          done();
        } catch (err) {
          done(err);
        }
      });
    }

    const reportCheckIntervalId = setInterval(() => {
      if (
        fs.existsSync(reportPath) &&
        stderr.includes("Webpack Bundle Analyzer saved report to")
      ) {
        finish();
      } else if (Date.now() - startedAt > timeout - 1000) {
        finish(
          `report file wasn't found in "${webpackConfig.output.path}" directory`,
        );
      }
    }, 300);
  });
});
