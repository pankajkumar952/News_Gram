# 🇮🇳 India Live Update 24/7

### Breaking Headlines. Real-Time Updates. India & The World.

**India Live Update 24/7** is a modern, full-screen micro-news platform built with Next.js, designed to deliver concise news stories through an immersive, mobile-first reading experience.

Stay informed with separate **India and Global news feeds**, state and union territory filters, breaking-news updates, reader accounts, bookmarks, and an optional AI-powered news assistant — all wrapped in a clean, responsive interface.

---

## ✨ Key Features

### 📰 Smart News Experience
- Dedicated **In India** and **Global** news feeds.
- Full-screen, vertically snapping news cards.
- Concise article summaries for faster reading.
- Smooth card transitions and expandable article summaries.
- Deep-dive drawer with article summaries and optional video.
- Automatic image selection with publisher-specific fallbacks.
- Lazy-loaded images for improved performance.

### 🇮🇳 India-Wide Coverage
- Filters for all **28 Indian states and 8 Union Territories**.
- Region-based story matching using headlines and summaries.
- Dedicated India news stream powered by Google News RSS.
- Easy switching between India and Global coverage.

### 🌍 Multiple Live News Sources
- Google News RSS
- RSS.app
- Reuters News, Events and SEC Filings
- Al Jazeera RSS
- BBC RSS feeds discovered through its OPML index
- Optional Al Jazeera OPML discovery
- Configurable news API fallback providers

### 🚨 Breaking News & Live Updates
- Breaking-news ticker driven exclusively by provider-marked stories.
- Automatic feed refresh every 30 seconds.
- Feed refresh status indicator.
- Latest successful feed data retained during temporary outages.
- Incremental story loading as readers approach the end of the feed.
- Browser notifications for newly ingested articles.

### 👤 Reader Accounts & Personalization
- Secure reader registration and login.
- Password hashing using Node.js scrypt.
- HttpOnly session cookies.
- Personal bookmarks and saved articles.
- User profile preferences.
- Device-level bookmark storage with account synchronization.

### 🤖 Optional AI News Assistant
- AI-powered news conversations.
- Article translation into multiple languages.
- Context-aware responses using recent feed stories.
- OpenAI Chat Completions-compatible providers.
- Configurable fallback providers and API credentials.
- Graceful handling when AI services are unavailable.

### ⏰ Additional Experience
- 12-hour Indian Standard Time clock.
- One-click IST / UTC switching.
- Category filters: Politics, Business, Tech, Climate, Culture and All.
- Estimated reading progress indicator.
- Keyboard navigation using arrow and page keys.
- Mobile-friendly swipe navigation.

---

## 🎨 User Experience

The interface focuses on simplicity, readability and speed.

| Design Element | Experience |
|---|---|
| Layout | Full-screen responsive interface |
| Theme | Bright, natural colour palette |
| Navigation | Vertical card scrolling and snapping |
| Reading | Short summaries with expandable content |
| Feeds | Separate India and Global streams |
| Categories | Expandable category filters |
| Images | Lazy loading with fallback support |
| Accessibility | Keyboard and touch navigation |

---

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| Next.js | Application framework |
| React | User interface |
| TypeScript | Type-safe development |
| Node.js | Server-side functionality |
| RSS / OPML | News aggregation |
| SQLite | Reader accounts and preferences |
| scrypt | Password hashing |
| HTTP-only Cookies | Session management |
| AI API | News assistant and translation |
| CSS | Responsive interface and animations |

---

## 📰 News Aggregation Architecture

The application uses a multi-source RSS-first architecture.

**India Feed**
- Google News RSS search.

**Global Feed**
- RSS.app
- Reuters News RSS
- Reuters Events RSS
- Reuters SEC Filings RSS
- Al Jazeera RSS
- BBC RSS feeds discovered through OPML.

### How News Fetching Works

1. The server concurrently fetches configured RSS sources.
2. OPML indexes are parsed to discover additional RSS feeds.
3. A bounded worker pool manages concurrent feed requests.
4. Stories from successful sources are aggregated.
5. Duplicate headlines are removed.
6. The application uses the configured API fallback only when all RSS sources for the selected feed return no stories.
7. Previously successful stories are served during complete outages.

**Performance and reliability**
- 30-second in-memory feed cache.
- Six-second source request timeout.
- Independent source failure handling.
- No application-level per-feed story cap during aggregation.
- Stable publisher-specific image fallbacks.

> Note: Regional filtering is based on state or territory names found in article headlines and summaries. It is not a separate RSS feed for each state.

---

## ⚙️ Installation & Local Setup

### Prerequisites

- Node.js 24 or newer.
- npm.
- Git.

### 1. Clone the repository

