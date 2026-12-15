<script lang="ts">
  import type { Route, RouteStop, Vehicle } from "./bindings/ipc";
  import BusIcon from "./BusIcon.svelte";
  import EtaCell, { positionAge } from "./EtaCell.svelte";
  import type { LiveAnswer } from "./liveAnswer.svelte";
  import Plate from "./Plate.svelte";
  import SkeletonRows from "./SkeletonRows.svelte";
  import {
    busAgeS,
    followedBus,
    stopsLeftTo,
    type Boarding,
    type Following,
  } from "./wait";

  let {
    live,
    boarding,
    following,
    onstop,
  }: {
    live: LiveAnswer<Route>;
    boarding: Boarding | null;
    following: Following;
    onstop: (stop: RouteStop) => void;
  } = $props();

  const STOPS_BEHIND = 2;
  const IN_VIEW: ScrollIntoViewOptions = { block: "nearest" };

  type Place = "passed" | "ahead" | "here";
  type Item =
    | { kind: "stop"; key: string; stop: RouteStop; place: Place }
    | { kind: "bus"; key: string; vehicle: Vehicle; left: string; sub: string };

  const direction = $derived(boarding?.direction);
  const here = $derived(boarding?.index ?? -1);
  const followed = $derived(followedBus(following));
  const after = $derived(followed?.afterStop ?? null);

  const bus: Item | null = $derived.by(() => {
    if (!direction || !followed || after === null) return null;
    const passed = direction.stops[after];
    const end = after < here ? here : direction.stops.length - 1;
    const toward = direction.stops[end];
    if (!passed || !toward) return null;
    const ageS = busAgeS(followed, live.elapsedS);
    const left = stopsLeftTo({ left: end - after, name: toward.name });
    return {
      kind: "bus",
      key: `bus:${followed.plate}`,
      vehicle: followed,
      left,
      sub: `已過 ${passed.name} · ${positionAge(ageS)}`,
    };
  });

  function placeOf(i: number): Place {
    if (after !== null && i <= after) return "passed";
    return i === here ? "here" : "ahead";
  }

  const items: Item[] = $derived.by(() => {
    if (!direction) return [];
    const next = after === null ? here : after + 1;
    const first = Math.max(0, next - STOPS_BEHIND);
    return direction.stops.slice(first).flatMap((stop, j): Item[] => {
      const i = first + j;
      const item: Item = {
        kind: "stop",
        key: `stop:${i}`,
        stop,
        place: placeOf(i),
      };
      return i === after && bus ? [item, bus] : [item];
    });
  });

  let list = $state<HTMLElement>();
  let scrolled = false;

  $effect(() => {
    if (scrolled || !list || items.length === 0) return;
    scrolled = true;
    list.querySelector(".here")?.scrollIntoView(IN_VIEW);
    list.querySelector(".bus")?.scrollIntoView(IN_VIEW);
  });
</script>

{#if !live.answer}
  <SkeletonRows />
{/if}
<ol class="stops" aria-label="沿途站牌" bind:this={list}>
  {#each items as item (item.key)}
    {#if item.kind === "stop"}
      <li
        class="tb-row stop {item.place}"
        class:is-mine={item.place === "here"}
      >
        <button class="pick" type="button" onclick={() => onstop(item.stop)}>
          <span class="rail">
            <span class="track"></span>
            <span
              class="tb-stopdot"
              class:is-route={item.place !== "here"}
              class:is-here={item.place === "here"}
            ></span>
          </span>
          <span class="tb-row-main main">
            <span class="body name">{item.stop.name}</span>
            {#if item.place === "here"}
              <span class="tb-dest">上車站</span>
            {/if}
          </span>
          {#if item.place === "passed"}
            <span class="tb-dest">已過</span>
          {:else if followed && item.stop.vehiclePlate === followed.plate}
            <span class="cell" class:heading={item.place === "ahead"}>
              <EtaCell
                eta={item.stop.eta}
                ageS={live.elapsedS}
                check={item.stop.check}
              />
            </span>
          {/if}
        </button>
      </li>
    {:else}
      <li class="tb-row bus">
        <span class="rail">
          <span class="track"></span>
          <span class="chip"><BusIcon /></span>
        </span>
        <span class="tb-row-main">
          <span class="body-sm line">
            <Plate bus={item.vehicle} /> · {item.left}
          </span>
          <span class="body-sm sub">{item.sub}</span>
        </span>
      </li>
    {/if}
  {/each}
</ol>

<style>
  .stops {
    --dot-col: var(--space-6);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .stop {
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    padding-block: 0;
  }
  .pick {
    display: grid;
    grid-template-columns: var(--dot-col) minmax(0, 1fr) auto;
    column-gap: inherit;
    align-items: center;
    min-height: var(--target-min);
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .bus {
    grid-template-columns: var(--dot-col) minmax(0, 1fr);
    align-items: center;
    cursor: default;
  }
  .rail {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    align-self: stretch;
  }
  .bus .rail {
    margin: calc(-1 * var(--space-3)) 0;
  }
  .track {
    position: absolute;
    top: 0;
    bottom: 0;
    width: var(--space-1);
    background: var(--brand);
  }
  .passed .track {
    background: var(--line-strong);
  }
  .bus .track {
    background: linear-gradient(var(--line-strong) 50%, var(--brand) 50%);
  }
  li:last-child .track {
    bottom: 50%;
  }
  .tb-stopdot,
  .chip {
    position: relative;
  }
  .passed .tb-stopdot {
    border-color: var(--line-strong);
  }
  .name {
    color: var(--ink);
  }
  .passed .name {
    color: var(--ink-muted);
  }
  .here .main {
    flex-direction: row;
    align-items: baseline;
    gap: var(--space-2);
  }
  .here .name {
    font-weight: 700;
  }
  .cell {
    display: contents;
  }
  .heading :global(.tb-eta .tb-eta-big) {
    font-size: inherit;
    line-height: inherit;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-6);
    height: var(--space-6);
    border-radius: var(--radius-round);
    background: var(--live);
    color: var(--surface);
    box-shadow: var(--shadow-float);
  }
  .chip :global(svg) {
    width: var(--space-4);
    height: var(--space-4);
  }
  .bus .tb-row-main {
    gap: 0;
  }
  .line {
    color: var(--ink);
    font-weight: 700;
  }
  .sub {
    color: var(--ink-muted);
  }
</style>
