"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getPaymentState, type PaymentState } from "@/lib/api";

/** Square's webhook can land a few seconds after the redirect, so keep checking briefly. */
const POLL_MS = 3_000;
const MAX_POLLS = 10;

type View = PaymentState | "checking";

const COPY: Record<View, { eyebrow: string; body: string }> = {
  checking: {
    eyebrow: "Confirming payment",
    body: "Hang tight while we confirm your payment with Square. This only takes a moment.",
  },
  paid: {
    eyebrow: "Payment received",
    body: "Your confirmation and receipt are on their way to your inbox. We cannot wait to see you.",
  },
  unpaid: {
    eyebrow: "Payment pending",
    body: "We have not received confirmation of your payment yet. If you completed checkout, it can take a few minutes — your confirmation email will arrive once it clears. If you did not finish paying, your time slot is only held briefly, so please book again.",
  },
  "not-found": {
    eyebrow: "Booking not found",
    body: "We could not find this booking. If you were charged, please contact us and we will sort it out right away.",
  },
  unknown: {
    eyebrow: "Check your email",
    body: "We could not confirm your payment status just now. If you completed checkout, your confirmation email will arrive shortly. Contact us if it does not.",
  },
};

function StatusView({ view }: { view: View }) {
  const { eyebrow, body } = COPY[view];
  const paid = view === "paid";

  return (
    <>
      <p className="eyebrow m-0 text-crimson" role="status" aria-live="polite">
        {eyebrow}
      </p>
      <h1 className="m-0 font-heavy text-[clamp(40px,9vw,104px)] uppercase leading-[0.95] tracking-[-0.015em]">
        {paid ? (
          <>
            See you
            <br />
            <span className="font-script text-[1.1em] normal-case leading-[0.95] tracking-normal text-evergreen">on set.</span>
          </>
        ) : view === "checking" ? (
          "Almost there"
        ) : (
          "One moment"
        )}
      </h1>
      <p className="m-0 max-w-[44ch] text-[clamp(18px,1.8vw,22px)] leading-relaxed text-bark">{body}</p>
    </>
  );
}

/** Shown while the page hydrates, so the static HTML never claims a payment state. */
export function PaymentStatusFallback() {
  return <StatusView view="checking" />;
}

export function PaymentStatus() {
  const bookingId = useSearchParams().get("booking") ?? "";
  const [view, setView] = useState<View>("checking");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async (attempt: number) => {
      const state = await getPaymentState(bookingId);
      if (cancelled) return;
      // Only "unpaid" is worth retrying: the webhook may simply not have arrived yet.
      if (state === "unpaid" && attempt < MAX_POLLS) {
        timer = setTimeout(() => void check(attempt + 1), POLL_MS);
        return;
      }
      setView(state);
    };
    void check(1);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [bookingId]);

  return <StatusView view={view} />;
}
