import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  IMAGE_SENTINEL_CLOSE,
  IMAGE_SENTINEL_OPEN,
  ImageRegistry,
  NatlangImage,
  asImageValue,
  hasImageSentinel,
  imageDisplayText,
  imageFromBytes,
  imageSentinel,
  imageSentinelIds,
  isImageValue,
  sniffImageHeader,
  supportsImages,
} from '../dist/native/image.js';
import { encodeMessages, neuraleseRef, neuraleseRefSentinel, textToParts } from '../dist/native/neuralese.js';
import { NativeToolAgent, inputsListing, renderValue } from '../dist/native/agent.js';
import { cutText, literalFits } from '../dist/native/cutoff.js';
import { TypeEnv, parseType } from '../dist/native/types.js';
import { coerce, dump } from '../dist/native/values.js';
import { Folder } from '../dist/native/scoped-fs.js';
import { session as open } from './support/natlang.mjs';

/** Minimal valid PNG header (24+ bytes) with given width & height. */
function makePng(width, height, seed = 0) {
  const buf = new Uint8Array(32);
  // PNG signature
  buf.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 0);
  // IHDR length = 13
  buf.set([0x00, 0x00, 0x00, 0x0D], 8);
  // 'IHDR'
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  // width & height (uint32 BE)
  buf[16] = (width >>> 24) & 0xFF; buf[17] = (width >>> 16) & 0xFF; buf[18] = (width >>> 8) & 0xFF; buf[19] = width & 0xFF;
  buf[20] = (height >>> 24) & 0xFF; buf[21] = (height >>> 16) & 0xFF; buf[22] = (height >>> 8) & 0xFF; buf[23] = height & 0xFF;
  buf[24] = 8; // bit depth
  buf[25] = 2; // color type RGB
  buf[31] = seed & 0xFF;
  return buf;
}

/** Minimal JPEG with APP0 + SOF0 marker carrying width & height. */
function makeJpeg(width, height) {
  return new Uint8Array([
    0xFF, 0xD8, // SOI
    0xFF, 0xE0, 0x00, 0x06, 0x4A, 0x46, 0x49, 0x46, // APP0 (length 6)
    0xFF, 0xC0, 0x00, 0x0B, // SOF0 (length 11)
    0x08, // precision
    (height >>> 8) & 0xFF, height & 0xFF,
    (width >>> 8) & 0xFF, width & 0xFF,
    0x03, 0x01, 0x11, 0x00,
    0xFF, 0xD9, // EOI
  ]);
}

/** Minimal GIF89a header with width & height (uint16 LE). */
function makeGif(width, height) {
  return new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    width & 0xFF, (width >>> 8) & 0xFF,
    height & 0xFF, (height >>> 8) & 0xFF,
    0x80, 0x00, 0x00, 0x3B,
  ]);
}

