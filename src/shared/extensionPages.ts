export async function openOrReuseExtensionPage(path: string, reusePath = path): Promise<void> {
  const targetUrl = chrome.runtime.getURL(path);
  const reusableUrl = chrome.runtime.getURL(reusePath);
  const tabs = await findExtensionPageTabs(reusableUrl, reusePath);
  const existingTab = tabs.find((tab) => tab.url?.startsWith(reusableUrl)) ?? tabs[0];

  if (existingTab?.id) {
    await chrome.tabs.update(existingTab.id, existingTab.url === targetUrl ? { active: true } : { active: true, url: targetUrl });
    if (existingTab.windowId !== undefined) {
      await chrome.windows.update(existingTab.windowId, { focused: true });
    }
    return;
  }

  await chrome.tabs.create({ url: targetUrl });
}

async function findExtensionPageTabs(reusableUrl: string, reusePath: string): Promise<chrome.tabs.Tab[]> {
  try {
    const matchedTabs = await chrome.tabs.query({ url: chrome.runtime.getURL(`${reusePath}*`) });
    if (matchedTabs.length > 0) {
      return matchedTabs;
    }
  } catch {
    // Fall back to a broad query if Chrome rejects the extension URL match pattern.
  }

  return chrome.tabs.query({}).then((tabs) => tabs.filter((tab) => tab.url?.startsWith(reusableUrl)));
}
