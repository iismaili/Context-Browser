import {
  type ConnectionStatus,
  type SearchProviderId,
  type Source,
} from '../../shared/context-contracts';
import { DailyQuotaTracker, QueryCache } from './cache-quota';
import { FallbackClusteringOrchestrator, TfIdfContextClusterer } from './clustering';
import { ContextEngine, type ContextEngineOptions } from './engine';
import {
  normalizeProviderResults,
  SearchProviderChain,
  SearchProviderError,
  type RawProviderResultItem,
  type SearchProvider,
  type SearchQueryOptions,
} from './search-providers';
import { CrossLinkSimilarityEngine } from './similarity';

const JAGUAR_FIXTURE: readonly RawProviderResultItem[] = [
  // 1. Wildlife / Panthera onca
  {
    title: 'Jaguar (Panthera onca) — Wildlife Habitat & Conservation',
    url: 'https://wildlife.example.org/panthera-onca-habitat',
    snippet:
      'Panthera onca is the largest wild cat species native to the Americas, inhabiting Amazon rainforest ecosystems and wetlands.',
  },
  {
    title: 'Amazon Rainforest Predator Ecology: Panthera Onca Diet',
    url: 'https://ecology.example.org/amazon-predator-panthera-onca',
    snippet:
      'Conservation studies examine jaguar wildlife corridors, rainforest biodiversity, prey species, and endangered wild cat habitats.',
  },
  {
    title: 'WWF Büyük Kediler Raporu: Panthera Onca ve Yağmur Ormanı Koruma',
    url: 'https://wwf.example.org/panthera-onca-rainforest-conservation',
    snippet:
      'Amazon yağmur ormanı ekosisteminde yaşayan Panthera onca yaban hayatı koridorları ve biyolojik çeşitlilik koruma programı.',
  },
  {
    title: 'Apex Predators of South America: Panthera Onca Behavior',
    url: 'https://zoology.example.org/panthera-onca-apex-predator',
    snippet:
      'Behavioral ecology of Panthera onca in tropical rainforest wetlands, bite force biomechanics, and wildlife conservation.',
  },
  // 2. Luxury Automotive / Electric Vehicles
  {
    title: 'Jaguar Cars — Electric Luxury Sedan & SUV Lineup',
    url: 'https://automotive.example.com/electric-luxury-sedan-suv',
    snippet:
      'British luxury automotive manufacturer unveiling all-electric grand tourer EV powertrain, battery architecture, and sedan models.',
  },
  {
    title: 'I-PACE & F-TYPE Automotive Engineering Review',
    url: 'https://cars.example.com/ipace-ftype-automotive-ev-review',
    snippet:
      'Detailed automotive road test covering electric SUV battery range, chassis dynamics, horsepower, and British luxury car design.',
  },
  {
    title: 'Elektrikli Otomobil Dönüşümü: Lüks Sedan ve Batarya Mimarisi',
    url: 'https://otomotiv.example.com/elektrikli-luks-sedan-batarya',
    snippet:
      'İngiliz otomotiv üreticisinin yeni nesil elektrikli otomobil platformu, hızlı şarj batarya teknolojisi ve aerodinamik SUV tasarımı.',
  },
  {
    title: 'Classic E-Type Sports Car Restoration & Heritage Motorsport',
    url: 'https://motorsport.example.com/etype-classic-automotive-heritage',
    snippet:
      'Automotive heritage of the iconic E-Type sports car, Coventry engineering history, inline-six engine specs, and Le Mans racing.',
  },
  // 3. Fender Jaguar Electric Guitar
  {
    title: 'Fender Offset Electric Guitar — Short-Scale Surf & Indie Tone',
    url: 'https://guitars.example.com/fender-offset-short-scale-electric-guitar',
    snippet:
      'Introduced in 1962, the 24-inch short-scale offset electric guitar features dual-circuit pickups, floating tremolo, and surf rock tone.',
  },
  {
    title: 'Vintage 1962 Offset Guitar Pickups, Rhythm Circuit & Luthier Guide',
    url: 'https://luthier.example.com/offset-electric-guitar-rhythm-circuit',
    snippet:
      'Wiring schematics for offset electric guitar single-coil pickups, strangle switch, bridge setup, and indie rock shoegaze sound.',
  },
  {
    title: 'Kısa Skala Elektro Gitar İncelemesi: Offset Gövde ve Manyetikler',
    url: 'https://muzik.example.com/offset-elektro-gitar-manyetik-inceleme',
    snippet:
      '24 inç kısa skala elektro gitar modeli, çift devre manyetik anahtarları, tremolo köprü ayarı ve alternatif rock gitar tonu.',
  },
  // 4. Apple Mac OS X 10.2 Jaguar
  {
    title: 'Mac OS X 10.2 Release Notes — Quartz Extreme & Darwin Kernel',
    url: 'https://macos-history.example.org/macosx-10-2-quartz-extreme',
    snippet:
      'Apple Mac OS X 10.2 desktop operating system introduced Quartz Extreme GPU compositing, Rendezvous networking, and CUPS printing.',
  },
  {
    title: 'PowerPC Macintosh Operating System Evolution: Mac OS X 10.2',
    url: 'https://computing.example.org/powerpc-macosx-10-2-darwin-kernel',
    snippet:
      'Retrospective on Apple Mac OS X 10.2 operating system architecture, Unix BSD Darwin kernel updates, and Aqua user interface.',
  },
  {
    title: 'Apple İşletim Sistemi Tarihi: Mac OS X 10.2 ve Quartz Extreme',
    url: 'https://teknoloji.example.org/apple-macosx-10-2-quartz-darwin',
    snippet:
      'PowerPC dönemindeki Mac OS X 10.2 masaüstü işletim sistemi sürümü, donanım hızlandırmalı Quartz Extreme ve ağ protokolleri.',
  },
  // 5. Atari 64-Bit Home Video Game Console
  {
    title: 'Atari 64-Bit Home Video Game Console Hardware Architecture',
    url: 'https://retroconsole.example.net/atari-64bit-console-tom-jerry-chips',
    snippet:
      'Released in 1993, the Atari home video game console used custom Tom and Jerry 64-bit RISC processors and cartridge games.',
  },
  {
    title: 'Retro Gaming Library: Tempest 2000 & Alien vs Predator Cartridge',
    url: 'https://retrogaming.example.net/atari-64bit-cartridge-tempest-2000',
    snippet:
      'Collector guide to 1990s Atari 64-bit video game console cartridges, CD add-on peripheral, and classic arcade ports.',
  },
  {
    title: 'Retro Oyun Konsolu İncelemesi: 64-Bit Atari Donanım Mimarisi',
    url: 'https://oyuntarihi.example.net/atari-64bit-retro-oyun-konsolu',
    snippet:
      '1993 yılında çıkan 64-bit kasetli ev oyun konsolu donanımı, Tom ve Jerry grafik işlemcileri ve klasik retro oyun koleksiyonu.',
  },
  // 6. Jacksonville Jaguars NFL American Football Team
  {
    title: 'Jacksonville NFL Franchise — AFC South Roster & Stadium',
    url: 'https://sports.example.com/jacksonville-nfl-afc-south-roster',
    snippet:
      'American football NFL franchise competing in the AFC South division, season schedule, quarterback stats, and EverBank Stadium.',
  },
  {
    title: 'AFC South Draft Picks, Coaching Staff & NFL Playoff Standings',
    url: 'https://football.example.com/jacksonville-afc-south-nfl-draft',
    snippet:
      'Analysis of Jacksonville NFL football defense, offensive line draft selections, salary cap, and AFC South division standings.',
  },
  {
    title: 'Amerikan Futbolu NFL Analizi: Jacksonville AFC Güney Kadrosu',
    url: 'https://spor.example.com/jacksonville-nfl-amerikan-futbolu-analiz',
    snippet:
      'NFL Amerikan futbolu ligi AFC Güney grubunda mücadele eden Jacksonville takım kadrosu, draft seçimleri ve sezon istatistikleri.',
  },
];

