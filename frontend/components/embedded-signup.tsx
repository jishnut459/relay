"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Check, Info } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";

type Attempt = {
  id: string;
  signup_type: "dedicated" | "coexistence" | "v5";
  signup_version?: "v5";
  state:
    | "waiting"
    | "exchanging"
    | "pending"
    | "needs_pin"
    | "registering"
    | "retry_registration"
    | "registered"
    | "connected"
    | "cancelled"
    | "restart"
    | "expired";
  expires_at: string;
  display_phone?: string;
};
type Setup = {
  enabled: boolean;
  app_id: string;
  config_id: string;
  graph_version: string;
  attempt?: Attempt;
};
type Facebook = {
  init: (options: {
    appId: string;
    version: string;
    cookie: boolean;
    xfbml: boolean;
    autoLogAppEvents: boolean;
  }) => void;
  login: (
    callback: (response: { authResponse?: { code?: string } }) => void,
    options: {
      config_id: string;
      response_type: "code";
      override_default_response_type: true;
      extras: {
        version: "v5";
        setup: object;
        features?: { name: string; enabled: boolean }[];
      };
    },
  ) => void;
};
type MetaWindow = Window & { FB?: Facebook; fbAsyncInit?: () => void };
type SignupReturn =
  | { code: string }
  | {
      messaging_account_ids: string[];
      phone_id: string;
      is_on_biz_app: boolean;
    }
  | { cancel: true };

const metaOrigins = new Set([
  "https://www.facebook.com",
  "https://web.facebook.com",
]);
const accountID = /^[0-9]{1,40}$/;
let sdkLoad: Promise<Facebook> | undefined;
let sdkConfiguration = "";

function loadSDK() {
  if (!sdkLoad) {
    sdkLoad = new Promise<Facebook>((resolve, reject) => {
      const meta = window as MetaWindow;
      const script = document.createElement("script");
      const previousInit = meta.fbAsyncInit;
      const fail = () => {
        meta.fbAsyncInit = previousInit;
        delete meta.FB;
        script.remove();
        reject(
          new Error(
            "Could not load Meta. Check your connection or browser privacy settings and retry.",
          ),
        );
      };
      const timeout = window.setTimeout(fail, 12000);
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.async = true;
      script.crossOrigin = "anonymous";
      // The script's load event only means Meta installed the loader stub.
      // Wait for the full SDK so login can open the popup during the click.
      meta.fbAsyncInit = () => {
        window.clearTimeout(timeout);
        const sdk = meta.FB;
        if (sdk) {
          meta.fbAsyncInit = previousInit;
          resolve(sdk);
          previousInit?.();
        } else fail();
      };
      script.onerror = () => {
        window.clearTimeout(timeout);
        fail();
      };
      document.head.appendChild(script);
    }).catch((error: unknown) => {
      sdkLoad = undefined;
      throw error;
    });
  }
  return sdkLoad;
}

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Meta signup is unavailable. Check your progress and try again.";
}

// One real input drawn as six boxes, so typing, paste and screen readers work
// as they do in any other field.
function PinField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [invalid, setInvalid] = useState(false);
  return (
    <div className="space-y-2">
      <div className="relative mx-auto w-fit">
        <div aria-hidden="true" className="flex gap-2">
          {Array.from({ length: 6 }, (_, index) => (
            <span
              key={index}
              className={`flex h-13 w-11 items-center justify-center rounded-lg border bg-background text-xl ${invalid ? "border-destructive" : "border-input"}`}
            >
              {value[index] ? (visible ? value[index] : "•") : ""}
            </span>
          ))}
        </div>
        <input
          aria-label="Six-digit WhatsApp verification PIN"
          aria-describedby="pin-help"
          aria-invalid={invalid}
          className="absolute inset-0 w-full cursor-text rounded-lg bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-offset-4 focus-visible:ring-offset-background"
          type={visible ? "text" : "password"}
          inputMode="numeric"
          autoComplete="off"
          required
          pattern="[0-9]{6}"
          maxLength={6}
          disabled={disabled}
          value={value}
          onInvalid={(event) => {
            event.preventDefault();
            setInvalid(true);
          }}
          onChange={(event) => {
            setInvalid(false);
            onChange(event.target.value.replace(/\D/g, ""));
          }}
        />
      </div>
      {invalid && (
        <p role="alert" className="text-sm text-destructive">
          Enter all six digits.
        </p>
      )}
      <p id="pin-help" className="text-sm text-muted-foreground">
        Enter the number’s existing two-step verification PIN, or choose a new
        one and keep it safe.
      </p>
      <Button
        type="button"
        variant="link"
        size="sm"
        onClick={() => setVisible(!visible)}
      >
        {visible ? "Hide PIN" : "Show PIN"}
      </Button>
    </div>
  );
}

