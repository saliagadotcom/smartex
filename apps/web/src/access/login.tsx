import { useCallback, useRef, useState, type FormEvent } from "react";
import { Effect } from "effect";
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
  localExit: "Signed out in this browser. The server did not confirm the sign-out.",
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
    <FirstRunFrame
      title="Sign in"
      description="Welcome back. Enter your password to continue using SmartEx."
    >
      <form noValidate onSubmit={submit} className="grid gap-4">
        {notice !== undefined && (
          <p role="status" className="text-sm text-muted-foreground">
            {notices[notice]}
          </p>
        )}
        <Field>
          <Label htmlFor="account">Username</Label>
          <Input id="account" readOnly value={account} aria-readonly="true" />
        </Field>
        <Field>
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            ref={password}
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder="Enter your password"
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            aria-invalid={problem === "rejected" || undefined}
            aria-describedby={problem === undefined ? undefined : "login-problem"}
          />
        </Field>
        <div className="flex items-center gap-2 text-sm">
          <Checkbox
            id="terms"
            aria-label="I have read and agree to the Terms of Use"
            checked={draft.termsAccepted}
            onCheckedChange={(checked) => setDraft({ ...draft, termsAccepted: checked === true })}
          />
          <Label htmlFor="terms" className="font-normal text-muted-foreground">
            I have read and agree to
          </Label>
          <TermsDialog onAgree={() => setDraft({ ...draft, termsAccepted: true })} />
        </div>
        {connectionFailed && (
          <div className="grid gap-2">
            <FieldError>Cannot reach the service to check sign-in status.</FieldError>
            <Button type="button" variant="outline" onClick={onRetry}>
              Retry
            </Button>
          </div>
        )}
        {problem !== undefined && <FieldError id="login-problem">{copy[problem]}</FieldError>}
        <Button
          type="submit"
          busy={saving}
          disabled={connectionFailed || !loginSubmittable(draft, saving)}
        >
          Sign in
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
        <Button type="button" variant="link" size="sm" className="h-auto px-0 font-medium">
          Terms of Use
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Terms of Use</DialogTitle>
          <DialogDescription>
            Provisional terms text for review. Agreeing records the acknowledgement in this form
            only.
          </DialogDescription>
        </DialogHeader>
        <div
          ref={measure}
          tabIndex={0}
          role="region"
          aria-label="Terms of Use text"
          onScroll={(event) => setAtEnd(termsEndReached(event.currentTarget))}
          className="max-h-56 overflow-y-auto rounded-md border p-3 text-sm leading-relaxed text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <p>
            These terms are provisional and awaiting owner approval. They describe how this
            installation handles access and nothing more.
          </p>
          <p className="mt-3">
            SmartEx runs on one installation with one owner. The setup token proves control of that
            installation and is shown once, through a protected operator channel.
          </p>
          <p className="mt-3">
            The owner password is stored as a one-way hash. SmartEx never shows it again and never
            writes it to logs, URLs, analytics or browser storage.
          </p>
          <p className="mt-3">
            Signing out clears private view state in this browser. Appearance and language choices
            stay local to the browser and are not part of a server backup.
          </p>
          <p className="mt-3">
            Replace this text with approved terms before first-run acceptance. This preview records
            the acknowledgement in the form only.
          </p>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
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
            Agree
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
