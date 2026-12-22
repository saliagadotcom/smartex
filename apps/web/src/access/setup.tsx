import { useRef, useState, type FormEvent } from "react";
import { Effect } from "effect";
import { accessCopy } from "../i18n/access.ts";
import { useI18n } from "../i18n/index.ts";
import { Button, Field, FieldError, FirstRunFrame, Input, Label } from "../ui/index.ts";
import type { AccessClient } from "./client.ts";
import { submitSetup } from "./commands.ts";
import {
  setupFailure,
  setupProblem,
  setupSubmittable,
  type SetupDraft,
  type SetupProblem,
} from "./forms.ts";
import { ProvisionalNotice } from "./notice.tsx";
import type { AccessEvent } from "./state.ts";

const copy: Record<SetupProblem, string> = {
  token: "Enter the setup token.",
  length: "Use at least 12 characters.",
  confirmation: "The passwords do not match.",
  proof: "That setup token was rejected. Check the token and try again.",
  input: "The service rejected that password. Check the length and try again.",
  unavailable: "The service is unavailable. Try again.",
};

const empty: SetupDraft = { token: "", password: "", confirmation: "" };

type SetupFormProps = {
  readonly client: AccessClient;
  readonly nextRequest: () => number;
  readonly onEvent: (event: AccessEvent) => void;
};

/** The confirmed fresh installation: token, new password, confirmation, submit. */
export function SetupForm({ client, nextRequest, onEvent }: SetupFormProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<SetupDraft>(empty);
  const [problem, setProblem] = useState<SetupProblem>();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const token = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);

  const focusProblem = (value: SetupProblem | undefined) => {
    const target =
      value === "token" || value === "proof"
        ? token
        : value === "length" || value === "input"
          ? password
          : value === "confirmation"
            ? confirmation
            : undefined;
    target?.current?.focus();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current || !setupSubmittable(draft, saving)) return;
    const invalid = setupProblem(draft);
    if (invalid !== undefined) {
      setProblem(invalid);
      focusProblem(invalid);
      return;
    }
    busy.current = true;
    setSaving(true);
    setProblem(undefined);
    const current = nextRequest();
    onEvent({ _tag: "AttemptStarted", request: current });
    void Effect.runPromise(submitSetup(client, current, draft)).then((outcome) => {
      busy.current = false;
      setSaving(false);
      onEvent(outcome);
      const failure = setupFailure(outcome);
      if (failure !== undefined) {
        setProblem(failure);
        focusProblem(failure);
      }
    });
  };

  const invalid =
    problem === "token"
      ? "token"
      : problem === "length"
        ? "password"
        : problem === "confirmation"
          ? "confirmation"
          : undefined;

  return (
    <FirstRunFrame title={t("Set initial password")} description={t(accessCopy.setup)}>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <Field>
          <Label htmlFor="setup-token">{t("Setup token")}</Label>
          <Input
            id="setup-token"
            ref={token}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder={t("Enter the setup token")}
            value={draft.token}
            onChange={(event) => setDraft({ ...draft, token: event.target.value })}
            aria-invalid={invalid === "token" || undefined}
            aria-describedby={problem === undefined ? undefined : "setup-problem"}
          />
        </Field>
        <Field>
          <Label htmlFor="setup-password">{t("New password")}</Label>
          <Input
            id="setup-password"
            ref={password}
            type="password"
            autoComplete="new-password"
            placeholder={t("At least 12 characters")}
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            aria-invalid={invalid === "password" || undefined}
            aria-describedby={problem === undefined ? undefined : "setup-problem"}
          />
        </Field>
        <Field>
          <Label htmlFor="setup-confirmation">{t("Confirm password")}</Label>
          <Input
            id="setup-confirmation"
            ref={confirmation}
            type="password"
            autoComplete="new-password"
            placeholder={t("Enter the password again")}
            value={draft.confirmation}
            onChange={(event) => setDraft({ ...draft, confirmation: event.target.value })}
            aria-invalid={invalid === "confirmation" || undefined}
            aria-describedby={problem === undefined ? undefined : "setup-problem"}
          />
        </Field>
        {problem !== undefined && <FieldError id="setup-problem">{t(copy[problem])}</FieldError>}
        <Button
          className="h-auto min-h-8 whitespace-normal"
          type="submit"
          busy={saving}
          disabled={!setupSubmittable(draft, saving)}
        >
          {t("Set password and sign in")}
        </Button>
        <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          {t(accessCopy.hint)}
        </p>
        <ProvisionalNotice />
      </form>
    </FirstRunFrame>
  );
}
