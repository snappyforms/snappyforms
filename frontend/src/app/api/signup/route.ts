import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/apiError";
import { checkRateLimit } from "@/lib/auth/rateLimit";
import { notifySignup } from "@/lib/signupNotify";

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["individual", "organization"]),
  source: z.string().max(20).default("unknown"),
  // Honeypot: a hidden field real visitors never fill in.
  website: z.string().optional(),
});

const WINDOW_MS = 10 * 60 * 1000;
// Hard ceiling on sign-up emails per instance, whatever the caller claims to be.
// X-Forwarded-For is client-controlled, so the per-IP limit below is only a
// first filter; this cap is what actually bounds inbox flooding and Formspree usage.
const GLOBAL_MAX_PER_WINDOW = 30;
const notifications = new Map<string, ReturnType<typeof notifySignup>>();

export async function POST(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    const perIp = checkRateLimit(`signup:${ip}`, WINDOW_MS, 5);
    if (!perIp.allowed) {
      return NextResponse.json({ error: "rate_limited", retryAfterMs: perIp.retryAfterMs }, { status: 429 });
    }

    const body = signupSchema.parse(await request.json());

    // Answer bots exactly like a real sign-up so they learn nothing, but send nothing.
    if (body.website) {
      return NextResponse.json({ ok: true });
    }

    let notification = notifications.get(body.email);
    if (!notification) {
      const global = checkRateLimit("signup:global", WINDOW_MS, GLOBAL_MAX_PER_WINDOW);
      if (!global.allowed) {
        console.warn("[signup] global cap reached; not emailed:", JSON.stringify({ email: body.email, role: body.role }));
        return NextResponse.json({ error: "rate_limited", retryAfterMs: global.retryAfterMs }, { status: 429 });
      }

      // Share in-flight requests and keep successful notifications for the deduplication window.
      notification = notifySignup({ email: body.email, role: body.role, source: body.source })
        .then((result) => {
          if (result === "sent") {
            setTimeout(() => notifications.delete(body.email), WINDOW_MS).unref();
          } else {
            notifications.delete(body.email);
          }
          return result;
        })
        .catch((error: unknown) => {
          notifications.delete(body.email);
          throw error;
        });
      notifications.set(body.email, notification);
    }

    if (await notification === "not_configured") {
      return NextResponse.json({ error: "signup_email_unavailable" }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
