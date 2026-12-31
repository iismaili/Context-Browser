/** Names what a result page offers (recipes, prices, news...) so graph groups read like headings. */
import { foldTurkish } from './query-relevance';

export interface TopicPage {
  readonly title: string;
  readonly url: string;
}

export interface TopicGroup {
  readonly label: string;
  readonly members: readonly number[];
}

export interface TopicGrouping {
  /** Largest group first. */
  readonly groups: readonly TopicGroup[];
  /** Pages that match no topic. */
  readonly rest: readonly number[];
}

interface Topic {
  readonly label: string;
  /** Tested against the folded title, without the words of the query. */
  readonly title?: RegExp;
  /** Tested against the folded host and path. */
  readonly url?: RegExp;
}

/** Ordered by how much the match says about the page: the first one wins. */
const TOPICS: readonly Topic[] = [
  {
    label: 'Ansiklopedi',
    title: /\b(?:vikipedi|wikipedi[ae]|ansiklopedi|encyclopedia|britannica)\b/u,
    url: /(?:^|\.)(?:wikipedia\.org|britannica\.com)\//u,
  },
  {
    label: 'Spor',
    title: /\b(?:futbol|basketbol|mac sonucu|puan durumu|game stats|nfl|nba)\b/u,
    url: /(?:^|\.)espn\.com\/|\/(?:spor|sports?)\//u,
  },
  {
    label: 'Haberler',
    title:
      /\b(?:haber(?:i|ler|leri)?|son dakika|patlama|deprem|kaza(?:si)?|gozalti|news|breaking)\b/u,
    url: /\/(?:gundem|haber|haberler|son-dakika|news)\/|(?:^|\.)(?:theverge|cnet|npr|bbc|reuters)\.(?:com|org|co\.uk)\//u,
  },
  {
    label: 'Kaynak kod',
    title: /\bgithub\b/u,
    url: /(?:^|\.)(?:github|gitlab)\.com\//u,
  },
  {
    label: 'Forum ve sorular',
    title: /\b(?:forum|reddit|stack overflow|soru cevap|sss|faq)\b/u,
    url: /(?:^|\.)(?:reddit|stackoverflow|quora)\.com\//u,
  },
  {
    label: 'Kitaplar',
    title: /\b(?:kitap|kitabi|kitaplari|e-?book|books?)\b/u,
  },
  {
    label: 'İndirme ve uygulamalar',
    title: /\b(?:indir|indirme|download|ke stazeni|google play|app store)\b/u,
    url: /\/(?:downloads?|android)\/|play\.google\.com\//u,
  },
  {
    label: 'Çevrimiçi araçlar',
    title: /\b(?:compiler|editor|hesaplama|hesaplayici|calculator|converter|playground)\b/u,
  },
  {
    label: 'Restoranlar ve mekânlar',
    title:
      /\b(?:restoran(?:lar|lari)?|restaurants?|mekan(?:lar|lari)?|lokanta(?:lar|lari)?|kafeler|nerede yenir)\b/u,
    url: /\/restaurants?-/u,
  },
  {
    label: 'Yemek tarifleri',
    title: /\b(?:tarif(?:i|ler|leri)?|recipes?)\b/u,
  },
  {
    label: 'Videolar',
    title: /\b(?:youtube|video(?:su|lar|lari)?)\b/u,
    url: /(?:^|\.)(?:youtube|vimeo)\.com\//u,
  },
  {
    label: 'Yerel ürünler ve hediyelikler',
    title: /\b(?:yoresel urun(?:ler|leri)?|hediyelik|ne alinir|cografi isaret)\b/u,
  },
  {
    label: 'Neyi meşhur',
    title: /\b(?:meshur|unlu)\b/u,
  },
  {
    label: 'Yöresel mutfak',
    title:
      /\b(?:yoresel (?:yemek|lezzet|tat)\p{L}*|mutfa(?:k|gi|gindan)|yemekleri|gastronomi|cuisine)\b/u,
  },
  {
    label: 'Yakın çevre ve günübirlik',
    title: /\b(?:yakin(?:inda|indaki)?|gunubirlik|cevresinde|day trips?)\b/u,
  },
  {
    label: 'Müzeler ve tarih',
    title: /\b(?:muze(?:si|ler|leri)?|tarihi|tarihce(?:si)?|antik|museums?|history)\b/u,
  },
  {
    label: 'Doğa ve parklar',
    title: /\b(?:milli park\p{L}*|parklar\p{L}*|selale\p{L}*|plaj\p{L}*|doga|beaches)\b/u,
  },
  {
    label: 'Konaklama',
    title: /\b(?:otel(?:ler|leri)?|pansiyon\p{L}*|konaklama|hotels?)\b/u,
  },
  {
    label: 'Gezi rehberleri',
    title: /\b(?:gezi|seyahat|travel guide|rota(?:si|lari)?)\b/u,
  },
  {
    label: 'Fiyatlar ve satış',
    title:
      /\b(?:fiyat(?:i|lar|lari)?|satilik|satin al|ikinci el|satis|prices?|buy|for sale|slevy|k odberu)\b/u,
    url: /(?:^|\.)(?:sahibinden|arabam|trendyol|hepsiburada|n11)\.com\/|\/e?shop/u,
  },
  {
    label: 'Modeller ve özellikler',
    title: /\b(?:model(?:i|ler|leri|s|y)?|teknik ozellik\p{L}*|specs|specifications)\b/u,
  },
  {
    label: 'İnceleme ve karşılaştırma',
    title: /\b(?:inceleme(?:si)?|karsilastirma(?:si)?|yorumlar\p{L}*|reviews?|comparison|vs)\b/u,
  },
  {
    label: 'Resmî belgeler',
    title: /\b(?:documentation|belgelendirme\p{L}*|dokumantasyon\p{L}*|api reference)\b/u,
    url: /^docs\.|\/docs?\//u,
  },
  {
    label: 'Kurslar ve dersler',
    title:
      /\b(?:kurs(?:u|lar|lari)?|egitim(?:i|ler|leri)?|ders(?:i|ler|leri)?|ogretici(?:si)?|tutorials?|courses?|learn|akademi)\b/u,
    url: /\/(?:course|tutorial)s?\//u,
  },
  {
    label: 'En iyiler listeleri',
    title:
      /\ben (?:iyi|guzel|populer|cok)\b|\b(?:top|best) \d+\b|\b\d+\+? (?:yer|mekan|yemek|lezzet|oneri|nokta|gorulecek)\b/u,
  },
  {
    label: 'Rehberler ve öneriler',
    title: /\b(?:nasil|rehber(?:i|ler|leri)?|ipuclari|how to|guide|best practices|checklist)\b/u,
  },
  {
    label: 'Hizmet ve şirketler',
    title: /\b(?:services|company|agency|hizmet(?:i|ler|leri)?|danismanlik)\b/u,
  },
  {
    label: 'Kamu kaynakları',
    url: /\.(?:gov|bel|edu)(?:\.tr)?\//u,
  },
];

