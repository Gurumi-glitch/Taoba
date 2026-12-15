import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  CommandError,
  Favorites,
  RouteGroup,
  StationFavorite,
} from "./bindings/ipc";
import { deferred } from "./deferred";
import { T105_AT_13209, T105_ROUTE_FAVORITE } from "./favoriteFixtures";
import { SavedFavorites } from "./favorites.svelte";
import type { StarTarget } from "./Star.svelte";

type Answer =
  { kind: "list"; list: Favorites } | { kind: "failure"; failure: unknown };
type Asked = { cmd: string; args: unknown; reply: (answer: Answer) => void };
type Load = { asked: Asked; settled: Promise<void> };

const T105 = T105_ROUTE_FAVORITE.routeGroup;
const ROUTE_101 = "LHY10101";

const T105_ROW: StarTarget = {
  routeGroup: T105,
  routeId: T105,
  stopId: T105_AT_13209.station,
};

const NOT_SAVED: CommandError = { kind: "notSaved", message: "最愛沒有存成功" };
const UNREADABLE: CommandError = {
  kind: "unreadable",
  message: "讀不到最愛的檔案",
};
const UNEXPECTED = "invalid args for command `add_favorite`";
const APP_FAILURE_MESSAGE = "這個 app 出錯了，無法更新";

let asked: Asked[] = [];
let shownRoute: RouteGroup | null = null;
let saved: SavedFavorites;

beforeEach(() => {
  asked = [];
  shownRoute = null;
  mockIPC((cmd, args) => {
    const held = deferred<Answer>();
    asked.push({ cmd, args, reply: held.resolve });
    return held.promise.then((answer) => {
      if (answer.kind === "failure") throw answer.failure;
      return answer.list;
    });
  });
  saved = new SavedFavorites(() => shownRoute);
});
afterEach(() => {
  clearMocks();
});

function listed(
  revision: number,
  { stations = [], routes = [] }: Partial<Favorites> = {},
): Answer {
  return { kind: "list", list: { stations, routes, revision } };
}

function failed(failure: unknown): Answer {
  return { kind: "failure", failure };
}

function lastAsked(): Asked {
  const last = asked.at(-1);
  if (!last) throw new Error("nothing was asked");
  return last;
}

function sentAfterLoad(): { cmd: string; args: unknown }[] {
  return asked.slice(1).map(({ cmd, args }) => ({ cmd, args }));
}

function startLoad(): Load {
  const settled = deferred();
  saved.load(settled.resolve);
  return { asked: lastAsked(), settled: settled.promise };
}

async function loaded(reply: Answer): Promise<void> {
  const load = startLoad();
  load.asked.reply(reply);
  await load.settled;
}

function starT105Route(): Asked {
  saved.toggleRouteStar(T105_ROUTE_FAVORITE);
  return lastAsked();
}

function starT105Row(): Asked {
  saved.toggleStar(T105_ROW);
  return lastAsked();
}

function removeT105Lost(): Asked {
  saved.removeLost(T105_AT_13209);
  return lastAsked();
}

test("the first load tells once its list shows", async () => {
  let shownWhenTold: StationFavorite[] | null = null;
  saved.load(() => {
    shownWhenTold = saved.list.stations;
  });
  expect(saved.list).toEqual({ stations: [], routes: [] });

  lastAsked().reply(listed(0, { stations: [T105_AT_13209] }));

  await vi.waitFor(() => expect(shownWhenTold).toEqual([T105_AT_13209]));
});

test("the first load answering after a change keeps the change's newer list", async () => {
  const load = startLoad();
  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() =>
    expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]),
  );

  load.asked.reply(listed(0));
  await load.settled;

  expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]);
});

test("a cancelled first load shows none of its list and tells no one", async () => {
  let told = false;
  const cancel = saved.load(() => {
    told = true;
  });
  const load = lastAsked();
  cancel();

  load.reply(listed(5, { stations: [T105_AT_13209] }));
  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));

  await vi.waitFor(() =>
    expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]),
  );
  expect(saved.list.stations).toEqual([]);
  expect(told).toBe(false);
});

test("a cancelled first load shows none of its failure and tells no one", async () => {
  let told = false;
  const cancel = saved.load(() => {
    told = true;
  });
  const load = lastAsked();
  cancel();

  load.reply(failed(UNREADABLE));
  shownRoute = T105;
  starT105Route().reply(failed(NOT_SAVED));

  await vi.waitFor(() =>
    expect(saved.routeViewMessage).toBe(NOT_SAVED.message),
  );
  expect(saved.favoritesMessage).toBeNull();
  expect(told).toBe(false);
});

