---
"webpack-bundle-analyzer": patch
---

Fix the report freezing when a search can match an empty string, such as `.*` or `lodash|`.
