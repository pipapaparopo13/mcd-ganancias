// Permite que los tests importen ./tz sin extensión (como hace Next).
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (spec.startsWith("@/")) spec = pathToFileURL(path.join(root, spec.slice(2))).href;
    if ((spec.startsWith(".") || spec.startsWith("file:")) && !path.extname(spec)) {
      const base = spec.startsWith("file:") ? fileURLToPath(spec) : path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      if (existsSync(base + ".ts")) return next(pathToFileURL(base + ".ts").href, ctx);
    }
    return next(spec, ctx);
  },
});
