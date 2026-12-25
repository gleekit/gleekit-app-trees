import { Router, mount, route } from "wallace";
import { db } from "./db";
import { Hub, Mode } from "./hub";
import { Home } from "./views/home";

db.get().then((data) => {
  /*
  The progress spinner is visible until we mount to "app"
  Each route should have its own spinner, but for now we only have one.
  */
  const hub = new Hub(data, db);
  mount("app", Router, {
    routes: [route("", Home, () => hub)],
  });

  /*
  A backgrounded PWA resumes without reloading, so its data may be days old.
  Reload if it changed elsewhere, unless an action is in progress (its save will
  then fail with a conflict and reload instead).
  */
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible") return;
    if (hub.mode === Mode.Normal && (await db.isStale())) {
      window.location.reload();
    }
  });
}).catch((error) => {
  alert(`Could not load your data: ${error.message}`);
});
