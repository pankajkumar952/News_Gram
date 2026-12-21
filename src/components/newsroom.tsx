"use client";

import {
  ArrowLeftRight,
  ArrowDownRight,
  ArrowRight,
  Bot,
  Bell,
  BellOff,
  Bookmark,
  Check,
  ChevronDown,
  Clock3,
  Globe2,
  Headphones,
  LogIn,
  LogOut,
  MapPinned,
  MessageCircle,
  Newspaper,
  Play,
  Search,
  Share2,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import {
  defaultReaderSettings,
  type ReaderSettings,
  type ReaderUser,
} from "@/lib/account";
import {
  categories,
  isPreviewStory,
  matchesCategory,
  publisherFallbackImage,
  regions,
  matchesRegion,
  worldCountries,
  worldUnions,
  type FeedType,
  type NewsStory,
} from "@/lib/news";

type FeedResponse = {
  stories: NewsStory[];
  nextCursor: string | null;
  total: number;
  mode: "preview" | "live";
  updatedAt: string;
};

const NEWS_PAGE_SIZE = 12;

type Translation = {
  title: string;
  summary: string;
  body: string;
};

const translationLanguages = [
  ["hi", "Hindi"], ["bn", "Bengali"], ["ta", "Tamil"], ["te", "Telugu"],
  ["mr", "Marathi"], ["gu", "Gujarati"], ["pa", "Punjabi"], ["ur", "Urdu"],
  ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["ar", "Arabic"],
  ["zh", "Chinese"], ["ja", "Japanese"], ["pt", "Portuguese"],
] as const;

const BOOKMARKS_STORAGE_KEY = "india-live-bookmarks";
const LIVE_ALERTS_STORAGE_KEY = "india-live-alerts";
const PREFERENCES_CHANGE_EVENT = "india-live-preferences-change";
const EMPTY_BOOKMARKS: string[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

let bookmarksSnapshot: string[] | undefined;
let liveAlertsSnapshot: boolean | undefined;

function getBookmarksSnapshot() {
  if (typeof window === "undefined") return EMPTY_BOOKMARKS;
  if (bookmarksSnapshot === undefined) {
    try {
      const saved = window.localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      bookmarksSnapshot = Array.isArray(parsed)
        ? [...new Set(parsed.filter((id): id is string => typeof id === "string"))]
        : [];
    } catch (error) {
      console.error("Could not read saved stories from local storage:", error);
      bookmarksSnapshot = EMPTY_BOOKMARKS;
    }
  }
  return bookmarksSnapshot;
}

function getLiveAlertsSnapshot() {
  if (typeof window === "undefined") return false;
  if (liveAlertsSnapshot === undefined) {
    try {
      liveAlertsSnapshot = window.localStorage.getItem(LIVE_ALERTS_STORAGE_KEY) === "true";
    } catch (error) {
      console.error("Could not read live alert preferences from local storage:", error);
      liveAlertsSnapshot = false;
    }
  }
  return liveAlertsSnapshot;
}

function subscribeToPreference(key: string, onChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return;
    if (key === BOOKMARKS_STORAGE_KEY) bookmarksSnapshot = undefined;
    if (key === LIVE_ALERTS_STORAGE_KEY) liveAlertsSnapshot = undefined;
    onChange();
  };
  const handleLocalChange = () => {
    if (key === BOOKMARKS_STORAGE_KEY) bookmarksSnapshot = undefined;
    if (key === LIVE_ALERTS_STORAGE_KEY) liveAlertsSnapshot = undefined;
    onChange();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(PREFERENCES_CHANGE_EVENT, handleLocalChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(PREFERENCES_CHANGE_EVENT, handleLocalChange);
  };
}

function persistBookmarks(update: (current: string[]) => string[]) {
  const next = update(getBookmarksSnapshot());
  window.localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(next));
  bookmarksSnapshot = next;
  window.dispatchEvent(new Event(PREFERENCES_CHANGE_EVENT));
}

function persistLiveAlerts(enabled: boolean) {
  window.localStorage.setItem(LIVE_ALERTS_STORAGE_KEY, String(enabled));
  liveAlertsSnapshot = enabled;
  window.dispatchEvent(new Event(PREFERENCES_CHANGE_EVENT));
}

function formatRefreshAge(value: string, now: number) {
  const refreshed = new Date(value).getTime();
  if (!Number.isFinite(refreshed)) return "Refresh time unavailable";
  const seconds = Math.max(0, Math.floor((now - refreshed) / 1_000));
  if (seconds < 5) return "Updated just now";
  if (seconds < 60) return `Updated ${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Updated ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `Updated ${hours}h ago`;
}

function safeVideoUrl(raw: string | undefined) {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && ["www.youtube-nocookie.com", "www.youtube.com"].includes(url.hostname)) {
      return url.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function safeImageUrl(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

function conciseSummary(summary: string, maxLength = 180) {
  const text = summary.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  const sentenceEnd = text.slice(0, maxLength).lastIndexOf(". ");
  const end = sentenceEnd >= maxLength * 0.55 ? sentenceEnd + 1 : text.lastIndexOf(" ", maxLength - 1);
  return `${text.slice(0, end > 0 ? end : maxLength).trimEnd()}…`;
}

function deduplicateStoryTitles(stories: NewsStory[]) {
  const seenTitles = new Set<string>();
  return stories.filter((story) => {
    const title = story.title.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!title || seenTitles.has(title)) return false;
    seenTitles.add(title);
    return true;
  });
}

function StoryImage({ story, className = "" }: { story: NewsStory; className?: string }) {
  const image = safeImageUrl(story.image);
  const publisherImage = safeImageUrl(publisherFallbackImage(story.source));
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const displayImage = image && failedImageUrl !== image ? image : publisherImage;
  const imageFailed = displayImage !== undefined && failedImageUrl === displayImage;
  return (
    <div
      className={`story-image ${className}`}
      role="img"
      aria-label={story.imageAlt}
    >
      {displayImage && !imageFailed
        ? (
          // RSS images come from publisher hosts not known at build time.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={displayImage} alt="" loading="lazy" decoding="async" onError={() => setFailedImageUrl(displayImage)} />
        )
        : <span className="image-monogram">{story.region.slice(0, 2).toUpperCase()}</span>}
    </div>
  );
}

function StoryDrawer({
  story,
  onClose,
}: {
  story: NewsStory;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const videoUrl = safeVideoUrl(story.videoUrl);
  const [language, setLanguage] = useState("en");
  const [translation, setTranslation] = useState<Translation | null>(null);
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationError, setTranslationError] = useState("");
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);

  async function translateStory(nextLanguage: string) {
    setLanguage(nextLanguage);
    setTranslation(null);
    setTranslationError("");
    if (nextLanguage === "en") return;
    setTranslationBusy(true);
    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: story.title,
          summary: story.summary,
          body: story.body,
          language: nextLanguage,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok || !isRecord(payload) || typeof payload.title !== "string"
        || typeof payload.summary !== "string" || typeof payload.body !== "string") {
        throw new Error(isRecord(payload) && typeof payload.error === "string"
          ? payload.error
          : "This story could not be translated. Please try again.");
      }
      setTranslation({ title: payload.title, summary: payload.summary, body: payload.body });
    } catch (error) {
      setTranslationError(error instanceof Error ? error.message : "This story could not be translated. Please try again.");
    } finally {
      setTranslationBusy(false);
    }
  }

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.body.classList.add("drawer-open");
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("drawer-open");
    };
  }, [onClose]);

  return (
    <div className="drawer-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="article-drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <button ref={closeRef} type="button" className="icon-button drawer-close" onClick={onClose} aria-label="Close article">
          <X size={19} />
        </button>
        <div className="drawer-content">
          {videoUrl && (
            <div className="drawer-video">
              <iframe
                src={videoUrl}
                title={`Video: ${story.title}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                sandbox="allow-scripts allow-same-origin allow-presentation"
              />
            </div>
          )}
          <span className="eyebrow">{story.category} <span className="eyebrow-divider">/</span> {story.region}</span>
          <div className="translation-control" onClick={() => {
            if (!translationBusy) setLanguageMenuOpen(true);
          }}>
            <span>Translate article</span>
            <div className="translation-picker">
              <button
                type="button"
                className="translation-picker-trigger"
                aria-haspopup="listbox"
                aria-expanded={languageMenuOpen}
                onClick={() => setLanguageMenuOpen(true)}
                disabled={translationBusy}
              >
                {translationLanguages.find(([code]) => code === language)?.[1] ?? "English"}
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {languageMenuOpen && (
                <div className="translation-options" role="listbox" aria-label="Article language">
                  <button
                    type="button"
                    role="option"
                    aria-selected={language === "en"}
                    disabled={translationBusy}
                    onClick={(event) => {
                      event.stopPropagation();
                      setLanguageMenuOpen(false);
                      void translateStory("en");
                    }}
                  >
                    Original · English
                  </button>
                  {translationLanguages.map(([code, name]) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={language === code}
                      disabled={translationBusy}
                      key={code}
                      onClick={(event) => {
                        event.stopPropagation();
                        setLanguageMenuOpen(false);
                        void translateStory(code);
                      }}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {translationBusy && <p className="translation-status" role="status">Translating article…</p>}
          {translationError && <p className="translation-error" role="alert">{translationError}</p>}
          {translation && <p className="translation-status">Machine translated · {translationLanguages.find(([code]) => code === language)?.[1]}</p>}
          <h2 id="drawer-title">{translation?.title ?? story.title}</h2>
          <p className="drawer-dek">{translation?.summary ?? story.summary}</p>
          <div className="drawer-byline">
            <span className="byline-avatar">I.</span>
            <span><strong>{story.source}</strong><small>{story.publishedAt} · {story.readTime}</small></span>
          </div>
          <div className="drawer-rule" />
          <p className="drawer-body">{translation?.body ?? story.body}</p>
          {story.url && (
            <a className="drawer-source-link" href={story.url} target="_blank" rel="noopener noreferrer">
              Read original article from {story.source} <ArrowRight size={14} />
            </a>
          )}
          {isPreviewStory(story) && (
            <p className="preview-disclaimer">This is an illustrative preview story, not a verified current news report.</p>
          )}
          <div className="drawer-footer"><span><Clock3 size={14} /> {story.readTime}</span><span>End of story <ArrowDownRight size={14} /></span></div>
        </div>
      </section>
    </div>
  );
}

function PreviewLabel() {
  return <span className="preview-label"><span /> Sample preview</span>;
}

function ProfileDrawer({
  savedStories,
  liveAlertsEnabled,
  notificationMessage,
  user,
  settings,
  onToggleLiveAlerts,
  onSettingsChange,
  onAuthenticated,
  onSignOut,
  onSelectStory,
  onClose,
}: {
  savedStories: NewsStory[];
  liveAlertsEnabled: boolean;
  notificationMessage: string;
  user: ReaderUser | null;
  settings: ReaderSettings;
  onToggleLiveAlerts: () => void;
  onSettingsChange: (patch: Partial<ReaderSettings>) => void;
  onAuthenticated: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSelectStory: (story: NewsStory) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    closeRef.current?.focus();
    document.body.classList.add("profile-open");
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.classList.remove("profile-open");
    };
  }, [onClose]);

  function trapFocus(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab") return;
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    setAuthBusy(true);
    try {
      const response = await fetch(`/api/auth/${authMode === "register" ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(authMode === "register" ? { displayName } : {}) }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = isRecord(result) && typeof result.error === "string" ? result.error : "We couldn't sign you in.";
        setAuthError(message);
        return;
      }
      setPassword("");
      await onAuthenticated();
    } catch (error) {
      console.error("Could not complete the account request:", error);
      setAuthError("The account service is unavailable. Try again shortly.");
    } finally {
      setAuthBusy(false);
    }
  }

  return (
    <div className="profile-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section ref={panelRef} className="profile-drawer" role="dialog" aria-modal="true" aria-labelledby="profile-title" onKeyDown={trapFocus}>
        <div className="profile-heading">
          <div>
            <span className="profile-kicker">YOUR SPACE</span>
            <h2 id="profile-title">Reader profile</h2>
          </div>
          <button ref={closeRef} type="button" className="swipe-icon-button profile-close" onClick={onClose} aria-label="Close profile">
            <X size={18} />
          </button>
        </div>

        <div className="reader-card">
          <span className="reader-avatar"><UserRound size={20} /></span>
          <span><strong>{user?.displayName || "Your briefing"}</strong><small>{user?.email || "Saved on this device"}</small></span>
        </div>

        {user ? (
          <button type="button" className="profile-signout" onClick={() => void onSignOut()}>
            <LogOut size={14} /> Sign out
          </button>
        ) : (
          <form className="account-form" onSubmit={(event) => void submitAuth(event)}>
            <div className="profile-form-heading">
              <span>{authMode === "login" ? "WELCOME BACK" : "JOIN THE BRIEFING"}</span>
              <button type="button" onClick={() => { setAuthError(""); setAuthMode((mode) => mode === "login" ? "register" : "login"); }}>
                {authMode === "login" ? "Create account" : "I have an account"}
              </button>
            </div>
            {authMode === "register" && (
              <label className="account-field">
                <span>Your name</span>
                <input autoComplete="name" required minLength={2} maxLength={60} value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
              </label>
            )}
            <label className="account-field">
              <span>Email address</span>
              <input autoComplete="email" type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className="account-field">
              <span>Password <small>{authMode === "register" ? "10+ characters" : ""}</small></span>
              <input autoComplete={authMode === "register" ? "new-password" : "current-password"} type="password" required minLength={10} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            {authError && <p className="account-error" role="alert">{authError}</p>}
            <button type="submit" className="account-submit" disabled={authBusy}>
              {authBusy ? "One moment..." : authMode === "login" ? "Sign in" : "Create account"}
              {!authBusy && <LogIn size={14} />}
            </button>
          </form>
        )}

        {user && (
          <section className="profile-preferences" aria-labelledby="profile-preferences-title">
            <div className="profile-preferences-title">
              <Sparkles size={14} />
              <strong id="profile-preferences-title">Your briefing</strong>
              <span>{notificationMessage || "Synced with your account"}</span>
            </div>
            <span className="preference-label">START WITH</span>
            <div className="default-feed-options" role="group" aria-label="Default news feed">
              {([{ id: "national", label: "India" }, { id: "international", label: "World" }] as const).map((option) => (
                <button key={option.id} type="button" className={settings.defaultFeed === option.id ? "active" : ""} aria-pressed={settings.defaultFeed === option.id} onClick={() => onSettingsChange({ defaultFeed: option.id })}>
                  {option.label}
                </button>
              ))}
            </div>
            <label className="account-field preference-region">
              <span>Preferred region</span>
              <select value={settings.preferredRegion} onChange={(event) => onSettingsChange({ preferredRegion: event.target.value })}>
                <option>All India</option>
                {regions.map((region) => <option key={region}>{region}</option>)}
              </select>
            </label>
            <span className="preference-label">YOUR TOPICS</span>
            <div className="preference-topics" role="group" aria-label="Preferred news topics">
              {categories.slice(1).map((category) => (
                <button key={category} type="button" className={settings.interests.includes(category) ? "active" : ""} aria-pressed={settings.interests.includes(category)} onClick={() => {
                  const interests = settings.interests.includes(category)
                    ? settings.interests.filter((interest) => interest !== category)
                    : [...settings.interests, category];
                  onSettingsChange({ interests });
                }}>{category === "Technology" ? "Tech" : category}</button>
              ))}
            </div>
          </section>
        )}

        <section className="profile-alerts" aria-labelledby="profile-alerts-title">
          <div className="profile-section-heading">
            <span className="profile-section-icon"><Bell size={15} /></span>
            <span><strong id="profile-alerts-title">Live alerts</strong><small>Only when a new story arrives</small></span>
          </div>
          <button
            type="button"
            className={`alert-switch ${liveAlertsEnabled ? "is-on" : ""}`}
            role="switch"
            aria-checked={liveAlertsEnabled}
            aria-label="Live news alerts"
            onClick={onToggleLiveAlerts}
          >
            <span>{liveAlertsEnabled ? "On" : "Off"}</span>
            <span className="alert-switch-track"><i /></span>
          </button>
          <p className="profile-help">
            {notificationMessage && !user ? notificationMessage : "Alerts appear when a newly ingested story arrives from your live feed. You can turn them off anytime."}
          </p>
        </section>

        <section className="profile-saved" aria-labelledby="profile-saved-title">
          <div className="saved-heading">
            <span><Bookmark size={15} /><strong id="profile-saved-title">Saved stories</strong></span>
            <span className="saved-count">{savedStories.length.toString().padStart(2, "0")}</span>
          </div>
          {savedStories.length ? (
            <div className="saved-story-list">
              {savedStories.map((story) => (
                <button key={story.id} type="button" className="saved-story" onClick={() => onSelectStory(story)}>
                  <span className="saved-story-copy">
                    <span>{story.category} <i>/</i> {story.region}</span>
                    <strong>{story.title}</strong>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          ) : (
            <div className="saved-empty"><Bookmark size={18} /><span>Your saved reads will live here.</span><small>Tap the bookmark on any story to keep it close.</small></div>
          )}
        </section>

        <div className="profile-footer"><span>INDIA LIVE <i>✳</i></span><span>YOUR NEWS. YOUR PACE.</span></div>
      </section>
    </div>
  );
}

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  sources?: { id: string; title: string; region: string; feed: FeedType }[];
  mode?: "live" | "preview" | "unavailable";
};

function NewsChat({
  onClose,
}: {
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const latestMessageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    document.body.classList.add("chat-open");
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.classList.remove("chat-open");
    };
  }, [onClose]);

  useEffect(() => {
    latestMessageRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [messages, busy]);

  function trapFocus(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab") return;
    const items = panelRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (!items?.length) return;
    if (event.shiftKey && document.activeElement === items[0]) {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
      event.preventDefault();
      items[0].focus();
    }
  }

  async function askQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    const nextMessages = [...messages, { role: "user" as const, content: text }];
    setMessages(nextMessages);
    setQuestion("");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages.slice(-4).map(({ role, content }) => ({ role, content: content.slice(0, 500) })) }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        setError(isRecord(payload) && typeof payload.error === "string" ? payload.error : "The news assistant could not answer.");
        return;
      }
      if (!isRecord(payload) || typeof payload.answer !== "string") {
        setError("The news assistant returned an invalid answer.");
        return;
      }
      const sources: ChatMessage["sources"] = Array.isArray(payload.sources)
        ? payload.sources.flatMap((source) => {
          if (!isRecord(source) || typeof source.id !== "string" || typeof source.title !== "string"
            || typeof source.region !== "string" || (source.feed !== "national" && source.feed !== "international")) {
            return [];
          }
          return [{ id: source.id, title: source.title, region: source.region, feed: source.feed }];
        })
        : [];
      const mode = payload.mode === "live" || payload.mode === "preview" || payload.mode === "unavailable"
        ? payload.mode
        : undefined;
      setMessages((current) => [...current, { role: "assistant", content: payload.answer as string, sources, mode }]);
    } catch (requestError) {
      console.error("Could not reach the AI news assistant:", requestError);
      setError("The news assistant is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  const latestAnswerMode = [...messages].reverse().find((message) => message.role === "assistant")?.mode;

  return (
    <div className="chat-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose();
    }}>
      <section ref={panelRef} className="chat-drawer" role="dialog" aria-modal="true" aria-labelledby="chat-title" onKeyDown={trapFocus}>
        <div className="chat-heading">
          <span className="chat-avatar"><Bot size={19} /></span>
          <span><small>INDIA LIVE · NEWS DESK</small><strong id="chat-title">Ask the news</strong></span>
          <button ref={closeRef} type="button" className="swipe-icon-button" onClick={onClose} aria-label="Close AI news chat"><X size={17} /></button>
        </div>
        <div className="chat-grounding">
          <span className={`status-pulse ${latestAnswerMode === "live" ? "live" : ""}`} />
          {latestAnswerMode === "unavailable"
            ? "Live news is unavailable. Current events cannot be verified right now."
            : latestAnswerMode === "preview"
              ? "Sample preview stories are illustrative, not verified live reporting."
              : "Answers are grounded in the latest connected feed. Verify important updates with the sources."}
        </div>
        <div className="chat-transcript" aria-live="polite">
          {!messages.length && (
            <div className="chat-welcome">
              <span className="category-overline">YOUR NEWS, IN CONTEXT</span>
              <p>Ask about Indian or global events in the latest feed.</p>
              <div className="chat-suggestions" aria-label="Suggested questions">
                {[
                  "What are the latest India headlines?",
                  "What global story should I know about?",
                  "What are the latest climate stories?",
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setQuestion(suggestion);
                      setError("");
                      questionRef.current?.focus();
                    }}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message, index) => (
            <div key={`${message.role}-${index}`} ref={index === messages.length - 1 ? latestMessageRef : undefined} className={`chat-message ${message.role}`}>
              <span className="chat-message-role">{message.role === "user" ? "YOU" : "INDIA LIVE AI"}</span>
              <p>{message.content}</p>
              {Boolean(message.sources?.length) && <div className="chat-sources">
                <span>FROM THE FEED</span>
                {message.sources?.map((source) => <span className="chat-source" key={source.id}>{source.title} <i>· {source.feed === "national" ? source.region : "WORLD"}</i></span>)}
              </div>}
            </div>
          ))}
          {busy && <div className="chat-thinking" role="status"><span /><span /><span /> Checking the news desk…</div>}
          {error && <p className="chat-error" role="alert">{error}</p>}
        </div>
        <form className="chat-composer" onSubmit={(event) => void askQuestion(event)}>
          <label className="visually-hidden" htmlFor="news-chat-question">Ask a question about current Indian or global news</label>
          <textarea ref={questionRef} id="news-chat-question" rows={2} maxLength={500} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} placeholder="Ask about India's news or events around the world…" disabled={busy} required />
          <div className="chat-composer-footer"><span>LIVE FEED SOURCES ONLY</span><button type="submit" disabled={busy || !question.trim()} aria-label="Send question"><ArrowRight size={16} /></button></div>
        </form>
      </section>
    </div>
  );
}

export default function Newsroom() {
  const [activeFeed, setActiveFeed] = useState<FeedType>("national");
  const [activeCategory, setActiveCategory] = useState("All");
  const [activeRegion, setActiveRegion] = useState("All India");
  const [stories, setStories] = useState<NewsStory[]>([]);
  const [mode, setMode] = useState<"preview" | "live">("preview");
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const [apiError, setApiError] = useState("");
  const [selectedStory, setSelectedStory] = useState<NewsStory | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const [clockNow, setClockNow] = useState<number | null>(null);
  const [primaryTimeZone, setPrimaryTimeZone] = useState<"IST" | "UTC">("IST");
  const [isRegionPending, startRegionTransition] = useTransition();
  const [isRegionLoading, setIsRegionLoading] = useState(false);
  const savedIds = useSyncExternalStore(
    (onChange) => subscribeToPreference(BOOKMARKS_STORAGE_KEY, onChange),
    getBookmarksSnapshot,
    () => EMPTY_BOOKMARKS,
  );
  const liveAlertsEnabled = useSyncExternalStore(
    (onChange) => subscribeToPreference(LIVE_ALERTS_STORAGE_KEY, onChange),
    getLiveAlertsSnapshot,
    () => false,
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [openSummaryId, setOpenSummaryId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState("");
  const [chatProfile, setChatProfile] = useState<ReaderUser | null>(null);
  const [readerSettings, setReaderSettings] = useState<ReaderSettings>(defaultReaderSettings);
  const [readingSeconds, setReadingSeconds] = useState<Record<string, number>>({});
  const feedRef = useRef<HTMLElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const regionRequestId = useRef(0);
  const knownStoryIds = useRef<Set<string> | null>(null);
  const feedSyncReady = useRef(false);
  const paginationCursorsRef = useRef(new Map<string, string | null>());
  const paginationScopeRef = useRef(`${activeFeed}:${activeRegion}`);
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const isLoadingMoreRef = useRef(false);
  const [hasMoreStories, setHasMoreStories] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");

  const resetPaginationScope = useCallback((feed: FeedType, region: string) => {
    const scopeKey = `${feed}:${region}`;
    paginationScopeRef.current = scopeKey;
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = null;
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);
    setLoadMoreError("");
    const cursor = paginationCursorsRef.current.get(scopeKey);
    setHasMoreStories(cursor === undefined || cursor !== null);
  }, []);

  const loadAccount = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/me", { cache: "no-store" });
      const payload: unknown = await response.json();
      if (response.ok && isRecord(payload) && payload.authenticated === false && payload.user === null) {
        setChatProfile(null);
        return;
      }
      if (!response.ok || !isRecord(payload) || !isRecord(payload.user) || !isRecord(payload.settings)
        || typeof payload.user.id !== "string" || typeof payload.user.email !== "string"
        || typeof payload.user.displayName !== "string") {
        throw new Error("The account service returned an invalid response.");
      }
      const user: ReaderUser = {
        id: payload.user.id,
        email: payload.user.email,
        displayName: payload.user.displayName,
      };
      const stored: ReaderSettings = {
        bookmarks: Array.isArray(payload.settings.bookmarks)
          ? payload.settings.bookmarks.filter((id): id is string => typeof id === "string")
          : [],
        liveAlerts: payload.settings.liveAlerts === true,
        interests: Array.isArray(payload.settings.interests)
          ? payload.settings.interests.filter((interest): interest is string => typeof interest === "string")
          : [],
        defaultFeed: payload.settings.defaultFeed === "international" ? "international" : "national",
        preferredRegion: typeof payload.settings.preferredRegion === "string" ? payload.settings.preferredRegion : "All India",
      };
      const guestBookmarks = getBookmarksSnapshot();
      const bookmarks = [...new Set([...stored.bookmarks, ...guestBookmarks])];
      setChatProfile(user);
      setReaderSettings({ ...stored, bookmarks });
      persistBookmarks(() => bookmarks);
      persistLiveAlerts(stored.liveAlerts);
      feedRef.current?.scrollTo({ top: 0, behavior: "instant" });
      setCurrentIndex(0);
      setOpenSummaryId(null);
      const preferredRegion = stored.defaultFeed === "national" ? stored.preferredRegion : "Worldwide";
      resetPaginationScope(stored.defaultFeed, preferredRegion);
      setActiveFeed(stored.defaultFeed);
      setActiveRegion(preferredRegion);
      if (bookmarks.length !== stored.bookmarks.length) {
        const syncResponse = await fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookmarks }),
        });
        if (!syncResponse.ok) throw new Error("Guest bookmarks could not be synced to this account.");
      }
    } catch (error) {
      console.error("Could not load the reader account:", error);
      setNotificationMessage("Your account settings could not be loaded.");
    }
  }, [resetPaginationScope]);

  const loadStories = useCallback(async (
    signal?: AbortSignal,
    query?: { feed: FeedType; region: string },
    options: { showLoading?: boolean; showError?: boolean; notify?: boolean } = {},
  ) => {
    const showLoading = options.showLoading ?? Boolean(query);
    const showError = options.showError ?? true;
    const requestId = query && showLoading ? ++regionRequestId.current : undefined;
    if (query && showLoading) setIsRegionLoading(true);
    try {
      const parameters = new URLSearchParams();
      if (query) {
        parameters.set("feed", query.feed);
        parameters.set("limit", String(NEWS_PAGE_SIZE));
        const allLocations = query.feed === "national" ? "All India" : "Worldwide";
        if (query.region !== allLocations) parameters.set("region", query.region);
      }
      const serializedParameters = parameters.toString();
      const queryString = serializedParameters ? `?${serializedParameters}` : "";
      const response = await fetch(`/api/news${queryString}`, { signal, cache: "no-store" });
      if (!response.ok) {
        const detail: unknown = await response.json().catch(() => null);
        const message = typeof detail === "object" && detail !== null && "error" in detail
          ? String(detail.error)
          : "The latest stories could not be refreshed.";
        throw new Error(message);
      }
      const data = await response.json() as FeedResponse;
      if (!Array.isArray(data.stories) || (data.nextCursor !== null && typeof data.nextCursor !== "string")) {
        throw new Error("The news service returned an invalid feed page.");
      }
      const incomingIds = new Set(data.stories.map((story) => story.id));
      const previouslyKnownIds = knownStoryIds.current;
      const newStories = previouslyKnownIds
        ? data.stories.filter((story) => !previouslyKnownIds.has(story.id))
        : [];
      const scopeKey = query ? `${query.feed}:${query.region}` : "";
      if (query && !paginationCursorsRef.current.has(scopeKey)) {
        paginationCursorsRef.current.set(scopeKey, data.nextCursor);
      }
      if (query && !options.notify && scopeKey === paginationScopeRef.current) {
        setHasMoreStories(paginationCursorsRef.current.get(scopeKey) !== null);
      } else if (query && options.notify && newStories.length > 0
        && paginationCursorsRef.current.get(scopeKey) === null && data.nextCursor) {
        paginationCursorsRef.current.set(scopeKey, data.nextCursor);
        if (scopeKey === paginationScopeRef.current) setHasMoreStories(true);
      }
      if (previouslyKnownIds && options.notify && feedSyncReady.current) {
        if (data.mode === "live" && typeof Notification !== "undefined" && getLiveAlertsSnapshot() && Notification.permission === "granted" && newStories.length > 0) {
          const firstStory = newStories[0];
          try {
            const notification = new Notification(
              newStories.length === 1 ? "A new story for you" : `${newStories.length} new stories for you`,
              {
                body: `${firstStory.title} — ${conciseSummary(firstStory.summary, 100)}`,
                tag: `india-live-${firstStory.feed}`,
              },
            );
            notification.onclick = () => {
              window.focus();
              notification.close();
            };
          } catch (error) {
            console.error("Could not display a live news notification:", error);
            setNotificationMessage("Alerts are enabled, but this browser could not display a notification.");
          }
        }
      }
      knownStoryIds.current = new Set([...(knownStoryIds.current ?? []), ...incomingIds]);
      setStories((current) => {
        if (!query) return deduplicateStoryTitles(data.stories);
        const byId = new Map(current.map((story) => [story.id, story]));
        const refreshedPage = data.stories.map((story) => {
          const existing = byId.get(story.id);
          return existing
            ? { ...existing, ...story, matchedRegions: [...new Set([...(existing.matchedRegions ?? []), ...(story.matchedRegions ?? [])])] }
            : story;
        });
        const allLocations = query.feed === "national" ? "All India" : "Worldwide";
        const isCurrentScope = (story: NewsStory) => story.feed === query.feed
          && (query.region === allLocations || matchesRegion(story, query.region));
        const refreshedIds = new Set(data.stories.map((story) => story.id));
        const retainedStories = current.filter((story) => !isCurrentScope(story) || !refreshedIds.has(story.id));
        return deduplicateStoryTitles([...refreshedPage, ...retainedStories]);
      });
      setMode(data.mode);
      setRefreshedAt(data.updatedAt);
      if (showError) setApiError("");
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      const message = error instanceof Error ? error.message : "The latest stories could not be refreshed.";
      if (showError) setApiError(message);
      else console.error(`Background ${query?.feed ?? "news"} feed refresh failed:`, message);
    } finally {
      if (requestId === regionRequestId.current) setIsRegionLoading(false);
    }
  }, []);

  const loadMoreStories = useCallback(async () => {
    const query = { feed: activeFeed, region: activeRegion };
    const scopeKey = `${query.feed}:${query.region}`;
    const cursor = paginationCursorsRef.current.get(scopeKey);
    if (!hasMoreStories || !cursor || isLoadingMoreRef.current) return;

    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    setLoadMoreError("");

    try {
      const parameters = new URLSearchParams({
        feed: query.feed,
        limit: String(NEWS_PAGE_SIZE),
        cursor,
      });
      const allLocations = query.feed === "national" ? "All India" : "Worldwide";
      if (query.region !== allLocations) parameters.set("region", query.region);

      const response = await fetch(`/api/news?${parameters.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) {
        const detail: unknown = await response.json().catch(() => null);
        const message = typeof detail === "object" && detail !== null && "error" in detail
          ? String(detail.error)
          : "More stories could not be loaded.";
        throw new Error(message);
      }
      const data = await response.json() as FeedResponse;
      if (!Array.isArray(data.stories) || (data.nextCursor !== null && typeof data.nextCursor !== "string")) {
        throw new Error("The news service returned an invalid feed page.");
      }
      if (scopeKey !== paginationScopeRef.current) return;

      paginationCursorsRef.current.set(scopeKey, data.nextCursor);
      setHasMoreStories(data.nextCursor !== null);
      knownStoryIds.current = new Set([...(knownStoryIds.current ?? []), ...data.stories.map((story) => story.id)]);
      setStories((current) => {
        const byId = new Map(current.map((story) => [story.id, story]));
        data.stories.forEach((story) => {
          const existing = byId.get(story.id);
          byId.set(story.id, existing
            ? { ...existing, matchedRegions: [...new Set([...(existing.matchedRegions ?? []), ...(story.matchedRegions ?? [])])] }
            : story);
        });
        return deduplicateStoryTitles([...byId.values()]);
      });
      setMode(data.mode);
      setRefreshedAt(data.updatedAt);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "More stories could not be loaded.";
      console.error("Could not load more stories:", error);
      setLoadMoreError(message);
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [activeFeed, activeRegion, hasMoreStories]);

  useEffect(() => {
    let disposed = false;
    const activeQuery = { feed: activeFeed, region: activeRegion };
    const otherFeed: FeedType = activeFeed === "national" ? "international" : "national";
    const backgroundQuery = {
      feed: otherFeed,
      region: otherFeed === "national" ? "All India" : "Worldwide",
    };
    const queries = [activeQuery, backgroundQuery];
    const timers = new Map<FeedType, number>();
    const controllers = new Map<FeedType, AbortController>();
    const runningFeeds = new Set<FeedType>();
    const pollFeed = async (query: (typeof queries)[number], notify: boolean) => {
      if (disposed || runningFeeds.has(query.feed)) return;
      const controller = new AbortController();
      runningFeeds.add(query.feed);
      controllers.set(query.feed, controller);
      try {
        await loadStories(controller.signal, query, {
          showLoading: query.feed === activeFeed && !notify,
          showError: query.feed === activeFeed,
          notify: notify && feedSyncReady.current,
        });
      } finally {
        runningFeeds.delete(query.feed);
        controllers.delete(query.feed);
        if (!disposed) {
          timers.set(query.feed, window.setTimeout(() => {
            void pollFeed(query, true);
          }, 30_000));
        }
      }
    };

    const initialLoad = window.setTimeout(() => {
      void Promise.all(queries.map((query) => pollFeed(query, false))).then(() => {
        if (!disposed) feedSyncReady.current = true;
      });
    }, 0);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        queries.forEach((query) => {
          const timer = timers.get(query.feed);
          if (timer !== undefined) window.clearTimeout(timer);
          timers.delete(query.feed);
          void pollFeed(query, true);
        });
      }
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      disposed = true;
      window.clearTimeout(initialLoad);
      timers.forEach((timer) => window.clearTimeout(timer));
      controllers.forEach((controller) => controller.abort());
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [activeFeed, activeRegion, loadStories]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void loadAccount(), 0);
    return () => window.clearTimeout(initialLoad);
  }, [loadAccount]);

  useEffect(() => {
    const initialTick = window.setTimeout(() => setClockNow(Date.now()), 0);
    const interval = window.setInterval(() => setClockNow(Date.now()), 1_000);
    return () => {
      window.clearTimeout(initialTick);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!notificationMessage) return;
    const timeout = window.setTimeout(() => {
      setNotificationMessage((message) => message === notificationMessage ? "" : message);
    }, 5_000);
    return () => window.clearTimeout(timeout);
  }, [notificationMessage]);

  const feedStories = useMemo(() => stories.filter((story) => story.feed === activeFeed), [stories, activeFeed]);
  const filteredStories = useMemo(() => feedStories.filter((story) => {
    const matchesStoryCategory = matchesCategory(story, activeCategory);
    const allLocations = activeFeed === "national" ? "All India" : "Worldwide";
    const regionMatches = activeRegion === allLocations || matchesRegion(story, activeRegion);
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch = !query || `${story.title} ${story.summary} ${story.region} ${story.category}`.toLowerCase().includes(query);
    return matchesStoryCategory && regionMatches && matchesSearch;
  }), [feedStories, activeCategory, activeFeed, activeRegion, searchTerm]);
  useEffect(() => {
    const feed = feedRef.current;
    const sentinel = loadMoreSentinelRef.current;
    const scopeKey = `${activeFeed}:${activeRegion}`;
    if (!feed || !sentinel || !hasMoreStories || !paginationCursorsRef.current.get(scopeKey)
      || isLoadingMore || loadMoreError || profileOpen || chatOpen || selectedStory) return;

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMoreStories();
    }, { root: feed, rootMargin: "100% 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    activeFeed,
    activeRegion,
    chatOpen,
    filteredStories.length,
    hasMoreStories,
    isLoadingMore,
    loadMoreError,
    loadMoreStories,
    profileOpen,
    selectedStory,
    stories.length,
  ]);
  useEffect(() => () => {
    const controller = loadMoreControllerRef.current;
    loadMoreControllerRef.current = null;
    controller?.abort();
  }, []);
  const currentStory = filteredStories[currentIndex];
  const breakingStories = stories.filter((story) => story.breaking);
  const allLocations = activeFeed === "national" ? "All India" : "Worldwide";
  const regionTransitioning = isRegionPending || isRegionLoading;
  const regionHasLiveCoverage = mode === "live" && feedStories.some((story) => (
    activeRegion === allLocations
      || story.region.trim().toLocaleLowerCase() === activeRegion.trim().toLocaleLowerCase()
  ));
  useEffect(() => {
    if (!currentStory || profileOpen || chatOpen || selectedStory) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setReadingSeconds((current) => ({
        ...current,
        [currentStory.id]: (current[currentStory.id] ?? 0) + 1,
      }));
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [currentStory, profileOpen, chatOpen, selectedStory]);

  const savedStories = useMemo(
    () => savedIds.flatMap((id) => {
      const story = stories.find((item) => item.id === id);
      return story ? [story] : [];
    }),
    [savedIds, stories],
  );
  const closeProfile = useCallback(() => setProfileOpen(false), []);
  const closeChat = useCallback(() => setChatOpen(false), []);
  const formatClock = (timeZone: string) => clockNow === null
    ? "--:--:-- --"
    : new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
      timeZone,
    }).format(new Date(clockNow));
  const indiaClock = formatClock("Asia/Kolkata");
  const globalClock = formatClock("UTC");
  const secondHandRotation = clockNow === null ? 0 : new Date(clockNow).getSeconds() * 6;
  const refreshAge = refreshedAt && clockNow !== null
    ? formatRefreshAge(refreshedAt, clockNow)
    : "Waiting for first refresh";


  function resetFeedPosition() {
    feedRef.current?.scrollTo({ top: 0, behavior: "instant" });
    setCurrentIndex(0);
    setOpenSummaryId(null);
  }

  function selectFeed(feed: FeedType) {
    resetFeedPosition();
    const region = feed === "national" ? readerSettings.preferredRegion : "Worldwide";
    resetPaginationScope(feed, region);
    setActiveFeed(feed);
    setActiveRegion(region);
  }

  function selectCategory(category: string) {
    resetFeedPosition();
    setActiveCategory(category);
  }

  function selectRegion(region: string) {
    resetFeedPosition();
    resetPaginationScope(activeFeed, region);
    startRegionTransition(() => setActiveRegion(region));
  }

  function handleFeedScroll() {
    const feed = feedRef.current;
    if (!feed || feed.clientHeight === 0) return;
    const nextIndex = Math.min(filteredStories.length - 1, Math.round(feed.scrollTop / feed.clientHeight));
    if (currentIndex !== nextIndex) {
      setCurrentIndex(nextIndex);
      setOpenSummaryId(null);
    }
  }

  function handleFeedKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key)) {
      event.preventDefault();
      feedRef.current?.scrollBy({
        top: feedRef.current.clientHeight * (event.key === "ArrowUp" || event.key === "PageUp" ? -1 : 1),
        behavior: "smooth",
      });
    }
  }

  function toggleSaved(storyId: string) {
    try {
      const bookmarks = getBookmarksSnapshot().includes(storyId)
        ? getBookmarksSnapshot().filter((id) => id !== storyId)
        : [...getBookmarksSnapshot(), storyId];
      persistBookmarks(() => bookmarks);
      setReaderSettings((settings) => ({ ...settings, bookmarks }));
      if (chatProfile) void saveReaderSettings({ bookmarks });
    } catch (error) {
      console.error("Could not update saved stories:", error);
      setNotificationMessage("Couldn’t save this story on this device.");
    }
  }

  async function saveReaderSettings(patch: Partial<ReaderSettings>) {
    setReaderSettings((settings) => ({ ...settings, ...patch }));
    try {
      if ("bookmarks" in patch && patch.bookmarks) persistBookmarks(() => patch.bookmarks ?? []);
      if ("liveAlerts" in patch && typeof patch.liveAlerts === "boolean") persistLiveAlerts(patch.liveAlerts);
      if (!chatProfile) return;
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const result: unknown = await response.json();
      if (!response.ok || !isRecord(result)) {
        throw new Error(isRecord(result) && typeof result.error === "string" ? result.error : "Your settings could not be saved.");
      }
      setReaderSettings((settings) => ({ ...settings, ...result }));
      setNotificationMessage("");
      return true;
    } catch (error) {
      console.error("Could not save reader preferences:", error);
      setNotificationMessage(error instanceof Error ? error.message : "Your settings could not be saved.");
      return false;
    }
  }

  async function signOut() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign out could not be completed.");
      setChatProfile(null);
      setReaderSettings(defaultReaderSettings);
      setNotificationMessage("You’ve signed out. This device’s saved stories are still available.");
    } catch (error) {
      console.error("Could not sign out:", error);
      setNotificationMessage(error instanceof Error ? error.message : "Sign out could not be completed.");
    }
  }

  async function toggleLiveAlerts() {
    if (liveAlertsEnabled) {
      const saved = await saveReaderSettings({ liveAlerts: false });
      if (saved) setNotificationMessage("Live alerts are off.");
      return;
    }

    if (!("Notification" in window)) {
      setNotificationMessage("This browser does not support live notifications.");
      return;
    }

    try {
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") {
        setNotificationMessage(permission === "denied"
          ? "Notifications are blocked in browser settings. Allow them there to enable alerts."
          : "Notification permission was not granted.");
        return;
      }
      const saved = await saveReaderSettings({ liveAlerts: true });
      if (saved) setNotificationMessage("Live alerts are on for this device.");
    } catch (error) {
      console.error("Could not enable live alerts:", error);
      setNotificationMessage("Couldn’t enable notifications. Check your browser settings.");
    }
  }

  function selectSavedStory(story: NewsStory) {
    setProfileOpen(false);
    setSelectedStory(story);
  }

  function shareStory(story: NewsStory) {
    if (navigator.share) {
      void navigator.share({ title: story.title, text: story.summary, ...(story.url ? { url: story.url } : {}) }).catch(() => {});
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(story.url ?? story.title);
    }
  }

  function toggleListening(storyOverride?: NewsStory) {
    if (listening) {
      window.speechSynthesis.cancel();
      setListening(false);
      return;
    }
    if (!("speechSynthesis" in window)) {
      setApiError("Audio playback is not supported in this browser.");
      return;
    }
    const story = storyOverride ?? currentStory;
    if (!story) {
      setApiError("There is no story available to read aloud.");
      return;
    }
    const narration = new SpeechSynthesisUtterance(`${story.title}. ${story.summary}`);
    narration.lang = "en-IN";
    narration.onend = () => setListening(false);
    narration.onerror = () => setListening(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(narration);
    setListening(true);
  }

  return (
    <div className="swipe-app">
      <header className="swipe-header" inert={profileOpen || chatOpen || Boolean(selectedStory)}>
        <div className="swipe-header-row">
          <a className="brand-lockup" href="#" aria-label="India Live home">
            <span className="brand-mark"><Newspaper size={18} strokeWidth={2.2} /><i /></span>
            <span className="brand-name">india<span>live</span><sup>24/7</sup></span>
          </a>
          <nav className="swipe-feed-tabs" aria-label="Choose a news stream">
            <button type="button" aria-pressed={activeFeed === "national"} className={activeFeed === "national" ? "active" : ""} onClick={() => selectFeed("national")}><span className="feed-tab-icon india-map-icon" aria-hidden="true"><MapPinned size={14} /><i>IN</i></span>In India</button>
            <button type="button" aria-pressed={activeFeed === "international"} className={activeFeed === "international" ? "active" : ""} onClick={() => selectFeed("international")}><Globe2 className="feed-tab-icon" size={14} aria-hidden="true" />Global</button>
          </nav>
          <div className="swipe-header-actions">
            <span className="swipe-live-label" title={mode === "live" ? "Stories from the live news feed." : "Sample stories for layout preview; not live reporting."} aria-label={mode === "live" ? "Live news feed" : "Sample preview; stories are illustrative, not live reporting"}><span className={mode === "live" ? "status-pulse live" : "status-pulse"} />{mode === "live" ? "LIVE" : "SAMPLE PREVIEW"}</span>
            <button type="button" className={`swipe-icon-button header-alert-button ${liveAlertsEnabled ? "is-active" : ""}`} aria-label={liveAlertsEnabled ? "Disable live news alerts" : "Enable live news alerts"} aria-pressed={liveAlertsEnabled} onClick={() => void toggleLiveAlerts()}>
              {liveAlertsEnabled ? <Bell size={16} /> : <BellOff size={16} />}
            </button>
            <button type="button" className="swipe-icon-button header-search-button" aria-label={searchOpen ? "Close search" : "Search stories"} onClick={() => {
              setSearchOpen((open) => !open);
              if (searchOpen) {
                resetFeedPosition();
                setSearchTerm("");
              }
            }}>
              {searchOpen ? <X size={17} /> : <Search size={17} />}
            </button>
            <button type="button" className={`swipe-icon-button profile-trigger ${profileOpen ? "is-active" : ""}`} aria-label="Open reader profile" aria-expanded={profileOpen} onClick={() => setProfileOpen(true)}>
              <UserRound size={17} />
              {savedIds.length > 0 && <span className="profile-bookmark-count">{savedIds.length > 9 ? "9+" : savedIds.length}</span>}
            </button>
          </div>
        </div>
        <div className="swipe-toolbar">
          {searchOpen ? (
            <form className="swipe-search" role="search" onSubmit={(event) => event.preventDefault()}>
              <Search size={15} />
              <input autoFocus aria-label="Search stories" placeholder="Search stories, places, topics..." value={searchTerm} onChange={(event) => {
                resetFeedPosition();
                setSearchTerm(event.target.value);
              }} />
              {searchTerm && <button type="button" onClick={() => { resetFeedPosition(); setSearchTerm(""); }}>Clear</button>}
            </form>
          ) : (
            <>
              <div className="swipe-category-controls">
                <button
                  type="button"
                  className={`category-all-toggle ${activeCategory === "All" ? "active" : ""}`}
                  aria-pressed={activeCategory === "All"}
                  onClick={() => selectCategory("All")}
                >
                  <span>All</span>
                  {activeCategory !== "All" && <small>{activeCategory}</small>}
                </button>
                <button
                  type="button"
                  className={`category-expand ${categoriesExpanded ? "is-open" : ""}`}
                  aria-expanded={categoriesExpanded}
                  aria-label={categoriesExpanded ? "Collapse topic filters" : "Expand topic filters"}
                  onClick={() => setCategoriesExpanded((expanded) => !expanded)}
                >
                  <ChevronDown size={14} />
                </button>
                <div className={`swipe-categories ${categoriesExpanded ? "is-expanded" : ""}`} role="group" aria-label={`Filter ${activeFeed === "national" ? "In India" : "Global"} stories by category`}>
                  {(categoriesExpanded ? categories.filter((category) => category !== "All") : []).map((category) => {
                    const categoryStories = feedStories.filter((story) => matchesCategory(story, category));
                    const categoryHasLiveStories = mode === "live" && categoryStories.length > 0;
                    return (
                      <button key={category} type="button" className={activeCategory === category ? "active" : ""} aria-pressed={activeCategory === category} title={`${categoryStories.length} ${category.toLowerCase()} stories${categoryHasLiveStories ? ", live feed" : ""}`} onClick={() => selectCategory(category)}>
                        {category === "Tech" ? "Tech" : category}
                        <i className={`category-live-indicator ${categoryHasLiveStories ? "is-live" : ""}`} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className={`swipe-region ${activeFeed === "international" ? "global-region" : "india-region"} ${regionTransitioning ? "is-pending" : ""}`}>
                {activeFeed === "national" ? <MapPinned size={14} aria-label="India map" /> : <Globe2 size={14} aria-label="Global map" />}
                <span className="region-value">{activeRegion}</span>
                {regionHasLiveCoverage && <span className="region-live-badge" aria-label={`Live coverage available in ${activeRegion}`}><i aria-hidden="true" />LIVE</span>}
                {regionTransitioning ? <span className="region-spinner" role="status" aria-label="Loading selected region" /> : <ChevronDown className="region-chevron" size={13} aria-hidden="true" />}
                <select aria-label={activeFeed === "national" ? "Filter by Indian state or union territory" : "Filter by country or international union"} value={activeRegion} onChange={(event) => selectRegion(event.target.value)}>
                  {activeFeed === "national" ? (
                    <>
                      <option>All India</option>
                      <optgroup label="28 States">{regions.slice(0, 28).map((region) => <option key={region}>{region}</option>)}</optgroup>
                      <optgroup label="8 Union Territories">{regions.slice(28).map((region) => <option key={region}>{region}</option>)}</optgroup>
                    </>
                  ) : (
                    <>
                      <option>Worldwide</option>
                      <optgroup label={`Countries and territories (${worldCountries.length})`}>{worldCountries.map(({ code, name }) => <option key={code} value={name}>{name}</option>)}</optgroup>
                      <optgroup label="International unions">{worldUnions.map((union) => <option key={union}>{union}</option>)}</optgroup>
                    </>
                  )}
                </select>
              </label>
            </>
          )}
        </div>
        <div className="swipe-progress" aria-live="off">
          <span className="stream-label">{activeFeed === "national" ? "IN INDIA" : "GLOBAL"}</span>
          <span className={`swipe-live-update ${mode === "live" ? "is-live" : "is-preview"}`} aria-label={`${mode === "live" ? "Live update" : "Sample preview; stories are illustrative, not live reporting"}; ${refreshAge}`} title={mode === "preview" ? "Illustrative sample stories. Live reporting appears when a news source is configured." : undefined}>
            <i aria-hidden="true" />{mode === "live" ? "LIVE UPDATE" : "SAMPLE PREVIEW"} <small>{refreshAge}</small>
          </span>
          <span className="swipe-live-clock">
            <i className="clock-face" aria-hidden="true"><span style={{ transform: `rotate(${secondHandRotation}deg)` }} /></i>
            <button type="button" className="timezone-toggle" aria-label={`Switch primary clock to ${primaryTimeZone === "IST" ? "UTC" : "IST"}`} title={`Switch primary clock to ${primaryTimeZone === "IST" ? "UTC" : "IST"}`} aria-pressed={primaryTimeZone === "UTC"} onClick={() => setPrimaryTimeZone((zone) => zone === "IST" ? "UTC" : "IST")}>
              <span className={primaryTimeZone === "IST" ? "is-selected" : ""}>IST</span><ArrowLeftRight size={10} aria-hidden="true" /><span className={primaryTimeZone === "UTC" ? "is-selected" : ""}>UTC</span>
            </button>
            <span className={`clock-zone ${primaryTimeZone === "IST" ? "is-primary" : ""}`}><b>IST</b><time suppressHydrationWarning>{indiaClock}</time></span>
            <span className={`clock-zone ${primaryTimeZone === "UTC" ? "is-primary" : ""}`}><b>UTC</b><time suppressHydrationWarning>{globalClock}</time></span>
          </span>
        </div>
        {breakingStories.length > 0 && (
          <div className="breaking-ticker" role="region" aria-label="Breaking news">
            <span className="breaking-ticker-label"><i /> BREAKING</span>
            <div className="breaking-ticker-window">
              <div className="breaking-ticker-track">
                <div className="breaking-ticker-sequence">
                  {breakingStories.map((story) => <button type="button" key={story.id} onClick={() => setSelectedStory(story)}>{story.title}</button>)}
                </div>
                <div className="breaking-ticker-sequence" aria-hidden="true">
                  {breakingStories.map((story) => <span key={story.id}>{story.title}</span>)}
                </div>
              </div>
            </div>
          </div>
        )}
      </header>

      {(apiError || notificationMessage) && (
        <div className={`swipe-error ${notificationMessage ? "preference-notice" : ""}`} role="status" aria-live="polite">
          <span>{notificationMessage || `Couldn’t refresh the feed. ${apiError}`}</span>
          {apiError && <button type="button" onClick={() => void loadStories(undefined, { feed: activeFeed, region: activeRegion })}>Try again <ArrowRight size={13} /></button>}
          {notificationMessage && <button type="button" className="notice-close" aria-label="Dismiss notification message" title="Dismiss message" onClick={() => setNotificationMessage("")}><X size={15} /></button>}
        </div>
      )}

      <main
        ref={feedRef}
      className={`swipe-feed ${regionTransitioning ? "is-region-pending" : ""}`}
        aria-label={`${activeFeed === "national" ? "In India" : "Global"} swipeable news feed`}
        tabIndex={0}
        inert={profileOpen || chatOpen || Boolean(selectedStory)}
        onScroll={handleFeedScroll}
        onKeyDown={handleFeedKeyDown}
      >
        {filteredStories.length > 0 ? filteredStories.map((story, index) => {
          const summaryOpen = openSummaryId === story.id;
          const storyIsPreview = mode === "preview" || isPreviewStory(story);
          return (
            <article className="swipe-card" key={story.id} aria-label={`Story ${index + 1} of ${filteredStories.length}: ${story.title}`}>
              <StoryImage story={story} className="swipe-card-image" />
              <div className="swipe-card-shade" />

              <div className="swipe-card-top">
                <span className="swipe-story-tag">{story.breaking && <b>BREAKING</b>}{story.category}<i />{story.region}</span>
                <div className="swipe-story-actions">
                  {safeVideoUrl(story.videoUrl) && (
                    <button className="swipe-icon-button video-action" type="button" aria-label={`Play video for ${story.title}`} onClick={() => setSelectedStory(story)}>
                      <Play size={16} fill="currentColor" />
                    </button>
                  )}
                  <button className={`swipe-icon-button ${listening && currentStory?.id === story.id ? "is-active" : ""}`} type="button" aria-label={listening && currentStory?.id === story.id ? "Stop audio" : `Listen to ${story.title}`} aria-pressed={listening && currentStory?.id === story.id} onClick={() => toggleListening(story)}>
                    <Headphones size={16} />
                  </button>
                  <button className={`swipe-icon-button ${savedIds.includes(story.id) ? "saved" : ""}`} type="button" aria-label={savedIds.includes(story.id) ? "Remove bookmark" : "Bookmark story"} aria-pressed={savedIds.includes(story.id)} onClick={() => toggleSaved(story.id)}>
                    {savedIds.includes(story.id) ? <Check size={17} /> : <Bookmark size={17} />}
                  </button>
                  <button className="swipe-icon-button" type="button" aria-label="Share story" onClick={() => shareStory(story)}><Share2 size={16} /></button>
                </div>
              </div>

              <div className="swipe-story-footer">
                <div className="swipe-story-meta">
                  <span className="swipe-story-source">{story.source}</span>
                  <span>{story.publishedAt}</span>
                  <span><Clock3 size={12} />{story.readTime}</span>
                </div>
                <h1>{story.title}</h1>
                <section className={`summary-drawer ${summaryOpen ? "is-open" : ""}`}>
                  <button
                    type="button"
                    className="summary-toggle"
                    aria-expanded={summaryOpen}
                    aria-controls={`summary-${story.id}`}
                    onClick={() => setOpenSummaryId((id) => id === story.id ? null : story.id)}
                  >
                    <span><Sparkles size={14} /> {summaryOpen ? "SHOW LESS" : "READ MORE"}</span>
                    <ChevronDown size={16} />
                  </button>
                  <div
                    className={`summary-content ${summaryOpen ? "is-open" : ""}`}
                    id={`summary-${story.id}`}
                    aria-hidden={!summaryOpen}
                    inert={!summaryOpen}
                  >
                    <div className="summary-content-inner">
                      <p>{conciseSummary(story.summary)}</p>
                      {storyIsPreview && <PreviewLabel />}
                      <button type="button" className="full-story-link" onClick={() => setSelectedStory(story)}>Open deep dive <ArrowRight size={14} /></button>
                    </div>
                  </div>
                </section>
                <div className="swipe-card-footnote">
                  <span className={storyIsPreview ? "preview-footnote" : ""}>{storyIsPreview ? "ILLUSTRATIVE PREVIEW" : story.category.toUpperCase()}</span>
                  <span>{String(index + 1).padStart(2, "0")} <i>/</i> {String(filteredStories.length).padStart(2, "0")}</span>
                </div>
              </div>
              <div className="swipe-reading-progress" role="progressbar" aria-label={`Estimated reading progress for ${story.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((readingSeconds[story.id] ?? 0) / (Math.max(1, Number.parseInt(story.readTime, 10) || 3) * 60) * 100))}>
                <span style={{ width: `${Math.min(100, Math.round((readingSeconds[story.id] ?? 0) / (Math.max(1, Number.parseInt(story.readTime, 10) || 3) * 60) * 100))}%` }} />
              </div>
              {index < filteredStories.length - 1 && <span className="swipe-next-hint"><span /> SWIPE FOR NEXT</span>}
            </article>
          );
        }) : (
          <section className="swipe-empty">
            <Globe2 size={25} />
            <span className="category-overline">{!refreshedAt && !apiError ? "CONNECTING TO LIVE FEED" : "NOTHING IN THIS EDITION"}</span>
            <h1>{!refreshedAt && !apiError ? "Loading the latest stories…" : apiError ? "Live news is temporarily unavailable." : hasMoreStories ? "Looking for more matching stories…" : "No stories match these filters."}</h1>
            <p>{apiError || loadMoreError || (!refreshedAt ? "Waiting for a configured news provider." : hasMoreStories ? "Checking more results as you browse." : "Try a different topic, place or search.")}</p>
            {apiError && <button type="button" onClick={() => void loadStories(undefined, { feed: activeFeed, region: activeRegion })}>Retry live feed <ArrowRight size={14} /></button>}
            <button type="button" onClick={() => { setSearchTerm(""); setSearchOpen(false); setActiveCategory("All"); selectRegion(activeFeed === "national" ? "All India" : "Worldwide"); }}>Reset filters <ArrowRight size={14} /></button>
          </section>
        )}
        <div ref={loadMoreSentinelRef} className="feed-pagination-sentinel">
          {isLoadingMore && <span role="status">Loading more stories…</span>}
          {loadMoreError && (
            <div className="feed-load-error" role="alert">
              <span>Couldn’t load more stories. {loadMoreError}</span>
              <button type="button" onClick={() => void loadMoreStories()}>Try again <ArrowRight size={13} /></button>
            </div>
          )}
        </div>
      </main>

      {!profileOpen && !selectedStory && !chatOpen && (
        <button type="button" className="chat-fab" aria-label="Ask the AI news assistant" title="Ask AI" onClick={() => setChatOpen(true)}>
          <MessageCircle size={19} />
        </button>
      )}
      {selectedStory && <StoryDrawer key={selectedStory.id} story={selectedStory} onClose={() => setSelectedStory(null)} />}
      {profileOpen && (
        <ProfileDrawer
          savedStories={savedStories}
          liveAlertsEnabled={liveAlertsEnabled}
          notificationMessage={notificationMessage}
          user={chatProfile}
          settings={readerSettings}
          onToggleLiveAlerts={() => void toggleLiveAlerts()}
          onSettingsChange={(patch) => {
            if (patch.defaultFeed) selectFeed(patch.defaultFeed);
            if (patch.preferredRegion && activeFeed === "national") selectRegion(patch.preferredRegion);
            void saveReaderSettings(patch);
          }}
          onAuthenticated={loadAccount}
          onSignOut={signOut}
          onSelectStory={selectSavedStory}
          onClose={closeProfile}
        />
      )}
      {chatOpen && <NewsChat onClose={closeChat} />}
      <span className="site-signature">Built &amp; Maintained by Er. Pankaj Kumar</span>
    </div>
  );
}
