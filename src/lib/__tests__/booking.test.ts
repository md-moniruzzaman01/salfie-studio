import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LIMITS,
  PRICES,
  dateParts,
  isEarlyBirdAt,
  round2,
  santaQuote,
  selfieQuote,
  sessionQuote,
  studioSeasonDates,
} from "../booking";
import { EARLY_BIRD } from "../content";
import { formatMoney, formatTime, selfieTotal, toCents } from "../pricing";

const customer = { name: "Ada", email: "ada@example.com", phone: "5551234567" };

describe("selfieQuote", () => {
  it("charges the regular per-person price", () => {
    const q = selfieQuote(1, false);
    expect(q.total).toBe(44.99);
    expect(q.savings).toBe(0);
    expect(q.savingsLabel).toBeUndefined();
  });

  it("applies the early bird price and reports the saving", () => {
    const q = selfieQuote(1, true);
    expect(q.total).toBe(39.99);
    expect(q.savings).toBe(5);
    expect(q.savingsLabel).toBe("Early bird price");
  });

  it("stays per-person below the family threshold (3 guests)", () => {
    const q = selfieQuote(3, false);
    expect(q.total).toBe(134.97);
    expect(q.lines[0]!.label).toBe("3 guests × $44.99");
  });

  it("switches to the family package at 4 guests, automatically", () => {
    const q = selfieQuote(4, false);
    expect(q.total).toBe(119.96); // 4 × 29.99
    expect(q.savings).toBe(60); // vs 4 × 44.99
    expect(q.savingsLabel).toBe("Family package applied");
    expect(q.lines[0]!.label).toBe("Family package · 4 guests × $29.99");
  });

  it("uses the family package even when early bird is on (it is cheaper)", () => {
    const q = selfieQuote(4, true);
    expect(q.total).toBe(119.96);
    expect(q.savingsLabel).toBe("Family package applied");
  });

  it("prices the maximum party of 10", () => {
    expect(selfieQuote(LIMITS.selfieMaxGuests, false).total).toBe(299.9);
  });

  it("never charges more than the plain per-person total", () => {
    for (let n = 1; n <= LIMITS.selfieMaxGuests; n++) {
      for (const early of [false, true]) {
        const perPerson = round2(n * (early ? PRICES.selfieEarlyBird : PRICES.selfieRegular));
        expect(selfieQuote(n, early).total).toBeLessThanOrEqual(perPerson);
      }
    }
  });

  it("uses the live server price over the local constants", () => {
    const q = selfieQuote(2, false, { unit: 35, regular: 45 });
    expect(q.total).toBe(70);
    expect(q.savings).toBe(20);
  });

  it("keeps per-person pricing when the live price beats the family package", () => {
    const q = selfieQuote(4, false, { unit: 25, regular: 25 });
    expect(q.total).toBe(100);
    expect(q.savingsLabel).toBeUndefined();
  });

  it("is consistent with the pricing.ts estimate at the regular price", () => {
    for (let n = 1; n <= LIMITS.selfieMaxGuests; n++) {
      expect(selfieQuote(n, false).total).toBe(selfieTotal(n));
    }
  });

  it("never produces floating-point dust", () => {
    for (let n = 1; n <= 10; n++) {
      const t = selfieQuote(n, true).total;
      expect(t).toBe(round2(t));
    }
  });
});

describe("sessionQuote / santaQuote", () => {
  it("quotes the flat professional and bring-your-own-photographer sessions", () => {
    expect(sessionQuote("pro", 5, false).total).toBe(200);
    expect(sessionQuote("byo", 5, true).total).toBe(100);
  });

  it("delegates selfie sessions to selfieQuote", () => {
    expect(sessionQuote("selfie", 4, false)).toEqual(selfieQuote(4, false));
  });

  it("charges Santa per child and pluralises the label", () => {
    expect(santaQuote(1).total).toBe(34.99);
    expect(santaQuote(1).lines[0]!.label).toBe("1 child × $34.99");
    expect(santaQuote(3).total).toBe(104.97);
    expect(santaQuote(6).total).toBe(209.94);
    expect(santaQuote(2).lines[0]!.label).toBe("2 children × $34.99");
  });

  it("converts to exact integer cents", () => {
    expect(toCents(104.97)).toBe(10497);
    expect(toCents(119.96)).toBe(11996);
    expect(toCents(299.9)).toBe(29990);
  });
});

