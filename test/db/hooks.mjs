import { registerHooks } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "./sources" && ctx.parentURL?.endsWith("/lib/ledger.ts"))
      return { url: pathToFileURL(path.join(root, "test/db/mock-sources.ts")).href, shortCircuit: true };
    return next(spec, ctx);
  },
});
