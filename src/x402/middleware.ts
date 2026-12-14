import type { Env } from "../types.js";

export interface X402RouteSpec {
  path: string;
  method: "GET" | "POST";
  priceMicroUsdc: number;
  description: string;
  inputSchema: Record<string, unknown>;
  outputExample: Record<string, unknown>;
}

export interface X402PaymentCheckResult {
  allowed: boolean;
  paid: boolean;
  verifyRejected?: boolean;
  response402?: Response;
  settle?: () => Promise<{ ok: boolean; txHash?: string; paymentResponseHeader?: string }>;
}

const DEFAULT_NETWORK = "eip155:8453";
const DEFAULT_ASSET = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const DEFAULT_FACILITATOR = "https://facilitator.payai.network";

function encodeBase64Json(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function decodeBase64Json(raw: string): Record<string, unknown> | null {
  try {
    const bin = atob(raw);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function buildPaymentRequiredPayload(requestUrl: string, spec: X402RouteSpec, env: Env) {
  const network = env.X402_NETWORK || DEFAULT_NETWORK;
  const asset = env.X402_ASSET || DEFAULT_ASSET;
  const payTo = env.PAY_TO_ADDRESS || "0x0000000000000000000000000000000000000000";
  const amount = String(spec.priceMicroUsdc);
  return {
    x402Version: 2,
    error: "Payment required to access this FilingFeed endpoint",
    resource: { url: requestUrl, description: spec.description, mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network,
        asset,
        amount,
        maxAmountRequired: amount,
        resource: requestUrl,
        description: spec.description,
        mimeType: "application/json",
        payTo,
        maxTimeoutSeconds: 60,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
    extensions: {
      bazaar: {
        info: {
          input: { type: "http", method: spec.method, url: requestUrl, bodyType: "json" },
          output: { example: spec.outputExample },
        },
        schema: { inputSchema: spec.inputSchema },
      },
    },
  };
}

export async function enforceX402Payment(
  request: Request,
  spec: X402RouteSpec,
  env: Env,
  fetchFn: typeof fetch = fetch
): Promise<X402PaymentCheckResult> {
  if (env.X402_ENABLED === "false") return { allowed: true, paid: false };
  const paymentHeader = request.headers.get("payment-signature") || request.headers.get("x-payment");
  const requiredPayload = buildPaymentRequiredPayload(request.url, spec, env);

  if (!paymentHeader) {
    return {
      allowed: false,
      paid: false,
      response402: new Response(JSON.stringify(requiredPayload, null, 2), {
        status: 402,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "PAYMENT-REQUIRED": encodeBase64Json(requiredPayload),
          "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
        },
      }),
    };
  }

  const decoded = decodeBase64Json(paymentHeader);
  if (!decoded) {
    return {
      allowed: false,
      paid: false,
      verifyRejected: true,
      response402: new Response(JSON.stringify({ ...requiredPayload, error: "Malformed PAYMENT-SIGNATURE" }), {
        status: 402,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "PAYMENT-REQUIRED": encodeBase64Json(requiredPayload),
        },
      }),
    };
  }

  const facilitatorBase = (env.X402_FACILITATOR_URL || DEFAULT_FACILITATOR).replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (env.X402_FACILITATOR_AUTH) headers["Authorization"] = env.X402_FACILITATOR_AUTH;

  const verifyBody = JSON.stringify({
    x402Version: 2,
    paymentHeader,
    paymentPayload: decoded,
    paymentRequirements: requiredPayload.accepts[0],
  });

  let verifyOk = false;
  try {
    const vRes = await fetchFn(`${facilitatorBase}/verify`, { method: "POST", headers, body: verifyBody });
    if (vRes.ok) {
      const vJson = (await vRes.json()) as Record<string, unknown>;
      verifyOk = Boolean(vJson.isValid ?? vJson.valid ?? false);
    }
  } catch {
    verifyOk = false;
  }

  if (!verifyOk) {
    return {
      allowed: false,
      paid: false,
      verifyRejected: true,
      response402: new Response(JSON.stringify({ ...requiredPayload, error: "Payment verification rejected" }), {
        status: 402,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "PAYMENT-REQUIRED": encodeBase64Json(requiredPayload),
        },
      }),
    };
  }

  return {
    allowed: true,
    paid: true,
    settle: async () => {
      try {
        const sRes = await fetchFn(`${facilitatorBase}/settle`, { method: "POST", headers, body: verifyBody });
        const sJson = (await sRes.json()) as Record<string, unknown>;
        const ok = Boolean(sRes.ok && (sJson.success ?? sJson.settled ?? false));
        const txHash = typeof sJson.transaction === "string" ? sJson.transaction : undefined;
        return {
          ok,
          txHash,
          paymentResponseHeader: encodeBase64Json({
            success: ok,
            transaction: txHash ?? null,
            network: env.X402_NETWORK || DEFAULT_NETWORK,
          }),
        };
      } catch {
        return { ok: false };
      }
    },
  };
}
