---
"webpack-bundle-analyzer": patch
---

Support placeholders like `[fullhash]` in `output.path`. Parsed and compressed sizes were missing, and reports were saved to a directory named after the placeholder.
