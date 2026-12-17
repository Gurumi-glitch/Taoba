<script lang="ts" module>
  import type { TimetableDay } from "./bindings/ipc";

  export type Times =
    | { kind: "loading" }
    | { kind: "failed"; message: string }
    | { kind: "found"; days: TimetableDay[] };

  export const NO_TIMETABLE = "網站沒有提供這條路線的時刻表";
</script>

<script lang="ts">
  import { clockText } from "./EtaCell.svelte";
  import { noDepartures } from "./timetable";

  let {
    times,
    origin,
    onopen,
    retrying,
    onretry,
  }: {
    times: Times;
    origin: string;
    onopen: () => void;
    retrying: boolean;
    onretry: () => void;
  } = $props();

  const today = $derived(
    times.kind === "found" ? times.days[0]?.departures : undefined,
  );
  const summary = $derived.by(() => {
    if (!today) return "";
    const first = today.at(0);
    const last = today.at(-1);
    return first && last
      ? `今天 首班 ${clockText(first)} · 末班 ${clockText(last)}`
      : noDepartures("今天");
  });
  const from = $derived(`${origin}發車時間`);
</script>

{#if times.kind === "failed"}
  <div class="tb-row times">
    <span class="icon"></span>
    <span class="tb-row-main">
      <span class="tb-dest">時刻表沒有載入：{times.message}</span>
    </span>
    <button
      class="tb-btn is-text"
      type="button"
      disabled={retrying}
      onclick={onretry}
    >
      再試一次
    </button>
  </div>
{:else if times.kind === "found" && !today}
  <div class="tb-row times">
    <span class="icon"></span>
    <span class="tb-row-main">
      <span class="tb-dest">{NO_TIMETABLE}</span>
    </span>
  </div>
{:else if times.kind === "found"}
  <button class="tb-row times" type="button" onclick={onopen}>
    <span class="icon">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10"></circle>
        <path d="M12 6v6l4 2"></path>
      </svg>
    </span>
    <span class="tb-row-main">
      <span class="body">{summary}</span>
      <span class="tb-dest">{from}</span>
    </span>
    <span class="open">
      時刻表
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m9 18 6-6-6-6"></path>
      </svg>
    </span>
  </button>
{/if}

<style>
  .times {
    grid-template-columns: 24px minmax(0, 1fr) auto;
    align-items: center;
    width: 100%;
    border-width: 0 0 1px;
    font: inherit;
    color: inherit;
    text-align: left;
  }
  .icon {
    display: inline-flex;
    width: 20px;
    height: 20px;
    color: var(--ink-muted);
  }
  .open {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--brand);
    font-size: 15px;
    font-weight: 500;
  }
  .open svg {
    width: 18px;
    height: 18px;
  }
</style>
