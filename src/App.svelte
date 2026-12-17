<script lang="ts">
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import {
    rememberAppearance,
    savedAppearance,
    type Appearance,
  } from "./lib/appearance";
  import { hold, listenForBack } from "./lib/back.svelte";
  import FavoriteList from "./lib/FavoriteList.svelte";
  import MainNav, { TAB_NAMES, type Tab } from "./lib/MainNav.svelte";
  import {
    answeredAtMs,
    nearby,
    route as fetchRoute,
    routes,
    stations,
  } from "./lib/api";
  import type {
    CommandError,
    DirectionKey,
    FailureKind,
    ListedRoute,
    ListedStation,
    Nearby,
    Point,
    PoleId,
    Priority,
    Route,
    RouteFavorite,
    RouteStop,
    Station,
    StopId,
  } from "./lib/bindings/ipc";
  import {
    fallbackCentre,
    locate,
    metresBetween,
    rememberCentre,
    type Ask,
    type Rider,
  } from "./lib/location";
  import MapView, {
    type Layout,
    type Opened,
    type PickedStop,
    type Theme,
  } from "./lib/MapView.svelte";
  import { SavedFavorites, type Notice } from "./lib/favorites.svelte";
  import { Listed } from "./lib/listed.svelte";
  import { LiveAnswer, type Kept } from "./lib/liveAnswer.svelte";
  import { LiveTimetable } from "./lib/liveTimetable.svelte";
  import { drawnRoute, liveRouteMap } from "./lib/liveRouteMap.svelte";
  import LocationDialog from "./lib/LocationDialog.svelte";
  import { LocationRequest } from "./lib/locationRequest.svelte";
  import NearbyList from "./lib/NearbyList.svelte";
  import { isAndroid, isIos } from "./lib/platform";
  import { poll, type Poller } from "./lib/poll";
  import RouteHead from "./lib/RouteHead.svelte";
  import TimetableHead from "./lib/TimetableHead.svelte";
  import TimetableView, {
    type OpenedTimetable,
  } from "./lib/TimetableView.svelte";
  import Report, { ReportForm } from "./lib/Report.svelte";
  import RouteView, {
    ROUTE_REFRESH_MS,
    type RouteTarget,
  } from "./lib/RouteView.svelte";
  import { rememberRoute } from "./lib/recent";
  import RoutePills from "./lib/RoutePills.svelte";
  import type { RouteMap } from "./lib/routeMap";
  import SearchResults from "./lib/SearchResults.svelte";
  import SkeletonRows from "./lib/SkeletonRows.svelte";
  import Settings from "./lib/Settings.svelte";
  import Sheet, { type Stop } from "./lib/Sheet.svelte";
  import StationHead from "./lib/StationHead.svelte";
  import StationView from "./lib/StationView.svelte";
  import ViewHead from "./lib/ViewHead.svelte";
  import {
    boardingOf,
    follow,
    followedBus,
    forgetWait,
    isWaitingAt,
    NOT_FOLLOWING,
    rememberWait,
    savedWait,
    type Wait,
  } from "./lib/wait";
  import WaitCard from "./lib/WaitCard.svelte";
  import WaitHead from "./lib/WaitHead.svelte";
  import WaitStops from "./lib/WaitStops.svelte";

  const DESKTOP_PANEL_PX = 400;
  const DESKTOP_MAP_MIN_PX = 560;
  const DESKTOP_MIN_WIDTH_PX = DESKTOP_PANEL_PX + DESKTOP_MAP_MIN_PX;
  const NEARBY_REFRESH_MS = 60_000;
  const PAN_TO_OFFER_SEARCH_M = 300;
  const FIRST_NEARBY_RADIUS_M = 300;

  let innerWidth = $state(window.innerWidth);
  let sheetHeight = $state(0);
  let sheetStop = $state<Stop>("half");
  let panel = $state<HTMLElement>();
  let sheetList = $state<HTMLElement>();
  let station = $state<Station | null>(null);
  let stationUpdatedAt = $state(0);
  let pole = $state<PoleId | null>(null);
  let route = $state<RouteTarget | null>(null);
  let routeLive = $state.raw(new LiveAnswer<Route>());
  let routeTimetable = $state.raw(new LiveTimetable());
  let pickedStop = $state<PickedStop | null>(null);
  let rowBus = $state.raw<RouteMap | null>(null);
  const layout: Layout = $derived(
    innerWidth >= DESKTOP_MIN_WIDTH_PX ? "desktop" : "phone",
  );
  const osLight = new MediaQuery("(prefers-color-scheme: light)");
  let appearance = $state<Appearance>(savedAppearance());
  const theme: Theme = $derived.by(() => {
    if (appearance !== "system") return appearance;
    return osLight.current ? "light" : "dark";
  });

  function chooseAppearance(choice: Appearance): void {
    appearance = choice;
    rememberAppearance(choice);
  }

  $effect.pre(() => {
    document.documentElement.dataset.theme = theme;
  });

  const start = fallbackCentre();
  let rider: Rider = $state({ kind: "none" });
  let searched: Point = $state(start);
  let focus: Point = $state(start);
  let mapCentre: Point = $state(start);
  let found: Nearby | null = $state(null);
  let error: CommandError | null = $state(null);
  let updatedAt = $state(0);
  let nearbyInFlight = $state(0);
  let openStation: StopId | null = $state(null);
  const keptStations = new Listed<ListedStation>();
  let query = $state("");
  const listedRoutes = new Listed<ListedRoute>();
  const listedStations = new Listed<ListedStation>();
  let routeNoQuery = $state("");
  let searchInput = $state<HTMLInputElement>();
  type Search = { picked: boolean };
  type Tool =
    { kind: "none" } | { kind: "settings" } | { kind: "report"; from: string };
  let searching = $state<Search | null>(null);
  let tool = $state<Tool>({ kind: "none" });
  const reportForm = new ReportForm();
  let waitStopsOpen = $state(false);
  let timetable = $state.raw<OpenedTimetable | null>(null);
  const backTo = $derived.by(() => {
    if (searching) return "搜尋結果";
    return tabName;
  });

  const launchWait = savedWait();
  if (!launchWait) forgetWait();
  let wait = $state<Wait | null>(launchWait);
  let waitLive = $state.raw(new LiveAnswer<Route>());
  let tab = $state<Tab | null>(launchWait ? "wait" : null);
  const boarding = $derived(
    wait && waitLive.answer ? boardingOf(waitLive.answer, wait) : null,
  );
  let followedBefore = NOT_FOLLOWING;
  const following = $derived.by(() => {
    followedBefore = boarding
      ? follow({ boarding, before: followedBefore })
      : NOT_FOLLOWING;
    return followedBefore;
  });
  const waitMap = liveRouteMap(() => {
    if (!wait) return null;
    const bus = followedBus(following);
    return {
      group: wait.routeGroup,
      direction: boarding?.direction ?? null,
      here: wait.stopId,
      vehicles: bus ? [bus] : [],
      elapsedS: waitLive.elapsedS,
    };
  });
  const routeMap = liveRouteMap(() =>
    route ? drawnRoute({ target: route, live: routeLive }) : null,
  );
  const saved = new SavedFavorites(() => route?.routeGroup ?? null);
  const tabName = $derived(TAB_NAMES[tab ?? "nearby"]);

  let nearbyPoller: Poller | undefined;
  let pendingLocate: Ask | null = "ifNew";

  async function refresh(
    priority: Priority,
    isLatest: () => boolean,
    failureOf: (err: unknown) => CommandError,
    left: AbortSignal,
  ): Promise<FailureKind | null> {
    nearbyInFlight += 1;
    try {
      if (pendingLocate) {
        await locatePending();
        if (!isLatest()) return null;
      }
      const at = untrack(() => searched);
      const result = await nearby(at, priority, left);
      if (!isLatest()) return null;
      found = result;
      updatedAt = answeredAtMs(result);
      error = null;
      return null;
    } catch (err) {
      const failure = failureOf(err);
      if (isLatest()) error = failure;
      return failure.kind;
    } finally {
      nearbyInFlight -= 1;
    }
  }

  function place(next: Rider): void {
    rider = next;
    if (next.kind !== "found") return;
    searched = next.at;
    focus = next.at;
  }

  function placeFix(next: Rider): void {
    place(next);
    if (next.kind === "found") nearbyPoller?.now();
  }

  function locateAgain(): void {
    pendingLocate = "now";
    nearbyPoller?.now();
  }

  const locationRequest = new LocationRequest();

  async function goToRider(): Promise<void> {
    rider = await locate("ifNew");
    if (rider.kind === "found" || rider.kind === "coarse") focus = rider.at;
  }

  function searchArea(): void {
    searched = mapCentre;
    nearbyPoller?.now();
  }

  type Under = { sheet: Stop; scrollTop: number };
  const SCREEN_NAMES = [
    "station",
    "route",
    "timetable",
    "search",
    "settings",
    "report",
    "waitStops",
    "pickedStop",
  ] as const;
  type Screen = (typeof SCREEN_NAMES)[number];
  const SCREENS: Record<Screen, { isOpen: () => boolean; clear: () => void }> =
    {
      station: { isOpen: () => openStation !== null, clear: clearStation },
      route: { isOpen: () => route !== null, clear: clearRoute },
      timetable: { isOpen: () => timetable !== null, clear: clearTimetable },
      search: { isOpen: () => searching !== null, clear: clearSearch },
      settings: {
        isOpen: () => tool.kind === "settings",
        clear: () => clearTool("settings"),
      },
      report: {
        isOpen: () => tool.kind === "report",
        clear: () => {
          clearTool("report");
          reportForm.leave();
        },
      },
      waitStops: { isOpen: () => waitStopsOpen, clear: clearWaitStops },
      pickedStop: {
        isOpen: () => pickedStop !== null,
        clear: () => (pickedStop = null),
      },
    };
  let unders: { screen: Screen; under: Under }[] = [];

  function scroller(): HTMLElement | undefined {
    return layout === "desktop" ? panel : sheetList;
  }

  function snapshot(): Under {
    return { sheet: sheetStop, scrollTop: scroller()?.scrollTop ?? 0 };
  }

  async function restore(under: Under): Promise<void> {
    sheetStop = under.sheet;
    await tick();
    const list = scroller();
    if (list) list.scrollTop = under.scrollTop;
  }

  function cover(screen: Screen, under: Under = snapshot()): void {
    if (unders.some((u) => u.screen === screen)) return;
    unders.push({ screen, under });
  }

  function leave(screen: Screen): Under | null {
    const found = unders.find((u) => u.screen === screen);
    unders = unders.filter((u) => u !== found);
    SCREENS[screen].clear();
    return found?.under ?? null;
  }

  function close(screen: Screen): void {
    const under = leave(screen);
    if (under) void restore(under);
  }

  function holdWhileOpen(screen: Screen): void {
    const isOpen = $derived(SCREENS[screen].isOpen());
    $effect(() => {
      if (isOpen) return hold(() => close(screen));
    });
  }

  function openStationAt(id: StopId): void {
    cover("station");
    openStation = id;
    station = null;
    stationUpdatedAt = 0;
    pole = null;
    rowBus = null;
    sheetStop = "station";
  }

  function clearStation(): void {
    openStation = null;
    station = null;
    stationUpdatedAt = 0;
    pole = null;
    rowBus = null;
  }

  function openRoute(target: RouteTarget): void {
    rememberRoute(target.routeGroup);
    cover("route");
    route = target;
    routeLive = new LiveAnswer<Route>();
    routeTimetable = new LiveTimetable();
    leave("pickedStop");
    void restore({ sheet: "half", scrollTop: 0 });
  }

  function openListedRoute({
    routeGroup,
    routeId,
    routeNo,
  }: Pick<RouteTarget, "routeGroup" | "routeId" | "routeNo">): void {
    openRoute({ routeGroup, routeId, routeNo, backTo });
  }

  function openTimetable(opened: OpenedTimetable): void {
    cover("timetable");
    timetable = opened;
    void restore({ sheet: "full", scrollTop: 0 });
  }

  function clearTimetable(): void {
    timetable = null;
  }

  function clearRoute(): void {
    leave("timetable");
    route = null;
    leave("pickedStop");
  }

  function showDirection({ routeId, leg }: DirectionKey): void {
    if (route) route = { ...route, routeId, leg };
  }

  function leaveTool(): Under | null {
    return tool.kind === "none" ? null : leave(tool.kind);
  }

  function clearTool(kind: Tool["kind"]): void {
    if (tool.kind === kind) tool = { kind: "none" };
  }

  function openSettings(): void {
    cover("settings", leaveTool() ?? snapshot());
    tool = { kind: "settings" };
    sheetStop = "full";
  }

  function openReport(): void {
    const from = viewName;
    cover("report", leaveTool() ?? snapshot());
    tool = { kind: "report", from };
    sheetStop = "full";
  }

  function openWaitStops(): void {
    cover("waitStops");
    sheetStop = "half";
    const list = scroller();
    if (list) list.scrollTop = 0;
    waitStopsOpen = true;
  }

  function clearWaitStops(): void {
    waitStopsOpen = false;
    leave("pickedStop");
  }

  function openSearch(): void {
    if (showSearch) return;
    if (searching) {
      leaveTool();
      leave("route");
      leave("station");
      sheetStop = "full";
      return;
    }
    cover("search", leaveTool() ?? snapshot());
    searching = { picked: false };
    sheetStop = "full";
  }

  function clearSearch(): void {
    if (searching) leaveTool();
    if (searching?.picked) {
      leave("route");
      leave("station");
    }
    searching = null;
    query = "";
    searchInput?.blur();
  }

  async function openFromSearch(open: () => void): Promise<void> {
    const underRoute = leave("route");
    const underView = leave("station") ?? underRoute;
    const searchUnder = unders.find((u) => u.screen === "search");
    if (searchUnder && underView) searchUnder.under = underView;
    if (searching) searching = { picked: true };
    await tick();
    open();
  }

  listenForBack();

  for (const screen of SCREEN_NAMES) holdWhileOpen(screen);

  const stationOpen = $derived(openStation !== null);
  const routeOpen = $derived(route !== null);

  const viewOpen = $derived(routeOpen || stationOpen);
  const shownTool = $derived.by(() => {
    if (tool.kind !== "none") return tool.kind;
    if (searching && !(searching.picked && viewOpen)) return "search";
    return "none";
  });
  const showSearch = $derived(shownTool === "search");
  const toolOpen = $derived.by(() => {
    switch (shownTool) {
      case "settings":
      case "report":
        return true;
      case "search":
      case "none":
        return false;
    }
  });
  const sheetHead = $derived.by(() => {
    switch (shownTool) {
      case "settings":
        return settingsHead;
      case "report":
        return reportHead;
      case "search":
        return undefined;
      case "none":
        break;
    }
    if (timetable) return timetableHead;
    if (route) return routeHead;
    if (stationOpen) return stationHead;
    if (tab !== "wait" || !wait) return tabHead;
    return waitStopsOpen ? waitStopsHead : waitHead;
  });
  const toolContent = $derived.by(() => {
    switch (shownTool) {
      case "search":
        return searchContent;
      case "settings":
        return settingsContent;
      case "report":
        return reportContent;
      case "none":
        return null;
    }
  });

  function openStationOverTool(id: StopId): void {
    const under = leaveTool();
    if (searching) searching = { picked: true };
    if (under) cover("station", under);
    openStationAt(id);
  }

  function openStationFromMap(id: StopId): void {
    if (showSearch) void openFromSearch(() => openStationAt(id));
    else if (toolOpen) openStationOverTool(id);
    else openStationAt(id);
  }

  function pickStop({ stopId, position }: RouteStop): void {
    pickedStop = { stopId, position };
    if (sheetStop === "full") sheetStop = "half";
  }

  function search(typed: string): void {
    openSearch();
    query = typed;
  }

  function onSearchKey(e: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (e.key === "Enter" && !e.isComposing) e.currentTarget.blur();
  }

  function routeFavoriteOf(target: RouteTarget, shown: Route): RouteFavorite {
    const { routeGroup, routeNo } = target;
    const routeId = shown.directions[0]?.routeId ?? target.routeId;
    const destinations = shown.directions.map((d) => d.destination);
    return { routeGroup, routeId, routeNo, destinations };
  }

  const savedGroups = $derived(
    [...saved.list.stations, ...saved.list.routes].map((f) => f.routeGroup),
  );

  function showTab(next: Tab): void {
    sheetStop = unders[0]?.under.sheet ?? sheetStop;
    tab = next;
    routeNoQuery = "";
    for (const screen of SCREEN_NAMES) leave(screen);
    const list = scroller();
    if (list) list.scrollTop = 0;
  }

  function waitAt(next: Wait, shown: Kept<Route>): void {
    if (!isWaitingAt(wait, next)) {
      wait = next;
      followedBefore = NOT_FOLLOWING;
      waitLive = new LiveAnswer<Route>(shown);
      rememberWait(next);
    }
    showTab("wait");
  }

  function endWait(): void {
    forgetWait();
    wait = null;
  }

  function onmove(centre: Point): void {
    mapCentre = centre;
    rememberCentre(centre);
  }

  $effect(() => {
    if (tab !== "nearby" || openStation !== null || showSearch || toolOpen)
      return;
    const poller = untrack(() => poll(refresh, NEARBY_REFRESH_MS));
    nearbyPoller = poller;
    return () => {
      nearbyPoller = undefined;
      poller.stop();
    };
  });

  $effect(() => {
    if (!wait || tab !== "wait" || viewOpen || showSearch || toolOpen) return;
    const { routeGroup } = wait;
    return waitLive.start(
      (priority, left) => fetchRoute(routeGroup, priority, left),
      ROUTE_REFRESH_MS,
    );
  });

  $effect(() => {
    let current = true;
    const openOnShownList = async (): Promise<void> => {
      const { stations, routes } = saved.list;
      tab ??=
        stations.length === 0 && routes.length === 0 ? "nearby" : "favorites";
      if (stations.length === 0) return;
      pendingLocate = null;
      const found = await locate("ifNew");
      if (current) placeFix(found);
    };
    const cancelLoad = saved.load(() => void openOnShownList());
    return () => {
      current = false;
      cancelLoad();
    };
  });

  async function locatePending(placing = place): Promise<void> {
    const ask = pendingLocate;
    pendingLocate = null;
    if (ask) placing(await locate(ask));
  }

  $effect(() => {
    function onVisibilityChange(): void {
      if (document.visibilityState === "hidden") pendingLocate = "ifNew";
      else if (tab === "favorites") void locatePending(placeFix);
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  const searchOpen = $derived(searching !== null);
  const routeList = $derived.by(() => {
    if (searchOpen) return "search";
    return tab === "wait" && wait === null ? "pills" : null;
  });

  $effect(() => {
    if (!routeList) return;
    untrack(() => listedRoutes.load(routes));
    return () => listedRoutes.stop();
  });

  $effect(() => {
    if (!searchOpen) return;
    untrack(() => listedStations.load(stations));
    return () => listedStations.stop();
  });

  $effect(() => {
    keptStations.load(stations);
    return () => keptStations.stop();
  });

  const favoriteStations: ListedStation[] = $derived(
    saved.list.stations
      .filter(
        (f, i, all) => all.findIndex((g) => g.station === f.station) === i,
      )
      .map((f) => ({ name: f.stationName, stopId: f.station, at: f.at })),
  );

  const keptNearby = $derived(
    (keptStations.list ?? []).filter(
      (s) =>
        metresBetween({ from: searched, to: s.at }) <= FIRST_NEARBY_RADIUS_M,
    ),
  );

  const waitShown = $derived(
    tab === "wait" && wait !== null && openStation === null,
  );
  const opened: Opened = $derived.by(() => {
    if (route || waitShown) return { kind: "route" };
    if (openStation !== null) return { kind: "station", station };
    return { kind: "none" };
  });

  const rowBusSourceShown = $derived(toolContent === null);
  const mapRoute = $derived.by(() => {
    if (route) return routeMap.current;
    if (waitShown) return waitMap.current;
    return rowBusSourceShown ? rowBus : null;
  });

  const sheetLabel = $derived.by(() => {
    switch (shownTool) {
      case "search":
        return "搜尋";
      case "settings":
        return "設定";
      case "report":
        return "回報問題";
      case "none":
        break;
    }
    if (timetable) return "時刻表";
    if (waitStopsOpen && !viewOpen) return "沿途站牌";
    return route ? `路線 ${route.routeNo}` : tabName;
  });

  const viewName = $derived(
    stationOpen && !route && !showSearch && !toolOpen
      ? (station?.name ?? "站牌")
      : sheetLabel,
  );

  const offerSearchArea = $derived(
    tab === "nearby" &&
      !route &&
      !showSearch &&
      !toolOpen &&
      openStation === null &&
      metresBetween({ from: searched, to: mapCentre }) > PAN_TO_OFFER_SEARCH_M,
  );
</script>

<svelte:window bind:innerWidth />

{#snippet searchBox()}
  <div class="tb-search" class:in-panel={layout === "desktop"}>
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path>
    </svg>
    <input
      type="search"
      aria-label="搜尋路線或站名"
      placeholder="搜尋路線或站名"
      enterkeyhint="search"
      value={query}
      bind:this={searchInput}
      onfocus={openSearch}
      oninput={(e) => search(e.currentTarget.value)}
      onkeydown={onSearchKey}
    />
    {#if searching}
      <button
        class="tb-btn is-text cancel"
        type="button"
        onclick={() => close("search")}
      >
        取消
      </button>
    {:else}
      <button
        class="tb-iconbtn"
        type="button"
        aria-label="設定"
        aria-expanded={tool.kind === "settings"}
        onclick={() =>
          tool.kind === "settings" ? close("settings") : openSettings()}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path
            d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
          ></path>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>
      </button>
    {/if}
  </div>
{/snippet}

{#snippet settingsHead()}
  <ViewHead
    backLabel="返回"
    {layout}
    onback={() => close("settings")}
    title="設定"
  />
{/snippet}

{#snippet reportHead()}
  <ViewHead
    backLabel="返回"
    {layout}
    onback={() => close("report")}
    title="回報問題"
  />
{/snippet}

{#snippet tabHead()}
  <div class="tb-viewhead tab-head">
    <h1 class="heading">{tabName}</h1>
  </div>
{/snippet}

{#snippet waitHead()}
  {#if wait}
    <WaitHead {wait} {layout} />
  {/if}
{/snippet}

{#snippet waitStopsHead()}
  {#if wait}
    {@const { routeNo, stopName } = wait}
    <ViewHead
      backLabel={`回到${tabName}`}
      {layout}
      onback={() => close("waitStops")}
      title="沿途站牌"
      caption={`上車站 ${stopName}`}
    >
      {#snippet lead()}
        <span class="tb-pill">{routeNo}</span>
      {/snippet}
    </ViewHead>
  {/if}
{/snippet}

{#snippet stationHead()}
  <StationHead
    {station}
    {rider}
    {backTo}
    {layout}
    onback={() => close("station")}
  />
{/snippet}

{#snippet routeHead()}
  {#if route}
    {@const target = route}
    <RouteHead
      route={routeLive.answer}
      target={route}
      onselect={showDirection}
      {layout}
      onback={() => close("route")}
      starred={saved.isRouteStarred(target.routeGroup)}
      onstar={(shown) => saved.toggleRouteStar(routeFavoriteOf(target, shown))}
    />
  {/if}
{/snippet}

{#snippet timetableHead()}
  {#if route && timetable}
    <TimetableHead
      routeNo={route.routeNo}
      {timetable}
      {layout}
      onback={() => close("timetable")}
    />
  {/if}
{/snippet}

{#snippet searchContent()}
  <SearchResults
    routes={listedRoutes}
    stations={listedStations}
    {query}
    onroute={(listed) => openFromSearch(() => openListedRoute(listed))}
    onstation={(id) => openFromSearch(() => openStationAt(id))}
    onrecent={search}
  />
{/snippet}

{#snippet settingsContent()}
  {#if layout === "desktop"}
    {@render settingsHead()}
  {/if}
  <Settings {appearance} onchoose={chooseAppearance} />
{/snippet}

{#snippet reportContent()}
  {#if tool.kind === "report"}
    {#if layout === "desktop"}
      {@render reportHead()}
    {/if}
    <Report
      screen={tool.from}
      form={reportForm}
      ondone={() => close("report")}
    />
  {/if}
{/snippet}

{#snippet notice(shown: Notice | null)}
  {#if shown}
    <p class="tb-notice" role="status">
      <span>{shown.text}</span>
      {#if shown.kind === "retry"}
        <button
          class="tb-btn is-text"
          type="button"
          disabled={shown.reading}
          onclick={saved.retryLoad}
        >
          再試一次
        </button>
      {:else}
        <button
          class="tb-iconbtn"
          type="button"
          aria-label="關閉訊息"
          onclick={() => saved.closeNotice(shown)}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18"></path>
            <path d="m6 6 12 12"></path>
          </svg>
        </button>
      {/if}
    </p>
  {/if}
{/snippet}

{#snippet content()}
  {#if toolContent}
    {@render toolContent()}
  {:else if route && timetable}
    {#if layout === "desktop"}
      {@render timetableHead()}
    {/if}
    <TimetableView
      week={routeTimetable}
      group={route.routeGroup}
      routeId={timetable.routeId}
      origin={timetable.origin}
    />
  {:else if route}
    {#if layout === "desktop"}
      {@render routeHead()}
    {/if}
    {@render notice(saved.noticeAt("routeView"))}
    <RouteView
      target={route}
      live={routeLive}
      week={routeTimetable}
      picked={pickedStop?.stopId ?? null}
      onstop={pickStop}
      ontimetable={openTimetable}
      {wait}
      onwait={waitAt}
    />
  {:else}
    {@render notice(saved.noticeAt("favorites"))}
    {#if openStation === null && tab === "favorites"}
      <FavoriteList
        favorites={saved.list}
        {rider}
        onopen={openStationAt}
        onroute={({ routeGroup, routeId, leg, routeNo, stopId }) =>
          openRoute({
            routeGroup,
            routeId,
            leg,
            routeNo,
            backTo,
            fromStop: stopId,
          })}
        onremove={saved.removeLost}
        onopenroute={openListedRoute}
        onremoveroute={({ routeGroup }) => saved.unstarRoute(routeGroup)}
        isRouteStarred={saved.isRouteStarred}
        isStarred={saved.isStarred}
        onstar={saved.toggleStar}
        onnearby={() => showTab("nearby")}
        bind:bus={rowBus}
      />
    {:else if openStation === null && tab === "nearby"}
      <NearbyList
        {found}
        {error}
        {updatedAt}
        loading={nearbyInFlight > 0}
        {rider}
        onopen={openStationAt}
        onlocate={locateAgain}
        onretry={() => nearbyPoller?.now()}
      />
    {:else if openStation === null && tab === "wait" && wait}
      {#if layout === "desktop"}
        {@render (waitStopsOpen ? waitStopsHead : waitHead)()}
      {/if}
      {#if waitStopsOpen}
        <WaitStops live={waitLive} {boarding} {following} onstop={pickStop} />
      {:else}
        <WaitCard
          {wait}
          live={waitLive}
          {boarding}
          {following}
          onstops={openWaitStops}
          onend={endWait}
        />
      {/if}
    {:else if openStation === null && tab === "wait"}
      <RoutePills
        routes={listedRoutes}
        bind:query={routeNoQuery}
        saved={savedGroups}
        onroute={openListedRoute}
      />
    {:else if openStation === null}
      <SkeletonRows />
    {:else}
      {#if layout === "desktop"}
        {@render stationHead()}
      {/if}
      <StationView
        stopId={openStation}
        onroute={({ routeGroup, routeId, leg, routeNo, stopId }, stationName) =>
          openRoute({
            routeGroup,
            routeId,
            leg,
            routeNo,
            backTo: stationName,
            fromStop: stopId,
          })}
        bind:shown={station}
        bind:updatedAt={stationUpdatedAt}
        bind:selected={pole}
        bind:bus={rowBus}
        isStarred={saved.isStarred}
        onstar={saved.toggleStar}
      />
    {/if}
  {/if}
{/snippet}

<main class="tb-app frame" class:phone={layout === "phone"}>
  {#if layout === "desktop"}
    <aside class="tb-panel panel" aria-label="站牌與路線" bind:this={panel}>
      <div class="search-slot">{@render searchBox()}</div>
      <MainNav {tab} {layout} waiting={wait !== null} onshow={showTab} />
      {@render content()}
    </aside>
  {/if}
  <div class="stage">
    <div class="mapbox">
      <MapView
        {layout}
        {theme}
        coveredBottomPx={layout === "phone" ? sheetHeight : 0}
        poles={route ? [] : (station?.poles ?? [])}
        selected={pole}
        onpick={(id) => (pole = pole === id ? null : id)}
        {focus}
        stations={tab === "favorites"
          ? favoriteStations
          : (found?.stations ?? keptNearby)}
        starred={tab === "favorites"}
        {rider}
        onopen={openStationFromMap}
        {onmove}
        maylocate={isAndroid()
          ? (button) => locationRequest.mayLocate(button)
          : undefined}
        onlocate={isAndroid() || (isIos() && rider.kind === "found")
          ? goToRider
          : undefined}
        onsearch={offerSearchArea ? searchArea : undefined}
        onreport={tool.kind === "report" ? undefined : openReport}
        route={mapRoute}
        open={opened}
        picked={pickedStop}
      />
    </div>
    {#if layout === "phone"}
      <div class="tb-top search-over-map">{@render searchBox()}</div>
      <Sheet
        label={sheetLabel}
        bind:stop={sheetStop}
        bind:height={sheetHeight}
        bind:scroller={sheetList}
        head={sheetHead}
      >
        {@render content()}
      </Sheet>
    {/if}
  </div>
  {#if layout === "phone"}
    <MainNav {tab} {layout} waiting={wait !== null} onshow={showTab} />
  {/if}
  {#if locationRequest.asking}
    <LocationDialog
      need={locationRequest.asking.need}
      returnTo={locationRequest.asking.button}
      onanswer={(go) => locationRequest.answer(go)}
    />
  {/if}
</main>

<style>
  .frame {
    position: relative;
    display: flex;
    height: 100vh;
    overflow: hidden;
  }
  .panel {
    position: relative;
    z-index: 1;
    flex: none;
    width: var(--panel-width);
    overflow-y: auto;
  }
  .phone {
    flex-direction: column;
  }
  .stage {
    position: relative;
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .mapbox {
    position: relative;
    isolation: isolate;
    flex: 1;
  }
  .tab-head {
    padding: 0 var(--space-4) var(--space-2);
  }
  .tab-head h1 {
    margin: 0;
  }
  .search-slot {
    padding: var(--space-4);
  }
  .in-panel {
    box-shadow: none;
    border: 1px solid var(--line-strong);
  }
  :global(.tb-search input:focus-visible) {
    outline: none;
  }
  .tb-search:has(.tb-iconbtn:focus) {
    outline: none;
  }
  :global(.tb-search input::-webkit-search-cancel-button) {
    appearance: none;
  }
  .tb-search .tb-btn.cancel {
    min-height: var(--target-min);
  }
  .search-over-map {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
  }
</style>