test("of two changes, the newer revision shows when it answers last", async () => {
  await loaded(listed(0));
  const older = starT105Route();
  const newer = starT105Row();

  older.reply(listed(1));
  await vi.waitFor(() => expect(saved.isRouteStarred(T105)).toBe(false));
  newer.reply(listed(2, { stations: [T105_AT_13209] }));

  await vi.waitFor(() => expect(saved.list.stations).toEqual([T105_AT_13209]));
});

test("of two changes, the older revision answering last is dropped", async () => {
  await loaded(listed(0));
  const older = starT105Route();
  const newer = starT105Row();

  newer.reply(listed(2));
  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(false));
  older.reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() => expect(saved.isRouteStarred(T105)).toBe(false));

  expect(saved.list.routes).toEqual([]);
});

test("a station star shows its new state at once, and the saved one again when its change fails", async () => {
  await loaded(listed(0));

  const add = starT105Row();
  expect(saved.isStarred(T105_ROW)).toBe(true);
  add.reply(failed(NOT_SAVED));

  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(false));
});

test("a station star in flight takes no second tap", async () => {
  await loaded(listed(0));

  starT105Row();
  saved.toggleStar(T105_ROW);

  expect(asked.map((a) => a.cmd)).toEqual(["favorites", "add_favorite"]);
  expect(saved.isStarred(T105_ROW)).toBe(true);
});

test("a route star shows its new state at once, and the saved one again when its change fails", async () => {
  await loaded(listed(0, { routes: [T105_ROUTE_FAVORITE] }));

  const remove = starT105Route();
  expect(saved.isRouteStarred(T105)).toBe(false);
  remove.reply(failed(NOT_SAVED));

  await vi.waitFor(() => expect(saved.isRouteStarred(T105)).toBe(true));
});

test("a route star in flight takes no second tap, nor a removal", async () => {
  await loaded(listed(0));

  starT105Route();
  saved.toggleRouteStar(T105_ROUTE_FAVORITE);
  saved.unstarRoute(T105);

  expect(asked.map((a) => a.cmd)).toEqual(["favorites", "add_route_favorite"]);
  expect(saved.isRouteStarred(T105)).toBe(true);
});

test("a station star on an unsaved row adds the row's Direction", async () => {
  await loaded(listed(0));

  starT105Row();

  expect(sentAfterLoad()).toEqual([
    {
      cmd: "add_favorite",
      args: { stopId: "13209", group: T105, direction: { routeId: T105 } },
    },
  ]);
});

test("a station star on a row saved before its Route split removes the Direction it matched", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const backHalf: StarTarget = { ...T105_ROW, leg: "back" };

  expect(saved.isStarred(backHalf)).toBe(true);
  saved.toggleStar(backHalf);

  expect(sentAfterLoad()).toEqual([
    {
      cmd: "remove_favorite",
      args: { station: "13209", group: T105, directions: [{ routeId: T105 }] },
    },
  ]);
});

test.each([
  {
    state: "unsaved",
    routes: [],
    sent: {
      cmd: "add_route_favorite",
      args: { favorite: T105_ROUTE_FAVORITE },
    },
  },
  {
    state: "saved",
    routes: [T105_ROUTE_FAVORITE],
    sent: { cmd: "remove_route_favorite", args: { group: T105 } },
  },
])("a route star on an $state Route sends $sent.cmd", async (c) => {
  await loaded(listed(0, { routes: c.routes }));

  starT105Route();

  expect(sentAfterLoad()).toEqual([c.sent]);
});

test("unstarring a Route only ever removes it", async () => {
  await loaded(listed(0));

  saved.unstarRoute(T105);

  expect(sentAfterLoad()).toEqual([
    { cmd: "remove_route_favorite", args: { group: T105 } },
  ]);
  expect(saved.isRouteStarred(T105)).toBe(false);
});

test("removing a lost Favorite removes every Direction saved for it, and nothing for one not saved", async () => {
  const both: StationFavorite["directions"] = [
    ...T105_AT_13209.directions,
    {
      routeId: "LHY10502",
      leg: "back",
      stopId: "13209",
      letter: null,
      destination: "桃園區公所",
    },
  ];
  await loaded(
    listed(0, { stations: [{ ...T105_AT_13209, directions: both }] }),
  );

  saved.removeLost({ station: "99999", routeGroup: T105 });
  removeT105Lost();

  expect(sentAfterLoad()).toEqual([
    {
      cmd: "remove_favorite",
      args: {
        station: "13209",
        group: T105,
        directions: [{ routeId: T105 }, { routeId: "LHY10502", leg: "back" }],
      },
    },
  ]);
});

