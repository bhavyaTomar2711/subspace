import { runPipeline } from "@/lib/pipeline.mjs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await runPipeline({
      domain: body?.domain,
      mode: body?.mode === "real" ? "real" : "mock",
      send: Boolean(body?.send),
      approveSend: Boolean(body?.approveSend),
      recipientOverride: body?.recipientOverride || "",
      useApollo: Boolean(body?.useApollo),
      delay: 80,
    });

    return Response.json(result);
  } catch (error) {
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Unable to run pipeline",
      },
      { status: 400 },
    );
  }
}