function buildSyntheticTopicResults(query: string): Source[] {
  const slug =
    query
      .toLocaleLowerCase('tr-TR')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'topic';

  const facets: Array<{ tag: string; titleSuffix: string; snippet: string }> = [
    {
      tag: 'architecture',
      titleSuffix: 'Sistem Mimarisi ve Temel Kavramlar',
      snippet:
        'Modüler yazılım mimarisi, bileşen sınırları, katmanlı tasarım ilkeleri ve veri akış diyagramları.',
    },
    {
      tag: 'architecture-patterns',
      titleSuffix: 'Tasarım Desenleri ve Ölçeklenebilirlik',
      snippet:
        'Dağıtık sistem mimarisi, mikro çekirdek tasarım desenleri, bağımlılık enjeksiyonu ve ölçeklenebilirlik.',
    },
    {
      tag: 'security',
      titleSuffix: 'Güvenlik Politikaları ve İzolasyon Denetimi',
      snippet:
        'Süreç izolasyonu, en az ayrıcalık ilkesi, girdi doğrulama şemaları ve kriptografik anahtar güvenliği.',
    },
    {
      tag: 'security-audit',
      titleSuffix: 'Tehdit Modellemesi ve Sızma Testi Rehberi',
      snippet:
        'Güvenlik denetimi kontrol listesi, XSS önleme, güvenli iletişim kanalları ve tehdit modellemesi.',
    },
    {
      tag: 'performance',
      titleSuffix: 'Performans Optimizasyonu ve Bellek Yönetimi',
      snippet:
        'Düşük gecikmeli önbellekleme stratejileri, bellek profili analizi, kare hızı ve CPU darboğaz giderme.',
    },
    {
      tag: 'performance-benchmarks',
      titleSuffix: 'Ölçüm Protokolü ve Yük Testi Metrikleri',
      snippet:
        'p50 ve p95 yanıt süresi ölçümleri, bellek tüketimi bütçesi ve tekrarlanabilir performans kıyaslaması.',
    },
    {
      tag: 'testing',
      titleSuffix: 'Birim, Sözleşme ve Uçtan Uca Test Stratejisi',
      snippet:
        'Otomatik birim testleri, sahte ve gerçek adaptör sözleşme doğrulaması, regresyon ve kapsama metrikleri.',
    },
    {
      tag: 'testing-ci',
      titleSuffix: 'Sürekli Entegrasyon ve Kalite Kapıları',
      snippet:
        'CI boru hattında statik tip kontrolü, lint denetimi, deterministik test koşumu ve sürüm doğrulama.',
    },
    {
      tag: 'ux-accessibility',
      titleSuffix: 'Kullanıcı Deneyimi ve WCAG Erişilebilirlik Standartları',
      snippet:
        'Klavye navigasyonu, ekran okuyucu uyumluluğu, yüksek kontrast oranları ve bilişsel yük azaltma.',
    },
    {
      tag: 'ux-research',
      titleSuffix: 'Kullanılabilirlik Ölçümü ve Pilot Çalışma Bulguları',
      snippet:
        'SUS kullanılabilirlik ölçeği, görev tamamlama süresi analizi ve kullanıcı arayüzü etkileşim tasarımı.',
    },
    {
      tag: 'ecosystem',
      titleSuffix: 'Açık Kaynak Ekosistemi ve Araç Zinciri',
      snippet:
        'Modern geliştirici araçları, paket yönetimi, topluluk eklentileri ve uzun vadeli bakım yol haritası.',
    },
    {
      tag: 'ecosystem-docs',
      titleSuffix: 'Resmi Dokümantasyon ve Uygulama Örnekleri',
      snippet:
        'Adım adım başlangıç kılavuzu, API referans belgeleri, örnek projeler ve sık karşılaşılan çözümler.',
    },
  ];

  const items: RawProviderResultItem[] = facets.map((facet) => ({
    title: `${query} — ${facet.titleSuffix}`,
    url: `https://docs.example.org/${encodeURIComponent(slug)}/${facet.tag}`,
    snippet: `${query}: ${facet.snippet}`,
  }));

  return normalizeProviderResults(items, 12);
}

