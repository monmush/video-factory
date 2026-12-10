import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import { AppShell } from "./components/app-shell";
import { api } from "./lib/api";
import { scriptsSearch } from "./lib/scripts-route";
import { stagingSearch } from "./lib/staging-route";
import { videosSearch } from "./lib/videos-route";
import { AssetsPage } from "./screens/assets";
import { HomePage } from "./screens/home";
import { NotFound } from "./screens/not-found";
import { SeriesPage } from "./screens/series";
import {
  DownloadPage,
  ScriptsPage,
  SessionLayout,
  StagingPage,
  VideosPage,
} from "./screens/session";
import { SettingsPage } from "./screens/settings";

const rootRoute = createRootRoute({ component: AppShell, notFoundComponent: NotFound });

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomePage });

const seriesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/series/$seriesId",
  component: SeriesPage,
});

const retiredSeriesNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/series/new",
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});

const sessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sessions/$sessionId",
  component: SessionLayout,
});

const sessionIndexRoute = createRoute({
  getParentRoute: () => sessionRoute,
  path: "/",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/sessions/$sessionId/scripts", params });
  },
});

const scriptsRoute = createRoute({
  getParentRoute: () => sessionRoute,
  path: "scripts",
  validateSearch: scriptsSearch,
  component: ScriptsPage,
});

const stagingRoute = createRoute({
  getParentRoute: () => sessionRoute,
  path: "staging",
  validateSearch: stagingSearch,
  component: StagingPage,
});

const videosRoute = createRoute({
  getParentRoute: () => sessionRoute,
  path: "videos",
  validateSearch: videosSearch,
  component: VideosPage,
});

const downloadRoute = createRoute({
  getParentRoute: () => sessionRoute,
  path: "download",
  validateSearch: videosSearch,
  component: DownloadPage,
});

const retiredSessionSettingsRoute = createRoute({
  getParentRoute: () => sessionRoute,
  path: "settings",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/sessions/$sessionId/scripts", params });
  },
});

const assetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/assets",
  component: AssetsPage,
});

const assetsCategoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/assets/$category",
  component: AssetsPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  retiredSeriesNewRoute,
  seriesRoute,
  sessionRoute.addChildren([
    sessionIndexRoute,
    scriptsRoute,
    stagingRoute,
    videosRoute,
    downloadRoute,
    retiredSessionSettingsRoute,
  ]),
  assetsRoute,
  assetsCategoryRoute,
  settingsRoute,
]);

export const router = createRouter({ routeTree, history: createHashHistory() });

router.subscribe("onResolved", () => {
  const match = router.state.matches.at(-1);
  if (!match) return;
  void api
    .invoke("activity:screen", { route: match.fullPath, params: match.params })
    .catch(() => undefined);
});

api.on(
  "session:show-videos",
  ({ sessionId }) =>
    void router.navigate({ to: "/sessions/$sessionId/videos", params: { sessionId } }),
);

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
