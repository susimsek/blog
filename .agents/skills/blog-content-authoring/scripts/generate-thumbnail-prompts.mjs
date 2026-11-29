import fs from 'node:fs/promises';
import path from 'node:path';
import { randomInt } from 'node:crypto';

const ROOT = process.cwd();

// Allow piping into tools like `head` without crashing on EPIPE.
process.stdout.on('error', err => {
  if (err?.code === 'EPIPE') {
    process.exit(0);
  }
});

const readJson = async filePath => JSON.parse(await fs.readFile(filePath, 'utf8'));

const parseArgs = argv => {
  const out = { help: false, theme: 'auto' };
  for (let index = 2; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--help' || raw === '-h') out.help = true;
    if (raw === '--theme') out.theme = argv[index + 1] ?? 'auto';
  }
  return out;
};

const cityTheme = (nameEn, nameTr, en, tr) => ({ name: { en: nameEn, tr: nameTr }, en, tr });

const themes = {
  'forest-temple-city': cityTheme(
    'Forest Temple City',
    'Orman Tapınağı Şehri',
    'ancient temples carved into enormous trees, towering trunks woven through the city columns',
    'devasa agaclarin govdelerine oyulmus antik tapinaklar, sehir sutunlarina dolanan buyuk agaclar',
  ),
  'mystic-flower-forest': cityTheme(
    'Mystic Flower Forest',
    'Gizemli Çiçek Ormanı',
    'a city hidden among exotic flowering trees, vivid blossoms surrounding ancient palace towers',
    'egzotik cicekli agaclar arasina gizlenmis bir sehir, antik saray kulelerini saran canli cicekler',
  ),
  'lightning-forest-realm': cityTheme(
    'Lightning Forest Realm',
    'Şimşek Ormanı Diyarı',
    'a magical forest city revealed by distant lightning, dramatic storm clouds above ancient trees',
    'uzak simseklerle aydinlanan buyulu bir orman sehri, kadim agaclarin uzerinde dramatik firtina bulutlari',
  ),
  'bamboo-forest-realm': cityTheme(
    'Bamboo Forest Realm',
    'Bambu Ormanı Diyarı',
    'a tranquil city surrounded by dense bamboo in every shade of green, slender stalks framing the architecture',
    'yesilin her tonundeki sik bambularla cevrili huzurlu bir sehir, mimariyi cerceveleyen ince bambu govdeleri',
  ),
  'baobab-tree-kingdom': cityTheme(
    'Baobab Tree Kingdom',
    'Baobab Ağaçları Krallığı',
    'monumental columns and palaces rising among gigantic baobab trees beneath a vast open sky',
    'engin bir gokyuzunun altinda dev baobab agaclari arasinda yukselen anitsal sutunlar ve saraylar',
  ),
  'enchanted-mushroom-forest': cityTheme(
    'Enchanted Mushroom Forest',
    'Sihirli Mantarlı Orman',
    'towering luminous mushrooms glowing among ancient columns, a fantastical forest at blue twilight',
    'kadim sutunlar arasinda isik sacan dev mantarlar, mavi alacakaranlikta fantastik bir orman',
  ),
  'mystic-swamp-realm': cityTheme(
    'Mystic Swamp Realm',
    'Gizemli Bataklık Diyarı',
    'a city integrated into misty wetlands, still dark pools, reeds and moss-covered stone arches',
    'sisli sulak alanlarla butunlesmis bir sehir, durgun koyu havuzlar, sazliklar ve yosunlu tas kemerler',
  ),
  'mystic-sunflower-city': cityTheme(
    'Mystic Sunflower City',
    'Gizemli Ayçiçeği Şehri',
    'golden sunflowers surrounding a magical city, bright petals leading toward its monumental columns',
    'buyulu sehri cevreleyen altin sarisi aycicekleri, anitsal sutunlara uzanan parlak cicekler',
  ),
  'lavender-garden-city': cityTheme(
    'Lavender Garden City',
    'Lavanta Bahçesi Şehri',
    'endless violet lavender fields around pale stone columns, a calm horizon in soft evening light',
    'soluk tas sutunlarin cevresinde sonsuz mor lavanta tarlalari, yumusak aksam isiginda sakin ufuk',
  ),
  'mysterious-valleys-city': cityTheme(
    'Mysterious Valleys City',
    'Gizemli Vadiler Şehri',
    'a hidden city built across deep layered valleys, monumental bridges and secret passages between cliffs',
    'derin katmanli vadilere kurulmus gizli bir sehir, kayaliklar arasinda anitsal kopruler ve sakli gecitler',
  ),
  'golden-autumn-realm': cityTheme(
    'Golden Autumn Realm',
    'Altın Sonbahar Diyarı',
    'peaceful avenues covered with crimson, orange and yellow leaves, warm autumn light on ancient stone',
    'kirmizi, turuncu ve sari yapraklarla kapli huzurlu yollar, kadim taslarda sicak sonbahar isigi',
  ),
  'endless-meadow-city': cityTheme(
    'Endless Meadow City',
    'Sonsuz Çayır Şehri',
    'wide green meadows rippling in the wind around a distant city of columns and open courtyards',
    'sutunlu uzak bir sehir ve acik avlularin cevresinde ruzgarda dalgalanan genis yesil cayirlar',
  ),
  'rainbow-valley': cityTheme(
    'Rainbow Valley',
    'Gökkuşağı Vadisi',
    'a fantastical valley with rainbow light refractions across colorful plants, waterfalls and city pools',
    'renkli bitkiler, selaleler ve sehir havuzlarinda gokkusagi yansimalari olusturan fantastik bir vadi',
  ),
  'ice-waterfall-city': cityTheme(
    'Ice Waterfall City',
    'Buz Şelalesi Şehri',
    'a magical city built between frozen waterfalls and ice-covered columns, crisp glacial blue light',
    'donmus selaleler ve buz tutmus sutunlar arasina kurulmus buyulu bir sehir, berrak buzul mavisi isik',
  ),
  'lighthouse-realm': cityTheme(
    'Lighthouse Realm',
    'Deniz Fenerleri Diyarı',
    'lighthouse towers illuminate a concealed coastal city above deep rolling waves and sea mist',
    'deniz feneri kuleleri, derin dalgalar ve deniz sisi uzerindeki gizli kiyi sehrini aydinlatiyor',
  ),
  'crystal-cavern-city': cityTheme(
    'Crystal Cavern City',
    'Kristal Mağaralar Şehri',
    'a subterranean city among glowing crystal caves, faceted mineral light reflected on underground pools',
    'parlayan kristal magaralar arasinda bir yer alti sehri, minerallerin isigi magara havuzlarina yansiyor',
  ),
  'enchanted-waterfall-city': cityTheme(
    'Enchanted Waterfall City',
    'Büyülü Şelale Şehri',
    'a serene city encircled by immense waterfalls, cool spray drifting over lush terraces and turquoise pools',
    'dev selalelerle cevrili sakin bir sehir, yemyesil teraslarin ve turkuaz havuzlarin uzerinde serin su zerrecikleri',
  ),
  'mystic-islands-city': cityTheme(
    'Mystic Islands City',
    'Gizemli Adalar Şehri',
    'a hidden city among floating islands, lush palms, suspended waterfalls and distant cloud layers',
    'yuzer adalar arasinda gizli bir sehir, yemyesil palmiyeler, asili selaleler ve uzak bulut katmanlari',
  ),
  'canyon-kingdom': cityTheme(
    'Canyon Kingdom',
    'Kanyon Krallığı',
    'a mystical city carved into red canyon walls, monumental gateways and layered rust-colored cliffs',
    'kirmizi kanyon duvarlarina oyulmus mistik bir sehir, anitsal kapilar ve katmanli kizil kayaliklar',
  ),
  'snowy-summit-city': cityTheme(
    'Snowy Summit City',
    'Karlı Zirve Şehri',
    'a high mountain city ringed by snow-covered columns and palaces beneath crisp alpine peaks',
    'keskin dag zirvelerinin altinda karli sutunlar ve saraylarla cevrili yuksek dag sehri',
  ),
  'mystic-underwater-city': cityTheme(
    'Mystic Underwater City',
    'Gizemli Denizaltı Şehri',
    'a luminous city beneath deep ocean water, sunbeams through the surface and drifting aquatic plants',
    'derin okyanus sularinin altinda parlayan bir sehir, yuzeyden suzulen gunes isiklari ve deniz bitkileri',
  ),
  'lake-realm-city': cityTheme(
    'Lake Realm City',
    'Göl Diyarı Şehri',
    'a peaceful city surrounded by crystal-clear lakes, mirror reflections and gentle mountain shores',
    'kristal berrakliginda golle cevrili huzurlu bir sehir, ayna yansimalari ve yumusak dag kiyilari',
  ),
  'storm-forest-city': cityTheme(
    'Storm Forest City',
    'Fırtına Ormanı Şehri',
    'a forest city shaped by powerful winds, bent tree canopies, turbulent clouds and rain-swept terraces',
    'guclu ruzgarlarla sekillenen bir orman sehri, egilmis agac taclari, hareketli bulutlar ve yagmur alan teraslar',
  ),
  'mystic-desert-oasis': cityTheme(
    'Mystic Desert Oasis',
    'Gizemli Çöl Vahası',
    'a lush palm oasis at the heart of a vast desert, clear springs and green gardens amid golden dunes',
    'engin colun ortasinda yemyesil palmiye vahasi, altin kumullar arasinda berrak kaynaklar ve bahceler',
  ),
  'dream-forest-city': cityTheme(
    'Dream Forest City',
    'Düşler Ormanı Şehri',
    'a mystical forest city with dim glowing plants, bioluminescent details and a deep indigo night sky',
    'loş isik sacan bitkiler, biyoluminesan ayrintilar ve koyu lacivert gece gokyuzu icindeki mistik orman sehri',
  ),
  'green-paradise-realm': cityTheme(
    'Green Paradise Realm',
    'Yeşil Cennet Diyarı',
    'architecture fully integrated with nature, buildings rising among old trees and abundant green terraces',
    'dogayla butunlesmis mimari, yasli agaclar arasinda yukselen yapilar ve yemyesil teraslar',
  ),
  'eternal-spring-realm': cityTheme(
    'Eternal Spring Realm',
    'Sonsuz Bahar Diyarı',
    'a city in perpetual spring, blossoms across every terrace, fresh foliage and soft bright daylight',
    'her zaman bahar mevsimindeki bir sehir, tum teraslarda cicekler, taze yapraklar ve yumusak parlak gun isigi',
  ),
  'mountain-wildflowers-realm': cityTheme(
    'Mountain Wildflowers Realm',
    'Dağ Çiçekleri Diyarı',
    'a high-altitude city among colorful mountain flowers, steep slopes and distant snow-dusted peaks',
    'renkli dag cicekleri arasinda yuksek rakimli bir sehir, dik yamaçlar ve uzaktaki hafif karli zirveler',
  ),
  'misty-valley-city': cityTheme(
    'Misty Valley City',
    'Sisler Vadisi Şehri',
    'an ancient city veiled in dense valley fog, old columns emerging through mysterious silver mist',
    'yogun vadi sisiyle ortulu antik bir sehir, gizemli gumusi pusun arasindan beliren eski sutunlar',
  ),
  'star-garden-city': cityTheme(
    'Star Garden City',
    'Yıldız Bahçesi Şehri',
    'a celestial garden city at night, softly glowing plants beneath a vast star-filled sky',
    'geceleyin goksel bir bahce sehri, engin yildizli gokyuzunun altinda yumusakca parlayan bitkiler',
  ),
};

