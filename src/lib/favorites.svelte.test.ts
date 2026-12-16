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
import {
  SavedFavorites,
  type ClosableNotice,
  type NoticePlace,
} from "./favorites.svelte";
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

const T105_ROW_AT_13210: StarTarget = { ...T105_ROW, stopId: "13210" };

const T105_BACK_AT_13209: StationFavorite["directions"][number] = {
  routeId: "LHY10502",
  leg: "back",
  stopId: "13209",
  letter: null,
  destination: "桃園區公所",
};

const T105_BOTH_WAYS_AT_13209: StationFavorite = {
  ...T105_AT_13209,
  directions: [...T105_AT_13209.directions, T105_BACK_AT_13209],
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

function shownOn(place: NoticePlace): string | null {
  return saved.noticeAt(place)?.text ?? null;
}

function closableOn(place: NoticePlace): ClosableNotice {
  const notice = saved.noticeAt(place);
  if (notice?.kind !== "close") throw new Error(`no × on ${place}`);
  return notice;
}

function everyAnswerSettled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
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

function starT105Row(row: StarTarget = T105_ROW): Asked {
  saved.toggleStar(row);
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

  await vi.waitFor(() => expect(shownOn("routeView")).toBe(NOT_SAVED.message));
  expect(shownOn("favorites")).toBeNull();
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
  await loaded(listed(0, { stations: [T105_BOTH_WAYS_AT_13209] }));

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
    expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE),
  );
  expect(shownOn("routeView")).toBeNull();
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
      c.onRouteView ? shownOn("routeView") : shownOn("favorites");
    const other = () =>
      c.onRouteView ? shownOn("favorites") : shownOn("routeView");
    await vi.waitFor(() => expect(shown()).toBe(NOT_SAVED.message));
    expect(other()).toBeNull();
  },
);

test("of two failures on different targets, the one set last shows, then the other once that clears", async () => {
  await loaded(
    listed(0, { stations: [T105_AT_13209], routes: [T105_ROUTE_FAVORITE] }),
  );
  const older = starT105Route();
  const newer = starT105Row();

  newer.reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  older.reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE),
  );
  starT105Route().reply(listed(1, { stations: [T105_AT_13209] }));

  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
});

test("a removal answered late clears a newer failure to remove the same Direction", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const older = removeT105Lost();
  const newer = starT105Row();

  newer.reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  older.reply(listed(1));

  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());
});

test("removing a lost Favorite clears a star's failure to remove its Direction", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  removeT105Lost().reply(listed(1));

  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());
});

test("a star's failure to remove a Direction a newer removal already took does not show", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const older = starT105Row();
  removeT105Lost().reply(listed(1));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([]));

  older.reply(failed(NOT_SAVED));
  await everyAnswerSettled();

  expect(shownOn("favorites")).toBeNull();
});

test("a star removing a lost Favorite's only Direction clears that Favorite's failure", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  removeT105Lost().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  starT105Row().reply(listed(1));

  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());
});

test("a star removing one of a lost Favorite's two Directions keeps that Favorite's failure", async () => {
  await loaded(listed(0, { stations: [T105_BOTH_WAYS_AT_13209] }));
  removeT105Lost().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  const backOnly = { ...T105_AT_13209, directions: [T105_BACK_AT_13209] };
  starT105Row().reply(listed(1, { stations: [backOnly] }));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([backOnly]));

  expect(shownOn("favorites")).toBe(NOT_SAVED.message);
});

test("a target failing again shows as the failure set last", async () => {
  await loaded(listed(0));
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  starT105Row().reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE),
  );

  starT105Route().reply(failed(NOT_SAVED));

  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
});

test("a success at one Station does not hide an older failure at another", async () => {
  await loaded(listed(0));
  const older = starT105Row(T105_ROW_AT_13210);
  starT105Row().reply(listed(1, { stations: [T105_AT_13209] }));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([T105_AT_13209]));

  older.reply(failed(NOT_SAVED));
  await vi.waitFor(() =>
    expect(saved.isStarred(T105_ROW_AT_13210)).toBe(false),
  );

  expect(shownOn("favorites")).toBe(NOT_SAVED.message);
});

test("an older failure answered after a newer success on the same lost Favorite does not show", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const older = removeT105Lost();
  removeT105Lost().reply(listed(1));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([]));

  older.reply(failed(NOT_SAVED));
  await everyAnswerSettled();

  expect(shownOn("favorites")).toBeNull();
});

test("an older success answered after a newer failure on the same lost Favorite clears it", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const older = removeT105Lost();
  removeT105Lost().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  older.reply(listed(1));

  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());
});

test("an older route star's failure answered after a newer station star's success still shows", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  const older = starT105Route();
  removeT105Lost().reply(listed(1));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([]));

  older.reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(saved.isRouteStarred(T105)).toBe(false));

  expect(shownOn("favorites")).toBe(NOT_SAVED.message);
});

test("an older failure still shows after a newer failure on another target was cleared", async () => {
  await loaded(listed(0));
  const older = starT105Row(T105_ROW_AT_13210);
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());

  older.reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(saved.isStarred(T105_ROW_AT_13210)).toBe(false),
  );

  expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE);
});

