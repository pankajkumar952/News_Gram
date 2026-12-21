# India Live Update 24/7

A full-screen, responsive Next.js micro-news experience with a bright natural palette, mandatory vertical card snapping, concise article summaries, distinct in-India and global feeds, and filters for all 28 states and 8 union territories. The interface includes reader accounts, saved settings, an optional live-news assistant, a 12-hour India/UTC clock, a feed-refresh indicator, and a breaking-news ticker driven only by stories explicitly marked breaking by the provider.

## Run locally

Use Node.js 24 or newer. Copy `.env.example` to `.env.local`, then run:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app reads India and global headlines from configured RSS sources. If every RSS source fails for a feed, it can use an optional configured news API; otherwise it serves the last successful cached stories or reports a service error. Without an AI provider configured, the chat reports that it is unavailable rather than generating an ungrounded answer.

## Live news feeds

The server concurrently fetches and parses these sources:

* India: Google News RSS search (`INDIA_RSS_URL`).
* Global: RSS.app (`GLOBAL_RSS_URL`), Reuters news releases/events/SEC filings (`REUTERS_NEWS_RSS_URL`, `REUTERS_EVENTS_RSS_URL`, `REUTERS_FILINGS_RSS_URL`), Al Jazeera RSS (`ALJAZEERA_RSS_URL`), and RSS feeds discovered from the BBC OPML index (`BBC_OPML_URL`).
* Optional Al Jazeera OPML discovery is supported through `ALJAZEERA_OPML_URL`; the supplied feed request did not include an Al Jazeera OPML URL, so the verified Al Jazeera RSS endpoint is enabled by default.

The supplied Google News search page is HTML; the RSS search address above is its RSS equivalent. OPML indexes are parsed server-side and all allowed RSS URLs listed by each configured OPML source are fetched concurrently using a bounded worker pool. All fetched stories are aggregated without an application per-feed story cap, then duplicate titles are removed; one failing source does not block the rest. Each source request includes an application User-Agent and a feed-appropriate Accept header. The parser selects the largest available image from media content, thumbnails, enclosures, image tags, and `srcset` metadata, and assigns a stable, publisher-specific high-resolution fallback when no article image exists. The UI lazy-loads valid images and switches to that publisher fallback if an article image fails. The application tries configured API providers only when all RSS sources for the selected feed return no stories. Feed results are cached in memory for 30 seconds, requests time out after six seconds, and the last successful result is served during a complete outage. Region matching for India is based on state or territory names appearing in the headline or summary; the Google News feed itself is a general India search, not a separate state feed. Google News RSS terms restrict use to personal, non-commercial feed readers; verify your intended site's use against the feed's terms.

Optional API fallback settings are `INDIA_NEWS_API_URL`/`INDIA_NEWS_API_KEY` (World News API), `GLOBAL_NEWS_API_URL`/`MEDIASTACK_API_KEY`, and `MASTER_NEWS_API_URL`/`MASTER_NEWS_API_KEY` (for example, NewsData.io). RSS is always tried first; the configured API providers are queried only when the feed's RSS sources return no stories. Each provider can have `*_API_KEY_FALLBACK` or `*_API_KEY_2` credentials. Keep all credentials server-side. Swipe vertically, scroll, or use the arrow/page keys to move between isolated, full-viewport cards with mandatory vertical scroll snapping. **Read more** smoothly expands the card summary; the deep-dive drawer can show the feed summary and an optional video. The category pills collapse to **All** and the active category; expand them to choose Politics, Business, Tech, Climate, Culture, or All. A card's estimated reading bar advances while that card is in view. The header labels the selected stream (**In India** or **Global**) and reports the time since the most recent successful feed refresh. The clock toggles between Indian Standard Time and UTC.

## Accounts and AI chat

Reader registration and login use server-side scrypt password hashes and opaque HttpOnly session cookies. Profile preferences and bookmarks are stored in SQLite at `DATABASE_PATH` (defaults to `data/newsroom.sqlite`); that local data directory is ignored by Git. For deployment, mount a durable writable volume at this path. SQLite on ephemeral or multi-instance/serverless storage is not a shared database: use a durable shared database and adapt the account persistence layer before scaling horizontally. Keep a database backup and serve the app over HTTPS in production.

To enable the news assistant and article translation, configure `AI_CHAT_API_URL`, `AI_CHAT_MODEL`, and `AI_CHAT_API_KEY` for an OpenAI Chat Completions-compatible provider. For Groq, use a currently supported model ID such as `openai/gpt-oss-20b`; retired model IDs return a configuration error. Optional `AI_CHAT_API_KEY_FALLBACK` and `AI_CHAT_API_KEY_2` credentials are tried after authentication, quota, rate-limit, or server errors. Set `AI_CHAT_API_URL_FALLBACK`/`AI_CHAT_MODEL_FALLBACK` or `AI_CHAT_API_URL_2`/`AI_CHAT_MODEL_2` to switch to a different compatible provider (for example, Gemini's OpenAI-compatible endpoint) on fallback attempts. Chat can still answer that it cannot verify current events if the news feed is down; it no longer fails before reaching the configured AI provider. The server sends only a limited window of the current feed and recent conversation turns for chat, or the selected article fields for translation. Translation supports Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Punjabi, Urdu, Spanish, French, German, Arabic, Chinese, Japanese, and Portuguese. Provider credentials remain server-side.

If translation returns HTTP 503, check that `.env.local` contains a non-empty `AI_CHAT_API_URL`, `AI_CHAT_MODEL`, and at least one valid AI key (`AI_CHAT_API_KEY`, `AI_CHAT_API_KEY_FALLBACK`, or `AI_CHAT_API_KEY_2`), then restart `npm run dev`. The translation route lists missing configuration names in its response and never returns credential values.

Bookmarks and browser-notification permission are also cached on the device for immediate use. On sign-in, device bookmarks are merged into the account; account settings then sync through the profile API. Live notifications require browser permission and are sent only when a newly ingested article arrives from a configured live provider.

The browser refreshes the selected feed and region every 30 seconds, initially loads a bounded batch, and fetches subsequent batches as the reader nears the end of the swipe feed. All available stories remain reachable without a client-side item-count cap. Breaking status is never inferred from RSS. For durable or multi-instance ingestion, use a shared cache and verify feed usage rights and source quality. Reuters feeds may deny requests depending on network, region, or rate limits; other configured sources continue independently.

## Checks

```bash
npm run build
npm run lint
```
