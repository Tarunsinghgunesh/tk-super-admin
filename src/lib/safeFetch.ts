export async function parseApiResponse<T = Record<string, unknown>>(
  res: Response
): Promise<{ ok: boolean; status: number; data: T & { error?: string }; error: string }> {
  const raw = await res.text();
  let parsed: Record<string, unknown> = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      parsed = { error: raw.slice(0, 240) };
    }
  }
  const errMsg =
    typeof parsed.error === "string" && parsed.error.trim().length > 0
      ? parsed.error
      : res.ok
        ? ""
        : `Server returned HTTP ${res.status}`;
  return {
    ok: res.ok,
    status: res.status,
    data: parsed as T & { error?: string },
    error: errMsg,
  };
}
