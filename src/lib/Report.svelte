<script lang="ts">
  import { appInfo, logWarning, sendReport } from "./api";

  let { screen, ondone }: { screen: string; ondone: () => void } = $props();

  type Phase = "editing" | "sending" | "failed" | "sent";
  const BUTTON_LABELS: Record<Phase, string> = {
    editing: "送出",
    sending: "送出中",
    failed: "再試一次",
    sent: "完成",
  };
  const uid = $props.id();

  let text = $state("");
  let phase = $state<Phase>("editing");
  let version = $state("…");

  appInfo().then(
    (info) => (version = info.version),
    (err: unknown) => void logWarning(String(err)),
  );

  const hint = $derived(
    `送出後會傳給開發者，會一起附上 App 版本 ${version} 和目前畫面「${screen}」。不附手機型號、系統版本或你的位置。`,
  );
  const buttonLabel = $derived(BUTTON_LABELS[phase]);
  const canPress = $derived(
    phase === "sent" || (text.trim() !== "" && phase !== "sending"),
  );

  async function send(): Promise<void> {
    phase = "sending";
    try {
      await sendReport({ text, screen });
      phase = "sent";
    } catch {
      phase = "failed";
    }
  }
</script>

<div class="report">
  {#if phase === "sent"}
    <p class="body">已送出，謝謝你的回報。</p>
  {:else}
    {#if phase === "failed"}
      <span class="tb-note is-doubt" role="note">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path
            d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
          ></path>
          <path d="M12 9v4"></path>
          <path d="M12 17h.01"></path>
        </svg>
        送不出去，內容還在，稍後再試一次
      </span>
    {/if}
    <label class="body" for={uid}>哪裡不對，或你希望怎麼改</label>
    <textarea
      id={uid}
      placeholder="例：1 路在東山里顯示 4 分，車 10 分後才到。"
      bind:value={text}></textarea>
    <p class="tb-hint">{hint}</p>
  {/if}
  <button
    class="tb-btn is-primary"
    type="button"
    disabled={!canPress}
    onclick={phase === "sent" ? ondone : send}
  >
    {buttonLabel}
  </button>
</div>

<style>
  .report {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: 0 var(--space-4);
  }
  p {
    margin: 0;
  }
  label {
    color: var(--ink);
    font-weight: 500;
  }
  textarea {
    box-sizing: border-box;
    width: 100%;
    min-height: 132px;
    padding: var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 16px;
    line-height: 24px;
    resize: none;
  }
  textarea:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
</style>