/** Minimal WebP headers for VP8 (lossy), VP8L (lossless), and VP8X (extended). */
function makeWebpVp8(width, height) {
  const buf = new Uint8Array(32);
  buf.set([0x52, 0x49, 0x46, 0x46, 24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0); // RIFF....WEBP
  buf.set([0x56, 0x50, 0x38, 0x20, 12, 0, 0, 0], 12); // 'VP8 '
  buf.set([0x00, 0x00, 0x00, 0x9D, 0x01, 0x2A], 20); // frame tag + keyframe start code
  buf[26] = width & 0xFF; buf[27] = (width >>> 8) & 0x3F;
  buf[28] = height & 0xFF; buf[29] = (height >>> 8) & 0x3F;
  return buf;
}

function makeWebpVp8L(width, height) {
  const buf = new Uint8Array(28);
  buf.set([0x52, 0x49, 0x46, 0x46, 20, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0);
  buf.set([0x56, 0x50, 0x38, 0x4C, 8, 0, 0, 0], 12); // 'VP8L'
  buf[20] = 0x2F; // signature
  const w = width - 1, h = height - 1;
  const bits = (w & 0x3FFF) | ((h & 0x3FFF) << 14);
  buf[21] = bits & 0xFF;
  buf[22] = (bits >>> 8) & 0xFF;
  buf[23] = (bits >>> 16) & 0xFF;
  buf[24] = (bits >>> 24) & 0xFF;
  return buf;
}

function makeWebpVp8X(width, height) {
  const buf = new Uint8Array(30);
  buf.set([0x52, 0x49, 0x46, 0x46, 22, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 0);
  buf.set([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0], 12); // 'VP8X'
  const w = width - 1, h = height - 1;
  buf[24] = w & 0xFF; buf[25] = (w >>> 8) & 0xFF; buf[26] = (w >>> 16) & 0xFF;
  buf[27] = h & 0xFF; buf[28] = (h >>> 8) & 0xFF; buf[29] = (h >>> 16) & 0xFF;
  return buf;
}

test('pure-JS header sniffer parses PNG, JPEG, GIF, and WebP (VP8/VP8L/VP8X) MIME and dimensions', () => {
  assert.deepEqual(sniffImageHeader(makePng(640, 480)), { mimeType: 'image/png', width: 640, height: 480 });
  assert.deepEqual(sniffImageHeader(makeJpeg(1920, 1080)), { mimeType: 'image/jpeg', width: 1920, height: 1080 });
  assert.deepEqual(sniffImageHeader(makeGif(320, 200)), { mimeType: 'image/gif', width: 320, height: 200 });
  assert.deepEqual(sniffImageHeader(makeWebpVp8(512, 256)), { mimeType: 'image/webp', width: 512, height: 256 });
  assert.deepEqual(sniffImageHeader(makeWebpVp8L(800, 600)), { mimeType: 'image/webp', width: 800, height: 600 });
  assert.deepEqual(sniffImageHeader(makeWebpVp8X(4096, 2160)), { mimeType: 'image/webp', width: 4096, height: 2160 });
  assert.equal(sniffImageHeader(new Uint8Array([1, 2, 3, 4])), undefined);

  const img = imageFromBytes(makePng(512, 256));
  assert.equal(img.mimeType, 'image/png');
  assert.equal(img.width, 512);
  assert.equal(img.height, 256);
  assert.equal(img.byteLength, 32);
  assert.match(img.id, /^nzi1_[a-z2-7]{52}$/);
  assert.ok(img.toDataUrl().startsWith('data:image/png;base64,'));
});

test('Image type coerces NatlangImage and cross-realm portable { $image } values without prototype mismatch', () => {
  const env = new TypeEnv();
  const imageType = parseType('Image');
  const png = makePng(128, 64);

  // Direct NatlangImage
  const direct = coerce(imageFromBytes(png), imageType, env);
  assert.ok(direct instanceof NatlangImage);
  assert.equal(direct.width, 128);
  assert.equal(direct.height, 64);

  // Portable { $image } created in a separate node:vm realm with a cross-realm Uint8Array
  const vmPortable = runInNewContext('({ $image: { mimeType: "image/png", bytes: new Uint8Array(src) } })', { src: Array.from(png) });
  assert.equal(isImageValue(vmPortable), true);
  const coerced = coerce(vmPortable, imageType, env);
  assert.ok(coerced instanceof NatlangImage);
  assert.ok(coerced.bytes instanceof Uint8Array);
  assert.equal(coerced.width, 128);
  assert.equal(coerced.height, 64);
  assert.equal(coerced.id, direct.id);

  // dump() never serializes raw byte arrays
  const dumped = dump(coerced);
  assert.deepEqual(dumped, {
    $image: { id: coerced.id, mimeType: 'image/png', byteLength: 32, width: 128, height: 64 },
  });
});

test('binary JS inspection in eval: .bytes, .width, .height, slicing, imageFromBytes, FileHandle.readImage, and child lambda handoff', async () => {
  const png = makePng(300, 150, 7);
  const img = imageFromBytes(png);
  const folder = new Folder({ 'photo.png': png }, 'write');
  let childReceived;

  const { session } = open({
    type: '(img: Image) => { width: number; height: number; magic0: number; copiedId: string; fileWidth: number; childMime: string }',
    instructions: 'Inspect the binary image, write and re-read it, and pass it to a child function.',
    subtype: 'directory-reducer',
    args: { img },
  }, {
    agent: child => {
      childReceived = child.lam.args.pic;
      child.lam.return = `${childReceived.mimeType}:${childReceived.width}x${childReceived.height}`;
    },
  });
  session.lam.projectTransaction = await folder.beginTransaction();

  // Opening inputsListing shows compact inline image sentinel (not raw byte array)
  const listing = inputsListing(session);
  assert.match(listing, /^img: Image = \uE004nzi1_[a-z2-7]{52}\uE005$/);
  assert.deepEqual(imageSentinelIds(listing), [img.id]);

  const result = await session.applyAsync('eval', {
    code: `
      const header = img.bytes.slice(0, 8);
      const copy = imageFromBytes(img.bytes);
      await folder.file('out.png').writeBytes(img.bytes);
      const loaded = await folder.file('out.png').readImage();
      const child = nl<(pic: Image) => string>\`Describe the image.\`;
      const desc = await child(loaded);
      ({
        width: img.width ?? 0,
        height: img.height ?? 0,
        magic0: header[0]!,
        copiedId: copy.id,
        fileWidth: loaded.width ?? 0,
        childMime: desc,
      });
    `,
  });
  assert.equal(result.kind, 'ok', result.text);
  assert.deepEqual(result.value, {
    width: 300,
    height: 150,
    magic0: 0x89,
    copiedId: img.id,
    fileWidth: 300,
    childMime: 'image/png:300x150',
  });
  assert.ok(childReceived instanceof NatlangImage);
  assert.equal(childReceived.id, img.id);
  // Stored local in eval shows inline sentinel for copy & loaded
  assert.ok(hasImageSentinel(result.text), `expected inline image sentinel in Stored local: ${result.text}`);
  assert.match(result.text, /local copy = \uE004nzi1_[a-z2-7]{52}\uE005/);
});

test('arrays and records of Images stay inline in scope listings and Stored local without truncating on sentinel length', async () => {
  const imgs = Array.from({ length: 6 }, (_, i) => imageFromBytes(makePng(100 + i, 50 + i, i + 1)));

  assert.equal(literalFits(imgs, 300), true);
  assert.equal(literalFits({ page: imgs[0], title: 'Cover' }, 300), true);

  const shownArray = renderValue(imgs, { holder: 'pages', budget: 80 });
  assert.doesNotMatch(shownArray, /<<cut off:/, shownArray);
  assert.deepEqual(imageSentinelIds(shownArray), imgs.map(i => i.id));

  const shownRecord = renderValue({ page: imgs[0], next: imgs[1] }, { holder: 'spread', budget: 80 });
  assert.doesNotMatch(shownRecord, /<<cut off:/, shownRecord);
  assert.deepEqual(imageSentinelIds(shownRecord), [imgs[0].id, imgs[1].id]);

  // Stored local in live eval keeps all 6 images inline in an array and record
  const { session } = open({
    type: '(imgs: Image[]) => number',
    instructions: 'Count pages.',
    args: { imgs },
  });
  const res = await session.applyAsync('eval', {
    code: `
      const gallery = [...imgs];
      const spread = { first: imgs[0]!, last: imgs[5]! };
      gallery.length;
    `,
  });
  assert.equal(res.kind, 'ok', res.text);
  assert.doesNotMatch(res.text, /cut off: \d+ of 6 items/, res.text);
  const storedIds = imageSentinelIds(res.text);
  for (const img of imgs) assert.ok(storedIds.includes(img.id), `expected ${img.id} inline in Stored local`);
});

test('encodeMessages and textToParts expand inline image sentinels inside code listings into exact text + image_url parts', () => {
  const registry = new ImageRegistry();
  const img1 = imageFromBytes(makePng(64, 32, 1));
  const img2 = imageFromBytes(makeJpeg(128, 96));
  const softRef = neuraleseRef('Neuralese<string>', `nzs1_${'a'.repeat(52)}`);

  const codeListing = `const img: Image = ${imageSentinel(img1, registry)};\nconst pair = [${imageSentinel(img1, registry)}, ${imageSentinel(img2, registry)}];\nconst mixed = { note: ${neuraleseRefSentinel(softRef)}, page: ${imageSentinel(img2, registry)} };`;

  const parts = textToParts(codeListing, { images: registry });
  assert.equal(parts[0].type, 'text');
  assert.equal(parts[0].text, 'const img: Image = ');
  assert.deepEqual(parts[1], { type: 'image_url', image_url: { url: img1.toDataUrl() } });
  assert.equal(parts[2].type, 'text');
  assert.equal(parts[2].text, ';\nconst pair = [');
  assert.deepEqual(parts[3], { type: 'image_url', image_url: { url: img1.toDataUrl() } });
  assert.equal(parts[4].type, 'text');
  assert.equal(parts[4].text, ', ');
  assert.deepEqual(parts[5], { type: 'image_url', image_url: { url: img2.toDataUrl() } });
  assert.equal(parts[6].type, 'text');
  assert.equal(parts[6].text, '];\nconst mixed = { note: ');
  assert.deepEqual(parts[7], { type: 'native_state', id: softRef.$neuralese.id });
  assert.equal(parts[8].type, 'text');
  assert.equal(parts[8].text, ', page: ');
  assert.deepEqual(parts[9], { type: 'image_url', image_url: { url: img2.toDataUrl() } });
  assert.equal(parts[10].type, 'text');
  assert.equal(parts[10].text, ' };');

  const encoded = encodeMessages([{ role: 'user', content: codeListing }], { images: registry });
  assert.equal(encoded.images, 4);
  assert.equal(encoded.blocks, 1);
  assert.deepEqual(encoded.messages[0].content, parts);

  // NATLANG_INLINE_IMAGES=0 opts out and renders crisp plain-text summary instead of image_url parts
  process.env.NATLANG_INLINE_IMAGES = '0';
  try {
    const plainListing = `const img: Image = ${imageSentinel(img1, registry)};`;
    const optedOut = encodeMessages([{ role: 'user', content: plainListing }], { images: registry });
    assert.equal(optedOut.images, 0);
    assert.equal(typeof optedOut.messages[0].content, 'string');
    assert.equal(optedOut.messages[0].content, `const img: Image = ${imageDisplayText(img1)};`);
    assert.equal(hasImageSentinel(optedOut.messages[0].content), false);
  } finally {
    delete process.env.NATLANG_INLINE_IMAGES;
  }
});

test('console.log and JSON.stringify sanitize Image values in eval, with NATLANG_RAW_IMAGE_DISPLAY=1 opt-out', async () => {
  const img = imageFromBytes(makePng(512, 256, 9));
  const { session } = open({
    type: '(img: Image) => string',
    instructions: 'Log the image.',
    args: { img },
  });

  const clean = await session.applyAsync('eval', {
    code: `
      console.log(img);
      console.log({ page: img });
      JSON.stringify({ nested: [img] });
    `,
  });
  assert.equal(clean.kind, 'ok', clean.text);
  assert.match(clean.text, /\[Image image\/png 512x256 \(32 B\): binary image value; visible to you where it was shown, access \.bytes\/\.width\/\.height in eval\]/);
  assert.doesNotMatch(clean.text, /"0":137/, 'must not dump raw byte numbers by default');
  assert.match(clean.value, /\[Image image\/png 512x256 \(32 B\): binary image value/);

  // Opt-out NATLANG_RAW_IMAGE_DISPLAY=1 exposes raw JSON fields
  process.env.NATLANG_RAW_IMAGE_DISPLAY = '1';
  try {
    const raw = await session.applyAsync('eval', {
      code: `
        console.log(img);
        JSON.stringify(img);
      `,
    });
    assert.equal(raw.kind, 'ok', raw.text);
    assert.match(raw.value, /"mimeType":"image\/png"/);
    assert.match(raw.value, /"width":512/);
    assert.match(raw.value, /"0":137/);
  } finally {
    delete process.env.NATLANG_RAW_IMAGE_DISPLAY;
  }
});

test('cutText never splits inside an Image sentinel span', () => {
  const img = imageFromBytes(makePng(256, 128, 3));
  const sentinel = imageSentinel(img);
  const longText = 'a'.repeat(50) + sentinel + 'b'.repeat(50);
  const cut = cutText(longText, {}, 70);
  assert.doesNotMatch(cut, new RegExp(`${IMAGE_SENTINEL_OPEN}[^${IMAGE_SENTINEL_CLOSE}]*<<cut off:`));
  assert.doesNotMatch(cut, new RegExp(`>>[^${IMAGE_SENTINEL_OPEN}]*${IMAGE_SENTINEL_CLOSE}`));
});

test('NativeToolAgent sends image_url parts to vision-capable drivers and degrades cleanly on text-only drivers', async () => {
  const img = imageFromBytes(makePng(400, 300, 5));

  // 1. Vision-capable driver (images: true)
  const seenVision = [];
  const visionDriver = Object.assign(async request => {
    seenVision.push(request);
    return { calls: [['return_result', { status: 'success', value: 'saw-image' }]] };
  }, { images: true });
  assert.equal(supportsImages(visionDriver), true);

  const { session: visionSession } = open({
    type: '(photo: Image) => string',
    instructions: 'Describe the photo.',
    args: { photo: img },
  });
  const visionAgent = new NativeToolAgent(visionDriver);
  await visionAgent.run(visionSession);
  assert.equal(visionSession.lam.return, 'saw-image');
  assert.equal(seenVision.length, 1);
  const toolMsg = seenVision[0].messages.find(m => m.role === 'tool');
  assert.ok(Array.isArray(toolMsg.content), 'vision driver should receive structured content parts');
  const imgParts = toolMsg.content.filter(p => p.type === 'image_url');
  assert.equal(imgParts.length, 1);
  assert.equal(imgParts[0].image_url.url, img.toDataUrl());

  // 2. Text-only driver (no images capability) degrades cleanly to text summary with zero PUA sentinels
  const seenTextOnly = [];
  const textDriver = async request => {
    seenTextOnly.push(request);
    return { calls: [['return_result', { status: 'success', value: 'text-only-ok' }]] };
  };
  assert.equal(supportsImages(textDriver), false);

  const { session: textSession } = open({
    type: '(photo: Image) => string',
    instructions: 'Check the photo.',
    args: { photo: img },
  });
  const textAgent = new NativeToolAgent(textDriver);
  await textAgent.run(textSession);
  assert.equal(textSession.lam.return, 'text-only-ok');
  const textToolMsg = seenTextOnly[0].messages.find(m => m.role === 'tool');
  assert.equal(typeof textToolMsg.content, 'string');
  assert.equal(hasImageSentinel(textToolMsg.content), false);
  assert.match(textToolMsg.content, /\[Image image\/png 400x300 \(32 B\): binary image value; this model backend does not accept inline images/);
});


test('sealed encoding preserves available image payloads and refuses every summary fallback', () => {
  const img = imageFromBytes(makePng(17, 19, 9)), registry = new ImageRegistry();
  const marker = imageSentinel(img, registry);
  const complete = encodeMessages([{ role: 'user', content: marker }], { images: registry, inlineImages: true, requirePayloads: true });
  assert.equal(complete.images, 1);
  assert.equal(complete.messages[0].content[0].image_url.url, img.toDataUrl());
  assert.throws(() => encodeMessages([{ role: 'user', content: marker }],
    { images: registry, inlineImages: false, requirePayloads: true }), /decision-input-unrepresentable.*cannot receive this image payload/);
  const absent = '\uE004nzi1_' + 'b'.repeat(52) + '\uE005';
  assert.throws(() => textToParts(absent, { images: registry, inlineImages: true, requirePayloads: true }),
    /decision-input-unrepresentable.*payload is unavailable/);
  const history = [{ role: 'assistant', tool_calls: [{ function: { name: 'eval', arguments: JSON.stringify({ code: marker }) } }] }];
  assert.throws(() => encodeMessages(history, { images: registry, inlineImages: true, toolCallPartArrays: false, requirePayloads: true }),
    /decision-input-unrepresentable.*captured tool-call argument/);
  const native = encodeMessages(history, { images: registry, inlineImages: true, toolCallPartArrays: true, requirePayloads: true });
  assert.equal(native.images, 1);
});

test('a finite image argument reaches a capable scorer and refuses an incapable scorer before dispatch', async () => {
  const img = imageFromBytes(makePng(18, 20, 10));
  for (const images of [true, false]) {
    const seen = [];
    const { session } = open({ type: '(photo: Image) => boolean', instructions: 'Judge the photo.', args: { photo: img } });
    session.lam.readout = 'instant';
    const driver = Object.assign(async () => { throw Error('finite image decision must not generate'); },
      { images, decide: async request => { seen.push(request); return { log_probs: [-0.1, -3] }; } });
    const run = () => new NativeToolAgent(driver).run(session);
    if (!images) {
      await assert.rejects(run, /decision-input-unrepresentable/);
      assert.equal(seen.length, 0);
    } else {
      await run();
      assert.equal(seen.length, 1);
      const parts = seen[0].messages.flatMap(message => Array.isArray(message.content) ? message.content : []);
      assert.ok(parts.some(part => part.type === 'image_url' && part.image_url.url === img.toDataUrl()));
    }
  }
});

test('a finite image capture cannot silently degrade in a string-only tool-argument layout', async () => {
  const img = imageFromBytes(makePng(19, 21, 11));
  const { session } = open({ type: '() => boolean', instructions: 'Judge the captured photo.' });
  session.lam.readout = 'instant';
  session.lam.captures = { photo: { name: 'photo', type: 'Image', mutable: false, get: () => img } };
  let scores = 0;
  const driver = Object.assign(async () => { throw Error('must not generate'); }, { images: true,
    decide: async () => { scores++; return { log_probs: [-0.1, -3] }; } });
  await assert.rejects(() => new NativeToolAgent(driver).run(session), /decision-input-unrepresentable.*captured tool-call argument/);
  assert.equal(scores, 0);
});


test('sealed images preserve constructor metadata and complete portable values from another realm', async () => {
  const image = imageFromBytes(makePng(23, 29, 13));
  const portable = runInNewContext('({ $image: { mimeType: "image/png", bytes: new Uint8Array(src) } })', { src: Array.from(image.bytes) });
  const branded = runInNewContext('const image = Object.create(null); for (const key of Reflect.ownKeys(source)) Object.defineProperty(image, key, Object.getOwnPropertyDescriptor(source, key)); image;', { source: image });
  for (const value of [image, portable, branded]) {
    const { session } = open({ type: '(photo: unknown) => boolean', instructions: 'Judge the complete photo.', args: { photo: 'placeholder' } });
    session.lam.args.photo = value;
    session.lam.readout = 'instant';
    const seen = [];
    const driver = Object.assign(async () => { throw Error('must not generate'); }, { images: true,
      decide: async request => { seen.push(request); return { log_probs: [-0.1, -3] }; } });
    await new NativeToolAgent(driver).run(session);
    assert.equal(seen.length, 1);
    const parts = seen[0].messages.flatMap(message => Array.isArray(message.content) ? message.content : []);
    assert.ok(parts.some(part => part.type === 'image_url' && part.image_url.url === image.toDataUrl()));
  }
});
