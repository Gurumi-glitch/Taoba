<!-- One line per list: how old the data is, and where it comes from. -->
<script lang="ts">
  const SOURCE = "資料來源：桃園市政府公車動態系統";

  /** `updatedAt` is when the data last arrived, in ms since the epoch. */
  let { updatedAt }: { updatedAt: number } = $props();

  let now = $state(Date.now());

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  const age = $derived(
    `${Math.max(0, Math.floor((now - updatedAt) / 1000))} 秒前更新`,
  );
</script>

<div class="tb-status">
  <span>{age}</span><span>{SOURCE}</span>
</div>