describe("early bird window", () => {
  const start = Date.parse(EARLY_BIRD.startsAt);
  const end = Date.parse(EARLY_BIRD.endsAt);

  it("is off while the clock is unknown (server render)", () => {
    expect(isEarlyBirdAt(null)).toBe(false);
  });

  it("includes both boundaries and excludes outside", () => {
    expect(isEarlyBirdAt(start)).toBe(true);
    expect(isEarlyBirdAt(end)).toBe(true);
    expect(isEarlyBirdAt(start - 1)).toBe(false);
    expect(isEarlyBirdAt(end + 1)).toBe(false);
  });
});

describe("formatting and dates", () => {
  it("formats money and times", () => {
    expect(formatMoney(200)).toBe("$200");
    expect(formatMoney(44.99)).toBe("$44.99");
    expect(formatTime("00:00")).toBe("12 AM");
    expect(formatTime("12:00")).toBe("12 PM");
    expect(formatTime("13:30")).toBe("1:30 PM");
  });

  it("parses dates without timezone drift", () => {
    expect(dateParts("2026-11-27")).toMatchObject({ dow: "Fri", month: "Nov", day: "27", label: "Fri, Nov 27" });
    expect(dateParts("2026-12-05").label).toBe("Sat, Dec 5");
  });

  it("lists consecutive season dates starting Nov 27", () => {
    const dates = studioSeasonDates();
    expect(dates[0]).toBe("2026-11-27");
    for (let i = 1; i < dates.length; i++) {
      expect(Date.parse(dates[i]!) - Date.parse(dates[i - 1]!)).toBe(86_400_000);
    }
  });
});

describe("onCheckout → backend request (studio sessions)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { id: 42 }, checkoutUrl: "https://pay.test/x" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.test");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const send = async (booking: Parameters<typeof import("../booking").onCheckout>[0]) => {
    const { onCheckout } = await import("../booking");
    const result = await onCheckout(booking);
    const [url, init] = fetchMock.mock.calls[0]!;
    return { result, url: url as string, body: JSON.parse(init.body) };
  };

  it("books Selfie Studio Access with the party size and start time", async () => {
    const { result, url, body } = await send({
      experience: "selfie",
      date: "2026-12-05",
      time: "13:00",
      guests: 4,
      customer,
      quote: selfieQuote(4, false),
    });
    expect(url).toBe("https://api.test/api/bookable-events/public/holiday-portraits/bookings");
    expect(body).toEqual({
      packageKey: "portrait-selfie-access",
      dates: ["2026-12-05"],
      startTime: "13:00",
      quantity: 4,
      name: "Ada",
      email: "ada@example.com",
      phone: "5551234567",
    });
    expect(result).toEqual({ bookingId: "42", checkoutUrl: "https://pay.test/x" });
  });

  it("maps the professional and bring-your-own sessions to their packages", async () => {
    const pro = await send({ experience: "pro", date: "2026-12-05", time: "11:00", customer, quote: sessionQuote("pro", 1, false) });
    expect(pro.body).toMatchObject({ packageKey: "portrait-professional", quantity: 1, startTime: "11:00" });

    fetchMock.mockClear();
    const byo = await send({ experience: "byo", date: "2026-12-05", time: "12:00", customer, quote: sessionQuote("byo", 1, false) });
    expect(byo.body).toMatchObject({ packageKey: "portrait-byop", quantity: 1, startTime: "12:00" });
  });

  it("sends a null start time for date-only Santa bookings", async () => {
    const { url, body } = await send({ experience: "santa", date: "2026-11-28", children: 2, customer, quote: santaQuote(2) });
    expect(url).toBe("https://api.test/api/bookable-events/public/santa-photos/bookings");
    expect(body).toMatchObject({ packageKey: "santa-one-child", startTime: null, quantity: 2 });
  });

  it("never sends the client-side quote — the server recomputes the charge", async () => {
    const { body } = await send({ experience: "selfie", date: "2026-12-05", time: "13:00", guests: 2, customer, quote: { lines: [], total: 0.01, savings: 0 } });
    expect(JSON.stringify(body)).not.toContain("0.01");
    expect(body).not.toHaveProperty("quote");
    expect(body).not.toHaveProperty("total");
  });

  it("propagates a sold-out error so the UI can show it", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 409, json: async () => ({ message: "That time is fully booked" }) });
    const { onCheckout } = await import("../booking");
    await expect(
      onCheckout({ experience: "selfie", date: "2026-12-05", time: "13:00", guests: 2, customer, quote: selfieQuote(2, false) }),
    ).rejects.toMatchObject({ message: "That time is fully booked", status: 409 });
  });
});
