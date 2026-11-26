import { snapshot, visitorId } from "@/lib/radio-server";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!visitorId(request)) return new Response(null, { status: 401 });
  const encoder = new TextEncoder();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let previous = "";
      try {
        controller.enqueue(encoder.encode("retry: 1500\n\n"));
        for (let i = 0; i < 18 && !cancelled && !request.signal.aborted; i++) {
          const next = JSON.stringify(await snapshot());
          if (cancelled || request.signal.aborted) break;
          controller.enqueue(
            encoder.encode(
              next === previous ? ": heartbeat\n\n" : "data: " + next + "\n\n",
            ),
          );
          previous = next;
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      } finally {
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
