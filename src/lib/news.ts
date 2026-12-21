export type FeedType = "national" | "international";

export type NewsStory = {
  id: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  region: string;
  matchedRegions?: string[];
  feed: FeedType;
  source: string;
  url?: string;
  publishedAt: string;
  image: string;
  imageAlt: string;
  readTime: string;
  breaking?: boolean;
  videoUrl?: string;
};

export const categories = ["All", "Politics", "Business", "Tech", "Climate", "Culture"];

const publisherFallbackImages = [
  "photo-1504711434969-e33886168f5c",
  "photo-1495020689067-958852a7765e",
  "photo-1486406146926-c627a92ad1ab",
  "photo-1529107386315-e1a2ed48a620",
  "photo-1500530855697-b586d89ba3ee",
  "photo-1446776811953-b23d57bd21aa",
  "photo-1518837695005-2083093ee35b",
  "photo-1519389950473-47ba0277781c",
  "photo-1497366811353-6870744d04b2",
  "photo-1516321318423-f06f85e504b3",
  "photo-1519608487953-e999c86e7455",
  "photo-1480714378408-67cf0d13bc1b",
];

const knownPublisherImages: Array<[RegExp, number]> = [
  [/reuters/i, 0],
  [/bbc/i, 1],
  [/al jazeera/i, 2],
  [/bloomberg/i, 3],
  [/the guardian/i, 4],
  [/associated press|\bap news\b/i, 5],
  [/cnn/i, 6],
  [/ndtv/i, 7],
  [/the hindu/i, 8],
  [/economic times/i, 9],
  [/hindustan times/i, 10],
  [/times of india/i, 11],
];

export function publisherFallbackImage(publisher: string): string {
  const known = knownPublisherImages.find(([pattern]) => pattern.test(publisher));
  const normalizedPublisher = publisher.trim().toLocaleLowerCase() || "news";
  const hash = [...normalizedPublisher].reduce((value, character) => (
    (value * 31 + (character.codePointAt(0) ?? 0)) >>> 0
  ), 0);
  if (known) {
    const imageId = publisherFallbackImages[known[1]];
    return `https://images.unsplash.com/${imageId}?auto=format&fit=crop&w=1600&q=85`;
  }
  return `https://picsum.photos/seed/india-live-${hash.toString(36)}/1600/1000`;
}

export function matchesCategory(story: NewsStory, category: string) {
  if (category === "All") return true;
  return story.category.toLowerCase() === category.toLowerCase()
    || (category === "Tech" && story.category.toLowerCase() === "technology");
}

export function matchesRegion(story: NewsStory, region: string) {
  const normalizedRegion = region.trim().toLocaleLowerCase();
  return story.region.trim().toLocaleLowerCase() === normalizedRegion
    || story.matchedRegions?.some((match) => match.trim().toLocaleLowerCase() === normalizedRegion) === true;
}

export const regions = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands",
  "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir",
  "Ladakh", "Lakshadweep", "Puducherry",
];

const worldCountryCodes = `
AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ
BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ
DE DJ DK DM DO DZ
EC EE EG EH ER ES ET
FI FJ FK FM FO FR
GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY
HK HM HN HR HT HU
ID IE IL IM IN IO IQ IR IS IT
JE JM JO JP
KE KG KH KI KM KN KP KR KW KY KZ
LA LB LC LI LK LR LS LT LU LV LY
MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
NA NC NE NF NG NI NL NO NP NR NU NZ
OM
PA PE PF PG PH PK PL PM PN PR PS PT PW PY
QA
RE RO RS RU RW
SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ
TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ
UA UG UM US UY UZ
VA VC VE VG VI VN VU
WF WS
XK
YE YT
ZA ZM ZW
`;

const englishRegionNames = new Intl.DisplayNames(["en"], { type: "region" });

export const worldCountries = worldCountryCodes.trim().split(/\s+/).map((code) => ({
  code,
  name: englishRegionNames.of(code) ?? code,
})).sort((first, second) => first.name.localeCompare(second.name));