test("a Route's failure on 最愛 clears when that Route succeeds on its view", async () => {
  await loaded(listed(0));
  shownRoute = T105;
  const add = starT105Route();
  shownRoute = null;
  add.reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  shownRoute = T105;
  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() =>
    expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]),
  );
  shownRoute = null;

  expect(shownOn("favorites")).toBeNull();
  expect(shownOn("routeView")).toBeNull();
});

test("a Route's failure answered after another Route's failure still shows on its view", async () => {
  const route101 = { ...T105_ROUTE_FAVORITE, routeGroup: ROUTE_101 };
  await loaded(listed(0, { routes: [route101] }));
  shownRoute = T105;
  const add = starT105Route();
  shownRoute = ROUTE_101;
  saved.unstarRoute(ROUTE_101);
  lastAsked().reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(shownOn("routeView")).toBe(APP_FAILURE_MESSAGE),
  );
  shownRoute = T105;

  add.reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(saved.isRouteStarred(T105)).toBe(false));

  expect(shownOn("routeView")).toBe(NOT_SAVED.message);
});

test("a newer success clears an older failure", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(true));
  expect(shownOn("favorites")).toBe(NOT_SAVED.message);

  starT105Row().reply(listed(1));

  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());
});

test("a route star's success does not clear a station star's failure on 最愛", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  const stations = [T105_AT_13209];
  starT105Route().reply(listed(1, { stations, routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() =>
    expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]),
  );

  expect(shownOn("favorites")).toBe(NOT_SAVED.message);
});

test("a station star's success does not clear a route star's failure on 最愛", async () => {
  await loaded(listed(0));
  shownRoute = T105;
  const add = starT105Route();
  shownRoute = null;
  add.reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  starT105Row().reply(listed(1, { stations: [T105_AT_13209] }));
  await vi.waitFor(() => expect(saved.list.stations).toEqual([T105_AT_13209]));

  expect(shownOn("favorites")).toBe(NOT_SAVED.message);
});

test("a failure on the route view does not stop an older 最愛 change from clearing 最愛's failure", async () => {
  await loaded(listed(0, { stations: [T105_AT_13209] }));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(true));
  const remove = starT105Row();
  shownRoute = T105;
  starT105Route().reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(shownOn("routeView")).toBe(APP_FAILURE_MESSAGE),
  );

  remove.reply(listed(1));

  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());
  expect(shownOn("routeView")).toBe(APP_FAILURE_MESSAGE);
});

test("a route star's failure shows on 最愛 while its route does not show, and on its view again when it does", async () => {
  await loaded(listed(0));
  shownRoute = T105;
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("routeView")).toBe(NOT_SAVED.message));
  expect(shownOn("favorites")).toBeNull();

  shownRoute = null;
  expect(shownOn("routeView")).toBeNull();
  expect(shownOn("favorites")).toBe(NOT_SAVED.message);

  shownRoute = T105;
  expect(shownOn("routeView")).toBe(NOT_SAVED.message);
  expect(shownOn("favorites")).toBeNull();
});

test("a failed first load shows on 最愛 until a list shows", async () => {
  await loaded(failed(UNREADABLE));
  expect(shownOn("favorites")).toBe(UNREADABLE.message);

  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));

  await vi.waitFor(() => expect(shownOn("favorites")).toBeNull());
});

test("a failed first load waits on 最愛 behind an earlier change's failure until it is closed", async () => {
  const load = startLoad();
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  load.asked.reply(failed(UNREADABLE));
  await load.settled;

  expect(saved.noticeAt("favorites")).toMatchObject({
    kind: "close",
    text: NOT_SAVED.message,
  });
  saved.closeNotice(closableOn("favorites"));
  expect(saved.noticeAt("favorites")).toEqual({
    kind: "retry",
    text: UNREADABLE.message,
    reading: false,
  });
});

test("a failed 再試一次 does not replace a change's failure on 最愛", async () => {
  await loaded(failed(UNREADABLE));
  saved.retryLoad();
  const read = lastAsked();
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  read.reply(failed(UNREADABLE));
  await everyAnswerSettled();

  expect(saved.noticeAt("favorites")).toMatchObject({
    kind: "close",
    text: NOT_SAVED.message,
  });
});

test("a late failed first load keeps a change's failure on 最愛 while a list shows", async () => {
  const load = startLoad();
  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() =>
    expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]),
  );
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  load.asked.reply(failed(UNREADABLE));
  await load.settled;

  expect(shownOn("favorites")).toBe(NOT_SAVED.message);
});

test("a change's failure shown through a failed first load stays once a list shows", async () => {
  const load = startLoad();
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  load.asked.reply(failed(UNREADABLE));
  await load.settled;
  expect(shownOn("favorites")).toBe(NOT_SAVED.message);

  starT105Route().reply(listed(1, { routes: [T105_ROUTE_FAVORITE] }));

  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
});

test("a change failing after a failed first load shows its own message instead", async () => {
  await loaded(failed(UNREADABLE));

  starT105Row().reply(failed(NOT_SAVED));

  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
});

