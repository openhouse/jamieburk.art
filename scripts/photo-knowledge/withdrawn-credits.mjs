import { createHash } from "node:crypto";

// Keep the correction effective across prose, graph IDs and imported metadata
// without preserving the withdrawn identity as a searchable person or credit.
const withdrawnByLength = new Map([
  [7, "a416753211bb9f3f36ad2cf02533b4e2f26a90b239aa797786298077411ae8ca"],
  [11, "7e8161ce87d0fe1ea35c7bd6d5efa65b638787e83d14db4d6fd41916522c998a"]
]);

export function hasWithdrawnPhotoCredit(value, signatures = withdrawnByLength) {
  const words = String(value).normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const seen = new Set();
  function matches(word) {
    const expected = signatures.get(word.length);
    if (!expected || seen.has(word)) return false;
    seen.add(word);
    return createHash("sha256").update(word).digest("hex") === expected;
  }
  return words.some((word, i) => matches(word) || (i > 0 && matches(words[i - 1] + word)));
}
