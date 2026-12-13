<script lang="ts">
  import type { AppInfo } from "./bindings/ipc";
  import { appInfo, commandErrorOf, logWarning, sendReport } from "./api";

  let {
    screen,
    text = $bindable(""),
    ondone,
  }: { screen: string; text?: string; ondone: () => void } = $props();

  type Phase =
    | { kind: "editing" }
    | { kind: "sending" }
    | { kind: "failed" }
    | { kind: "refused"; message: string }
    | { kind: "sent" };
  const BUTTON_LABELS: Record<Phase["kind"], string> = {
    editing: "送出",
    sending: "送出中",
    failed: "再試一次",
    refused: "送出",
    sent: "完成",
  };
  const FIELD_ROWS = 5;
  const RETRY_NOTE = "送不出去，內容還在，稍後再試一次";
  const uid = $props.id();

  let phase = $state<Phase>({ kind: "editing" });
  let info = $state<AppInfo | null>(null);

  appInfo().then(
    (answer) => (info = answer),
    (err: unknown) => void logWarning(String(err)),
  );

  const hint = $derived(
    `送出後會傳給開發者，會一起附上 App 版本 ${info?.version ?? "…"} 和目前畫面「${screen}」。不附手機型號、系統版本或你的位置。`,
  );
  const buttonLabel = $derived(BUTTON_LABELS[phase.kind]);
  const canPress = $derived(
    phase.kind === "sent" || (text.trim() !== "" && phase.kind !== "sending"),
  );
  const note = $derived.by(() => {
    if (phase.kind === "failed") return RETRY_NOTE;
    if (phase.kind === "refused") return phase.message;
    return null;
  });

  function failureOf(err: unknown): Phase {
    const error = commandErrorOf(err);
    if (error.kind === "invalid") {
      return { kind: "refused", message: error.message };
    }
    return { kind: "failed" };
  }

  async function send(): Promise<void> {
    phase = { kind: "sending" };
    try {
      await sendReport({ text, screen });
      text = "";
      phase = { kind: "sent" };
    } catch (err) {
      phase = failureOf(err);
    }
  }
</script>

<div class="report">
  {#if phase.kind === "sent"}
    <p class="body">已送出，謝謝你的回報。</p>
  {:else}
    {#if note}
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
        {note}
      </span>
    {/if}
    <label class="body" for={uid}>哪裡不對，或你希望怎麼改</label>
    <textarea
      id={uid}
      class="body"
      rows={FIELD_ROWS}
      maxlength={info?.reportMaxChars}
      placeholder="例：1 路在東山里顯示 4 分，車 10 分後才到。"
      bind:value={text}></textarea>
    <p class="tb-hint">{hint}</p>
  {/if}
  <button
    class="tb-btn is-primary"
    type="button"
    disabled={!canPress}
    onclick={phase.kind === "sent" ? ondone : send}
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
    width: 100%;
    padding: var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--ink);
    resize: none;
  }
  textarea:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
</style>
