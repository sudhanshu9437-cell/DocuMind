import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Signed links stop working after this many seconds. */
export const URL_SECONDS = 5 * 60;

/** Everything of one user, or of one document, is under one prefix so it can be deleted. */
export const userPrefix = (userId: string) => `users/${userId}/`;
export const documentPrefix = (userId: string, documentId: string) =>
  `${userPrefix(userId)}docs/${documentId}/`;
export const pageKey = (prefix: string, page: number) => `${prefix}pages/${page}.webp`;
export const thumbKey = (prefix: string) => `${prefix}thumb.webp`;

export function createStorage(options: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}) {
  const client = new S3Client({
    endpoint: options.endpoint,
    region: options.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
    },
    // The newer automatic checksums are not supported by every S3-compatible service.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = options.bucket;

  return {
    ping: () => client.send(new HeadBucketCommand({ Bucket })),

    /** Creates the bucket and allows uploads from the web app. For local development. */
    async setup(webOrigin: string) {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch {
        await client.send(new CreateBucketCommand({ Bucket }));
      }
      await client.send(
        new PutBucketCorsCommand({
          Bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: [webOrigin],
                AllowedMethods: ["PUT", "GET"],
                AllowedHeaders: ["content-type"],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      );
    },

    /** The link only accepts exactly this file type and size. */
    signUpload: (Key: string, ContentType: string, ContentLength: number) =>
      getSignedUrl(client, new PutObjectCommand({ Bucket, Key, ContentType, ContentLength }), {
        expiresIn: URL_SECONDS,
        signableHeaders: new Set(["host", "content-type", "content-length"]),
      }),

    signDownload: (Key: string, filename?: string, mode: "inline" | "attachment" = "inline") =>
      getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket,
          Key,
          ...(filename && {
            ResponseContentDisposition: `${mode}; filename*=UTF-8''${encodeURIComponent(filename)}`,
          }),
        }),
        { expiresIn: URL_SECONDS },
      ),

    async size(Key: string): Promise<number | null> {
      try {
        return (await client.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength ?? 0;
      } catch (error) {
        if ((error as { name?: string }).name === "NotFound") return null;
        throw error;
      }
    },

    async get(Key: string, bytes?: number): Promise<Uint8Array> {
      const Range = bytes ? `bytes=0-${bytes - 1}` : undefined;
      const object = await client.send(new GetObjectCommand({ Bucket, Key, Range }));
      return object.Body!.transformToByteArray();
    },

    put: async (Key: string, Body: Uint8Array, ContentType: string) => {
      await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
    },

    copy: async (from: string, to: string) => {
      await client.send(
        new CopyObjectCommand({ Bucket, Key: to, CopySource: `${Bucket}/${from}` }),
      );
    },

    async deletePrefix(Prefix: string) {
      if (!/^users\/[^/]+\//.test(Prefix)) throw new Error("Refusing to delete a wide prefix");
      for (;;) {
        const { Contents = [] } = await client.send(new ListObjectsV2Command({ Bucket, Prefix }));
        if (Contents.length === 0) return;
        const { Errors = [] } = await client.send(
          new DeleteObjectsCommand({
            Bucket,
            Delete: { Objects: Contents.map((o) => ({ Key: o.Key! })), Quiet: true },
          }),
        );
        if (Errors.length > 0) throw new Error(`Could not delete ${Errors.length} files`);
      }
    },

    close: () => client.destroy(),
  };
}
export type Storage = ReturnType<typeof createStorage>;

export const storageOptions = (env: {
  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_BUCKET: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
}) => ({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  bucket: env.S3_BUCKET,
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
});
