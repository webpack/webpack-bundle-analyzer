(Array.isArray(self["a.b"]) ? self.a.b : (self.a.b = [])).push([
  [1],
  { 1: function () {} },
]);
(Array.isArray(self.x) ? self.x : (self.x += [])).push([
  [2],
  { 2: function () {} },
]);