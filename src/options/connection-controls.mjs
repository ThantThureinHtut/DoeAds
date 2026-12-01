export async function changeCookieRules(api, block) {
  const permissions = api.runtime.getManifest().optional_permissions || [];
  const chromium = permissions.includes('contentSettings');
  const permission = { permissions: [chromium ? 'contentSettings' : 'privacy'] };
  if (block && !await api.permissions.request(permission)) return 'Permission was declined.';
  if (!await api.permissions.contains(permission)) return 'Browser cookie rules are in use.';
  if (chromium) {
    const cookies = api.contentSettings.cookies;
    if (block) await cookies.set({ primaryPattern: '<all_urls>', setting: 'block', scope: 'regular' });
    else await cookies.clear({ scope: 'regular' });
  } else {
    const setting = api.privacy?.websites?.cookieConfig;
    if (!setting) return 'This browser does not support this control.';
    const state = await setting.get({});
    if (block) {
      if (!['controlled_by_this_extension', 'controllable_by_this_extension'].includes(state.levelOfControl)) {
        return 'Cookie rules are managed elsewhere.';
      }
      await setting.set({ value: { ...state.value, behavior: 'reject_all' } });
    } else if (state.levelOfControl === 'controlled_by_this_extension') {
      await setting.clear({});
    }
  }
  return block ? 'Cookie blocking rule applied.' : 'Browser cookie rules restored.';
}

export function initConnectionControls(api, doc) {
  const get = id => doc.getElementById(id);
  if (!api.runtime.getManifest().optional_permissions?.includes('privacy')) return;
  get('cookieSection').hidden = false;
  const buttons = [get('cookieBlock'), get('cookieRestore')];
  for (const button of buttons) {
    button.addEventListener('click', async () => {
      for (const item of buttons) item.disabled = true;
      try { get('cookieStatus').textContent = await changeCookieRules(api, button === buttons[0]); }
      catch { get('cookieStatus').textContent = 'The browser could not apply this cookie setting.'; }
      finally { for (const item of buttons) item.disabled = false; }
    });
  }
}
