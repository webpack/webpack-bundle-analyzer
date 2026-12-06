---
"webpack-bundle-analyzer": patch
---

Read bundle assets from `compiler.outputFileSystem` instead of Node's `fs` to support in-memory filesystems such as `memfs` used by `webpack-dev-server` v4+.
