import { answeredAtMs, evidence as evidenceOf, routeLine } from "./api";
import type {
  CommandError,
  Evidence,
  Point,
  Row,
  RouteGroup,
  RouteLine,
} from "./bindings/ipc";
import { freshnessOf, positionAge } from "./EtaCell.svelte";
import { pollCommand } from "./poll";
import { rowMap, type RouteMap } from "./routeMap";
import { MS_PER_SECOND } from "./units";

const CHECK_MS = 60_000;

type Target = Pick<Row, "routeGroup" | "routeId" | "routeNo" | "stopId">;
type Opened = Target & { here: Point };

export class OpenRow {
  opened = $state<Opened | null>(null);
  evidence = $state<Evidence | null>(null);
  error = $state<CommandError | null>(null);
  #checkedAtMs = $state(0);
  #now = $state(Date.now());
  #lines = $state<RouteLine[]>([]);

  elapsedS = $derived(
    Math.max(0, Math.floor((this.#now - this.#checkedAtMs) / MS_PER_SECOND)),
  );
  #busAgeS = $derived(
    this.evidence?.vehicle
      ? this.evidence.vehicle.positionAgeS + this.elapsedS
      : null,
  );
  aging = $derived(
    this.#busAgeS !== null &&
      freshnessOf(this.#busAgeS * MS_PER_SECOND) !== "fresh"
      ? positionAge(this.#busAgeS)
      : null,
  );
  map: RouteMap | null = $derived.by(() => this.#mapOf(this.opened));

  constructor() {
    $effect(() => this.#check(this.opened));
    $effect(() => this.#loadLine(this.opened?.routeGroup));
    $effect(() => {
      const tick = setInterval(() => (this.#now = Date.now()), MS_PER_SECOND);
      return () => clearInterval(tick);
    });
  }

  isOpen(row: Target): boolean {
    return (
      this.opened?.routeId === row.routeId && this.opened.stopId === row.stopId
    );
  }

  toggle(row: Target, here: Point): void {
    this.opened = this.isOpen(row)
      ? null
      : {
          routeGroup: row.routeGroup,
          routeId: row.routeId,
          routeNo: row.routeNo,
          stopId: row.stopId,
          here,
        };
  }

  #check(target: Opened | null): (() => void) | undefined {
    this.evidence = null;
    this.error = null;
    if (!target) return;
    const checker = pollCommand(
      (priority) =>
        evidenceOf({
          group: target.routeGroup,
          routeId: target.routeId,
          stopId: target.stopId,
          priority,
        }),
      CHECK_MS,
      {
        answer: (result) => {
          this.evidence = result;
          this.#checkedAtMs = answeredAtMs(result);
          this.error = null;
        },
        error: (err) => (this.error = err),
      },
    );
    return () => checker.stop();
  }

  #loadLine(group: RouteGroup | undefined): (() => void) | undefined {
    this.#lines = [];
    if (!group) return;
    let current = true;
    const showRowWithoutLine = () => {};
    routeLine(group).then((result) => {
      if (current) this.#lines = result;
    }, showRowWithoutLine);
    return () => {
      current = false;
    };
  }

  #mapOf(opened: Opened | null): RouteMap | null {
    if (!opened) return null;
    const vehicle = this.evidence?.vehicle;
    return rowMap({
      lines: this.#lines,
      routeId: opened.routeId,
      routeNo: opened.routeNo,
      here: opened.here,
      bus:
        vehicle && this.#busAgeS !== null
          ? {
              plate: vehicle.plate,
              position: vehicle.position,
              ageS: this.#busAgeS,
            }
          : null,
    });
  }
}