const words = (value: string): string[] => foldTurkish(value).match(/[\p{L}\p{N}]+/gu) ?? [];

/** A word the user typed appears on every page, so it cannot tell the pages apart. */
function withoutQuery(title: string, queryWords: readonly string[]): string {
  const stems = queryWords.filter((word) => word.length >= 4).map((word) => word.slice(0, 6));
  return foldTurkish(title)
    .replace(/[\p{L}\p{N}]+/gu, (word) => (stems.some((stem) => word.startsWith(stem)) ? '' : word))
    .replace(/\s+/g, ' ');
}

function address(url: string): { host: string; path: string } {
  try {
    const parsed = new URL(url);
    return { host: parsed.hostname.replace(/^www\./, ''), path: parsed.pathname.toLowerCase() };
  } catch {
    return { host: '', path: '/' };
  }
}

/** "jaguar.com" and "jaguar.com.tr" for the query "jaguar". */
function isNamesake(host: string, queryWords: readonly string[]): boolean {
  const name = host.replace(/\.(?:com|org|net|gov|co)?(?:\.?[a-z]{2,3})$/u, '').split('.');
  return queryWords.some((word) => word.length >= 4 && name.at(-1) === word);
}

/**
 * Give every page its most telling topic. While there are more than `maxGroups`, the smallest
 * topic is dissolved: its pages move to their next matching topic, or to `rest`.
 */
