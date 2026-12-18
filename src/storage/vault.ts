import { ensure } from "../domain/amount";
const enc = new TextEncoder();
const encode = (a: Uint8Array) => btoa(String.fromCharCode(...a));
const decode = (s: string) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
  ensure(password.length >= 12 && password.length <= 512 && salt.length === 16);
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(plaintext: string, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await key(password, salt),
    enc.encode(plaintext),
  );
  return JSON.stringify([
    encode(salt),
    encode(iv),
    encode(new Uint8Array(data)),
  ]);
}
export async function unlock(box: string, password: string) {
  ensure(box.length <= 32768);
  const [s, v, d] = JSON.parse(box).map(decode);
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: v },
    await key(password, s),
    d,
  );
  return new TextDecoder().decode(data);
}
