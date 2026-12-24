---
"webpack-bundle-analyzer": patch
---

Fix parsed and compressed sizes disappearing for Webpack 5 DLL bundles whose bootstrap IIFE is assigned to a library variable (`var lib; lib = (() => { ... })();`).