```bash
git clone YOUR_REPOSITORY_URL
cd india-live-update-24-7
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy the example environment file:

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Configure the required values according to your selected news and AI providers.

### 4. Start the development server

```bash
npm run dev
```

### 5. Open the application

Visit:

```text
http://localhost:3000
```

---

## 🔐 Environment Configuration

The application supports optional external providers.

| Variable | Purpose |
|---|---|
| `INDIA_RSS_URL` | India news RSS |
| `GLOBAL_RSS_URL` | Global news RSS |
| `REUTERS_NEWS_RSS_URL` | Reuters news |
| `REUTERS_EVENTS_RSS_URL` | Reuters events |
| `REUTERS_FILINGS_RSS_URL` | Reuters filings |
| `ALJAZEERA_RSS_URL` | Al Jazeera RSS |
| `BBC_OPML_URL` | BBC feed discovery |
| `ALJAZEERA_OPML_URL` | Optional Al Jazeera feed discovery |
| `INDIA_NEWS_API_URL` | India API fallback |
| `INDIA_NEWS_API_KEY` | India API credential |
| `GLOBAL_NEWS_API_URL` | Global API fallback |
| `MEDIASTACK_API_KEY` | Global API credential |
| `MASTER_NEWS_API_URL` | Additional news API |
| `MASTER_NEWS_API_KEY` | Additional API credential |
| `AI_CHAT_API_URL` | AI provider endpoint |
| `AI_CHAT_MODEL` | AI model identifier |
| `AI_CHAT_API_KEY` | AI provider credential |
| `DATABASE_PATH` | SQLite database location |

Additional fallback credentials and provider configurations are supported. Refer to `.env.example` for the complete configuration.

**Security:** Never commit `.env.local`, API keys, database credentials or other secrets to GitHub. Keep provider credentials on the server.

---

## 🤖 AI Assistant Configuration

To enable AI chat and article translation, configure:

```env
AI_CHAT_API_URL=
AI_CHAT_MODEL=
AI_CHAT_API_KEY=
```

The application supports OpenAI Chat Completions-compatible providers.

For example, Groq can use a currently supported model ID such as:

```env
AI_CHAT_API_URL=https://api.groq.com/openai/v1/chat/completions
AI_CHAT_MODEL=openai/gpt-oss-20b
AI_CHAT_API_KEY=your_api_key
```

Optional fallback providers can be configured to improve availability.

### Supported Translation Languages

Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Punjabi, Urdu, Spanish, French, German, Arabic, Chinese, Japanese and Portuguese.

If an AI provider is not configured, the assistant reports that the service is unavailable rather than generating ungrounded answers.

---

## 👥 Accounts & Database

Reader accounts and preferences are stored using SQLite.

Default database location:

```text
data/newsroom.sqlite
```

Features include:
- Server-side scrypt password hashing.
- Opaque HttpOnly session cookies.
- User profile preferences.
- Saved bookmarks.
- Device-to-account bookmark synchronization.

**Production considerations:**

- Mount a durable writable volume for SQLite.
- Back up the database regularly.
- Serve the application over HTTPS.
- Do not rely on ephemeral serverless storage for persistent accounts.
- For horizontal scaling, migrate to a durable shared database and adapt the account persistence layer.

---

## 🔔 Browser Notifications

The application supports browser notifications for newly ingested articles.

- Notifications require browser permission.
- Only newly ingested articles from configured live providers trigger notifications.
- Device bookmarks are merged into the reader account after sign-in.
- Account preferences synchronize through the profile API.

---

## 🚀 Production & Deployment Notes

Before deploying:

- Configure all required environment variables.
- Set up persistent database storage.
- Configure your RSS sources and optional API fallbacks.
- Add valid AI provider credentials if AI functionality is required.
- Enable HTTPS.
- Verify news feed usage rights and provider restrictions.

**Important:** Google News RSS search feeds have usage restrictions, including limitations for personal, non-commercial feed readers. Verify that your intended deployment and use comply with the applicable terms.

For multi-instance deployments, use shared caching and durable shared database infrastructure.

---

## 🧪 Quality Checks

Run the production build:

```bash
npm run build
```

Run lint checks:

```bash
npm run lint
```

Both checks should pass before production deployment.

---

## 📌 Important Notes

- RSS is always attempted before API fallback providers.
- Breaking-news status is never inferred by the application.
- Failed individual news sources do not block other sources.
- Reuters feeds may be unavailable due to network, regional or rate-limit restrictions.
- AI responses depend on the configured provider.
- The application does not guarantee real-time publication by external news providers.

---

## 🔮 Future Enhancements

Potential improvements for future releases:

- Personalized AI-powered news recommendations.
- Advanced state-wise news discovery.
- More publisher integrations.
- Improved article search and discovery.
- Progressive Web App (PWA) support.
- Advanced notification preferences.
- Shared database and distributed caching.

---

## 👨‍💻 Developer

**Built with ❤️ by Er. Pankaj Kumar**

Full Stack Developer | Software Engineer | AI Enthusiast

- GitHub: https://github.com/pankajkumar952/
- LinkedIn: https://www.linkedin.com/in/pankaj-kumar-0b82a8238/

---

### 🇮🇳 Stay Informed. Stay Ahead.

**India Live Update 24/7 — News from India and around the World, all in one place.**