test("closing 最愛's message hides it and sends nothing", async () => {
  await loaded(listed(0));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  saved.closeNotice(closableOn("favorites"));

  expect(shownOn("favorites")).toBeNull();
  await everyAnswerSettled();
  expect(sentAfterLoad().map(({ cmd }) => cmd)).toEqual(["add_favorite"]);
});

test("closing 最愛's Notice closes every failure on 最愛 with its words", async () => {
  await loaded(listed(0));
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(false));

  saved.closeNotice(closableOn("favorites"));

  expect(shownOn("favorites")).toBeNull();
});

test("closing 最愛's Notice leaves a failure with other words, which shows next", async () => {
  await loaded(listed(0));
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  starT105Row().reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE),
  );

  saved.closeNotice(closableOn("favorites"));

  expect(shownOn("favorites")).toBe(NOT_SAVED.message);
});

test("closing a change's Notice leaves a failed first load, which shows next", async () => {
  await loaded(failed(UNREADABLE));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));

  saved.closeNotice(closableOn("favorites"));

  expect(shownOn("favorites")).toBe(UNREADABLE.message);
});

test("a failure set after 最愛's Notice was drawn stays when that Notice closes", async () => {
  await loaded(listed(0));
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  const drawn = closableOn("favorites");
  starT105Row().reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE),
  );

  saved.closeNotice(drawn);

  expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE);
});

test("a failure set again after its Notice was drawn stays when that Notice closes", async () => {
  await loaded(listed(0));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  const drawn = closableOn("favorites");
  await everyAnswerSettled();
  starT105Row().reply(failed(UNEXPECTED));
  await vi.waitFor(() =>
    expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE),
  );

  saved.closeNotice(drawn);

  expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE);
});

test("a closed failure shows again when its target fails again", async () => {
  await loaded(listed(0));
  starT105Row().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
  saved.closeNotice(closableOn("favorites"));
  await everyAnswerSettled();

  starT105Row().reply(failed(NOT_SAVED));

  await vi.waitFor(() => expect(shownOn("favorites")).toBe(NOT_SAVED.message));
});

test("closing the route view's message hides only that Route's failure", async () => {
  await loaded(listed(0));
  starT105Row().reply(failed(UNEXPECTED));
  shownRoute = T105;
  starT105Route().reply(failed(NOT_SAVED));
  await vi.waitFor(() => expect(shownOn("routeView")).toBe(NOT_SAVED.message));

  saved.closeNotice(closableOn("routeView"));

  expect(shownOn("routeView")).toBeNull();
  shownRoute = null;
  expect(shownOn("favorites")).toBe(APP_FAILURE_MESSAGE);
});

test("a failed first load's Notice offers 再試一次 instead of a ×", async () => {
  await loaded(failed(UNREADABLE));

  expect(saved.noticeAt("favorites")).toEqual({
    kind: "retry",
    text: UNREADABLE.message,
    reading: false,
  });
});

test("再試一次 reads the Favorites again, and its list clears the Notice", async () => {
  await loaded(failed(UNREADABLE));

  saved.retryLoad();
  expect(lastAsked().cmd).toBe("favorites");
  expect(saved.noticeAt("favorites")).toMatchObject({ reading: true });
  lastAsked().reply(listed(0, { stations: [T105_AT_13209] }));

  await vi.waitFor(() => expect(saved.list.stations).toEqual([T105_AT_13209]));
  expect(saved.noticeAt("favorites")).toBeNull();
});

test("再試一次 failing again keeps the Notice, ready to retry", async () => {
  await loaded(failed(UNREADABLE));
  saved.retryLoad();

  lastAsked().reply(failed(UNREADABLE));

  await vi.waitFor(() =>
    expect(saved.noticeAt("favorites")).toEqual({
      kind: "retry",
      text: UNREADABLE.message,
      reading: false,
    }),
  );
});

test("再試一次 takes no second tap while it reads", async () => {
  await loaded(failed(UNREADABLE));

  saved.retryLoad();
  saved.retryLoad();

  expect(sentAfterLoad()).toEqual([{ cmd: "favorites", args: {} }]);
});

test("a read from 再試一次 answered after a newer list keeps the newer list", async () => {
  await loaded(failed(UNREADABLE));
  saved.retryLoad();
  const read = lastAsked();
  starT105Route().reply(listed(2, { routes: [T105_ROUTE_FAVORITE] }));
  await vi.waitFor(() =>
    expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]),
  );

  read.reply(listed(1));
  await everyAnswerSettled();

  expect(saved.list.routes).toEqual([T105_ROUTE_FAVORITE]);
});

test("closing a change's Notice with a failed first load's words leaves that load's 再試一次", async () => {
  await loaded(failed(UNREADABLE));
  starT105Row().reply(failed(UNREADABLE));
  await vi.waitFor(() => expect(saved.isStarred(T105_ROW)).toBe(false));

  saved.closeNotice(closableOn("favorites"));

  expect(saved.noticeAt("favorites")).toMatchObject({
    kind: "retry",
    text: UNREADABLE.message,
  });
});
