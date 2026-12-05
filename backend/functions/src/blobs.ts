import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import sharp from 'sharp';

export interface BlobStore {
  read(key: string): Promise<Buffer>;
  write(key: string, bytes: Buffer, mime: string): Promise<void>;
  /** A short-lived download address for a private file; null where files are served as they are (the emulator). */
  link?(key: string, filename: string): Promise<string | null>;
}

const KEY = /^(?:a\/[a-f0-9]{64}\/(?:m\.png|1024\.webp|256\.webp)|p\/[a-f0-9]{64}\.pdf)$/;
export const PDF_KEY = /^p\/[a-f0-9]{64}\.pdf$/;
const IMMUTABLE = 'public, max-age=31536000, immutable';

/** The emulator's store: files under functions/.blobs, served by the `localBlob` function. */
export class LocalBlobs implements BlobStore {
  constructor(private readonly root: string) {}
  private file(key: string) {
    const path = resolve(this.root, ...key.split('/'));
    if (!KEY.test(key) || !path.startsWith(resolve(this.root) + sep)) throw new Error('Invalid blob key.');
    return path;
  }
  read(key: string) { return readFile(this.file(key)); }
  async write(key: string, bytes: Buffer) {
    const file = this.file(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  async serve(path: string): Promise<{ bytes: Buffer; mime: string; cache: string } | null> {
    const key = decodeURIComponent(path).replace(/^\/+/, '');
    if (!KEY.test(key)) return null;
    const mime = key.endsWith('.png') ? 'image/png' : key.endsWith('.pdf') ? 'application/pdf' : 'image/webp';
    try { return { bytes: await this.read(key), mime, cache: IMMUTABLE }; }
    catch { return null; }
  }
}

export class R2Blobs implements BlobStore {
  private readonly client: S3Client;
  constructor(private readonly bucket: string, endpoint: string, accessKeyId: string, secretAccessKey: string) {
    this.client = new S3Client({ region: 'auto', endpoint, credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' });
  }
  async read(key: string) {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!response.Body) throw new Error('Blob not found.');
    return Buffer.from(await response.Body.transformToByteArray());
  }
  async write(key: string, bytes: Buffer, mime: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: mime, CacheControl: IMMUTABLE }));
  }
  // Print files stay off the public assets Worker; the maker downloads them through a signed address.
  link(key: string, filename: string) {
    const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`;
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition }), { expiresIn: 3600 });
  }
}

/** Stores a picture under the hash of its bytes, so the address is unguessable and never changes. */
export async function storePicture(blobs: BlobStore, png: Buffer): Promise<string> {
  const master = await sharp(png).png().toBuffer();
  const ref = `a/${createHash('sha256').update(master).digest('hex')}`;
  const [medium, thumb] = await Promise.all([1024, 256].map(size =>
    sharp(master).resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer()));
  await Promise.all([blobs.write(`${ref}/m.png`, master, 'image/png'), blobs.write(`${ref}/1024.webp`, medium, 'image/webp'), blobs.write(`${ref}/256.webp`, thumb, 'image/webp')]);
  return ref;
}

export const masterKey = (ref: string) => `${ref}/m.png`;

/** Stores a print PDF under the hash of its bytes. */
export async function storePdf(blobs: BlobStore, pdf: Buffer): Promise<string> {
  const key = `p/${createHash('sha256').update(pdf).digest('hex')}.pdf`;
  await blobs.write(key, pdf, 'application/pdf');
  return key;
}
export const REF = /^a\/[a-f0-9]{64}$/;
