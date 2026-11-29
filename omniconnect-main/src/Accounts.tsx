import { useEffect, useRef, useState } from 'react';
import { useApp } from './state';
import { platforms, labels, type Platform } from './types';
import {
  embeddedSignupOptions,
  isTrustedFacebookOrigin,
  loadFacebookSdk,
  parseEmbeddedSignupMessage,
} from './facebook-sdk';
export function Accounts() {
  const a = useApp(),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [pages, setPages] = useState<
      { id: string; name: string; instagramUsername: string | null }[]
    >([]),
    [selectedPages, setSelectedPages] = useState<string[]>([]),
    [loadingPages, setLoadingPages] = useState(false),
    [whatsAppSignupReady, setWhatsAppSignupReady] = useState(false);
  const params = new URLSearchParams(location.hash.split('?')[1] || ''),
    pendingId = params.get('pending');
  const actionRef = useRef(a.action),
    workspaceRef = useRef(a.workspaceId),
    sdkReadyRef = useRef(false),
    signupStateRef = useRef(''),
    signupCodeRef = useRef(''),
    signupDetailsRef = useRef<{ phoneNumberId: string; wabaId: string } | null>(null),
    signupActiveRef = useRef(false),
    signupSubmittedRef = useRef(false),
    completeSignupRef = useRef<() => void>(() => {}),
    cancelSignupRef = useRef<(message: string) => void>(() => {}),
    requestSignupStateRef = useRef<() => void>(() => {});
  actionRef.current = a.action;
  workspaceRef.current = a.workspaceId;
  requestSignupStateRef.current = () => {
    const workspaceId = a.workspaceId;
    signupStateRef.current = '';
    setWhatsAppSignupReady(false);
    void actionRef.current('startWhatsAppSignup', {})
      .then((result) => {
        if (workspaceRef.current !== workspaceId || a.role !== 'admin') return;
        signupStateRef.current = result.state;
        setWhatsAppSignupReady(sdkReadyRef.current);
      })
      .catch((e) => {
        if (workspaceRef.current === workspaceId)
          setError((e as Error).message || 'Could not prepare Meta Embedded Signup.');
      });
  };
  cancelSignupRef.current = (message) => {
    if (!signupActiveRef.current || signupSubmittedRef.current) return;
    signupActiveRef.current = false;
    signupCodeRef.current = '';
    signupDetailsRef.current = null;
    signupStateRef.current = '';
    setBusy('');
    setWhatsAppSignupReady(false);
    setError(message);
    requestSignupStateRef.current();
  };
  completeSignupRef.current = () => {
    if (
      !signupActiveRef.current ||
      signupSubmittedRef.current ||
      !signupStateRef.current ||
      !signupCodeRef.current ||
      !signupDetailsRef.current
    )
      return;
    signupSubmittedRef.current = true;
    signupActiveRef.current = false;
    const data = {
      state: signupStateRef.current,
      code: signupCodeRef.current,
      phone_number_id: signupDetailsRef.current.phoneNumberId,
      waba_id: signupDetailsRef.current.wabaId,
    };
    setBusy('whatsapp-signup');
    setError('');
    setSuccess('');
    void actionRef.current('completeWhatsAppSignup', data)
      .then(() => setSuccess('WhatsApp Business number connected.'))
      .catch((e) => setError((e as Error).message || 'Could not complete WhatsApp signup.'))
      .finally(() => {
        signupStateRef.current = '';
        signupCodeRef.current = '';
        signupDetailsRef.current = null;
        signupSubmittedRef.current = false;
        setBusy('');
        requestSignupStateRef.current();
      });
  };
  useEffect(() => {
    if (a.role !== 'admin' || !a.workspaceId) {
      sdkReadyRef.current = false;
      setWhatsAppSignupReady(false);
      return;
    }
    let active = true;
    setWhatsAppSignupReady(false);
    void Promise.all([
      loadFacebookSdk(
        import.meta.env.VITE_META_APP_ID,
        import.meta.env.VITE_META_GRAPH_VERSION,
      ),
    ])
      .then(() => {
        if (!active) return;
        sdkReadyRef.current = true;
        requestSignupStateRef.current();
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
      sdkReadyRef.current = false;
    };
  }, [a.role, a.workspaceId]);
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!isTrustedFacebookOrigin(event.origin)) return;
      const message = parseEmbeddedSignupMessage(event.data);
      if (!message || !signupActiveRef.current) return;
      if (message.event === 'CANCEL') {
        cancelSignupRef.current('WhatsApp Embedded Signup was cancelled. No number was connected.');
      } else if (message.event === 'ERROR') {
        cancelSignupRef.current('Meta reported an error during WhatsApp signup. Please try again.');
      } else if (!message.phoneNumberId || !message.wabaId) {
        cancelSignupRef.current('Meta did not return the WhatsApp number and business IDs.');
      } else {
        signupDetailsRef.current = {
          phoneNumberId: message.phoneNumberId,
          wabaId: message.wabaId,
        };
        completeSignupRef.current();
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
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
    if (platform === 'whatsapp') return;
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
  function startWhatsAppSignup() {
    const fb = window.FB,
      state = signupStateRef.current;
    if (!fb || !state) {
      setError('Meta Embedded Signup is still loading. Please try again.');
      return;
    }
    signupCodeRef.current = '';
    signupDetailsRef.current = null;
    signupSubmittedRef.current = false;
    signupActiveRef.current = true;
    setWhatsAppSignupReady(false);
    setError('');
    setSuccess('');
    setBusy('whatsapp-signup');
    try {
      fb.login(
        (response) => {
          const code = response.authResponse?.code || response.code;
          if (typeof code === 'string' && code) {
            signupCodeRef.current = code;
            completeSignupRef.current();
          }
        },
        embeddedSignupOptions(import.meta.env.VITE_META_WHATSAPP_CONFIG_ID, state),
      );
    } catch (e) {
      cancelSignupRef.current(
        e instanceof Error ? e.message : 'Meta Embedded Signup could not be opened.',
      );
    }
  }
  async function connectWhatsAppTestNumber() {
    setBusy('whatsapp-test');
    setError('');
    setSuccess('');
    try {
      await a.action('connectWhatsAppTestNumber', {});
      setSuccess('Meta Sandbox Test Number connected.');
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
      {success && <p className="notice" role="status">{success}</p>}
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
            {platform === 'whatsapp' ? (
              a.role === 'admin' && (
                <>
                  <button
                    className="primary"
                    disabled={!!busy || !whatsAppSignupReady}
                    onClick={startWhatsAppSignup}
                  >
                    {busy === 'whatsapp-signup'
                      ? 'Opening Meta signup…'
                      : 'Connect with WhatsApp'}
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={connectWhatsAppTestNumber}
                  >
                    {busy === 'whatsapp-test' ? 'Connecting test number…' : 'Meta Sandbox Test Number'}
                  </button>
                </>
              )
            ) : (
              <button
                className="primary"
                disabled={!!busy || a.role !== 'admin'}
                onClick={() => connect(platform)}
              >
                {busy === platform ? 'Opening authorization…' : `Connect with ${labels[platform]}`}
              </button>
            )}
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
