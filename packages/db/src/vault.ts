import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Encrypts ID numbers with a key made from AUTH_SECRET. Each value is tied to its owner and
 * document, so it cannot be moved to another row. After changing AUTH_SECRET old numbers can no
 * longer be read, and documents must be read again.
 */
export function createVault(secret: string) {
  const key = Buffer.from(hkdfSync("sha256", secret, "", "documind id numbers v1", 32));
  type Place = { userId: string; documentId: string };
  const context = ({ userId, documentId }: Place) => Buffer.from(`${userId}:${documentId}`);

  return {
    seal(value: string, place: Place): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(context(place));
      const text = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64");
    },
    /** Null if it was sealed with another key, or for another document. */
    open(sealed: string, place: Place): string | null {
      try {
        const bytes = Buffer.from(sealed, "base64");
        const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12))
          .setAAD(context(place))
          .setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString();
      } catch {
        return null;
      }
    },
  };
}
export type Vault = ReturnType<typeof createVault>;
