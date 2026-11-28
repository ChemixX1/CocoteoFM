import { snapshotFrame, visitorId } from "@/lib/radio-server";
export const dynamic = "force-dynamic";

const encoder = new TextEncoder();

export async function GET(request: Request) {
  if (!visitorId(request)) return new Response(null, { status: 401 });
  let cancelled = false;
  const initialLastId =
    request.headers.get("Last-Event-ID") ||
    new URL(request.url).searchParams.get("last");
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let previous = initialLastId;
      try {
        controller.enqueue(encoder.encode("retry: 2000\n\n"));
        for (let i = 0; i < 22 && !cancelled && !request.signal.aborted; i++) {
          const next = await snapshotFrame();
          if (cancelled || request.signal.aborted) break;
          if (next.id !== previous) {
            controller.enqueue(
              encoder.encode("id: " + next.id + "\ndata: " + next.text + "\n\n"),
            );
            previous = next.id;
          } else if (i === 0 || i % 6 === 0) {
            controller.enqueue(encoder.encode(": heartbeat\n\n"));
          }
          await new Promise((resolve) => setTimeout(resolve, 2000));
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
