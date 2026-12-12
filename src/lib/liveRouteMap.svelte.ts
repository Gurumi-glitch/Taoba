import { routeLine } from "./api";
import type {
  Direction,
  RouteGroup,
  RouteId,
  RouteLine,
  StopId,
  Vehicle,
} from "./bindings/ipc";
import { routeBuses, routeShape, type MapBus, type RouteMap } from "./routeMap";

export type DrawnRoute = {
  group: RouteGroup;
  direction: Direction | null;
  here: StopId | undefined;
  vehicles: Vehicle[];
  elapsedS: number;
};

type Frame = Pick<RouteMap, "bounds" | "closer"> & { routeId: RouteId };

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
    let current = true;
    routeLine(group).then((result) => {
      if (current) lines = result;
    }, drawWithoutLine);
    return () => {
      current = false;
      lines = [];
    };
  });

  let firstFrame: Frame | null = null;
  const shape = $derived.by(() => {
    if (!direction) return null;
    const { routeId } = direction;
    const next = routeShape({ direction, lines, here });
    if (firstFrame?.routeId !== routeId && next.bounds) {
      firstFrame = { routeId, bounds: next.bounds, closer: next.closer };
    }
    if (firstFrame?.routeId !== routeId) return next;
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
