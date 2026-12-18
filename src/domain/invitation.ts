// This key is for pilot access only. No blockchain key is generated or accepted.
const algorithm = { name: "ECDSA", namedCurve: "P-256" };
const signing = { name: "ECDSA", hash: "SHA-256" };
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function signInvite(file: string, message: string) {
  const match = /^ZECNB-INVITE-1:([a-zA-Z0-9+/=]{120,260})$/.exec(file.trim());
  if (!match) throw Error("Use a ZECNB invitation file only.");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    bytes(match[1]),
    algorithm,
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    signing,
    key,
    new TextEncoder().encode(message),
  );
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
export async function verifyInvite(
  publicKey: string,
  signature: string,
  message: string,
) {
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      bytes(publicKey),
      algorithm,
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      signing,
      key,
      bytes(signature),
      new TextEncoder().encode(message),
    );
  } catch {
    return false;
  }
}