export const worldUnions = [
  "African Union",
  "Arab League",
  "ASEAN",
  "BRICS",
  "Commonwealth of Nations",
  "European Union",
  "G7",
  "G20",
  "Gulf Cooperation Council",
  "Mercosur",
  "NATO",
  "Organisation of American States",
  "OPEC",
  "Pacific Islands Forum",
  "SAARC",
  "Shanghai Cooperation Organisation",
  "United Nations",
  "USMCA",
];

export const previewStories: NewsStory[] = [
  {
    id: "preview-delhi-mobility",
    title: "Inside the cities rethinking how India moves",
    summary: "A new generation of urban planners is looking beyond the car to make daily life more connected, walkable and sustainable.",
    body: "Across India's fast-growing cities, planners are exploring what a more people-first future could look like. The conversation is shifting toward reliable public transport, shaded walkways and better connections between neighborhoods. This preview illustrates the format of a deeper newsroom report; it is not a verified current news report.",
    category: "Climate",
    region: "Delhi",
    feed: "national",
    source: "India Live Desk",
    publishedAt: "Just now",
    image: "https://images.unsplash.com/photo-1587474260584-136574528ed5?auto=format&fit=crop&w=1400&q=85",
    imageAlt: "Historic architecture in Delhi at dusk",
    readTime: "4 min read",
    videoUrl: "https://www.youtube-nocookie.com/embed/ScMzIvxBSi4",
  },
  {
    id: "preview-bengaluru",
    title: "Bengaluru's next chapter is being written in its labs",
    summary: "Researchers and founders are building bridges between university breakthroughs and real-world climate solutions.",
    body: "The path from a research paper to a useful product is rarely a straight line. In Bengaluru, a network of university labs, early-stage companies and community partners is working to close that gap. This sample feature demonstrates the long-form reading experience and is not a verified current news report.",
    category: "Technology",
    region: "Karnataka",
    feed: "national",
    source: "India Live Desk",
    publishedAt: "12 min ago",
    image: "https://images.unsplash.com/photo-1596176530529-78163a4f7af2?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Bengaluru skyline and city buildings",
    readTime: "3 min read",
  },
  {
    id: "preview-assam",
    title: "On the Brahmaputra, local ideas are shaping a climate-ready future",
    summary: "From flood-aware design to community-led planning, Assam's river communities are reimagining resilience.",
    body: "For the communities that live alongside the Brahmaputra, adaptation is part of everyday life. This sample story explores how local experience and thoughtful design can inform the next generation of climate resilience. It is an illustrative preview, not verified current news.",
    category: "Climate",
    region: "Assam",
    feed: "national",
    source: "India Live Desk",
    publishedAt: "38 min ago",
    image: "https://images.unsplash.com/photo-1516026672322-bc52d61a55d5?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Green landscape and river in northeast India",
    readTime: "5 min read",
  },
  {
    id: "preview-kerala",
    title: "A new wave of independent makers puts Kerala craft in focus",
    summary: "Young designers are finding contemporary forms for the materials and techniques passed down through generations.",
    body: "A growing creative community is finding thoughtful ways to bring traditional making into modern life. In this illustrative preview, we look at how independent designers collaborate with local craftspeople to explore new markets while respecting the work behind every piece. This is not a verified current news report.",
    category: "Culture",
    region: "Kerala",
    feed: "national",
    source: "India Live Desk",
    publishedAt: "1 hr ago",
    image: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Warm contemporary interior with handmade decor",
    readTime: "4 min read",
  },
  {
    id: "preview-global-energy",
    title: "The global energy transition is entering its next, more practical phase",
    summary: "Investors are focusing less on targets and more on the infrastructure that will make cleaner power dependable.",
    body: "Around the world, energy leaders are focusing on the practical challenge of making cleaner electricity available when it is needed. Grid upgrades, storage and collaboration across markets are all part of a complex shift that will take sustained work. This illustrative feature demonstrates the article drawer and is not a verified current news report.",
    category: "Business",
    region: "Global",
    feed: "international",
    source: "World Desk",
    publishedAt: "18 min ago",
    image: "https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Wind turbines generating energy across a green landscape",
    readTime: "6 min read",
  },
  {
    id: "preview-digital-frontier",
    title: "Can a more open internet give local creators a global audience?",
    summary: "A new wave of community-built platforms is testing a different model for culture and commerce online.",
    body: "Independent communities and developers are experimenting with internet services that give people more choice in how they publish and connect. The big questions are not only about software, but also sustainability, accessibility and trust. This illustrative preview is not a verified current news report.",
    category: "Technology",
    region: "Global",
    feed: "international",
    source: "World Desk",
    publishedAt: "47 min ago",
    image: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Planet Earth at night seen from space",
    readTime: "5 min read",
  },
];

