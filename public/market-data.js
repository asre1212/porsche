// Pin related files to one Git commit so updates are applied together.
const repo = "asre1212/porsche";
const cacheKey = "apex-ledger-sale-release-v1";
const timeKey = "apex-ledger-sale-check-v1";
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const rawUrl = (sha, name) =>
  "https://raw.githubusercontent.com/" +
  repo +
  "/" +
  sha +
  "/public/data/" +
  name +
  ".json";
function getStored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function setStored(key, v) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* Local storage may be unavailable. */
  }
}
function validSale(s) {
  return (
    s &&
    ["718", "911"].includes(s.model) &&
    typeof s.trim === "string" &&
    Number.isInteger(s.year) &&
    Number.isFinite(s.price) &&
    s.price > 0 &&
    Number.isFinite(s.miles) &&
    s.miles >= 0 &&
    isoDate.test(s.date) &&
    typeof s.url === "string" &&
    s.url.startsWith("https://")
  );
}
function valid(release) {
  const v = release?.validation;
  return (
    !!v &&
    isoDate.test(v.asOf) &&
    isoDate.test(v.dataThrough) &&
    Array.isArray(release.sales) &&
    release.sales.length === v.records &&
    release.sales.every(validSale) &&
    Number.isFinite(v.fit?.radius) &&
    Number.isFinite(v.fit.mileageSlope) &&
    Number.isFinite(v.fit.yearSlope)
  );
}
export function cachedRelease() {
  try {
    const release = JSON.parse(getStored(cacheKey));
    return valid(release) ? release : null;
  } catch {
    return null;
  }
}
export async function checkMarketUpdate(current, onUpdate) {
  if (!navigator.onLine || Date.now() - Number(getStored(timeKey)) < 86400000)
    return;
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 10000);
  const read = async (url) => {
    const r = await fetch(url, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!r.ok) throw Error("Release unavailable");
    return r.json();
  };
  try {
    const head = await read(
      "https://api.github.com/repos/" + repo + "/commits/main",
    );
    if (!/^[a-f0-9]{40}$/.test(head.sha)) return;
    const validation = await read(rawUrl(head.sha, "validation"));
    if (
      validation?.asOf < current.asOf ||
      validation?.dataThrough < current.dataThrough
    )
      return;
    if (
      validation.records !== current.records ||
      validation.dataThrough !== current.dataThrough ||
      JSON.stringify(validation.fit) !== JSON.stringify(current.fit)
    ) {
      const parts = await Promise.all(
        ["sales718", "sales911"].map((n) => read(rawUrl(head.sha, n))),
      );
      const release = { validation, sales: parts.flat() };
      if (!valid(release)) return;
      setStored(cacheKey, JSON.stringify(release));
      onUpdate(release);
    }
    setStored(timeKey, String(Date.now()));
  } catch {
    /* The existing complete on-device archive remains available. */
  } finally {
    clearTimeout(timer);
  }
}
