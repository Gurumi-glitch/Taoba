export function isAndroid(): boolean {
  return navigator.userAgent.includes("Android");
}

const IOS_DEVICE = /iPhone|iPad|iPod/;

export function isIos(): boolean {
  const agent = navigator.userAgent;
  const iPadAsMac = agent.includes("Macintosh") && navigator.maxTouchPoints > 1;
  return IOS_DEVICE.test(agent) || iPadAsMac;
}
