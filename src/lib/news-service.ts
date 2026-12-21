import { XMLParser, XMLValidator } from "fast-xml-parser";
import { normalizeStories, publisherFallbackImage, regions, type FeedType, type NewsStory } from "@/lib/news";

const CACHE_TTL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 6_000;
const MAX_FEED_BYTES = 2_000_000;
const MAX_PARALLEL_FEEDS = 16;
const USER_AGENT = "IndiaLiveUpdate/1.0 RSS reader";
const DEFAULT_FEEDS: Record<string, string> = {
  GLOBAL_RSS_URL: "https://rss.app/feeds/NxjOwhgpXYG8oQGf.xml",
  INDIA_RSS_URL: "https://news.google.com/rss/search?q=india+news&hl=en-IN&gl=IN&ceid=IN%3Aen",
  REUTERS_NEWS_RSS_URL: "https://ir.thomsonreuters.com/rss/news-releases.xml?items=15",
  REUTERS_EVENTS_RSS_URL: "https://ir.thomsonreuters.com/rss/events.xml?items=15",
  REUTERS_FILINGS_RSS_URL: "https://ir.thomsonreuters.com/rss/sec-filings.xml?items=15",
  BBC_OPML_URL: "http://news.bbc.co.uk/rss/newsonline_uk_edition/feeds.opml",
  ALJAZEERA_RSS_URL: "https://www.aljazeera.com/xml/rss/all.xml",
};

type RSSSource = {
  name: string;
  url: string;
  type: "rss" | "opml";
  allowedDomain?: string;
};

type APIProvider = {
  name: "India" | "Global" | "Master";
  endpoint: string;
  apiKeys: string[];
};

type NewsSnapshot = {
  stories: NewsStory[];
  mode: "live";
};

type NewsQuery = {
  feed?: FeedType;
  region?: string;
};

type CachedFeed = {
  stories: NewsStory[];
  expiresAt: number;
};

const cache = new Map<FeedType, CachedFeed>();
const inFlight = new Map<FeedType, Promise<NewsStory[]>>();
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  cdataPropName: "#cdata",
  textNodeName: "#text",
  parseTagValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
});

function configuredFeedUrl(name: keyof typeof DEFAULT_FEEDS): string | undefined {
  const value = process.env[name]?.trim() || DEFAULT_FEEDS[name];
  return value ? validHttpUrl(value) : undefined;
}

function getRSSSources(feed: FeedType): RSSSource[] {
  if (feed === "national") {
    const url = configuredFeedUrl("INDIA_RSS_URL");
    return url ? [{ name: "Google News India", url, type: "rss" }] : [];
  }

  const sources: RSSSource[] = [];
  const directFeeds: Array<[keyof typeof DEFAULT_FEEDS, string]> = [
    ["GLOBAL_RSS_URL", "RSS.app World"],
    ["REUTERS_NEWS_RSS_URL", "Reuters News Releases"],
    ["REUTERS_EVENTS_RSS_URL", "Reuters Events"],
    ["REUTERS_FILINGS_RSS_URL", "Reuters SEC Filings"],
    ["ALJAZEERA_RSS_URL", "Al Jazeera"],
  ];
  for (const [key, name] of directFeeds) {
    const url = configuredFeedUrl(key);
    if (url) sources.push({ name, url, type: "rss" });
  }

  const opmlFeeds: Array<[string, string, string]> = [
    ["BBC_OPML_URL", "BBC News", "bbc.co.uk"],
    ["ALJAZEERA_OPML_URL", "Al Jazeera", "aljazeera.com"],
  ];
  for (const [key, name, allowedDomain] of opmlFeeds) {
    const url = process.env[key]?.trim();
    const validUrl = url ? validHttpUrl(url) : undefined;
    if (validUrl) sources.push({ name, url: validUrl, type: "opml", allowedDomain });
  }
  return sources;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function textValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join(" ");
  if (!isRecord(value)) return "";
  return textValue(value["#text"] ?? value["#cdata"]);
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hexadecimal: string) => String.fromCodePoint(parseInt(hexadecimal, 16)));
}

