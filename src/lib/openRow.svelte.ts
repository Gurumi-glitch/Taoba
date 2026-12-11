import { answeredAt, evidence as evidenceOf } from "./api";
import type { CommandError, Evidence, Row } from "./bindings/ipc";
import { pollCommand } from "./poll";

const CHECK_MS = 60_000;

type Target = Pick<Row, "routeGroup" | "routeId" | "stopId">;

export class OpenRow {
  opened = $state<Target | null>(null);
  /** `null` until the first check of `opened` returns. */
  evidence = $state<Evidence | null>(null);
  error = $state<CommandError | null>(null);
  /** When the site gave `evidence`, in ms since the epoch. */
  checkedAt = $state(0);

  /** Built while a component starts: it checks in that component's effect. */
  constructor() {
    $effect(() => {
      const target = this.opened;
      this.evidence = null;
      this.error = null;
      if (!target) return;
      const checker = pollCommand(
        () =>
          evidenceOf({
            group: target.routeGroup,
            routeId: target.routeId,
            stopId: target.stopId,
          }),
        CHECK_MS,
        {
          answer: (result) => {
            this.evidence = result;
            this.checkedAt = answeredAt(result);
            this.error = null;
          },
          error: (err) => (this.error = err),
        },
      );
      return () => checker.stop();
    });
  }

  isOpen(row: Target): boolean {
    return (
      this.opened?.routeId === row.routeId && this.opened.stopId === row.stopId
    );
  }

  toggle(row: Target): void {
    this.opened = this.isOpen(row)
      ? null
      : {
          routeGroup: row.routeGroup,
          routeId: row.routeId,
          stopId: row.stopId,
        };
  }
}
