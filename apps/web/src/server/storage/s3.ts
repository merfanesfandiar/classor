import { S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { GetObjectCommand } from "@aws-sdk/client-s3";

let instance: S3Client | null = null;

export function getS3Client(): S3Client {
  if (instance) return instance;
  instance = new S3Client({
    endpoint: process.env.S3_ENDPOINT ?? "http://localhost:9000",
    region: process.env.S3_REGION ?? "us-east-1",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY ?? "",
      secretAccessKey: process.env.S3_SECRET_KEY ?? "",
    },
    forcePathStyle: true,
  });
  return instance;
}

export function getBucket(): string {
  return process.env.S3_BUCKET ?? "classor-uploads";
}

/** Short-lived signed URL for audio playback (5 minutes). */
export async function getSignedAudioUrl(storageKey: string): Promise<string> {
  const client = getS3Client();
  return getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: getBucket(), Key: storageKey }),
    {
      expiresIn: 300,
    },
  );
}

export function randomStorageKey(lectureId: string, extension: string): string {
  const random = crypto.randomUUID();
  return `lectures/${lectureId}/${random}.${extension}`;
}
