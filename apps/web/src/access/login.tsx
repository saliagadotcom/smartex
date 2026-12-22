import { useCallback, useRef, useState, type FormEvent } from "react";
import { Effect } from "effect";
import { accessCopy } from "../i18n/access.ts";
import { useI18n } from "../i18n/index.ts";
import {
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldError,
  FirstRunFrame,
  Input,
  Label,
} from "../ui/index.ts";
import type { AccessClient } from "./client.ts";
import { submitLogin } from "./commands.ts";
import {
  loginFailure,
  loginPayload,
  loginSubmittable,
  termsEndReached,
  type LoginDraft,
  type LoginProblem,
} from "./forms.ts";
import { ProvisionalNotice } from "./notice.tsx";
import type { AccessEvent, SignInNotice } from "./state.ts";

/** The fixed account label; identity never comes from the sign-in response. */
const account = "SmartEx";

const copy: Record<LoginProblem, string> = {
  rejected: "Sign-in failed. Check the password and try again.",
  unavailable: "The service is unavailable. Try again.",
  failed: "Sign-in did not finish. Try again.",
};

const notices: Record<SignInNotice, string> = {
  signedOut: "You are signed out.",
  localExit: accessCopy.localExit,
};

type LoginFormProps = {
  readonly client: AccessClient;
  readonly nextRequest: () => number;
  readonly onEvent: (event: AccessEvent) => void;
  /** The initial status read failed; the form stays closed until Retry succeeds. */
  readonly connectionFailed: boolean;
  readonly notice?: SignInNotice;
  readonly onRetry: () => void;
};

/** The returning visitor: read-only account, password, agreement, sign in. */
export function LoginForm({
  client,
  nextRequest,
  onEvent,
  connectionFailed,
  notice,
  onRetry,
}: LoginFormProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<LoginDraft>({ password: "", termsAccepted: false });
  const [problem, setProblem] = useState<LoginProblem>();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const password = useRef<HTMLInputElement>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current || connectionFailed || !loginSubmittable(draft, saving)) return;
    const payload = loginPayload(draft);
    if (payload === undefined) return;
    busy.current = true;
    setSaving(true);
    setProblem(undefined);
    const current = nextRequest();
    onEvent({ _tag: "AttemptStarted", request: current });
    void Effect.runPromise(submitLogin(client, current, payload)).then((outcome) => {
      busy.current = false;
      setSaving(false);
      onEvent(outcome);
      const failure = loginFailure(outcome);
      if (failure !== undefined) {
        setProblem(failure);
        password.current?.focus();
      }
    });
  };

  return (
    <FirstRunFrame title={t("Sign in")} description={t(accessCopy.welcome)}>
      <form noValidate onSubmit={submit} className="grid gap-4">
        {notice !== undefined && (
          <p role="status" className="text-sm text-muted-foreground">
            {t(notices[notice])}
          </p>
        )}
        <Field>
          <Label htmlFor="account">{t("Username")}</Label>
          <Input
            id="account"
            readOnly
            value={account}
            aria-readonly="true"
            className="bg-muted dark:bg-muted"
          />
        </Field>
        <Field>
          <Label htmlFor="password">{t("Password")}</Label>
          <Input
            id="password"
            ref={password}
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder={t("Enter your password")}
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            aria-invalid={problem === "rejected" || undefined}
            aria-describedby={problem === undefined ? undefined : "login-problem"}
          />
        </Field>
        <div className="flex items-start gap-2 text-sm">
          <Checkbox
            id="terms"
            className="mt-0.5 shrink-0"
            aria-label={t(accessCopy.agreement)}
            checked={draft.termsAccepted}
            onCheckedChange={(checked) => setDraft({ ...draft, termsAccepted: checked === true })}
          />
          <div>
            <Label htmlFor="terms" className="inline font-normal text-muted-foreground">
              {t("I have read and agree to")}
            </Label>{" "}
            <TermsDialog onAgree={() => setDraft({ ...draft, termsAccepted: true })} />
          </div>
        </div>
        {connectionFailed && (
          <div className="grid gap-2">
            <FieldError>{t("Cannot reach the service to check sign-in status.")}</FieldError>
            <Button type="button" variant="outline" onClick={onRetry}>
              {t("Retry")}
            </Button>
          </div>
        )}
        {problem !== undefined && <FieldError id="login-problem">{t(copy[problem])}</FieldError>}
        <Button
          type="submit"
          busy={saving}
          disabled={connectionFailed || !loginSubmittable(draft, saving)}
        >
          {t("Sign in")}
        </Button>
        <ProvisionalNotice />
      </form>
    </FirstRunFrame>
  );
}

/**
 * The terms text. Agree enables only at the end of the text or when all of it
 * fits, and the position is measured again on every opening.
 */
function TermsDialog({ onAgree }: { readonly onAgree: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const text = useRef<HTMLDivElement>(null);

  const measure = useCallback((node: HTMLDivElement | null) => {
    text.current = node;
    if (node !== null) setAtEnd(termsEndReached(node));
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="inline h-auto px-0 font-medium whitespace-normal"
        >
          {t("Terms of Use")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" closeLabel={t("Close")}>
        <DialogHeader>
          <DialogTitle>{t("Terms of Use")}</DialogTitle>
          <DialogDescription>{t(accessCopy.review)}</DialogDescription>
        </DialogHeader>
        <div
          ref={measure}
          tabIndex={0}
          role="region"
          aria-label={t("Terms of Use text")}
          onScroll={(event) => setAtEnd(termsEndReached(event.currentTarget))}
          className="max-h-56 overflow-y-auto rounded-md border p-3 text-sm leading-relaxed text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <p>{t(accessCopy.scope)}</p>
          <p className="mt-3">{t(accessCopy.owner)}</p>
          <p className="mt-3">{t(accessCopy.password)}</p>
          <p className="mt-3">{t(accessCopy.signOut)}</p>
          <p className="mt-3">{t(accessCopy.preview)}</p>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t("Cancel")}
            </Button>
          </DialogClose>
          <Button
            type="button"
            disabled={!atEnd}
            onClick={() => {
              onAgree();
              setOpen(false);
            }}
          >
            {t("Agree")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
