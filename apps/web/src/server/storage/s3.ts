import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
  S3Client,
  type CompletedPart,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { getEnv } from "@/env";

let internalClient: S3Client | null = null;
let publicClient: S3Client | null = null;

function buildClient(endpoint: string): S3Client {
  const env = getEnv();
  return new S3Client({
    endpoint,
    region: env.S3_REGION,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
    forcePathStyle: true,
  });
}

/** Client for server-to-storage operations on the private network. */
export function getS3Client(): S3Client {
  internalClient ??= buildClient(getEnv().S3_ENDPOINT);
  return internalClient;
}

/**
 * Client used only to sign URLs handed to browsers. The SigV4 signature binds
 * the host header, so signing must use the same origin the browser will hit.
 */
function getPublicS3Client(): S3Client {
  publicClient ??= buildClient(getEnv().S3_PUBLIC_ENDPOINT);
  return publicClient;
}

export function getBucket(): string {
  return getEnv().S3_BUCKET;
}

/** Short-lived signed URL for browser audio playback. Ownership is checked by the route. */
export async function getSignedAudioUrl(storageKey: string): Promise<string> {
  return getSignedUrl(
    getPublicS3Client(),
    new GetObjectCommand({ Bucket: getBucket(), Key: storageKey }),
    { expiresIn: getEnv().AUDIO_URL_TTL_SECONDS },
  );
}

/** Signed URL fetched by the processing worker over the private network. */
export async function getSignedInternalAudioUrl(
  storageKey: string,
  expiresInSeconds = 900,
): Promise<string> {
  return getSignedUrl(
    getS3Client(),
    new GetObjectCommand({ Bucket: getBucket(), Key: storageKey }),
    { expiresIn: expiresInSeconds },
  );
}

export function randomStorageKey(lectureId: string, extension: string): string {
  return `lectures/${lectureId}/${randomUUID()}.${extension}`;
}

export async function createMultipartUpload(
  storageKey: string,
  contentType: string,
): Promise<string> {
  const response = await getS3Client().send(
    new CreateMultipartUploadCommand({
      Bucket: getBucket(),
      Key: storageKey,
      ContentType: contentType,
    }),
  );
  if (!response.UploadId) throw new Error("multipart upload id missing");
  return response.UploadId;
}

export async function signUploadPart(
  storageKey: string,
  uploadId: string,
  partNumber: number,
): Promise<string> {
  return getSignedUrl(
    getPublicS3Client(),
    new UploadPartCommand({
      Bucket: getBucket(),
      Key: storageKey,
      UploadId: uploadId,
      PartNumber: partNumber,
    }),
    { expiresIn: 60 * 60 },
  );
}

export interface UploadedPart {
  partNumber: number;
  etag: string;
  sizeBytes: number;
}

export async function listUploadedParts(
  storageKey: string,
  uploadId: string,
): Promise<UploadedPart[]> {
  const response = await getS3Client().send(
    new ListPartsCommand({
      Bucket: getBucket(),
      Key: storageKey,
      UploadId: uploadId,
    }),
  );
  return (response.Parts ?? []).flatMap((part) => {
    if (
      typeof part.ETag !== "string" ||
      typeof part.PartNumber !== "number" ||
      typeof part.Size !== "number"
    ) {
      return [];
    }
    return [
      {
        partNumber: part.PartNumber,
        etag: part.ETag,
        sizeBytes: part.Size,
      },
    ];
  });
}

export async function completeMultipartUpload(
  storageKey: string,
  uploadId: string,
  parts: CompletedPart[],
): Promise<void> {
  await getS3Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: getBucket(),
      Key: storageKey,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts },
    }),
  );
}

export async function abortMultipartUpload(
  storageKey: string,
  uploadId: string,
): Promise<void> {
  await getS3Client()
    .send(
      new AbortMultipartUploadCommand({
        Bucket: getBucket(),
        Key: storageKey,
        UploadId: uploadId,
      }),
    )
    .catch(() => undefined);
}

/** Stream an object to a temp file so 2 GB lectures never sit in Node memory. */
export async function downloadObjectToFile(
  storageKey: string,
  destination: string,
): Promise<void> {
  const response = await getS3Client().send(
    new GetObjectCommand({ Bucket: getBucket(), Key: storageKey }),
  );
  if (!response.Body) throw new Error("object body missing");
  // The SDK returns a Node Readable in the Node runtime; the union type also
  // includes web streams for edge runtimes, which this server never uses.
  await pipeline(
    response.Body as unknown as Readable,
    createWriteStream(destination),
  );
}

export async function putObject(
  storageKey: string,
  body: Buffer,
  contentType: string,
): Promise<void> {
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: getBucket(),
      Key: storageKey,
      Body: body,
      ContentType: contentType,
    }),
  );
}

export async function deleteObject(storageKey: string): Promise<void> {
  await getS3Client()
    .send(new DeleteObjectCommand({ Bucket: getBucket(), Key: storageKey }))
    .catch(() => undefined);
}