const previewIds = new Set(previewStories.map((story) => story.id));

export function isPreviewStory(story: NewsStory) {
  return previewIds.has(story.id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function normalizeStories(payload: unknown): NewsStory[] {
  const candidates = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.articles)
      ? payload.articles
      : isRecord(payload) && Array.isArray(payload.news)
        ? payload.news
        : isRecord(payload) && Array.isArray(payload.data)
          ? payload.data
          : null;

  if (!candidates) {
    throw new Error("The news API must return an array or an { articles: [] } object.");
  }

  return candidates.flatMap((item, index) => {
    if (!isRecord(item)) return [];
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const summary = typeof item.summary === "string"
      ? item.summary.trim()
      : typeof item.description === "string" ? item.description.trim()
        : typeof item.text === "string" ? item.text.trim() : "";
    if (!title || !summary) return [];

    const sourceCountry = typeof item.source_country === "string" ? item.source_country.trim().toUpperCase() : "";
    const feed = item.feed === "international" || (!item.feed && sourceCountry && sourceCountry !== "IN")
      ? "international"
      : "national";
    const publishedAt = typeof item.publishedAt === "string"
      ? item.publishedAt
      : typeof item.publish_date === "string" ? item.publish_date : new Date().toISOString();
    const date = new Date(publishedAt);
    const regionValue = [item.region, item.location].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    const sourceCountryName = sourceCountry ? new Intl.DisplayNames(["en"], { type: "region" }).of(sourceCountry) : undefined;
    const region = regionValue?.trim() ?? sourceCountryName ?? (feed === "international" ? "Global" : "India");
    const sourceUrl = typeof item.url === "string" ? item.url : typeof item.link === "string" ? item.link : "";
    let safeSourceUrl: string | undefined;
    try {
      const parsedUrl = new URL(sourceUrl);
      if (parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:") safeSourceUrl = parsedUrl.toString();
    } catch {
      safeSourceUrl = undefined;
    }

    return [{
      id: typeof item.id === "string" ? item.id : `live-${index}-${title.slice(0, 40)}`,
      title,
      summary,
      body: typeof item.body === "string" ? item.body : typeof item.text === "string" ? item.text : summary,
      category: typeof item.category === "string"
        ? item.category.trim().toLowerCase() === "tech" ? "Technology" : item.category
        : "News",
      region,
      feed,
      source: typeof item.source === "string" ? item.source : "Live Desk",
      ...(safeSourceUrl ? { url: safeSourceUrl } : {}),
      publishedAt: Number.isNaN(date.getTime()) ? publishedAt : date.toISOString(),
      image: typeof item.image === "string" ? item.image : "",
      imageAlt: typeof item.imageAlt === "string" ? item.imageAlt : title,
      readTime: typeof item.readTime === "string" ? item.readTime : "3 min read",
      ...(item.breaking === true || item.isBreaking === true ? { breaking: true } : {}),
      ...(typeof item.videoUrl === "string" ? { videoUrl: item.videoUrl } : {}),
    }];
  });
}
