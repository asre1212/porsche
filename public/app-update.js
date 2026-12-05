// A newly installed worker owns the next navigation. Refresh an existing
// window only after its current task can be saved and resumed.
export function startAutoUpdates(prepareReload) {
  if (!("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  let controller = workers.controller;
  let pending = false;
  let lastActivity = 0;
  let retry;
  let checking = false;
  function resume() {
    clearTimeout(retry);
    if (!pending || document.visibilityState !== "visible") return;
    if (
      Date.now() - lastActivity < 1500 ||
      document.activeElement?.matches(
        "input, select, textarea, [contenteditable=true]",
      ) ||
      !prepareReload()
    ) {
      retry = setTimeout(resume, 1500);
      return;
    }
    pending = false;
    location.reload();
  }
  workers.addEventListener("controllerchange", () => {
    const next = workers.controller;
    if (controller && next && next !== controller) pending = true;
    controller = next;
    resume();
  });
  for (const name of ["pointerdown", "keydown", "input", "scroll"]) {
    document.addEventListener(
      name,
      () => {
        lastActivity = Date.now();
      },
      { passive: true, capture: true },
    );
  }
  workers
    .register("./sw.js", { updateViaCache: "none" })
    .then((registration) => {
      async function check() {
        resume();
        if (
          checking ||
          !navigator.onLine ||
          document.visibilityState !== "visible"
        )
          return;
        checking = true;
        try {
          await registration.update();
        } catch {
          // A failed download leaves the installed release available offline.
        } finally {
          checking = false;
        }
      }
      document.addEventListener("visibilitychange", check);
      window.addEventListener("online", check);
      window.addEventListener("pageshow", check);
      setInterval(check, 15 * 60 * 1000);
      check();
    })
    .catch(() => {});
}
