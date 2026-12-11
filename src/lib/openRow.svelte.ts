import { answeredAtMs, evidence as evidenceOf } from "./api";
import type { CommandError, Evidence, Row } from "./bindings/ipc";
import { pollCommand } from "./poll";

const CHECK_MS = 60_000;

export type Target = Pick<Row, "routeGroup" | "routeId" | "routeNo" | "stopId">;

export class OpenRow {
  opened = $state<Target | null>(null);
  evidence = $state<Evidence | null>(null);
  error = $state<CommandError | null>(null);
  checkedAtMs = $state(0);

  constructor() {
    $effect(() => {
      const target = this.opened;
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
            this.checkedAtMs = answeredAtMs(result);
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
          routeNo: row.routeNo,
          stopId: row.stopId,
        };
  }
}
