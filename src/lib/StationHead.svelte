<script lang="ts">
  import type { Station } from "./bindings/ipc";
  import { distanceText, metresBetween, type Rider } from "./location";
  import type { Layout } from "./MapView.svelte";
  import ViewHead from "./ViewHead.svelte";

  let {
    station,
    rider,
    backTo,
    layout,
    onback,
  }: {
    station: Station | null;
    rider: Rider;
    backTo: string;
    layout?: Layout;
    onback?: () => void;
  } = $props();

  const backLabel = $derived(`回到${backTo}`);
  const caption = $derived.by(() => {
    if (!station) return "";
    const routes = new Set(station.rows.map((r) => r.routeNo)).size;
    const poles = station.poles.length;
    return [
      rider.kind === "found"
        ? distanceText(metresBetween({ from: rider.at, to: station.position }))
        : null,
      `${routes} 條路線`,
      poles > 1 ? `${poles} 支站牌柱` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  });
</script>

<ViewHead {backLabel} {layout} {onback} title={station?.name ?? ""} {caption} />
