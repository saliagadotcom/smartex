import { createCompany, listCompanies, removeCompany } from "@smartex/database";
import { AccessUnavailable, ApplicationApi, SignInRequired } from "@smartex/domain";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { AccessHandlers, guarded, respond } from "./access/http.ts";
import { status } from "./access/service.ts";

const ownerOnly = <A, E, R>(operation: Effect.Effect<A, E, R>) =>
  respond(
    guarded(
      Effect.gen(function* () {
        if ((yield* status)._tag !== "SignedIn") return yield* new SignInRequired();
        return yield* operation;
      }),
    ),
  );

const unavailable = () => new AccessUnavailable();
const CompanyHandlers = HttpApiBuilder.group(ApplicationApi, "companies", (handlers) =>
  handlers.handleAll({
    list: () => ownerOnly(listCompanies.pipe(Effect.mapError(unavailable))),
    create: ({ payload }) =>
      ownerOnly(createCompany(payload).pipe(Effect.catchTag("SqlError", unavailable))),
    remove: ({ params }) =>
      ownerOnly(removeCompany(params.id).pipe(Effect.catchTag("SqlError", unavailable))),
  }),
);

export const applicationApi = HttpApiBuilder.layer(ApplicationApi).pipe(
  Layer.provide([AccessHandlers, CompanyHandlers]),
);
