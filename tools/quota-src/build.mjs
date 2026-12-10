import * as esbuild from "esbuild";
await esbuild.build({
  entryPoints: ["src/app.js"], bundle: true, minify: true, format: "iife", target: ["es2020"],
  outfile: "dist/app.js", platform: "browser", inject: ["shims.js"],
  define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
  alias: { os: "os-browserify/browser", path: "path-browserify", util: "util", events: "events" },
  external: [],
  logLevel: "warning",
  plugins: [{ name: "empty", setup(b) {
    b.onResolve({ filter: /CryptoFile$/ }, () => ({ path: process.cwd()+"/cryptofile-shim.js" }));
    for (const m of ["fs","net","tls","crypto","node-localstorage","socks","dns","constants","stream","zlib","http","https","child_process"]) {
      b.onResolve({ filter: new RegExp("^" + m + "$") }, () => ({ path: m, namespace: "empty" }));
    }
    b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "module.exports = {};" }));
  }}],
});
