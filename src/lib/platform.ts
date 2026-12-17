export function isAndroid(): boolean {
  return navigator.userAgent.includes("Android");
}

/** iPhone, iPod, or an iPad, which may say it is a Mac but has a touch screen. */
export function isIos(): boolean {
  const agent = navigator.userAgent;
  return (
    /iPhone|iPad|iPod/.test(agent) ||
    (agent.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}
