import { untrack } from "svelte";
import { evidence as evidenceOf, routeLine } from "./api";
import type {
  CommandError,
  Evidence,
  Point,
  Row,
  RouteGroup,
  RouteLine,
} from "./bindings/ipc";
import { freshnessOf, positionAge } from "./EtaCell.svelte";
import { LiveAnswer } from "./liveAnswer.svelte";
import { rowMap, type RouteMap } from "./routeMap";
import { MS_PER_SECOND } from "./units";

const CHECK_MS = 60_000;

type Target = Pick<Row, "routeGroup" | "routeId" | "routeNo" | "stopId">;
type Opened = Target & { here: Point };

export class OpenRow {
  opened = $state<Opened | null>(null);
  #check = $state(new LiveAnswer<Evidence>());
  #lines = $state<RouteLine[]>([]);
  #busFramedAt = $state<Point | null>(null);

  get evidence(): Evidence | null {
    return this.#check.answer;
  }
  get error(): CommandError | null {
    return this.#check.error;
  }
  get elapsedS(): number {
    return this.#check.elapsedS;
  }
  #busAgeS = $derived(
    this.evidence?.vehicle
      ? this.evidence.vehicle.positionAgeS + this.elapsedS
      : null,
  );
  #busFreshness = $derived(
    this.#busAgeS === null ? null : freshnessOf(this.#busAgeS * MS_PER_SECOND),
  );
  aging = $derived(
    this.#busAgeS !== null && this.#busFreshness !== "fresh"
      ? positionAge(this.#busAgeS)
      : null,
  );
  map: RouteMap | null = $derived.by(() => this.#mapOf(this.opened));

  constructor() {
    $effect(() => this.#checkEvidence(this.opened));
    $effect(() => this.#loadLine(this.opened?.routeGroup));
    $effect(() => {
      const at = this.evidence?.vehicle?.position;
      if (at && !untrack(() => this.#busFramedAt)) this.#busFramedAt = at;
    });
  }

  isOpen(row: Target): boolean {
    return (
      this.opened?.routeId === row.routeId && this.opened.stopId === row.stopId
    );
  }

  toggle(row: Target, here: Point): void {
    if (this.isOpen(row)) return this.close();
    this.opened = {
      routeGroup: row.routeGroup,
      routeId: row.routeId,
      routeNo: row.routeNo,
      stopId: row.stopId,
      here,
    };
  }

  close(): void {
    this.opened = null;
  }

  closeUnlisted(rows: readonly Target[]): void {
    if (this.opened && !rows.some((row) => this.isOpen(row))) this.close();
  }

  #checkEvidence(target: Opened | null): (() => void) | undefined {
    const check = new LiveAnswer<Evidence>();
    this.#check = check;
    this.#busFramedAt = null;
    if (!target) return;
    return check.start(
      (priority) =>
        evidenceOf({
          group: target.routeGroup,
          routeId: target.routeId,
          stopId: target.stopId,
          priority,
        }),
      CHECK_MS,
    );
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
        vehicle && this.#busFreshness !== null
          ? {
              plate: vehicle.plate,
              position: vehicle.position,
              framedAt: this.#busFramedAt ?? vehicle.position,
              freshness: this.#busFreshness,
            }
          : null,
    });
  }
}
