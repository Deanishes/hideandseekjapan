// A line of trivia when the seeker arrives at a station: a well-known fact about its prefecture
// (food, ekiben or a famous sight) and a fact about the station itself, taken from the game data.
import type { GameData, Station } from './data';
import { hashSeed } from './rng';

/** two or three well-known facts per prefecture, in the order of meta.prefs (0 Hokkaido … 46 Okinawa) */
export const PREF_FACTS: string[][] = [
  /* Hokkaido */ ['Ikameshi, squid stuffed with rice, is a classic ekiben from Mori Station.', 'Sapporo hosts the Snow Festival every February.', 'Hokkaido is famous for its dairy: milk, butter and soft-serve ice cream.'],
  /* Aomori */ ['Aomori grows more apples than any other prefecture.', 'Aomori City’s Nebuta Festival parades giant lit-up paper floats every August.', 'Hirosaki Castle is one of Japan’s best-loved cherry blossom spots.'],
  /* Iwate */ ['Morioka is known for wanko soba, small bowls of noodles refilled until you stop.', 'Chūson-ji’s golden hall in Hiraizumi is a UNESCO World Heritage site.'],
  /* Miyagi */ ['Sendai is famous for gyūtan, grilled beef tongue.', 'Matsushima Bay is one of the Three Views of Japan.'],
  /* Akita */ ['Kiritanpo, pounded rice grilled on cedar sticks, is an Akita speciality.', 'The Akita dog breed comes from this prefecture.', 'Namahage, masked demons, visit homes on the Oga Peninsula on New Year’s Eve.'],
  /* Yamagata */ ['Yamagata grows most of Japan’s cherries.', 'Gyūniku Domannaka, a beef-on-rice bento, is a famous ekiben from Yonezawa.', 'Yamadera temple sits at the top of about a thousand stone steps.'],
  /* Fukushima */ ['Ōuchi-juku is an old post town of thatched-roof inns.', 'Kitakata is one of Japan’s best-known ramen towns.', 'Tsuruga Castle stands in Aizu-Wakamatsu.'],
  /* Ibaraki */ ['Mito is famous for nattō, fermented soybeans.', 'Kairakuen in Mito is one of the Three Great Gardens of Japan.'],
  /* Tochigi */ ['Nikkō Tōshō-gū, the shrine of Tokugawa Ieyasu, is a UNESCO World Heritage site.', 'Utsunomiya is known as a gyōza city.'],
  /* Gunma */ ['Tōge no Kamameshi, rice in a clay pot, is a famous ekiben from Yokokawa.', 'The Tomioka Silk Mill is a UNESCO World Heritage site.', 'Kusatsu is one of Japan’s best-known hot spring towns.'],
  /* Saitama */ ['The Railway Museum is in Ōmiya, Saitama.', 'Kawagoe, “Little Edo”, keeps its old wooden bell tower, the Toki no Kane.'],
  /* Chiba */ ['Chiba grows more peanuts than any other prefecture.', 'Naritasan Shinshō-ji is a temple more than a thousand years old.'],
  /* Tokyo */ ['Tokyo Station’s red-brick Marunouchi building opened in 1914.', 'Tsukishima in Tokyo is famous for monjayaki.'],
  /* Kanagawa */ ['Kiyōken’s shūmai bento is a famous ekiben from Yokohama.', 'The Great Buddha of Kamakura has sat in the open air for centuries.', 'Yokohama has Japan’s largest Chinatown.'],
  /* Niigata */ ['Niigata is known for Koshihikari rice and its sake.', 'Sado Island lies off the coast of Niigata.'],
  /* Toyama */ ['Masuzushi, trout sushi pressed in a round box, is Toyama’s classic ekiben.', 'The Tateyama Kurobe Alpine Route passes between walls of snow in spring.'],
  /* Ishikawa */ ['Kanazawa makes almost all of Japan’s gold leaf.', 'Kenroku-en in Kanazawa is one of the Three Great Gardens of Japan.'],
  /* Fukui */ ['Fukui has the Prefectural Dinosaur Museum in Katsuyama, near a major fossil site.', 'Echizen crab is Fukui’s winter delicacy.', 'The Tōjinbō cliffs are on the Fukui coast.'],
  /* Yamanashi */ ['Yamanashi grows more grapes and peaches than any other prefecture.', 'Hōtō, thick noodles in miso stew, is Yamanashi’s comfort food.', 'The Fuji Five Lakes sit on the Yamanashi side of Mount Fuji.'],
  /* Nagano */ ['Matsumoto Castle is one of Japan’s original castles and a National Treasure.', 'Nagano is famous for soba.', 'Snow monkeys bathe in hot springs at Jigokudani.'],
  /* Gifu */ ['The thatched farmhouses of Shirakawa-gō are a UNESCO World Heritage site.', 'Cormorant fishing on the Nagara River has gone on for over a thousand years.'],
  /* Shizuoka */ ['Shizuoka is famous for its green tea fields, many with views of Mount Fuji.', 'Hamamatsu is famous for unagi, grilled eel.'],
  /* Aichi */ ['Nagoya is famous for hitsumabushi (grilled eel on rice) and miso katsu.', 'Nagoya Castle is topped with golden shachihoko.'],
  /* Mie */ ['Ise Grand Shrine is the most sacred Shinto shrine in Japan.', 'Matsusaka beef is one of Japan’s most famous wagyu.'],
  /* Shiga */ ['Lake Biwa is Japan’s largest lake.', 'Hikone Castle is one of Japan’s original castles and a National Treasure.'],
  /* Kyoto */ ['Fushimi Inari Taisha is famous for its thousands of vermilion torii gates.', 'Yatsuhashi, cinnamon rice-flour sweets, are Kyoto’s classic souvenir.'],
  /* Osaka */ ['Osaka is the home of takoyaki.', 'Osaka Castle was first built by Toyotomi Hideyoshi.'],
  /* Hyogo */ ['Himeji Castle was one of Japan’s first UNESCO World Heritage sites.', 'Hippari-dako meshi, octopus rice in a clay pot, is a famous ekiben from Nishi-Akashi.', 'Kobe beef comes from Hyogo.'],
  /* Nara */ ['Tōdai-ji houses a giant bronze Buddha.', 'Deer roam freely in Nara Park.', 'Kakinoha-zushi is sushi wrapped in persimmon leaves.'],
  /* Wakayama */ ['Wakayama grows more ume plums than any other prefecture.', 'Kōyasan is the mountain-top centre of Shingon Buddhism.', 'The Kumano Kodō pilgrimage routes cross the Kii Peninsula.'],
  /* Tottori */ ['The Tottori Sand Dunes are Japan’s best-known dunes.', 'Tottori is the least populous prefecture in Japan.', 'Tottori is known for its nijisseiki pears.'],
  /* Shimane */ ['Izumo Taisha is one of Japan’s oldest and most important shrines.', 'The Iwami Ginzan silver mine is a UNESCO World Heritage site.', 'Matsue Castle is one of Japan’s original castles and a National Treasure.'],
  /* Okayama */ ['Kōraku-en in Okayama is one of the Three Great Gardens of Japan.', 'Okayama is the home of the Momotarō (Peach Boy) folk tale.'],
  /* Hiroshima */ ['The great torii of Itsukushima Shrine seems to float at high tide.', 'Hiroshima-style okonomiyaki is layered with noodles.', 'Hiroshima is Japan’s biggest oyster producer.'],
  /* Yamaguchi */ ['Shimonoseki is famous for fugu, pufferfish.', 'The Kintai Bridge in Iwakuni is a wooden bridge of five arches.'],
  /* Tokushima */ ['The Awa Odori dance festival fills Tokushima every August.', 'Whirlpools churn in the Naruto Strait.'],
  /* Kagawa */ ['Kagawa is the home of sanuki udon.', 'Kagawa is the smallest prefecture by area.', 'Ritsurin Garden is in Takamatsu.'],
  /* Ehime */ ['Ehime is famous for its mikan oranges.', 'Dōgo Onsen in Matsuyama is one of Japan’s oldest hot springs.'],
  /* Kochi */ ['Katsuo no tataki, seared bonito, is Kochi’s signature dish.', 'The Shimanto River is known as Japan’s last clear stream.'],
  /* Fukuoka */ ['Hakata ramen, thin noodles in a rich pork-bone broth, comes from Fukuoka.', 'Mentaiko, spicy cod roe, is a Fukuoka speciality.', 'Dazaifu Tenman-gū is a shrine to the god of learning.'],
  /* Saga */ ['Arita has made porcelain for about 400 years.', 'Yoshinogari is one of Japan’s largest Yayoi-period settlement sites.'],
  /* Nagasaki */ ['Nagasaki champon is a noodle soup loaded with seafood and vegetables.', 'Castella sponge cake came to Japan through Nagasaki.', 'Gunkanjima (Hashima) is an abandoned island off Nagasaki.'],
  /* Kumamoto */ ['Mount Aso has one of the largest volcanic calderas in the world.', 'Kumamoto Castle is one of Japan’s great castles.'],
  /* Oita */ ['Oita has more hot spring sources than any other prefecture.', 'Beppu is famous for its steaming “hells”.'],
  /* Miyazaki */ ['Chicken nanban comes from Miyazaki.', 'Takachiho Gorge is famous for its waterfall and rowing boats.'],
  /* Kagoshima */ ['The Sakurajima volcano smokes across the bay from Kagoshima City.', 'Kagoshima is famous for kurobuta, black pork.', 'Yakushima’s ancient cedar forest is a UNESCO World Heritage site.'],
  /* Okinawa */ ['The Yui Rail monorail is Okinawa’s only railway.', 'Gōyā chanpurū, bitter melon stir-fry, is an Okinawan classic.', 'Shuri Castle was the palace of the Ryūkyū Kingdom.'],
];

