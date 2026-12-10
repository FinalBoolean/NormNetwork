import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Private messages are encrypted before they reach the database, using
 * AES-256-GCM from Node's built-in crypto module (no extra packages).
 *
 * - The 256-bit key comes from MESSAGE_ENCRYPTION_KEY and is never stored in
 *   the database, so a leaked database or backup only shows scrambled bytes.
 * - Every message gets its own random 12-byte IV (nonce), so the same text
 *   encrypts to different bytes each time and repeats can't be spotted.
 * - GCM also produces a 16-byte authentication tag. If anyone changes the
 *   stored bytes, decryption fails instead of showing altered text.
 * - The sender and receiver are mixed in as "additional authenticated data",
 *   so a row copied into someone else's conversation fails to decrypt too.
 *
 * This is encryption at rest: the server holds the key so it can show each
 * message to its sender and receiver. It is not end-to-end encryption.
 */

export const ALGORITHM = "aes-256-gcm";
export const KEY_BYTES = 32;
export const IV_BYTES = 12;
export const AUTH_TAG_BYTES = 16;

/** What the messages table stores for each message instead of its text. */
export interface EncryptedMessage {
  iv: Buffer;
  auth_tag: Buffer;
  ciphertext: Buffer;
}

/** Profile IDs of who sent a message and who it was sent to. */
export interface Participants {
  senderId: number;
  receiverId: number;
}

function associatedData({ senderId, receiverId }: Participants) {
  return Buffer.from(`normnetwork:message:v1:${senderId}:${receiverId}`, "utf8");
}

export function encryptMessage(
  key: Buffer,
  text: string,
  participants: Participants,
): EncryptedMessage {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  cipher.setAAD(associatedData(participants));
  const ciphertext = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return { iv, auth_tag: cipher.getAuthTag(), ciphertext };
}

/**
 * Turns a stored message back into text. Throws if the key is wrong, the
 * participants don't match, or any stored byte was changed.
 */
export function decryptMessage(
  key: Buffer,
  message: EncryptedMessage,
  participants: Participants,
): string {
  if (message.iv.length !== IV_BYTES || message.auth_tag.length !== AUTH_TAG_BYTES)
    throw new Error("Malformed encrypted message.");
  const decipher = createDecipheriv(ALGORITHM, key, message.iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAAD(associatedData(participants));
  decipher.setAuthTag(message.auth_tag);
  return Buffer.concat([decipher.update(message.ciphertext), decipher.final()]).toString("utf8");
}

/**
 * Reads a 32-byte key written as base64 (what Render's generateValue and the
 * command in .env.example produce) or as 64 hex characters. Returns null for
 * anything else, including keys that are too short.
 */
export function parseKey(raw: string): Buffer | null {
  const value = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
  if (/^[A-Za-z0-9+/_-]{43}=?$/.test(value)) {
    const key = Buffer.from(value, "base64");
    return key.length === KEY_BYTES ? key : null;
  }
  return null;
}

// Lets `npm run dev` and `npm test` work without any setup. It's public (it's
// in this file), so production never uses it.
const DEVELOPMENT_KEY = createHash("sha256")
  .update("normnetwork development-only message key")
  .digest();

/**
 * The key for encrypting messages, or null when messages must stay off:
 * production without a valid MESSAGE_ENCRYPTION_KEY. Outside production a
 * missing key falls back to the development key.
 */
export function loadMessageKey(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = env.MESSAGE_ENCRYPTION_KEY;
  if (raw?.trim()) {
    const key = parseKey(raw);
    if (!key)
      console.error(
        "MESSAGE_ENCRYPTION_KEY must be 32 random bytes written as base64 or hex. Private messages are off until it's fixed.",
      );
    return key;
  }
  if (env.NODE_ENV === "production") {
    console.error("MESSAGE_ENCRYPTION_KEY is not set. Private messages are off.");
    return null;
  }
  return DEVELOPMENT_KEY;
}
