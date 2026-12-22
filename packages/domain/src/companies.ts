import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { AccessApi, AccessUnavailable } from "./access.ts";

const CompanyId = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2147483647 }));
export const CreateCompany = Schema.Struct({
  name: Schema.Trim.check(
    Schema.isMinLength(1),
    Schema.makeFilter((name) => !name.includes("\0")),
  ),
});
export type CreateCompany = typeof CreateCompany.Type;
export const Company = Schema.Struct({ id: CompanyId, name: Schema.NonEmptyString });
export type Company = typeof Company.Type;

export class SignInRequired extends Schema.TaggedError<SignInRequired>()(
  "SignInRequired",
  {},
  { httpApiStatus: 401 },
) {}
export class CompanyNameConflict extends Schema.TaggedError<CompanyNameConflict>()(
  "CompanyNameConflict",
  {},
  { httpApiStatus: 409 },
) {}
export class CompanyNotFound extends Schema.TaggedError<CompanyNotFound>()(
  "CompanyNotFound",
  {},
  { httpApiStatus: 404 },
) {}
export class InvalidCompanyInput extends Schema.TaggedError<InvalidCompanyInput>()(
  "InvalidCompanyInput",
  {},
  { httpApiStatus: 400 },
) {}

const invalid = InvalidCompanyInput.pipe(
  HttpApiSchema.asNoContent({ decode: () => new InvalidCompanyInput() }),
);
const errors = [SignInRequired, AccessUnavailable] as const;
export const ApplicationApi = AccessApi.add(
  HttpApiGroup.make("companies").add(
    HttpApiEndpoint.get("list", "/api/companies", {
      success: Schema.Array(Company),
      error: errors,
    }),
    HttpApiEndpoint.post("create", "/api/companies", {
      payload: CreateCompany,
      success: Company.pipe(HttpApiSchema.status(201)),
      error: [...errors, invalid, CompanyNameConflict],
    }),
    HttpApiEndpoint.delete("remove", "/api/companies/:id", {
      params: { id: CompanyId },
      success: HttpApiSchema.NoContent,
      error: [...errors, invalid, CompanyNotFound],
    }),
  ),
);
