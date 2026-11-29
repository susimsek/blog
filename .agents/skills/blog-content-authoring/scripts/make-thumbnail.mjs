import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import sharp from 'sharp';

const parseArgs = argv => {
  const args = { in: null, out: null, logos: [], quality: 82, logoSize: 110, logoInset: 50, logoGap: 16 };
  for (let i = 2; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key?.startsWith('--')) continue;
    if (key === '--in') args.in = value;
    if (key === '--out') args.out = value;
    if (key === '--logo' && value) args.logos.push(value);
    if (key === '--quality') args.quality = Number(value);
    if (key === '--logo-size') args.logoSize = Number(value);
    if (key === '--logo-inset') args.logoInset = Number(value);
    if (key === '--logo-gap') args.logoGap = Number(value);
  }
  return args;
};

const usage = () => {
  // Keep it short: this is a CLI helper.
  console.log(
    [
      'Usage:',
      '  node skills/blog-content-authoring/scripts/make-thumbnail.mjs --in <source> --out public/images/<slug>-thumbnail.webp [--logo <svg> ...]',
      '',
      'Options:',
      '  --quality <number>   WebP quality (default: 82)',
      '  --logo <path>        Official logo composited at the lower right; repeat for a logo group',
      '  --logo-size <pixels> Logo box size (default: 110)',
      '  --logo-inset <pixels> Right/bottom inset (default: 50)',
      '  --logo-gap <pixels>  Gap between logos (default: 16)',
    ].join('\n'),
  );
};

const main = async () => {
  const args = parseArgs(process.argv);
  if (!args.in || !args.out) {
    usage();
    process.exit(2);
  }

  if (!Number.isFinite(args.quality) || args.quality < 1 || args.quality > 100) {
    console.error('Invalid --quality. Use a number between 1 and 100.');
    process.exit(2);
  }

  if (
    !Number.isFinite(args.logoSize) ||
    args.logoSize < 1 ||
    !Number.isFinite(args.logoInset) ||
    args.logoInset < 0 ||
    !Number.isFinite(args.logoGap) ||
    args.logoGap < 0
  ) {
    console.error('Invalid logo dimensions. Use a positive size and non-negative insets and gaps.');
    process.exit(2);
  }

  const inputPath = path.resolve(args.in);
  const outputPath = path.resolve(args.out);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  const image = sharp(inputPath).resize(1200, 630, { fit: 'cover', position: 'attention' });
  if (args.logos.length > 0) {
    const groupWidth = args.logos.length * args.logoSize + (args.logos.length - 1) * args.logoGap;
    if (groupWidth + args.logoInset > 1200 || args.logoSize + args.logoInset > 630) {
      throw new Error('Logo group exceeds the thumbnail dimensions.');
    }

    const groupLeft = 1200 - groupWidth - args.logoInset;
    const logoLayers = await Promise.all(
      args.logos.map(async (logoPath, index) => ({
        input: await sharp(path.resolve(logoPath))
          .resize(args.logoSize, args.logoSize, {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          })
          .png()
          .toBuffer(),
        left: groupLeft + index * (args.logoSize + args.logoGap),
        top: 630 - args.logoSize - args.logoInset,
      })),
    );
    image.composite(logoLayers);
  }

  await image.webp({ quality: args.quality }).toFile(outputPath);

  console.log(`OK: ${outputPath}`);
};

main().catch(err => {
  console.error(err);
  process.exit(1);
});
