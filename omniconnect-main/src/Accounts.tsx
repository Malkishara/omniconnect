import { useEffect, useState } from 'react';
import { useApp } from './state';
import { platforms, labels, type Platform } from './types';
export function Accounts() {
  const a = useApp(),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [pages, setPages] = useState<
      { id: string; name: string; instagramUsername: string | null }[]
    >([]),
    [selectedPages, setSelectedPages] = useState<string[]>([]),
    [loadingPages, setLoadingPages] = useState(false);
  const params = new URLSearchParams(location.hash.split('?')[1] || ''),
    pendingId = params.get('pending');
  useEffect(() => {
    if (!pendingId) return;
    let active = true;
    setLoadingPages(true);
    setError('');
    setPages([]);
    setSelectedPages([]);
    a
      .action('listPendingPages', { pendingId })
      .then((result) => {
        if (!active) return;
        setPages(result.pages);
        setSelectedPages([]);
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      })
      .finally(() => {
        if (active) setLoadingPages(false);
      });
    return () => {
      active = false;
    };
  }, [pendingId]);
  async function connect(platform: Platform) {
    setBusy(platform);
    setError('');
    try {
      const result = await a.action('startOAuth', { platform });
      location.assign(result.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }
  return (
    <main className="page">
      <div className="page-heading">
        <div>
          <h1>Connected accounts</h1>
          <p>Your channels, connected with their official authorization flows.</p>
        </div>
      </div>
      {new URLSearchParams(location.hash.split('?')[1] || '').get('connected') && (
        <p className="notice">Authorization returned. Check your connected accounts below.</p>
      )}
      {params.get('oauth') === 'cancelled' && (
        <p className="notice" role="status">
          Authorization was cancelled or denied. No account was connected.
        </p>
      )}
      {params.get('oauth') === 'error' && (
        <p className="error notice" role="alert">
          Account authorization could not be completed. Return to Connected Accounts and try again.
        </p>
      )}
      {error && (
        <p className="error notice" role="alert">
          {error}
        </p>
      )}
      {pendingId && (
        <section className="card pending-pages">
          <h2>Select Pages to connect</h2>
          <p>Only the Pages you select will be added to this workspace.</p>
          {loadingPages ? (
            <p>Loading authorized Pages…</p>
          ) : (
            <>
              {pages.map((page) => (
                <label className="pending-page" key={page.id}>
                  <input
                    type="checkbox"
                    checked={selectedPages.includes(page.id)}
                    onChange={(event) =>
                      setSelectedPages((selected) =>
                        event.target.checked
                          ? [...selected, page.id]
                          : selected.filter((id) => id !== page.id),
                      )
                    }
                  />
                  <span>
                    <strong>{page.name}</strong>
                    {page.instagramUsername && (
                      <small>Instagram: @{page.instagramUsername}</small>
                    )}
                  </span>
                </label>
              ))}
              {!pages.length && !error && (
                <p>No eligible Pages were found for this authorization.</p>
              )}
              <div className="inline">
                <button
                  className="primary"
                  disabled={!selectedPages.length || !!busy}
                  onClick={async () => {
                    setBusy('confirm-pages');
                    setError('');
                    try {
                      await a.action('confirmPages', { pendingId, pageIds: selectedPages });
                      location.hash = '#/accounts?connected=1';
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy('');
                    }
                  }}
                >
                  {busy === 'confirm-pages' ? 'Connecting…' : 'Connect selected Pages'}
                </button>
                <button onClick={() => { location.hash = '#/accounts'; }}>Cancel</button>
              </div>
            </>
          )}
        </section>
      )}
      <div className="account-grid">
        {platforms.map((platform) => (
          <section className="card account-card" key={platform}>
            <h2>{labels[platform]}</h2>
            <p>
              {platform === 'whatsapp'
                ? 'WhatsApp Business Cloud API through Meta Business Login.'
                : 'Messages and comments through Facebook Login for Business.'}
            </p>
            {a.accounts
              .filter((account) => account.platform === platform)
              .map((account) => (
                <div className="connected-account" key={account.id}>
                  <strong>{account.name}</strong>
                  <span className="pill">{account.status}</span>
                  {account.error && <p className="error">{account.error}</p>}
                  <button
                    disabled={!!busy || a.role !== 'admin'}
                    onClick={async () => {
                      if (
                        !confirm(
                          'Disconnect ' + account.name + '? Existing conversations will remain.',
                        )
                      )
                        return;
                      setBusy(account.id);
                      try {
                        await a.action('disconnectAccount', { accountId: account.id });
                      } catch {
                      } finally {
                        setBusy('');
                      }
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              ))}
            <button
              className="primary"
              disabled={!!busy || a.role !== 'admin'}
              onClick={() => connect(platform)}
            >
              {busy === platform
                ? 'Opening authorization…'
                : platform === 'facebook' || platform === 'instagram'
                  ? `Connect with ${labels[platform]}`
                  : 'Connect ' + labels[platform]}
            </button>
          </section>
        ))}
      </div>
      <p className="data-footnote">
        The inbox checks for updates every 10 seconds while this tab is visible. Meta messages
        arrive through webhooks. Platform approval, permissions and quotas still apply.
      </p>
    </main>
  );
}