const shuffle = items => {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
};

const selectTheme = (index, requestedTheme, shuffledThemeIDs) => {
  const themeID = requestedTheme === 'auto' ? shuffledThemeIDs[index % shuffledThemeIDs.length] : requestedTheme;
  return [themeID, themes[themeID]];
};

const baseStyle = {
  en: [
    'Iram of the Pillars (Irem Sehri), ancient Arab myth-inspired lost city',
    'majestic and mysterious sacred place, timeless, uninhabited (no people)',
    'endless columns and towering palaces, monumental architecture',
    'terraced gardens integrated with nature, clear water channels, reflective pools',
    'cinematic natural lighting suited to the selected environment, volumetric light, atmospheric haze',
    'fantastical realism, ultra-detailed, wide-angle, high dynamic range',
  ].join(', '),
  tr: [
    'Sutunlarin Sehri Irem (Iram of the Pillars), Arap mitlerinden ilham alan kayip kadim sehir',
    'gorkemli ve gizemli kutsal mekan, zamansiz, issiz (insan yok)',
    'sonsuz sutunlar ve yukselen saraylar, anitsal mimari',
    'dogayla butunlesen terasli bahceler, berrak su kanallari, yansitici havuzlar',
    'secili ortama uygun sinematik dogal isik, volumetrik isik, atmosferik pus',
    'fantastik realizm, ultra detay, genis aci, yuksek dinamik aralik',
  ].join(', '),
};

