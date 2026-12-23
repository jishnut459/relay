const states = ["sent", "delivered", "read"];

export const hasTicks = (state: string) => states.includes(state);

/** WhatsApp delivery ticks: one grey sent, two grey delivered, two blue read. */
export function MessageTicks({ state }: { state: string }) {
  return (
    <>
      <svg
        width="16"
        height="11"
        viewBox="0 0 16 11"
        fill="none"
        stroke={state === "read" ? "#53bdeb" : "#8696a0"}
        strokeWidth="1.4"
        aria-hidden="true"
        className="inline-block align-[-1px]"
      >
        {state === "sent" ? (
          <path d="M4 5.8 7.2 9l6.3-7.5" />
        ) : (
          // The second tick's short arm sits behind the first tick.
          <path d="M1 5.8 4.2 9l6.3-7.5M7.4 8.2l.8.8 6.3-7.5" />
        )}
      </svg>
      <span className="sr-only">{state}</span>
    </>
  );
}
