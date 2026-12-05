// Runs only when the owner invokes their bookmark on an open public listing.
// Read the displayed vehicle section. Do not access storage, cookies or forms.
function captureFinder(destination) {
  if (
    location.origin !== "https://finder.porsche.com" ||
    !/^\/us\/en-us\/details\/(?:[\da-z-]+-)?[\da-z]{6}\/?$/i.test(
      location.pathname,
    )
  ) {
    alert("Open a U.S. Porsche Finder vehicle first.");
    return;
  }
  const root = document.querySelector("main") || document.body;
  const heading = root.querySelector("h1");
  if (!heading || !/Porsche|sold/i.test(heading.innerText)) {
    alert("Wait for the vehicle listing to finish loading.");
    return;
  }
  const content = root.innerText.split(
    /(?:^|\n)Similar Listings\s*(?:\n|$)/i,
  )[0];
  const start = content.indexOf(heading.innerText);
  const text = content.slice(Math.max(0, start), Math.max(0, start) + 40000);
  const payload = new URLSearchParams({
    url: location.origin + location.pathname,
    text,
  });
  location.assign(destination + "#finder-page=" + payload.toString());
}
export function finderBookmark(address) {
  return (
    "javascript:(" +
    captureFinder.toString() +
    ")(" +
    JSON.stringify(address) +
    ");void 0"
  );
}
export function receiveFinderPage(fragment, normalize) {
  if (!fragment.startsWith("#finder-page=") || fragment.length > 500000)
    return null;
  const data = new URLSearchParams(fragment.slice("#finder-page=".length));
  const text = data.get("text");
  if (!text || text.length > 40000) return null;
  return { url: normalize(data.get("url")), text };
}
