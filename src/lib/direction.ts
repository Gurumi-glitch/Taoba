import type {
  Direction,
  DirectionKey,
  Route,
  RouteLine,
  StopId,
  Vehicle,
} from "./bindings/ipc";

export function isSameDirection(a: DirectionKey, b: DirectionKey): boolean {
  return a.routeId === b.routeId && a.leg === b.leg;
}

export function isSavedFor(saved: DirectionKey, shown: DirectionKey): boolean {
  const legs = !saved.leg || saved.leg === shown.leg;
  return saved.routeId === shown.routeId && legs;
}

export function routeVehicles(route: Route): Vehicle[] {
  return route.directions.flatMap((d) => d.vehicles);
}

export function directionKey({ routeId, leg }: DirectionKey): string {
  return leg ? `${routeId} ${leg}` : routeId;
}

export function directionOf(
  route: Route,
  target: DirectionKey & { fromStop?: StopId | undefined },
): Direction | undefined {
  const { directions } = route;
  const stopsThere = (d: Direction) =>
    d.routeId === target.routeId &&
    d.stops.some((s) => s.stopId === target.fromStop);
  return (
    directions.find((d) => isSameDirection(d, target)) ??
    directions.find(stopsThere) ??
    directions[0]
  );
}

export function isLineOf(line: RouteLine, direction: DirectionKey): boolean {
  const legs = !line.leg || !direction.leg || line.leg === direction.leg;
  return line.routeId === direction.routeId && legs;
}
