import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import sharp from 'sharp';

const parseArgs = argv => {
  const args = { dir: 'public/images', threshold: 4, contactSheet: null };
  for (let i = 2; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === '--dir' && value) args.dir = value;
    if (key === '--threshold' && value) args.threshold = Number(value);
    if (key === '--contact-sheet' && value) args.contactSheet = value;
    if (key === '--help') args.help = true;
  }
  return args;
};

const usage = () => {
  console.log(
    [
      'Usage:',
      '  node .agents/skills/blog-content-authoring/scripts/check-thumbnail-similarity.mjs [options]',
      '',
      'Options:',
      '  --dir <path>              Thumbnail directory (default: public/images)',
      '  --threshold <0..64>       Maximum dHash distance to report (default: 4)',
      '  --contact-sheet <path>    Write a labeled contact sheet for visual review',
    ].join('\n'),
  );
};

const makeHash = async filePath => {
  const image = sharp(filePath);
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height) throw new Error(`Missing dimensions: ${filePath}`);

  // The lower-right logo is composited within the final sixth of standard thumbnails.
  const contentWidth = Math.max(1, Math.floor(metadata.width * (5 / 6)));
  const { data } = await image
    .extract({ left: 0, top: 0, width: contentWidth, height: metadata.height })
    .resize(9, 8, { fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = '';
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      bits += data[y * 9 + x] > data[y * 9 + x + 1] ? '1' : '0';
    }
  }
  return BigInt(`0b${bits}`);
};

const hammingDistance = (left, right) => {
  let bits = left ^ right;
  let distance = 0;
  while (bits) {
    distance += 1;
    bits &= bits - 1n;
  }
  return distance;
};

const escapeXml = value =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const writeContactSheet = async (files, outputPath) => {
  const columns = 5;
  const cellWidth = 240;
  const imageHeight = 126;
  const labelHeight = 34;
  const rows = Math.ceil(files.length / columns);
  const layers = [];

  for (let index = 0; index < files.length; index += 1) {
    const filePath = files[index];
    const image = await sharp(filePath)
      .resize(cellWidth, imageHeight, { fit: 'cover' })
      .jpeg({ quality: 82 })
      .toBuffer();
    const label = `${String(index + 1).padStart(2, '0')} ${path.basename(filePath)}`;
    const lineOne = label.slice(0, 43);
    const lineTwo = label.slice(43, 86);
    const labelSvg = Buffer.from(
      `<svg width="${cellWidth}" height="${labelHeight}"><rect width="100%" height="100%" fill="#fff"/><text x="5" y="13" font-family="Arial" font-size="10" fill="#111"><tspan x="5">${escapeXml(lineOne)}</tspan><tspan x="5" y="27">${escapeXml(lineTwo)}</tspan></text></svg>`,
    );
    const left = (index % columns) * cellWidth;
    const top = Math.floor(index / columns) * (imageHeight + labelHeight);
    layers.push({ input: image, left, top }, { input: labelSvg, left, top: top + imageHeight });
  }

  const resolvedOutput = path.resolve(outputPath);
  await fs.mkdir(path.dirname(resolvedOutput), { recursive: true });
  await sharp({
    create: {
      width: columns * cellWidth,
      height: rows * (imageHeight + labelHeight),
      channels: 3,
      background: '#ddd',
    },
  })
    .composite(layers)
    .jpeg({ quality: 88 })
    .toFile(resolvedOutput);
  console.log(`Contact sheet: ${resolvedOutput}`);
};

const main = async () => {
  const args = parseArgs(process.argv);
  if (args.help) return usage();
  if (!Number.isInteger(args.threshold) || args.threshold < 0 || args.threshold > 64) {
    throw new Error('--threshold must be an integer from 0 to 64.');
  }

  const directory = path.resolve(args.dir);
  const files = (await fs.readdir(directory))
    .filter(file => file.endsWith('-thumbnail.webp'))
    .sort()
    .map(file => path.join(directory, file));
  if (files.length === 0) throw new Error(`No *-thumbnail.webp files found in ${directory}`);

  const entries = await Promise.all(files.map(async file => ({ file, hash: await makeHash(file) })));
  const matches = [];
  for (let left = 0; left < entries.length; left += 1) {
    for (let right = left + 1; right < entries.length; right += 1) {
      const distance = hammingDistance(entries[left].hash, entries[right].hash);
      if (distance <= args.threshold) matches.push({ distance, left: entries[left].file, right: entries[right].file });
    }
  }
  matches.sort((left, right) => left.distance - right.distance || left.left.localeCompare(right.left));

  console.log(`Checked ${files.length} thumbnails in ${directory}.`);
  if (matches.length) {
    console.log(`Potentially repeated backgrounds (dHash distance <= ${args.threshold}):`);
    for (const match of matches) {
      console.log(`  ${match.distance}: ${path.basename(match.left)} <> ${path.basename(match.right)}`);
    }
    process.exitCode = 1;
  } else {
    console.log('No high-confidence perceptual matches found. Visually inspect the contact sheet as well.');
  }

  if (args.contactSheet) await writeContactSheet(files, args.contactSheet);
};

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
