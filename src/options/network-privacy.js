// This browser-wide control is independent of per-site ad blocking.
export function initNetworkPrivacy(api, doc) {
  if (!api.runtime.getManifest().optional_permissions?.includes('privacy')) return;
  const section = doc.getElementById('networkPrivacy');
  const button = doc.getElementById('networkPrivacyButton');
  const status = doc.getElementById('networkPrivacyStatus');
  const permission = { permissions: ['privacy'] };
  const policy = () => api.privacy?.network?.webRTCIPHandlingPolicy;
  let owned = false;
  let busy = false;

  function display(state) {
    owned = state?.levelOfControl === 'controlled_by_this_extension';
    const managed = state && !owned && state.levelOfControl !== 'controllable_by_this_extension';
    const alreadyLimited = ['default_public_interface_only', 'disable_non_proxied_udp'].includes(state?.value);
    button.disabled = busy || !!managed || (!owned && alreadyLimited);
    button.textContent = owned ? 'Restore browser setting' : 'Limit address sharing';
    status.textContent = owned ? 'Doe Ads controls this setting.' : managed ? 'Managed by the browser or another extension.'
      : alreadyLimited ? 'Your browser already limits address sharing.' : 'Using your browser setting.';
  }

  async function refresh() {
    const granted = await api.permissions.contains(permission);
    if (granted && !policy()) {
      button.disabled = true;
      status.textContent = 'This browser does not support the WebRTC privacy control.';
      return;
    }
    display(granted ? await policy().get({}) : null);
  }

  section.hidden = false;
  refresh().catch(() => { status.textContent = 'Could not read browser privacy settings.'; });
  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    button.disabled = true;
    let message;
    try {
      if (owned || await api.permissions.request(permission)) {
        const setting = policy();
        if (setting) {
          const state = await setting.get({});
          if (owned && state.levelOfControl === 'controlled_by_this_extension') await setting.clear({});
          else if (!owned && state.levelOfControl === 'controllable_by_this_extension' &&
              !['disable_non_proxied_udp', 'default_public_interface_only'].includes(state.value)) {
            await setting.set({ value: 'default_public_interface_only' });
          }
        }
      } else message = 'Permission was declined.';
    } catch {
      message = 'The browser could not change this setting.';
    } finally {
      busy = false;
      try { await refresh(); } catch { message = 'Could not read browser privacy settings.'; }
      if (message) status.textContent = message;
    }
  });
}
