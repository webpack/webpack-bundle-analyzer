const crypto = require("node:crypto");
const { once } = require("node:events");
const net = require("node:net");

const WebSocket = require("ws");

const Logger = require("../src/Logger");
const { getEntrypoints, startServer } = require("../src/viewer");

describe("WebSocket server", () => {
  it("should not crash when an error is emitted on the websocket", (done) => {
    const bundleStats = {
      assets: [{ name: "bundle.js", chunks: [0] }],
    };

    const options = {
      openBrowser: false,
      logger: new Logger("silent"),
      port: 0,
      analyzerUrl: () => "",
    };

    startServer(bundleStats, options)
      .then(({ http: server }) => {
        // The GUID constant defined in WebSocket protocol
        // https://tools.ietf.org/html/rfc6455#section-1.3
        const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

        // The client-generated "Sec-WebSocket-Key" header field value.
        const key = crypto.randomBytes(16).toString("base64");

        // The server-generated "Sec-WebSocket-Accept" header field value.
        const accept = crypto
          .createHash("sha1")
          .update(key + GUID)
          .digest("base64");

        const socket = net.createConnection(server.address().port, () => {
          socket.write(
            [
              "GET / HTTP/1.1",
              "Host: localhost",
              "Upgrade: websocket",
              "Connection: Upgrade",
              `Sec-WebSocket-Key: ${key}`,
              "Sec-WebSocket-Version: 13",
              "",
              "",
            ].join("\r\n"),
          );
        });

        socket.on("close", () => {
          server.close(done);
        });

        let count = 0;
        socket.on("data", (chunk) => {
          ++count;
          const expected = Buffer.from(
            [
              "HTTP/1.1 101 Switching Protocols",
              "Upgrade: websocket",
              "Connection: Upgrade",
              `Sec-WebSocket-Accept: ${accept}`,
              "",
              "",
            ].join("\r\n"),
          );

          // Because data may be received in multiple chunks, only check the first one
          if (count === 1) {
            expect(chunk.equals(expected)).toBe(true);
          }

          // Send a WebSocket frame with a reserved opcode (5) to trigger an error
          // to be emitted on the server.
          socket.write(Buffer.from([0x85, 0x00]));
        });
      })
      .catch(done);
  });
});

describe("Build problems in server mode", () => {
  it("should be updated after a rebuild", async () => {
    const assets = [{ name: "bundle.js", chunks: [0] }];
    const server = await startServer(
      { assets, errors: [{ message: "First build" }] },
      {
        openBrowser: false,
        logger: new Logger("silent"),
        port: 0,
        analyzerUrl: () => "",
        reportTitle: "Report",
        compressionAlgorithm: "gzip",
      },
    );
    const { port } = server.http.address();
    const getReport = async () =>
      (await fetch(`http://127.0.0.1:${port}/`)).text();
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    // Terminating a client that is still connecting emits an error
    client.on("error", () => {});

    try {
      // Without a deadline a missing event would skip the cleanup below
      const signal = AbortSignal.timeout(5000);

      await once(client, "open", { signal });
      expect(await getReport()).toContain("First build");

      const message = once(client, "message", { signal });
      server.updateChartData({
        assets,
        warnings: [{ message: "Second build" }],
      });

      const [data] = await message;
      expect(JSON.parse(data)).toMatchObject({
        event: "chartDataUpdated",
        buildProblems: {
          errors: [],
          warnings: [{ message: "Second build" }],
        },
      });

      const report = await getReport();
      expect(report).toContain("Second build");
      expect(report).not.toContain("First build");
    } finally {
      client.terminate();
      server.ws.close();
      server.http.closeAllConnections();
      await new Promise((resolve) => {
        server.http.close(resolve);
      });
    }
  });
});

describe("getEntrypoints", () => {
  it("should get all entrypoints", () => {
    const bundleStats = {
      entrypoints: {
        A: {
          name: "A",
          assets: [
            {
              name: "chunkA.js",
            },
          ],
        },
        B: {
          name: "B",
          assets: [
            {
              name: "chunkA.js",
            },
            {
              name: "chunkB.js",
            },
          ],
        },
      },
    };
    expect(JSON.stringify(getEntrypoints(bundleStats))).toBe(
      JSON.stringify(["A", "B"]),
    );
  });

  it("should handle when bundlestats is null or undefined", () => {
    expect(JSON.stringify(getEntrypoints(null))).toBe(JSON.stringify([]));
    expect(JSON.stringify(getEntrypoints(undefined))).toBe(JSON.stringify([]));
  });

  it("should handle when bundlestats is empty", () => {
    const bundleStatsWithoutEntryPoints = {};
    expect(JSON.stringify(getEntrypoints(bundleStatsWithoutEntryPoints))).toBe(
      JSON.stringify([]),
    );
  });

  it("should handle when entrypoints is empty", () => {
    const bundleStatsEmptyEntryPoint = { entrypoints: {} };
    expect(JSON.stringify(getEntrypoints(bundleStatsEmptyEntryPoint))).toBe(
      JSON.stringify([]),
    );
  });
});
