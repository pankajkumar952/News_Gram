import type { FeedType } from "@/lib/news";

export type ReaderSettings = {
  bookmarks: string[];
  liveAlerts: boolean;
  interests: string[];
  defaultFeed: FeedType;
  preferredRegion: string;
};

export type ReaderUser = {
  id: string;
  email: string;
  displayName: string;
};

export const defaultReaderSettings: ReaderSettings = {
  bookmarks: [],
  liveAlerts: false,
  interests: [],
  defaultFeed: "national",
  preferredRegion: "All India",
};