export function groupByTopic(
  query: string,
  pages: readonly TopicPage[],
  maxGroups: number,
): TopicGrouping {
  const queryWords = words(query);
  const name = query.trim().slice(0, 40);
  const namesake = `${name.charAt(0).toLocaleUpperCase('tr')}${name.slice(1)} siteleri`;
  const labels = [...TOPICS.map((topic) => topic.label), namesake];

  const matches = pages.map((page) => {
    const title = withoutQuery(page.title, queryWords);
    const { host, path } = address(page.url);
    const found = TOPICS.filter(
      (topic) => topic.title?.test(title) || topic.url?.test(`${host}${path}`),
    ).map((topic) => topic.label);
    // An institution's announcements are not a separate news publisher.
    if (found.includes('Kamu kaynakları') && found.includes('Haberler'))
      found.splice(found.indexOf('Haberler'), 1);
    if (queryWords.length === 1 && isNamesake(host, queryWords)) found.push(namesake);
    return found;
  });

  const dissolved = new Set<string>();
  for (;;) {
    const members = new Map<string, number[]>();
    const rest: number[] = [];
    matches.forEach((found, index) => {
      const label = found.find((candidate) => !dissolved.has(candidate));
      if (label === undefined) rest.push(index);
      else members.set(label, [...(members.get(label) ?? []), index]);
    });
    const groups = [...members]
      .map(([label, indices]) => ({ label, members: indices }))
      .sort(
        (a, b) =>
          b.members.length - a.members.length || labels.indexOf(a.label) - labels.indexOf(b.label),
      );
    if (groups.length + (rest.length > 0 ? 1 : 0) <= maxGroups) return { groups, rest };

    // Prefer dissolving a small topic whose pages all have another topic to go to.
    const smallest = groups.at(-1)?.members.length ?? 0;
    const small = groups.filter((group) => group.members.length === smallest).reverse();
    const movable = small.find((group) =>
      group.members.every((index) =>
        matches[index]?.some((label) => label !== group.label && members.has(label)),
      ),
    );
    const target = movable ?? small[0];
    if (!target) return { groups, rest };
    dissolved.add(target.label);
  }
}

/** The descriptive part of a page title, without the site name, short enough for a graph label. */
export function shortTitle(title: string, maxLength = 42): string {
  const head = title.split(/\s+[|·–—-]\s+|:\s+/u).find((part) => part.trim().length >= 4) ?? title;
  const clean = head.trim();
  if (clean.length <= maxLength) return clean;
  const cut = clean.slice(0, maxLength);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 12)).trim()}…`;
}

/** Single-word browsing has no intent constraint. Require both the exact subject
 * and the branch term in the title to keep a directory page in its branch. */
export function matchesBroadTopic(query: string, label: string, title: string): boolean {
  const subject = foldTurkish(query.trim());
  if (!/^[\p{L}\p{N}]{3,}$/u.test(subject) || label.endsWith(' siteleri')) return false;
  const stem = words(label)[0]?.slice(0, 5);
  const tokens = words(title);
  return (
    !!stem && stem.length >= 4 && tokens.includes(subject) && tokens.some((t) => t.startsWith(stem))
  );
}
