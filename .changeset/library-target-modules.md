---
"webpack-bundle-analyzer": patch
---

Fix missing or wrong parsed and compressed module sizes in webpack 4 bundles that assign the library to a target, such as `output.libraryTarget: "window"` or `"commonjs2"`.
