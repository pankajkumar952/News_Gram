import { NextRequest, NextResponse } from "next/server";
import { AIProviderError, requestAICompletion } from "@/lib/ai-provider";
import { getNewsSnapshot } from "@/lib/news-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_REQUEST_BYTES = 4_000;
const MAX_MESSAGES = 4;
const MAX_MESSAGE_LENGTH = 500;
const MAX_CONVERSATION_CHARACTERS = 1_400;
const MAX_CONTEXT_STORIES = 3;
const MAX_CONTEXT_TITLE_LENGTH = 140;
const MAX_CONTEXT_SUMMARY_LENGTH = 160;

type ChatMessage = { role: "user" | "assistant"; content: string };

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }

  const endpoint = process.env.AI_CHAT_API_URL;
  if (!endpoint) {
    return NextResponse.json({
      error: "AI chat isn't configured yet. Add AI_CHAT_API_URL and AI_CHAT_MODEL to the server environment.",
    }, { status: 503 });
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: "That chat request is too large. Start a new chat or shorten your question." }, { status: 413 });
  }

  let payload: unknown;
  try {
    const body = await request.text();
    if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) {
      return NextResponse.json({ error: "That chat request is too large. Start a new chat or shorten your question." }, { status: 413 });
    }
    payload = JSON.parse(body) as unknown;
  } catch {
    return NextResponse.json({ error: "Send a valid chat message." }, { status: 400 });
  }
  if (!isRecord(payload) || !Array.isArray(payload.messages) || payload.messages.length > MAX_MESSAGES) {
    return NextResponse.json({ error: `Send up to ${MAX_MESSAGES} recent chat messages.` }, { status: 400 });
  }
  const messages = payload.messages.flatMap((message): ChatMessage[] => {
    if (!isRecord(message) || (message.role !== "user" && message.role !== "assistant")
      || typeof message.content !== "string" || message.content.trim().length === 0 || message.content.length > MAX_MESSAGE_LENGTH) {
      return [];
    }
    return [{ role: message.role, content: message.content.trim() }];
  });
  if (messages.length !== payload.messages.length || messages.at(-1)?.role !== "user") {
    return NextResponse.json({ error: "Your latest message is empty or invalid." }, { status: 400 });
  }
  const recentMessages = fitConversation(messages);

  let stories: Awaited<ReturnType<typeof getNewsSnapshot>>["stories"] = [];
  let newsMode: "live" | "preview" | "unavailable" = "unavailable";
  try {
    const snapshot = await getNewsSnapshot();
    stories = snapshot.stories;
    newsMode = snapshot.mode;
  } catch (error) {
    console.error("AI chat could not load live news sources:", error instanceof Error ? error.message : "Unknown news provider error.");
  }
  const sources = selectRelevantStories(stories, recentMessages.at(-1)?.content ?? "").slice(0, MAX_CONTEXT_STORIES).map((story) => ({
    id: story.id,
    title: story.title.slice(0, MAX_CONTEXT_TITLE_LENGTH),
    summary: story.summary.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_SUMMARY_LENGTH),
    region: story.region,
    feed: story.feed,
    source: story.source,
  }));
  const promptMessages = [
    {
      role: "system" as const,
      content: [
        "You are India Live's concise Indian and world news assistant.",
        `The current news feed mode is ${newsMode}.`,
        "Answer using only supplied news records. Never invent current events, numbers, dates, quotes, or sources.",
        "If the supplied stories do not answer the question, say you cannot verify it from the connected feed.",
        "Clearly identify illustrative preview stories and cite supporting story titles in square brackets.",
        `Relevant news records: ${JSON.stringify(sources.map(({ title, summary, region, feed, source }) => ({ title, summary, region, feed, source })))}`,
      ].join("\n\n"),
    },
    ...recentMessages,
  ];
  const chatBody = {
    model: process.env.AI_CHAT_MODEL || "gpt-4o-mini",
    temperature: 0.2,
    max_tokens: 350,
    messages: promptMessages,
  };
  try {
    let result: unknown;
    try {
      result = await requestAICompletion({ endpoint, timeoutMs: REQUEST_TIMEOUT_MS, body: chatBody });
    } catch (error) {
      if (!(error instanceof AIProviderError && error.status === 413)) throw error;
      console.warn("AI provider rejected the news context; retrying with a minimal prompt.");
      const compactMessages = [
        {
          role: "system",
          content: `You are a concise Indian and world news assistant. The current feed mode is ${newsMode}. Do not invent current events. If you cannot verify an answer from context, say so.`,
        },
        ...recentMessages.slice(-2).map((message) => ({ ...message, content: message.content.slice(-240) })),
      ];
      result = await requestAICompletion({
        endpoint,
        timeoutMs: REQUEST_TIMEOUT_MS,
        body: { ...chatBody, max_tokens: 250, messages: compactMessages },
      });
    }
    const answer = extractAnswer(result);
    if (!answer) {
      console.error("The AI news provider returned no text answer.");
      return NextResponse.json({ error: "The AI news service returned an empty answer." }, { status: 502 });
    }
    return NextResponse.json({
      answer,
      sources: sources.filter((source) => answer.includes(source.title)),
      mode: newsMode,
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    const message = error instanceof AIProviderError
      ? error.message
      : "The AI provider could not be reached. Check the server connection and try again.";
    console.error("AI news request failed:", message);
    return NextResponse.json({ error: message }, { status: error instanceof AIProviderError && error.status === 413 ? 413 : 502 });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";

  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function extractAnswer(payload: unknown) {
  if (!isRecord(payload) || !Array.isArray(payload.choices) || !isRecord(payload.choices[0])) return "";
  const message = payload.choices[0].message;
  if (!isRecord(message) || typeof message.content !== "string") return "";
  return message.content.trim().slice(0, 4_000);
}

function selectRelevantStories<T extends {
  title: string;
  summary: string;
  source: string;
  feed: "national" | "international";
}>(stories: T[], question: string): T[] {
  const terms = new Set(question.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  if (!terms.size) return stories;

  return stories
    .map((story, index) => {
      const searchable = `${story.title} ${story.summary} ${story.source} ${story.feed}`.toLocaleLowerCase();
      const score = [...terms].reduce((total, term) => total + (searchable.includes(term) ? 1 : 0), 0);
      return { story, index, score };
    })
    .sort((first, second) => second.score - first.score || first.index - second.index)
    .slice(0, MAX_CONTEXT_STORIES)
    .map(({ story }) => story);
}

function fitConversation(messages: ChatMessage[]): ChatMessage[] {
  const recent: ChatMessage[] = [];
  let totalCharacters = 0;
  for (const message of [...messages].reverse()) {
    if (totalCharacters + message.content.length > MAX_CONVERSATION_CHARACTERS) break;
    recent.push(message);
    totalCharacters += message.content.length;
  }
  return recent.reverse();
}
