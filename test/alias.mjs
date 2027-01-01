// Lets `node --test` load the app's sources: resolves "@/…" and next/server.
import { registerHooks } from "node:module";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.ts`, src).href, context);
    if (specifier === "next/server") return next("next/server.js", context);
    return next(specifier, context);
  },
});