const negative = [
  'people',
  'faces',
  'crowds',
  'text',
  'logos',
  'watermark',
  'lowres',
  'blurry',
  'noise',
  'oversaturated',
  'cartoon',
  'anime',
  'nsfw',
].join(', ');

const main = async () => {
  const args = parseArgs(process.argv);
  if (args.help) {
    process.stdout.write(
      [
        'Usage:',
        `  node .agents/skills/blog-content-authoring/scripts/generate-thumbnail-prompts.mjs [--theme auto|${Object.keys(themes).join('|')}]`,
        '',
        'Notes:',
        `  Randomly assigns one of ${Object.keys(themes).length} Irem City variants per post, without repeats until the pool is exhausted.`,
        '  Use --theme to apply one visual variant to every post in the batch.',
      ].join('\n') + '\n',
    );
    return;
  }

  if (args.theme !== 'auto' && !Object.hasOwn(themes, args.theme)) {
    console.error(`Unknown theme "${args.theme}". Choose: auto, ${Object.keys(themes).join(', ')}.`);
    process.exitCode = 2;
    return;
  }

  const postsEn = await readJson(path.join(ROOT, 'public', 'data', 'posts.en.json'));
  const postsTr = await readJson(path.join(ROOT, 'public', 'data', 'posts.tr.json'));
  const trById = new Map(postsTr.map(p => [p.id, p]));
  const shuffledThemeIDs = shuffle(Object.keys(themes));

  // Output JSONL to stdout: one line per post.
  for (const [index, post] of postsEn.entries()) {
    const tr = trById.get(post.id);
    const [themeID, theme] = selectTheme(index, args.theme, shuffledThemeIDs);

    const payload = {
      id: post.id,
      thumbnailPath: post.thumbnail,
      titles: {
        en: post.title,
        tr: tr?.title ?? null,
      },
      prompt: {
        en: `${baseStyle.en}, ${theme.en}`,
        tr: `${baseStyle.tr}, ${theme.tr}`,
      },
      negative,
      themeName: theme.name,
      recommended: {
        size: '1200x630',
        format: 'webp',
        notes: [
          'Keep composition centered with strong leading lines (pillars/arches).',
          'Keep the lower-right corner visually quiet for the exact official technology logo overlay.',
          'Avoid generated text and logos; composite the official logo after cropping.',
          'Deliver the final as a clean image; convert to 1200x630 WebP for the blog thumbnail.',
        ],
      },
      theme: themeID,
    };

    process.stdout.write(`${JSON.stringify(payload)}\n`);
  }
};

main().catch(err => {
  console.error(err);
  process.exit(1);
});
