// 2026-12-23 · Existing one-account endpoint; only explicit acknowledgments count.
export async function deleteVaultAccounts(request, emails, {signal, onProgress = () => {}} = {}) {
  if (!Array.isArray(emails) || !emails.length || emails.some(email => typeof email !== 'string' || !email.trim() || /[\r\n\x00-\x1f]/.test(email))) {
    throw new Error('请选择有效的仓库账号');
  }
  const unique = new Map();
  for (const email of emails) if (!unique.has(email.trim().toLowerCase())) unique.set(email.trim().toLowerCase(), email);
  const targets = [...unique.values()];
  const confirmed = [];
  let attempted = 0;
  for (const email of targets) {
    if (signal?.aborted) break;
    let acknowledged = false;
    let interrupted = false;
    try {
      attempted++;
      const result = await request('/sub2api/login/vault/delete', {method:'POST', cache:'no-store', signal,
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({email})});
      acknowledged = result?.ok === true;
    } catch {
      // A failed response does not prove that the server did not perform deletion.
      interrupted = true;
    }
    if (acknowledged) confirmed.push(email);
    onProgress({email, acknowledged, attempted, total:targets.length, confirmed:confirmed.length});
    if (interrupted) break;
  }
  const done = new Set(confirmed);
  return {confirmed, remaining:targets.filter(email => !done.has(email)), attempted, total:targets.length};
}