export interface Trivia {
  /** "Aomori" */
  pref: string;
  /** a fact about the prefecture */
  fact: string;
  /** a fact about the station, from the game data (may be empty) */
  station: string;
}

interface Extremes { n: number; s: number; e: number; w: number; high: number; busy: Set<number> }
const extremes = new WeakMap<GameData, Extremes>();
function extremesOf(d: GameData): Extremes {
  let x = extremes.get(d);
  if (x) return x;
  const S = d.stations;
  const ids = d.playable;
  const by = (f: (s: Station) => number) => ids.reduce((a, b) => (f(S[b]) > f(S[a]) ? b : a), ids[0]);
  const busy = new Set([...ids].filter((i) => S[i].pax != null).sort((a, b) => (S[b].pax ?? 0) - (S[a].pax ?? 0)).slice(0, 50));
  x = { n: by((s) => s.lat), s: by((s) => -s.lat), e: by((s) => s.lon), w: by((s) => -s.lon), high: by((s) => s.elev), busy };
  extremes.set(d, x);
  return x;
}

/** a fact about the station itself, from the data (lines, operators, elevation, position) */
export function stationFact(d: GameData, id: number): string {
  const s = d.stations[id];
  const x = extremesOf(d);
  if (id === x.n) return 'The northernmost station in the game.';
  if (id === x.s) return 'The southernmost station in the game.';
  if (id === x.e) return 'The easternmost station in the game.';
  if (id === x.w) return 'The westernmost station in the game.';
  if (id === x.high) return `The highest station in the game, about ${Math.round(s.elev).toLocaleString('en')} m above sea level.`;
  if (s.elev >= 500) return `About ${Math.round(s.elev / 10) * 10} m above sea level.`;
  if (x.busy.has(id)) return 'One of the 50 busiest stations in the game by passenger numbers.';
  const lines = [...new Set(s.lines.map((l) => d.lines[l]?.en).filter(Boolean))];
  const ops = [...new Set(s.ops)];
  const shin = s.modes.includes('shinkansen') ? 'A Shinkansen stop. ' : '';
  if (lines.length >= 4) return `${shin}${lines.length} lines meet here${ops.length > 1 ? `, run by ${ops.length} operators` : ''}.`;
  if (shin) return `A Shinkansen stop on the ${lines.filter((l) => /Shinkansen/i.test(l)).slice(0, 2).join(' and ') || 'high-speed line'}.`;
  if (lines.length >= 2) return `Served by the ${lines.slice(0, 2).join(' and ')}${lines.length > 2 ? ` and ${lines.length - 2} more` : ''}.`;
  if (lines.length === 1) return `On the ${lines[0]}${ops[0] ? `, run by ${ops[0]}` : ''}.`;
  return '';
}

/** the trivia shown on arriving at a station (the prefecture fact rotates by station) */
export function triviaFor(d: GameData, id: number): Trivia {
  const s = d.stations[id];
  const facts = PREF_FACTS[s.pref] ?? [];
  return {
    pref: d.meta.prefs[s.pref]?.en ?? '',
    fact: facts.length ? facts[hashSeed('trivia:' + id) % facts.length] : '',
    station: stationFact(d, id),
  };
}
