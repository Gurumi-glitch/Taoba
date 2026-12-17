import { routeLine } from "./api";
import type {
  Direction,
  Route,
  RouteGroup,
  RouteLine,
  StopId,
  Vehicle,
} from "./bindings/ipc";
import { directionKey, directionOf } from "./direction";
import type { LiveAnswer } from "./liveAnswer.svelte";
import { fetchCommand } from "./poll";
import { routeBuses, routeShape, type MapBus, type RouteMap } from "./routeMap";
import type { RouteTarget } from "./RouteView.svelte";

export type DrawnRoute = {
  group: RouteGroup;
  direction: Direction | null;
  here: StopId | undefined;
  vehicles: Vehicle[];
  elapsedS: number;
};

export function drawnRoute({
  target,
  live,
}: {
  target: Omit<RouteTarget, "backTo">;
  live: LiveAnswer<Route>;
}): DrawnRoute {
  const direction = live.answer
    ? (directionOf(live.answer, target) ?? null)
    : null;
  return {
    group: target.routeGroup,
    direction,
    here: target.fromStop,
    vehicles: direction?.vehicles ?? [],
    elapsedS: live.elapsedS,
  };
}

type Frame = Pick<RouteMap, "bounds" | "closer"> & { key: string };

const drawWithoutLine = () => {};

export function liveRouteMap(source: () => DrawnRoute | null): {
  readonly current: RouteMap | null;
} {
  const group = $derived(source()?.group ?? null);
  const direction = $derived(source()?.direction ?? null);
  const here = $derived(source()?.here);
  let lines = $state.raw<RouteLine[]>([]);

  $effect(() => {
    if (!group) return;
    const drawn = group;
    const asking = fetchCommand(() => routeLine(drawn), {
      answer: (result) => (lines = result),
      error: drawWithoutLine,
    });
    return () => {
      asking.stop();
      lines = [];
    };
  });

  let firstFrame: Frame | null = null;
  const shape = $derived.by(() => {
    if (!direction) {
      firstFrame = null;
      return null;
    }
    const key = `${directionKey(direction)}@${here ?? ""}`;
    const next = routeShape({ direction, lines, here });
    if (firstFrame?.key !== key && next.bounds) {
      firstFrame = { key, bounds: next.bounds, closer: next.closer };
    }
    if (firstFrame?.key !== key) return next;
    return { ...next, bounds: firstFrame.bounds, closer: firstFrame.closer };
  });

  let drawnBuses: MapBus[] = [];
  const buses = $derived.by(() => {
    const drawn = source();
    const next =
      drawn && shape
        ? routeBuses({
            vehicles: drawn.vehicles,
            elapsedS: drawn.elapsedS,
            bounds: shape.bounds,
          })
        : [];
    if (JSON.stringify(next) !== JSON.stringify(drawnBuses)) {
      drawnBuses = next;
    }
    return drawnBuses;
  });

  const map = $derived(shape ? { ...shape, buses } : null);
  return {
    get current() {
      return map;
    },
  };
}