function plainText(value: string): string {
  return decodeHtml(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function validHttpUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:")
      && !url.username && !url.password
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

type ImageCandidate = {
  url: string;
  score: number;
};

function mediaImageCandidates(value: unknown, priority: number, output: ImageCandidate[]): void {
  for (const entry of asArray(value)) {
    if (typeof entry === "string") {
      const url = validHttpUrl(entry);
      if (url) output.push({ url, score: priority });
      continue;
    }
    if (!isRecord(entry)) continue;
    const rawUrl = entry["@_url"] ?? entry["@_href"] ?? entry.url ?? entry.href;
    const mediaType = String(entry["@_type"] ?? entry.type ?? "").toLowerCase();
    const medium = String(entry["@_medium"] ?? entry.medium ?? "").toLowerCase();
    if (typeof rawUrl === "string" && (!mediaType || mediaType.startsWith("image/") || medium === "image")) {
      const url = validHttpUrl(rawUrl);
      if (url && !/\.(?:mp4|m4v|mov|webm|mp3|m4a|wav)(?:$|[?#])/i.test(url)) {
        const width = Number(entry["@_width"] ?? entry.width) || 0;
        const height = Number(entry["@_height"] ?? entry.height) || 0;
        output.push({ url, score: priority + Math.min(width * height, 20_000_000) });
      }
    }
    for (const key of ["media:content", "media:thumbnail", "media:group", "enclosure", "image", "thumbnail"]) {
      if (entry[key] !== undefined) mediaImageCandidates(entry[key], priority, output);
    }
  }
}

function imageFromDescription(description: string): ImageCandidate[] {
  const html = decodeHtml(description);
  const candidates: ImageCandidate[] = [];
  const tags = html.match(/<(?:img|source|meta|link)\b[^>]*>/gi) ?? [];
  for (const [index, tag] of tags.entries()) {
    const getAttribute = (name: string) => {
      const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = tag.match(new RegExp(`\\b${escapedName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
      return match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
    };
    const source = getAttribute("src")
      || getAttribute("data-src")
      || getAttribute("data-original")
      || getAttribute("data-lazy-src");
    const srcset = getAttribute("srcset") || getAttribute("data-srcset");
    if (source) {
      const url = validHttpUrl(source);
      if (url) candidates.push({ url, score: 100_000 - index });
    }
    if (srcset) {
      for (const choice of srcset.split(",")) {
        const [rawUrl, descriptor] = choice.trim().split(/\s+/, 2);
        const url = validHttpUrl(rawUrl);
        if (url) {
          const amount = Number.parseFloat(descriptor ?? "") || 1;
          candidates.push({ url, score: 150_000 + (descriptor?.endsWith("w") ? amount : amount * 100_000) - index });
        }
      }
    }
    const property = getAttribute("property") || getAttribute("name") || getAttribute("rel");
    if (/^(og:image|og:image:url|twitter:image|image_src)$/i.test(property)) {
      const url = validHttpUrl(getAttribute("content") || getAttribute("href"));
      if (url) candidates.push({ url, score: 200_000 - index });
    }
  }
  return candidates;
}

function imageFromItem(item: Record<string, unknown>, description: string): string {
  const candidates: ImageCandidate[] = [];
  mediaImageCandidates(item["media:content"], 400_000, candidates);
  mediaImageCandidates(item["media:group"], 400_000, candidates);
  mediaImageCandidates(item["media:thumbnail"], 300_000, candidates);
  mediaImageCandidates(item.enclosure, 250_000, candidates);
  mediaImageCandidates(item.image, 200_000, candidates);
  mediaImageCandidates(item.thumbnail, 200_000, candidates);
  candidates.push(...imageFromDescription(description));
  candidates.sort((first, second) => second.score - first.score);
  return candidates[0]?.url ?? "";
}

async function enrichGoogleNewsImage(story: NewsStory): Promise<NewsStory> {
  if (story.image || !story.url) return story;
  const articleUrl = validHttpUrl(story.url);
  if (!articleUrl) return story;
  const parsedUrl = new URL(articleUrl);
  if (parsedUrl.hostname !== "news.google.com" || !parsedUrl.pathname.startsWith("/rss/articles/")) return story;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(articleUrl, {
      headers: { Accept: "text/html", "User-Agent": USER_AGENT },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok
      || new URL(response.url).hostname !== "news.google.com"
      || !response.headers.get("content-type")?.includes("text/html")) {
      throw new Error(`article metadata HTTP ${response.status}`);
    }
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_FEED_BYTES) {
      throw new Error("article metadata exceeds size limit");
    }
    const html = await response.text();
    if (html.length > MAX_FEED_BYTES) throw new Error("article metadata exceeds size limit");
    const image = imageFromDescription(html)
      .sort((first, second) => second.score - first.score)[0]?.url;
    if (!image) return story;

    const highResolutionImage = image.replace(/=s0-w\d+(?:-h\d+)?$/, "=s0-w1200");
    return { ...story, image: highResolutionImage };
  } finally {
    clearTimeout(timeout);
  }
}

function sourceName(item: Record<string, unknown>, link: string, feed: FeedType): string {
  const source = textValue(item.source) || textValue(item["dc:creator"]) || textValue(item.author);
  if (source) return source;
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return feed === "national" ? "India News" : "World News";
  }
}

function inferCategory(text: string): string {
  const categories: Array<[string, RegExp]> = [
    ["Politics", /\b(election|government|minister|parliament|president|congress|policy|politic|vote|court|senate)\b/i],
    ["Business", /\b(business|market|stock|econom|company|trade|bank|finance|profit|oil|industry)\b/i],
    ["Technology", /\b(technology|tech|ai|artificial intelligence|software|cyber|digital|startup|chip|robot)\b/i],
    ["Climate", /\b(climate|weather|storm|flood|heatwave|earthquake|wildfire|environment|pollution|energy)\b/i],
    ["Culture", /\b(culture|film|music|artist|festival|book|museum|heritage|sport|celebrity)\b/i],
  ];
  return categories.find(([, pattern]) => pattern.test(text))?.[0] ?? "News";
}

function matchedIndianRegions(text: string): string[] {
  return regions.filter((region) => {
    const escaped = region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}])${escaped}($|[^\\p{L}])`, "iu").test(text);
  });
}

function parseFeed(xml: string, feed: FeedType): NewsStory[] {
  const validation = XMLValidator.validate(xml);
  if (validation !== true) throw new Error("invalid XML");
  const payload: unknown = parser.parse(xml);
  if (!isRecord(payload) || !isRecord(payload.rss) || !isRecord(payload.rss.channel)) {
    throw new Error("missing RSS channel");
  }

  const channel = payload.rss.channel;
  const stories = asArray(channel.item).flatMap((value, index): NewsStory[] => {
    if (!isRecord(value)) return [];
    const title = textValue(value.title);
    if (!title) return [];

    const description = textValue(value.description ?? value["content:encoded"]);
    const cleanedDescription = plainText(description);
    const source = sourceName(value, textValue(value.link), feed);
    const summary = cleanedDescription && cleanedDescription !== title && cleanedDescription !== source
      ? cleanedDescription
      : `Latest report from ${source}. Open the original article for details.`;
    const link = validHttpUrl(textValue(value.link)) ?? "";
    const image = imageFromItem(value, description) || publisherFallbackImage(source);
    const publishedAt = textValue(value.pubDate) || new Date().toISOString();
    const date = new Date(publishedAt);
    const id = textValue(value.guid) || link || `${feed}-${index}-${title.slice(0, 40)}`;
    const matchedRegions = feed === "national" ? matchedIndianRegions(`${title} ${summary}`) : [];

    return [{
      id,
      title,
      summary,
      body: summary,
      category: inferCategory(`${title} ${summary}`),
      region: feed === "national" ? "India" : "Global",
      ...(matchedRegions.length ? { matchedRegions } : {}),
      feed,
      source,
      ...(link ? { url: link } : {}),
      publishedAt: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
      image,
      imageAlt: title,
      readTime: `${Math.max(1, Math.ceil(summary.split(/\s+/).length / 200))} min read`,
    }];
  });

  if (!stories.length) throw new Error("feed contained no stories");
  return stories;
}

function parseOpml(xml: string, source: RSSSource): string[] {
  const validation = XMLValidator.validate(xml);
  if (validation !== true) throw new Error("invalid OPML");
  const payload: unknown = parser.parse(xml);
  if (!isRecord(payload) || !isRecord(payload.opml)) throw new Error("missing OPML root");

  const urls: string[] = [];
  const visit = (value: unknown) => {
    for (const outline of asArray(value)) {
      if (!isRecord(outline)) continue;
      const feedUrl = outline["@_xmlUrl"] ?? outline["@_xmlurl"];
      if (typeof feedUrl === "string") {
        const validUrl = validHttpUrl(feedUrl);
        if (validUrl) {
          const feedHost = new URL(validUrl).hostname.toLowerCase();
          const sourceHost = new URL(source.url).hostname.toLowerCase();
          const isAllowedHost = source.allowedDomain
            ? feedHost === source.allowedDomain || feedHost.endsWith(`.${source.allowedDomain}`)
            : feedHost === sourceHost || feedHost.endsWith(`.${sourceHost}`);
          if (isAllowedHost) urls.push(validUrl);
        }
      }
      if (outline.outline) visit(outline.outline);
    }
  };
  const body = payload.opml.body;
  if (isRecord(body)) visit(body.outline);
  if (urls.length === 0) throw new Error("OPML contains no supported RSS feeds");
  return [...new Set(urls)];
}

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/rss+xml, application/xml, text/xml, text/opml",
        "User-Agent": USER_AGENT,
      },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_FEED_BYTES) {
      throw new Error("feed exceeds size limit");
    }
    const xml = await response.text();
    if (xml.length > MAX_FEED_BYTES) throw new Error("feed exceeds size limit");
    return xml;
  } finally {
    clearTimeout(timeout);
  }
}

async function mapConcurrent<T, R>(values: T[], concurrency: number, mapper: (value: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(values.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= values.length) return;
      try {
        results[index] = { status: "fulfilled", value: await mapper(values[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

function deduplicateStories(stories: NewsStory[]): NewsStory[] {
  const seen = new Set<string>();
  return stories.filter((story) => {
    const key = story.title.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function fetchRSSStories(feed: FeedType): Promise<NewsStory[]> {
  const sources = getRSSSources(feed);
  if (sources.length === 0) return [];

  const initialResults = await Promise.allSettled(sources.map(async (source) => ({
    source,
    xml: await fetchText(source.url),
  })));
  const directStories: NewsStory[] = [];
  const discoveredFeeds: Array<{ source: RSSSource; url: string }> = [];
  const failedSources: string[] = [];

  for (const result of initialResults) {
    if (result.status === "rejected") {
      failedSources.push("RSS source");
      continue;
    }
    const { source, xml } = result.value;
    if (source.type === "opml") {
      try {
        discoveredFeeds.push(...parseOpml(xml, source).map((url) => ({ source, url })));
      } catch (error) {
        failedSources.push(source.name);
        console.warn(`${source.name} OPML could not be read: ${error instanceof Error ? error.message : "invalid response"}.`);
      }
    } else {
      try {
        directStories.push(...parseFeed(xml, feed));
      } catch (error) {
        failedSources.push(source.name);
        console.warn(`${source.name} RSS could not be parsed: ${error instanceof Error ? error.message : "invalid response"}.`);
      }
    }
  }

  const childResults = await mapConcurrent(discoveredFeeds, MAX_PARALLEL_FEEDS, async ({ source, url }) => {
    const xml = await fetchText(url);
    try {
      return parseFeed(xml, feed);
    } catch (error) {
      throw new Error(`${source.name} RSS could not be parsed: ${error instanceof Error ? error.message : "invalid response"}.`);
    }
  });
  for (const result of childResults) {
    if (result.status === "fulfilled") directStories.push(...result.value);
    else failedSources.push("OPML RSS source");
  }

  if (feed === "national") {
    const imageResults = await mapConcurrent(directStories, MAX_PARALLEL_FEEDS, enrichGoogleNewsImage);
    let failedImageLookups = 0;
    for (const [index, result] of imageResults.entries()) {
      if (result.status === "fulfilled") directStories[index] = result.value;
      else failedImageLookups += 1;
    }
    if (failedImageLookups) {
      console.warn(`Could not load publisher image metadata for ${failedImageLookups} India RSS article(s).`);
    }
  }

  if (failedSources.length) {
    console.warn(`${failedSources.length} RSS source(s) failed; using all successful feed results.`);
  }
  return deduplicateStories(directStories);
}

function configuredApiKeys(...values: Array<string | undefined>) {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}

function getAPIProviders(feed: FeedType): APIProvider[] {
  const providers: APIProvider[] = [
    {
      name: "India",
      endpoint: process.env.INDIA_NEWS_API_URL?.trim() ?? "",
      apiKeys: configuredApiKeys(process.env.INDIA_NEWS_API_KEY, process.env.INDIA_NEWS_API_KEY_FALLBACK, process.env.INDIA_NEWS_API_KEY_2),
    },
    {
      name: "Global",
      endpoint: process.env.GLOBAL_NEWS_API_URL?.trim() ?? "",
      apiKeys: configuredApiKeys(process.env.MEDIASTACK_API_KEY, process.env.MEDIASTACK_API_KEY_FALLBACK, process.env.MEDIASTACK_API_KEY_2),
    },
    {
      name: "Master",
      endpoint: process.env.MASTER_NEWS_API_URL?.trim() ?? "",
      apiKeys: configuredApiKeys(process.env.MASTER_NEWS_API_KEY, process.env.MASTER_NEWS_API_KEY_FALLBACK, process.env.MASTER_NEWS_API_KEY_2),
    },
  ];
  return providers.filter((provider) => provider.endpoint && provider.apiKeys.length > 0
    && (feed === "national" || provider.name !== "India"));
}

function normalizeAPIResponse(name: APIProvider["name"], payload: unknown): NewsStory[] {
  if (!isRecord(payload)) return normalizeStories(payload);
  if (name === "Global" && Array.isArray(payload.data)) {
    payload = {
      articles: payload.data.map((item) => isRecord(item) ? {
        ...item,
        summary: item.description,
        publishedAt: item.published_at,
        source_country: typeof item.country === "string" ? item.country.toUpperCase() : undefined,
      } : item),
    };
  } else if (name === "Master" && Array.isArray(payload.results)) {
    payload = {
      articles: payload.results.map((item) => isRecord(item) ? {
        ...item,
        summary: item.description ?? item.content,
        publishedAt: item.pubDate ?? item.pub_date,
        image: item.image_url,
        source: isRecord(item.source) ? item.source.name : item.source_id,
      } : item),
    };
  }
  return normalizeStories(payload).map((story) => ({
    ...story,
    image: story.image || publisherFallbackImage(story.source),
  }));
}

async function fetchAPIProvider(provider: APIProvider, feed: FeedType): Promise<NewsStory[]> {
  let lastError: unknown;
  for (const [index, apiKey] of provider.apiKeys.entries()) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const url = new URL(provider.endpoint);
      if (url.hostname === "api.worldnewsapi.com") {
        url.searchParams.set("api-key", apiKey);
        if (feed === "national") url.searchParams.set("source-countries", "in");
      } else if (url.hostname === "api.mediastack.com") {
        url.searchParams.set("access_key", apiKey);
        if (feed === "national") url.searchParams.set("countries", "in");
      } else if (url.hostname === "newsdata.io" || url.hostname.endsWith(".newsdata.io")) {
        url.searchParams.set("apikey", apiKey);
        if (feed === "national") url.searchParams.set("country", "in");
      }
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json, application/rss+xml, application/xml" },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      const stories = normalizeAPIResponse(provider.name, payload).map((story) => ({
        ...story,
        feed,
        ...(feed === "national" ? { region: "India" } : {}),
      }));
      if (!stories.length) throw new Error("no stories returned");
      return stories;
    } catch (error) {
      lastError = error;
      if (index < provider.apiKeys.length - 1) {
        console.warn(`${provider.name} API fallback key attempt ${index + 1} failed; trying its next configured key.`);
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  console.warn(`${provider.name} API fallback failed: ${lastError instanceof Error ? lastError.message : "request failed"}.`);
  return [];
}

async function fetchAPIFallback(feed: FeedType): Promise<NewsStory[]> {
  const providers = getAPIProviders(feed);
  if (!providers.length) return [];
  const results = await Promise.allSettled(providers.map((provider) => fetchAPIProvider(provider, feed)));
  return deduplicateStories(results.flatMap((result) => result.status === "fulfilled" ? result.value : []));
}

function failureMessage(feed: FeedType, error: unknown): string {
  const name = feed === "national" ? "India" : "Global";
  const reason = error instanceof Error ? error.message : "request failed";
  console.error(`${name} RSS feed request failed (${reason}).`);
  return `${name} RSS feed is temporarily unavailable.`;
}

async function getFeedStories(feed: FeedType): Promise<NewsStory[]> {
  const cached = cache.get(feed);
  if (cached && cached.expiresAt > Date.now()) return cached.stories;
  const activeRequest = inFlight.get(feed);
  if (activeRequest) return activeRequest;

  const request = (async () => {
    let rssStories: NewsStory[] = [];
    try {
      rssStories = await fetchRSSStories(feed);
    } catch (error) {
      console.error(`${feed === "national" ? "India" : "Global"} RSS collection failed: ${error instanceof Error ? error.message : "request failed"}.`);
    }

    if (rssStories.length > 0) {
      cache.set(feed, { stories: rssStories, expiresAt: Date.now() + CACHE_TTL_MS });
      return rssStories;
    }

    const apiStories = await fetchAPIFallback(feed);
    if (apiStories.length > 0) {
      console.warn(`${feed === "national" ? "India" : "Global"} RSS feeds returned no stories; using the configured API fallback.`);
      cache.set(feed, { stories: apiStories, expiresAt: Date.now() + CACHE_TTL_MS });
      return apiStories;
    }

    if (cached) {
      console.warn(`${feed === "national" ? "India" : "Global"} feeds failed; serving the last successful cached stories.`);
      return cached.stories;
    }
    throw new Error(failureMessage(feed, new Error("all configured RSS and API sources failed")));
  })();
  inFlight.set(feed, request);
  try {
    return await request;
  } finally {
    inFlight.delete(feed);
  }
}

export async function getNewsSnapshot(query: NewsQuery = {}): Promise<NewsSnapshot> {
  if (query.feed) return { stories: await getFeedStories(query.feed), mode: "live" };

  const results = await Promise.allSettled([
    getFeedStories("national"),
    getFeedStories("international"),
  ]);
  const stories = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  if (stories.length) return { stories, mode: "live" };

  const errors = results.flatMap((result) => result.status === "rejected" && result.reason instanceof Error
    ? [result.reason.message]
    : []);
  throw new Error(errors.join(" "));
}
