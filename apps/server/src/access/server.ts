import { createServer } from "node:http";
import { NodeHttpServer } from "@effect/platform-node";
import { database } from "@smartex/database";
import { Effect, Layer, ManagedRuntime, type Redacted } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { SessionCookies } from "./cookies.ts";
import { applicationApi } from "../api.ts";
import { SetupToken } from "./service.ts";

/**
 * A standalone access server for development and integration checks. The
 * product entrypoint composes the same application routes with the simulator.
 */
export type AccessServerOptions = {
  readonly dbPort: number;
  readonly databaseName: string;
  readonly setupToken: Redacted.Redacted<string>;
  readonly cookies: Layer.Layer<SessionCookies>;
  readonly port?: number;
};

export const startAccessServer = async (options: AccessServerOptions) => {
  const layer = HttpRouter.serve(applicationApi, { disableLogger: true }).pipe(
    Layer.provideMerge(
      NodeHttpServer.layer(() => createServer(), { host: "127.0.0.1", port: options.port ?? 0 }),
    ),
    Layer.provide(database(options.dbPort, options.databaseName)),
    Layer.provide(Layer.succeed(SetupToken, options.setupToken)),
    Layer.provide(options.cookies),
  );
  const runtime = ManagedRuntime.make(layer);
  const url = await runtime.runPromise(HttpServer.addressFormattedWith(Effect.succeed));
  return {
    url,
    close: () => runtime.dispose(),
  };
};
