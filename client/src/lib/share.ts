export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  // Fallback for http:// on a LAN and older Safari
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export function inviteUrl(code: string) {
  return `${window.location.origin}/join/${code}`;
}

/** Returns 'shared' | 'copied' | 'failed' */
export async function shareInvite(code: string): Promise<'shared' | 'copied' | 'failed'> {
  const url = inviteUrl(code);
  const text = `來玩誰是臥底！房間代碼：${code}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: '誰是臥底', text, url });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  return (await copyText(`${text}\n${url}`)) ? 'copied' : 'failed';
}