/**
 * Deterministic zero-cost search provider for contract tests, frontend dev mocks,
 * and benchmark validation (supports multi-meaning "Jaguar" fixture + error/cancel triggers).
 */
export class DeterministicFixtureSearchProvider implements SearchProvider {
  public readonly id: SearchProviderId;
  private configured: boolean;
  private readonly artificialDelayMs: number;

  public constructor(
    options: {
      id?: SearchProviderId;
      configured?: boolean;
      artificialDelayMs?: number;
    } = {},
  ) {
    this.id = options.id ?? 'brave';
    this.configured = options.configured ?? true;
    this.artificialDelayMs = options.artificialDelayMs ?? 0;
  }

  public setConfigured(value: boolean): void {
    this.configured = value;
  }

  public isConfigured(): boolean {
    return this.configured;
  }

  public async search(query: string, options: SearchQueryOptions = {}): Promise<Source[]> {
    if (options.signal?.aborted) {
      throw new SearchProviderError('CANCELLED', 'Arama isteği iptal edildi.', false);
    }

    const normalized = query.trim().toLocaleLowerCase('tr-TR');

    if (normalized === '__slow__' || this.artificialDelayMs > 0) {
      const waitMs = normalized === '__slow__' ? 200 : this.artificialDelayMs;
      await delayWithAbort(waitMs, options.signal);
    }

    if (normalized === '__error_rate_limit__') {
      throw new SearchProviderError('RATE_LIMIT', 'Sağlayıcı istek sınırı aşıldı.', true);
    }
    if (normalized === '__error_auth__') {
      throw new SearchProviderError('PROVIDER_AUTH', 'Geçersiz API anahtarı.', false);
    }
    if (normalized === '__error_timeout__') {
      throw new SearchProviderError('TIMEOUT', 'Arama zaman aşımına uğradı.', true);
    }
    if (normalized === '__error_offline__') {
      throw new SearchProviderError('OFFLINE', 'Ağ bağlantısı kurulamadı.', true);
    }
    if (normalized === '__empty__') {
      return [];
    }
    if (normalized === '__single__') {
      return normalizeProviderResults(JAGUAR_FIXTURE.slice(0, 1), 1);
    }
    if (normalized === '__few__') {
      return normalizeProviderResults(
        [JAGUAR_FIXTURE[0]!, JAGUAR_FIXTURE[4]!, JAGUAR_FIXTURE[11]!],
        3,
      );
    }

    if (normalized.includes('jaguar')) {
      return normalizeProviderResults(JAGUAR_FIXTURE, options.maxResults ?? 20);
    }

    return buildSyntheticTopicResults(query);
  }