test("a station star's failure shows on 最愛, an unexpected one as the app failure", async () => {
  await loaded(listed(0));

  starT105Row().reply(failed(UNEXPECTED));

  await vi.waitFor(() =>
    expect(saved.favoritesMessage).toBe(APP_FAILURE_MESSAGE),
  );
  expect(saved.routeViewMessage).toBeNull();
});

test.each([
  { shownWhenAnswered: T105, onRouteView: true },
  { shownWhenAnswered: null, onRouteView: false },
  { shownWhenAnswered: ROUTE_101, onRouteView: false },
])(
  "a route star's failure shows on the route view only while that route shows: $shownWhenAnswered",
  async (c) => {
    await loaded(listed(0));
    shownRoute = T105;
    const add = starT105Route();
    shownRoute = c.shownWhenAnswered;

    add.reply(failed(NOT_SAVED));

    const shown = () =>
      c.onRouteView ? saved.routeViewMessage : saved.favoritesMessage;
    const other = () =>
      c.onRouteView ? saved.favoritesMessage : saved.routeViewMessage;
    await vi.waitFor(() => expect(shown()).toBe(NOT_SAVED.message));
    expect(other()).toBeNull();
  },
);

test("of two failures answered out of order, the newer one's message stays", async () => {
  await loaded(
    listed(0, { stations: [T105_AT_13209], routes: [T105_ROUTE_FAVORITE] }),
  );
  const older = starT105Route();
  const newer = starT105Row();

  newer.reply(failed(NOT_SAVED));
  await vi.waitFor(() =>
    expect(saved.favoritesMessage).toBe(NOT_SAVED.message),
  );
  older.reply(failed(UNEXPECTED));
  await vi.waitFor(() => expect(saved.isRouteStarred(T105)).toBe(true));

  expect(saved.favoritesMessage).toBe(NOT_SAVED.message);
});

test("a success answered late does not clear a newer failure", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const older = removeT105Lost();
  const newer = starT105Row();

  newer.reply(failed(NOT_SAVED));
  await vi.waitFor(() =>
    expect(saved.favoritesMessage).toBe(NOT_SAVED.message),
  );
  older.reply(listed(1));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([]));

  expect(saved.favoritesMessage).toBe(NOT_SAVED.message);
});

test("an older failure answered after a newer success still shows", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const older = removeT105Lost();
  const newer = starT105Row();

  newer.reply(listed(1));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([]));
  older.reply(failed(NOT_SAVED));

  await vi.waitFor(() =>
    expect(saved.favoritesMessage).toBe(NOT_SAVED.message),
  );
  expect(saved.list.stations).toEqual([]);
});

test("a newer success clears an older failure", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(true));
  expect(saved.favoritesMessage).toBe(NOT_SAVED.message);

  starT105Row().reply(listed(1));

  await vi.waitFor(() => expect(saved.favoritesMessage).toBeNull());
});

test("a route star's success does not clear a station star's failure on 最愛", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() =>
    expect(saved.favoritesMessage).toBe(NOT_SAVED.message),
  );

  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() =>
    expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]),
  );

  expect(saved.favoritesMessage).toBe(NOT_SAVED.message);
});

test("a failure on the route view does not stop an older 最愛 change from clearing 最愛's failure", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(true));
  const remove = starT105Row();
  shownRoute = T105;
  starT105Route().reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(saved.routeViewMessage).toBe(APP_FAILURE_MESSAGE),
  );

  remove.reply(listed(1));

  await vi.waitFor(() => expect(saved.favoritesMessage).toBeNull());
  expect(saved.routeViewMessage).toBe(APP_FAILURE_MESSAGE);
});

test("leaving a route clears the route view's message", async () => {
  await loaded(listed(0));
  shownRoute = T105;
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() =>
    expect(saved.routeViewMessage).toBe(NOT_SAVED.message),
  );

  saved.leaveRoute();

  expect(saved.routeViewMessage).toBeNull();
});

test("a failed first load shows on 最愛 until a list shows", async () => {
  await loaded(failed(UNREADABLE));
  expect(saved.favoritesMessage).toBe(UNREADABLE.message);

  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));

  await vi.waitFor(() => expect(saved.favoritesMessage).toBeNull());
});

test("a failed first load replaces an earlier change's failure on 最愛", async () => {
  const load = startLoad();
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() =>
    expect(saved.favoritesMessage).toBe(NOT_SAVED.message),
  );

  load.asked.reply(failed(UNREADABLE));
  await load.settled;

  expect(saved.favoritesMessage).toBe(UNREADABLE.message);
});

test("a change failing after a failed first load shows its own message instead", async () => {
  await loaded(failed(UNREADABLE));

  starT105Row().reply(failed(NOT_SAVED));

  await vi.waitFor(() =>
    expect(saved.favoritesMessage).toBe(NOT_SAVED.message),
  );
});
