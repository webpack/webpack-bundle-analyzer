const { getBuildProblems } = require("../src/buildProblems");

const NO_PROBLEMS = { errors: [], warnings: [] };

describe("getBuildProblems", () => {
  it("should return empty lists when stats have no problems", () => {
    for (const stats of [undefined, null, {}, [], { children: [null] }]) {
      expect(getBuildProblems(stats)).toEqual(NO_PROBLEMS);
    }
  });

  it("should support webpack 5 problems", () => {
    expect(
      getBuildProblems({
        errors: [
          {
            message: "Module not found",
            moduleName: "./src/index.js",
            loc: "3:0-20",
          },
          { message: "No location", moduleName: "./src/a.js" },
        ],
        warnings: [
          { message: "Too big", file: "bundle.js" },
          { message: "Bad chunk", chunkName: "main" },
          { message: "Unknown source" },
        ],
      }),
    ).toEqual({
      errors: [
        { message: "Module not found", source: "./src/index.js 3:0-20" },
        { message: "No location", source: "./src/a.js" },
      ],
      warnings: [
        { message: "Too big", source: "bundle.js" },
        { message: "Bad chunk", source: "main" },
        { message: "Unknown source" },
      ],
    });
  });

  it("should support webpack 4 problems", () => {
    expect(
      getBuildProblems({ errors: ["./src/index.js\nModule not found"] }),
    ).toEqual({
      errors: [{ message: "./src/index.js\nModule not found" }],
      warnings: [],
    });
  });

  it("should remove terminal colors from messages", () => {
    const message = "\u001B[31mUnexpected token\u001B[39m";

    expect(
      getBuildProblems({ errors: [{ message }], warnings: [message] }),
    ).toEqual({
      errors: [{ message: "Unexpected token" }],
      warnings: [{ message: "Unexpected token" }],
    });
  });

  it("should collect problems of child compilations only once", () => {
    const copied = { message: "Copied to the parent" };
    const nested = { message: "Nested" };

    expect(
      getBuildProblems({
        errors: [copied],
        children: [{ errors: [copied], children: [{ warnings: [nested] }] }],
      }),
    ).toEqual({ errors: [copied], warnings: [nested] });
  });

  it("should support an array of stats", () => {
    expect(
      getBuildProblems([
        { errors: [{ message: "First" }] },
        { errors: [{ message: "Second" }] },
      ]),
    ).toEqual({
      errors: [{ message: "First" }, { message: "Second" }],
      warnings: [],
    });
  });
});