  public testConnection(): Promise<{ status: ConnectionStatus; latencyMs: number }> {
    return Promise.resolve({
      status: this.configured ? 'ok' : 'unavailable',
      latencyMs: this.configured ? 5 : 0,
    });
  }
}

function delayWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new SearchProviderError('CANCELLED', 'Arama isteği iptal edildi.', false));
      return;
    }

    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new SearchProviderError('CANCELLED', 'Arama isteği iptal edildi.', false));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface DeterministicTestAdapterOptions {
  dailyLimit?: number;
  cacheTtlMs?: number;
  now?: () => number;
  artificialDelayMs?: number;
}

export function createDeterministicTestEngine(
  options: DeterministicTestAdapterOptions = {},
): ContextEngine {
  let seq = 0;
  const fixtureProvider = new DeterministicFixtureSearchProvider({
    id: 'brave',
    configured: true,
    ...(options.artificialDelayMs !== undefined
      ? { artificialDelayMs: options.artificialDelayMs }
      : {}),
  });

  const chain = new SearchProviderChain([fixtureProvider]);
  const clustering = new FallbackClusteringOrchestrator({
    preferredMode: 'tfidf',
    tfidf: new TfIdfContextClusterer(),
  });

  const cache = new QueryCache({
    ...(options.cacheTtlMs !== undefined ? { ttlMs: options.cacheTtlMs } : {}),
    ...(options.now !== undefined ? { now: options.now } : {}),
  });

  const quota = new DailyQuotaTracker({
    dailyLimit: options.dailyLimit ?? 500,
    ...(options.now !== undefined ? { now: options.now } : {}),
  });

  const engineOptions: ContextEngineOptions = {
    searchProviders: chain,
    clustering,
    cache,
    quota,
    similarity: new CrossLinkSimilarityEngine(),
    idGenerator: (prefix: string) => {
      seq += 1;
      return `${prefix}_test_${seq}`;
    },
    ...(options.now !== undefined ? { now: options.now } : {}),
  };

  return new ContextEngine(engineOptions);
}
