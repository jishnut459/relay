"use client";
import { useEffect, useState, type FormEvent } from "react";
import {
  MessageCircle,
  Users,
  ChevronRight,
  ShieldCheck,
  Sparkles,
  Eye,
  EyeOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { api, type User, type InvitationPreview } from "@/lib/api";

export function notifySessionChange() {
  window.dispatchEvent(new Event("relay-session-change"));
}

type AuthField = "email" | "password" | "confirmPassword";
type AuthFieldErrors = Partial<Record<AuthField, string[]>>;

function newPasswordErrors(password: string) {
  if (!password) return ["Enter a password."];

  const errors: string[] = [];
  if ([...password].length < 8) errors.push("Use at least 8 characters.");
  if (new TextEncoder().encode(password).length > 72) {
    errors.push("Your password is too long. Try a shorter password.");
  }
  if (!/\p{Lu}/u.test(password)) errors.push("Add an uppercase letter.");
  if (!/\p{Ll}/u.test(password)) errors.push("Add a lowercase letter.");
  if (!/\p{Nd}/u.test(password)) errors.push("Add a number.");
  if (/([\s\S])\1\1/u.test(password)) {
    errors.push("Avoid using the same character three times in a row.");
  }
  return errors;
}

// checks names the fields, besides the password itself, that this screen shows.
function validateAuthForm(
  form: HTMLFormElement,
  data: FormData,
  checks: { email: boolean; password: boolean; confirm: boolean },
): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const password = String(data.get("password") ?? "");
  if (checks.email) {
    const email = form.elements.namedItem("email");
    if (email instanceof HTMLInputElement) {
      if (!email.value.trim()) errors.email = ["Enter your work email."];
      else if (email.validity.typeMismatch || email.value.length > 254) {
        errors.email = ["Enter a valid email address."];
      }
    }
  }
  if (checks.password) {
    const passwordErrors = newPasswordErrors(password);
    if (passwordErrors.length) errors.password = passwordErrors;
  }
  if (checks.confirm) {
    const confirmation = String(data.get("confirmPassword") ?? "");
    if (!confirmation) errors.confirmPassword = ["Re-enter your password."];
    else if (confirmation !== password) {
      errors.confirmPassword = ["Passwords do not match."];
    }
  }
  return errors;
}

function AuthErrors({ id, errors }: { id: string; errors?: string[] }) {
  if (!errors?.length) return null;
  return (
    <ul id={id} className="space-y-1 text-sm text-red-700" aria-live="polite">
      {errors.map((error) => (
        <li key={error}>{error}</li>
      ))}
    </ul>
  );
}

