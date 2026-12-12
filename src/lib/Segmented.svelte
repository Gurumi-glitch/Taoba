<script lang="ts" generics="T extends string | number">
  let {
    label,
    options,
    chosen,
    onchoose,
  }: {
    label: string;
    options: { id: T; name: string }[];
    chosen: T;
    onchoose: (id: T) => void;
  } = $props();

  const STEPS: Record<string, number> = {
    ArrowRight: 1,
    ArrowDown: 1,
    ArrowLeft: -1,
    ArrowUp: -1,
  };

  const buttons: HTMLButtonElement[] = $state([]);

  function step(e: KeyboardEvent, from: number): void {
    const by = STEPS[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const to = (from + by + options.length) % options.length;
    const next = options[to];
    if (!next) return;
    onchoose(next.id);
    buttons[to]?.focus();
  }
</script>

<div class="tb-seg" role="radiogroup" aria-label={label}>
  {#each options as option, i (option.id)}
    <button
      bind:this={buttons[i]}
      class="tb-seg-opt"
      type="button"
      role="radio"
      aria-checked={option.id === chosen}
      tabindex={option.id === chosen ? 0 : -1}
      onclick={() => onchoose(option.id)}
      onkeydown={(e) => step(e, i)}
    >
      {option.name}
    </button>
  {/each}
</div>
