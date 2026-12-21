const REQUEST_TIMEOUT_MS = 15_000;

type AIRequestOptions = {
  endpoint: string;
  body: Record<string, unknown>;
  timeoutMs?: number;
};

type AIProviderCredential = {
  key: string;
  endpoint: string;
  model?: string;
};

export class AIProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "AIProviderError";
  }
}

function getProviderCredentials(endpoint: string, model?: string): AIProviderCredential[] {
  const credentials = [
    {
      key: process.env.AI_CHAT_API_KEY,
      endpoint: process.env.AI_CHAT_API_URL,
      model: process.env.AI_CHAT_MODEL,
    },
    {
      key: process.env.AI_CHAT_API_KEY_FALLBACK,
      endpoint: process.env.AI_CHAT_API_URL_FALLBACK,
      model: process.env.AI_CHAT_MODEL_FALLBACK,
    },
    {
      key: process.env.AI_CHAT_API_KEY_2,
      endpoint: process.env.AI_CHAT_API_URL_2,
      model: process.env.AI_CHAT_MODEL_2,
    },
  ].flatMap((credential): AIProviderCredential[] => {
    const key = credential.key?.trim();
    if (!key) return [];
    return [{
      key,
      endpoint: credential.endpoint?.trim() || endpoint,
      model: credential.model?.trim() || model,
    }];
  });
  const seen = new Set<string>();
  return credentials.filter((credential) => {
    const identity = `${credential.endpoint}\n${credential.key}`;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

function getProviderErrorMessage(status: number) {
  if (status === 413) {
    return "The AI provider rejected the request as too large (HTTP 413). Try a shorter question.";
  }
  if (status === 400 || status === 404) {
    return `The AI provider rejected the configured model or request (HTTP ${status}). Check AI_CHAT_MODEL and AI_CHAT_API_URL.`;
  }
  if (status === 402) {
    return "The AI provider account requires an active plan or available credits (HTTP 402). Check its billing settings.";
  }
  if (status === 401 || status === 403) {
    return `The AI provider rejected its API credentials (HTTP ${status}). Check the configured AI key.`;
  }
  if (status === 429) {
    return "The AI provider rate limit or quota was reached (HTTP 429). Try again later or configure another AI key.";
  }
  if (status >= 500) {
    return `The AI provider is temporarily unavailable (HTTP ${status}). Try again shortly.`;
  }
  return `The AI provider returned an unexpected response (HTTP ${status}).`;
}

function canRetryWithAnotherKey(status: number) {
  return status === 400 || status === 401 || status === 402 || status === 403 || status === 413
    || status === 404 || status === 429 || status >= 500;
}

export async function requestAICompletion({ endpoint, body, timeoutMs = REQUEST_TIMEOUT_MS }: AIRequestOptions): Promise<unknown> {
  const credentials = getProviderCredentials(endpoint, typeof body.model === "string" ? body.model : undefined);
  const attempts: Array<AIProviderCredential | undefined> = credentials.length > 0 ? credentials : [undefined];
  let lastError: AIProviderError | undefined;

  for (const [index, credential] of attempts.entries()) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(credential?.endpoint ?? endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(credential ? { Authorization: `Bearer ${credential.key}` } : {}),
        },
        body: JSON.stringify({
          ...body,
          ...(credential?.model ? { model: credential.model } : {}),
        }),
        cache: "no-store",
        signal: controller.signal,
      });

      if (!response.ok) {
        lastError = new AIProviderError(getProviderErrorMessage(response.status), response.status);
        if (index < attempts.length - 1 && canRetryWithAnotherKey(response.status)) {
          console.warn(`AI provider attempt ${index + 1}/${attempts.length} failed (HTTP ${response.status}); trying the next configured provider.`);
          continue;
        }
        throw lastError;
      }

      try {
        return await response.json() as unknown;
      } catch {
        throw new AIProviderError("The AI provider returned an invalid response.");
      }
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      const message = error instanceof Error && error.name === "AbortError"
        ? "The AI provider request timed out. Try again shortly."
        : "The AI provider could not be reached. Check the server connection and try again.";
      lastError = new AIProviderError(message);
      if (index < attempts.length - 1) {
        console.warn(`AI provider attempt ${index + 1}/${attempts.length} failed; trying the next configured provider.`);
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError ?? new AIProviderError("The AI provider could not be reached.");
}
