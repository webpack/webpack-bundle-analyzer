---
"webpack-bundle-analyzer": patch
---

Fix the report URL being invalid when the server host is an IPv6 address, such as `::1`.