export function EmbeddedSignup({
  base,
  onConnected,
  replacing = false,
  intro,
  help,
}: {
  base: string;
  onConnected: () => Promise<void>;
  replacing?: boolean;
  // Guidance about starting signup, hidden once only the PIN remains.
  intro?: ReactNode;
  help?: ReactNode;
}) {
  const endpoint = `${base}/connection/signup`;
  const [setup, setSetup] = useState<Setup>();
  const [attempt, setAttempt] = useState<Attempt>();
  const [sdk, setSDK] = useState<Facebook>();
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const currentFlow = useRef<(() => void) | null>(null);
  const scope = useRef(0);

  const refresh = useCallback(async () => {
    const version = scope.current;
    const next = await api<Setup>(endpoint);
    if (scope.current === version) {
      setSetup(next);
      setAttempt(next.attempt);
    }
    return next;
  }, [endpoint]);

  const prepare = useCallback(async () => {
    const version = scope.current;
    setError("");
    try {
      const next = await refresh();
      if (!next.enabled || scope.current !== version) return;
      const fb = await loadSDK();
      if (scope.current !== version) return;
      const configuration = `${next.app_id}:${next.graph_version}`;
      if (sdkConfiguration !== configuration) {
        fb.init({
          appId: next.app_id,
          version: next.graph_version,
          cookie: false,
          xfbml: false,
          autoLogAppEvents: false,
        });
        sdkConfiguration = configuration;
      }
      setSDK(fb);
    } catch (failure) {
      if (scope.current === version) setError(message(failure));
    }
  }, [refresh]);

  useEffect(() => {
    const version = scope.current;
    void prepare();
    return () => {
      scope.current = version + 1;
      currentFlow.current?.();
      currentFlow.current = null;
    };
  }, [prepare]);

  useEffect(() => {
    if (
      !attempt ||
      attempt.state === "connected" ||
      attempt.state === "expired"
    )
      return;
    const expire = setTimeout(
      () => {
        if (!currentFlow.current)
          void refresh().catch((failure: unknown) =>
            setError(message(failure)),
          );
      },
      Math.max(0, Date.parse(attempt.expires_at) - Date.now()) + 500,
    );
    return () => clearTimeout(expire);
  }, [attempt, refresh]);

  function launch() {
    if (!setup?.enabled || !sdk || currentFlow.current || busy) return;
    setError("");
    setBusy(true);
    const version = scope.current;
    const prepared = api<Attempt>(endpoint, "POST", { signup_type: "v5" });
    let popup: Window | null = null;
    let timeout: number;
    let alive = true;
    let hasCode = false;
    let hasAssets = false;
    let requests = Promise.resolve();
    const cleanup = () => {
      alive = false;
      window.removeEventListener("message", receive);
      window.clearTimeout(timeout);
      currentFlow.current = null;
    };
    const stop = (detail = "") => {
      if (!alive) return;
      cleanup();
      setError(detail);
      setBusy(false);
    };
    const submit = (payload: SignupReturn) => {
      requests = requests
        .then(async () => {
          const { id } = await prepared;
          if (!alive) return;
          const next = await api<Attempt>(
            `${endpoint}/${id}/return`,
            "POST",
            payload,
          );
          if (!alive) return;
          setAttempt(next);
          if (next.state === "pending") {
            stop();
            await finish(next, "");
          }
        })
        .catch((failure: unknown) => {
          if (!alive) return;
          stop(message(failure));
          void refresh().catch(() => {});
        });
      return requests;
    };
    const cancelled =
      "Meta signup was cancelled. You can start again when you’re ready.";
    const cancel = (detail: string) => {
      void submit({ cancel: true }).then(() => stop(detail));
    };
    function receive(event: MessageEvent) {
      if (
        !alive ||
        !metaOrigins.has(event.origin) ||
        !popup ||
        event.source !== popup ||
        typeof event.data !== "string" ||
        event.data.length > 8192
      )
        return;
      try {
        const result = JSON.parse(event.data);
        if (result?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (result.event === "CANCEL" && !hasCode && !hasAssets) {
          cancel(cancelled);
        } else if (
          result.event === "ERROR" ||
          (typeof result.event === "string" &&
            result.event.startsWith("FINISH_") &&
            result.event !== "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING")
        ) {
          cancel(
            "Meta did not finish this WhatsApp connection. Review the selected account and permissions, then try again.",
          );
        } else if (
          !hasAssets &&
          (result.event === "FINISH" ||
            result.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING")
        ) {
          const { messaging_account_ids, is_on_biz_app, phone_number_id } =
            result.data ?? {};
          if (
            is_on_biz_app !==
              (result.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING") ||
            !Array.isArray(messaging_account_ids) ||
            messaging_account_ids.length === 0 ||
            !messaging_account_ids.every(
              (id) => typeof id === "string" && accountID.test(id),
            ) ||
            typeof phone_number_id !== "string" ||
            !accountID.test(phone_number_id)
          ) {
            cancel(
              "Meta returned incomplete WhatsApp account details. Start signup again.",
            );
            return;
          }
          hasAssets = true;
          void submit({
            messaging_account_ids,
            is_on_biz_app,
            phone_id: phone_number_id,
          });
        }
      } catch {
        // Meta also sends non-JSON SDK messages.
      }
    }

    currentFlow.current = cleanup;
    window.addEventListener("message", receive);
    function waitForReturn(
      delay: number,
      unauthorized = "Meta didn’t return authorization. Allow popups, grant WhatsApp permissions, and click Finish in Meta.",
    ) {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        if (!alive) return;
        if (!hasCode) {
          cancel(unauthorized);
        } else {
          stop(
            "Meta didn’t return the WhatsApp account. If the popup is closed, start again.",
          );
        }
      }, delay);
    }
    waitForReturn(10 * 60 * 1000);
    void prepared
      .then((next) => {
        if (alive && scope.current === version) setAttempt(next);
      })
      .catch((failure: unknown) => stop(message(failure)));

    // FB.login returns no window handle. Capture the popup opened synchronously
    // by this specific SDK call and restore window.open before yielding.
    const open = window.open;
    window.open = (...args: Parameters<typeof window.open>) => {
      const opened = open.apply(window, args);
      popup ??= opened;
      return opened;
    };
    try {
      sdk.login(
        (response) => {
          if (!alive || hasCode) return;
          const code = response.authResponse?.code;
          if (!code) {
            // Cancel on Meta's first screen ends here without a CANCEL message.
            waitForReturn(1500, cancelled);
            return;
          }
          hasCode = true;
          void submit({ code });
          if (!hasAssets) waitForReturn(30000);
        },
        {
          config_id: setup.config_id,
          response_type: "code",
          override_default_response_type: true,
          extras: {
            setup: {},
            version: "v5",
          },
        },
      );
      if (!popup)
        cancel(
          "The Meta popup could not open. Allow popups for Relay and try again.",
        );
    } catch {
      cancel(
        "Could not open Meta signup. Check your browser settings and try again.",
      );
    } finally {
      window.open = open;
    }
  }

  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !attempt) return;
    const form = event.currentTarget;
    const data = new FormData(
      form,
      (event.nativeEvent as SubmitEvent).submitter,
    );
    const entered = data.has("check") ? "" : pin;
    form.reset();
    setPin("");
    await finish(attempt, entered);
  }

  async function finish(attempt: Attempt, pin: string) {
    const version = scope.current;
    setBusy(true);
    setError("");
    try {
      const next = await api<Attempt>(
        `${endpoint}/${attempt.id}/complete`,
        "POST",
        { pin },
      );
      if (scope.current !== version) return;
      setAttempt(next);
      if (next.state === "connected") await onConnected();
    } catch (failure) {
      if (scope.current !== version) return;
      setError(message(failure));
      await refresh().catch(() => {});
    } finally {
      if (scope.current === version) setBusy(false);
    }
  }

  const needsPIN =
    attempt?.state === "needs_pin" ||
    attempt?.state === "retry_registration" ||
    (attempt?.state === "pending" &&
      !attempt.signup_version &&
      attempt.signup_type !== "coexistence");
  const checkRegistration =
    attempt?.state === "registering" || attempt?.state === "registered";
  const retryConnection =
    (attempt?.state === "pending" && !needsPIN) ||
    (attempt?.signup_type === "coexistence" && checkRegistration);
  return (
    <div className="space-y-3">
      {!needsPIN && intro}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!setup && !error && (
        <p role="status">Checking Meta signup availability…</p>
      )}
      {setup && !setup.enabled && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border bg-muted/40 p-4"
        >
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div className="space-y-1">
            <p className="text-sm font-semibold">
              Guided Meta signup is unavailable
            </p>
            <p className="text-sm text-muted-foreground">
              Ask your Relay administrator to enable guided Meta signup.
            </p>
          </div>
        </div>
      )}
      {setup?.enabled && (
        <>
          {attempt?.state === "expired" && (
            <p role="status">
              This signup expired. Start again to get fresh authorization.
            </p>
          )}
          {(attempt?.state === "restart" || attempt?.state === "exchanging") &&
            !busy && (
              <p role="status">
                Meta authorization could not be completed. Start again and click
                Finish in Meta.
              </p>
            )}
          {attempt?.state === "waiting" && !busy && !error && (
            <p role="status">
              Meta signup is incomplete. Start again and finish all steps in the
              popup.
            </p>
          )}
          {attempt?.state === "connected" && !replacing && (
            <p role="status">WhatsApp connected.</p>
          )}
          {busy && <p role="status">Waiting for Meta…</p>}
          {retryConnection ? (
            <Button disabled={busy} onClick={() => void finish(attempt, "")}>
              Retry connection
            </Button>
          ) : needsPIN || checkRegistration ? (
            <form
              onSubmit={(event) => void complete(event)}
              className={
                needsPIN
                  ? "mx-auto flex max-w-sm flex-col items-center gap-4 py-2 text-center"
                  : "space-y-3"
              }
            >
              {needsPIN && (
                <>
                  <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <Check aria-hidden="true" className="size-4" />
                    Meta setup complete
                  </p>
                  <div>
                    <h3 className="text-lg font-semibold">
                      Set your WhatsApp PIN
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {attempt?.display_phone
                        ? `for ${attempt.display_phone}`
                        : "for the number you added in Meta"}
                    </p>
                  </div>
                  <PinField value={pin} onChange={setPin} disabled={busy} />
                </>
              )}
              {checkRegistration && (
                <p>Check whether Meta completed the previous registration.</p>
              )}
              {attempt?.state === "retry_registration" && (
                <p>
                  Check WhatsApp Manager before re-entering your PIN. If
                  registration has completed, you can check again without
                  submitting a PIN.
                </p>
              )}
              <Button disabled={busy} className={needsPIN ? "w-full" : ""}>
                {needsPIN ? "Register and connect" : "Check registration"}
              </Button>
              {attempt?.state === "retry_registration" && (
                <Button
                  type="submit"
                  formNoValidate
                  name="check"
                  value="1"
                  variant="outline"
                  disabled={busy}
                >
                  Check registration
                </Button>
              )}
            </form>
          ) : (
            (replacing || attempt?.state !== "connected") && (
              <Button disabled={busy || !sdk} onClick={launch}>
                {attempt && attempt.state !== "connected"
                  ? "Restart Meta signup"
                  : replacing
                    ? "Connect a replacement number"
                    : "Connect WhatsApp"}
              </Button>
            )
          )}
        </>
      )}
      {error && !sdk && (
        <Button variant="outline" onClick={() => void prepare()}>
          Retry loading Meta signup
        </Button>
      )}
      {!needsPIN && help}
    </div>
  );
}