function AuthPasswordField({
  name,
  label,
  currentPassword = false,
  hint,
  errors,
}: {
  name: "password" | "confirmPassword";
  label: string;
  currentPassword?: boolean;
  hint?: string;
  errors?: string[];
}) {
  const [visible, setVisible] = useState(false);
  const description = [
    hint && `${name}-hint`,
    errors?.length && `${name}-errors`,
  ]
    .filter(Boolean)
    .join(" ");
  const visibilityLabel = `${visible ? "Hide" : "Show"} ${name === "password" ? "password" : "password confirmation"}`;

  return (
    <div className="space-y-2">
      <label htmlFor={name}>{label}</label>
      <div className="relative">
        <Input
          id={name}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={currentPassword ? "current-password" : "new-password"}
          required
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={description || undefined}
          maxLength={currentPassword ? 72 : undefined}
          className="pe-12"
          spellCheck={false}
          autoCapitalize="none"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute end-0 top-0 text-muted-foreground"
          aria-label={visibilityLabel}
          aria-controls={name}
          onClick={() => setVisible((previous) => !previous)}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </div>
      {hint && (
        <p id={`${name}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      <AuthErrors id={`${name}-errors`} errors={errors} />
    </div>
  );
}

type AuthMode =
  "login" | "signup" | "sent" | "verify" | "invite" | "reset" | "confirm";

const headings: Record<AuthMode, [string, string]> = {
  login: ["Welcome back", "Sign in to pick up the conversation."],
  signup: [
    "Your team starts here",
    "Enter your work email. We’ll send you a link to verify it.",
  ],
  sent: ["Check your inbox", ""],
  verify: ["Set your password", "Choose a password to finish your account."],
  invite: ["", ""],
  reset: [
    "Forgot your password?",
    "We’ll help you get back to your workspace.",
  ],
  confirm: [
    "Choose a new password",
    "We’ll help you get back to your workspace.",
  ],
};

const submitLabels: Record<AuthMode, string> = {
  login: "Sign in",
  signup: "Continue",
  sent: "Resend email",
  verify: "Create account",
  invite: "Create account",
  reset: "Send reset link",
  confirm: "Update password",
};

export function Auth({
  onAuth,
  invitation,
  invitationError,
}: {
  onAuth: (u: User) => void;
  invitation: InvitationPreview | null;
  invitationError: string;
}) {
  const [mode, setMode] = useState<AuthMode>("login"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState(""),
    [sentTo, setSentTo] = useState(""),
    [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const reset = query.get("reset"),
      verify = query.get("verify");
    if (reset) {
      setToken(reset);
      setMode("confirm");
    } else if (verify) {
      setToken(verify);
      setMode("verify");
    } else if (query.has("forgot")) {
      setMode("reset");
    }
  }, []);
  useEffect(() => {
    if (invitation) setMode("invite");
  }, [invitation]);
  const choosing = mode === "verify" || mode === "invite";
  const newPassword = choosing || mode === "confirm";
  const checks = {
    email: mode === "signup",
    password: newPassword,
    confirm: choosing,
  };
  const validated = checks.email || checks.password;
  const hasEmail = ["login", "signup", "invite", "reset"].includes(mode);
  const hasPassword = mode === "login" || newPassword;

  function show(next: AuthMode) {
    setError("");
    setNotice("");
    setFieldErrors({});
    setMode(next);
  }

  async function signedIn() {
    notifySessionChange();
    onAuth(await api<User>("/auth/session"));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setNotice("");
    const form = e.currentTarget;
    const data = new FormData(form);
    if (validated) {
      const errors = validateAuthForm(form, data, checks);
      setFieldErrors(errors);
      const firstInvalid = Object.keys(errors)[0];
      if (firstInvalid) {
        const input = form.elements.namedItem(firstInvalid);
        if (input instanceof HTMLInputElement) {
          requestAnimationFrame(() => input.focus());
        }
        return;
      }
    }
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    setBusy(true);
    try {
      if (mode === "signup") {
        await api("/auth/signup", "POST", { email });
        setSentTo(email.trim());
        show("sent");
      } else if (mode === "sent") {
        await api("/auth/signup", "POST", { email: sentTo });
        setNotice("Sent again. Use the newest email.");
      } else if (mode === "verify") {
        await api("/auth/signup/confirm", "POST", { token, password });
        history.replaceState(null, "", "/");
        await signedIn();
      } else if (mode === "invite") {
        const invite = new URLSearchParams(location.search).get("invite");
        await api("/auth/signup/invite", "POST", { token: invite, password });
        await signedIn();
      } else if (mode === "reset") {
        await api("/auth/password-reset", "POST", { email });
        setNotice(
          "If the account exists, a reset link is on its way. Local emails appear in Mailpit.",
        );
      } else if (mode === "confirm") {
        await api("/auth/password-reset/confirm", "POST", { token, password });
        notifySessionChange();
        history.replaceState(null, "", "/");
        setMode("login");
        setNotice("Password updated. Sign in with your new password.");
      } else {
        await api("/auth/login", "POST", { email, password });
        await signedIn();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  }
  const [heading, description] = headings[mode];
  return (
    <main className="safe-area grid min-h-screen bg-white lg:grid-cols-2">
      <section className="auth-showcase hidden lg:flex flex-col justify-between">
        <div className="flex gap-3 items-center text-2xl font-semibold">
          <MessageCircle /> Relay.
        </div>
        <div>
          <Badge
            variant="outline"
            className="bg-white/80 text-primary border-primary/20 mb-6 gap-1.5"
          >
            <Sparkles size={12} /> YOUR TEAM, BETTER CONNECTED
          </Badge>
          <h1 className="text-5xl leading-[1.12] max-w-lg tracking-tight">
            Small messages.
            <br />
            <span className="text-primary">Big connections.</span>
          </h1>
          <p className="text-muted-foreground mt-5 text-base leading-relaxed max-w-sm">
            One workspace for your WhatsApp conversations, your team, and the
            customers who count on you.
          </p>
          <div className="auth-preview mt-9 rounded-2xl bg-white border p-6 max-w-sm">
            <div className="flex gap-3 items-center mb-5">
              <span className="bg-accent text-primary p-2 rounded-full">
                <Users size={19} />
              </span>
              <div>
                <strong className="text-sm">All together now</strong>
                <p className="text-xs text-muted-foreground">
                  A shared space for your team
                </p>
              </div>
            </div>
            <div className="rounded-xl rounded-bl-none bg-muted p-3 text-sm w-fit">
              Hi! Can someone help with my order?
            </div>
            <div className="rounded-xl rounded-br-none bg-accent text-accent-foreground p-3 text-sm ml-8 mt-3">
              Of course. You’re in the right place. ✓✓
            </div>
          </div>
        </div>
        <p className="text-xs text-muted-foreground flex items-center gap-2">
          <ShieldCheck size={15} /> Built for thoughtful customer support.
        </p>
      </section>
      <section className="auth-form flex items-center justify-center p-(--page-gutter) bg-white">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-10 flex gap-2 items-center font-bold text-2xl text-primary">
            <MessageCircle />
            Relay.
          </div>
          <h2 className="page-title">
            {invitation && mode === "invite"
              ? `Join ${invitation.workspace}`
              : heading}
          </h2>
          <p className="text-muted-foreground text-sm mt-3 mb-8">
            {mode === "sent"
              ? `We sent an email to ${sentTo}. Open it and select Verify email. The link lasts 24 hours.`
              : invitation && mode === "invite"
                ? `Set a password for ${invitation.email}, then accept your team invitation.`
                : invitation && mode === "login"
                  ? `Sign in as ${invitation.email}, then accept your team invitation.`
                  : description}
          </p>
          {invitationError && (
            <p role="alert" className="text-sm text-red-800 mb-4">
              {invitationError}
            </p>
          )}
          <form
            onSubmit={submit}
            noValidate={validated}
            onChange={(event) => {
              if (validated && Object.keys(fieldErrors).length) {
                const form = event.currentTarget;
                setFieldErrors(
                  validateAuthForm(form, new FormData(form), checks),
                );
              }
            }}
            className="space-y-5"
          >
            {hasEmail && (
              <div className="space-y-2">
                <label htmlFor="email">Work email</label>
                <Input
                  id="email"
                  name="email"
                  key={invitation?.email || "email"}
                  defaultValue={invitation?.email}
                  readOnly={!!invitation}
                  type="email"
                  placeholder="you@yourbusiness.com"
                  autoComplete="email"
                  required
                  maxLength={254}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={
                    fieldErrors.email ? "email-errors" : undefined
                  }
                />
                <AuthErrors id="email-errors" errors={fieldErrors.email} />
              </div>
            )}
            {hasPassword && (
              <AuthPasswordField
                key={mode}
                name="password"
                label="Password"
                currentPassword={!newPassword}
                hint={
                  newPassword
                    ? "Use at least 8 characters, including an uppercase letter, a lowercase letter, and a number. Avoid repeating a character three times in a row."
                    : undefined
                }
                errors={newPassword ? fieldErrors.password : undefined}
              />
            )}
            {choosing && (
              <AuthPasswordField
                name="confirmPassword"
                label="Confirm password"
                errors={fieldErrors.confirmPassword}
              />
            )}
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="text-sm text-primary">
                {notice}
              </p>
            )}
            <Button type="submit" disabled={busy} className="w-full">
              {busy && <Spinner />}
              {busy ? "Please wait…" : submitLabels[mode]}
              {!busy && <ChevronRight size={16} />}
            </Button>
          </form>
          <div className="mt-5 flex flex-col gap-2 items-center">
            {mode === "verify" && error.includes("verification link") && (
              <Button
                variant="outline"
                onClick={() => {
                  history.replaceState(null, "", "/");
                  show("signup");
                }}
              >
                Request a new link
              </Button>
            )}
            <Button
              variant="link"
              onClick={() =>
                show(
                  mode === "login"
                    ? invitation
                      ? "invite"
                      : "signup"
                    : "login",
                )
              }
            >
              {mode === "login"
                ? "New to Relay? Create an account"
                : "Already have an account? Sign in"}
            </Button>
            {mode === "login" && (
              <Button size="sm" variant="ghost" onClick={() => show("reset")}>
                Forgot password?
              </Button>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
