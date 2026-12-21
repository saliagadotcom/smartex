// Mounted by Playwright only. No account data, submission or network requests.
import { createRoot } from "react-dom/client";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldError,
  FirstRunFrame,
  Input,
  Label,
} from "./index.ts";
import "./styles/theme.css";

function Preview() {
  if (location.hash === "#offline") {
    return (
      <FirstRunFrame
        title="Cannot confirm initialization state"
        description="Setup is temporarily closed. Restore the service and try again."
      >
        <div className="grid gap-4">
          <FieldError className="text-center">Service unavailable</FieldError>
          <Button onClick={() => location.replace(location.pathname + "?retry")}>Retry</Button>
        </div>
      </FirstRunFrame>
    );
  }
  const login = location.hash === "#login";
  return (
    <FirstRunFrame
      title={login ? "Sign in" : "Set initial password"}
      description={
        login
          ? "Welcome back — enter your password to continue using SmartEx"
          : "Enter your setup token and choose a password of at least 12 characters."
      }
    >
      <div className="grid gap-4">
        <Field>
          <Label htmlFor="identity">{login ? "Username" : "Setup token"}</Label>
          <Input
            id="identity"
            readOnly={login}
            defaultValue={login ? "SmartEx" : ""}
            autoFocus={!login}
            placeholder="Enter setup token"
            autoComplete="off"
          />
        </Field>
        <Field>
          <Label htmlFor="password">{login ? "Password" : "New password"}</Label>
          <Input
            id="password"
            type="password"
            autoFocus={login}
            placeholder={login ? "Enter your password" : "At least 12 characters"}
          />
        </Field>
        {login ? (
          <div className="flex items-center gap-2 text-sm">
            <Checkbox id="agreement" />
            <Label htmlFor="agreement" className="font-normal text-muted-foreground">
              I agree to the
            </Label>
            <Dialog>
              <DialogTrigger className="font-medium underline-offset-4 hover:underline">
                Terms of Use
              </DialogTrigger>
              <DialogContent>
                <DialogTitle>Terms of Use</DialogTitle>
                <DialogDescription>
                  Component preview only. No agreement is recorded.
                </DialogDescription>
              </DialogContent>
            </Dialog>
          </div>
        ) : (
          <Field>
            <Label htmlFor="confirm">Confirm password</Label>
            <Input id="confirm" type="password" placeholder="Enter the password again" />
          </Field>
        )}
        <Button disabled>{login ? "Sign in" : "Set password and sign in"}</Button>
        {!login && (
          <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
            Component preview only. No account will be created.
          </p>
        )}
      </div>
    </FirstRunFrame>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
