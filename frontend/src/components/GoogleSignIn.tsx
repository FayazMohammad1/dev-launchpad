import { useEffect, useState } from 'react';
import { api } from '../lib/account';
import { messageFor } from '../lib/errors';

const responses: Record<string, string> = {
  success: 'Signed in with Google.',
  linked: 'Google account linked.',
  cancelled: 'Google sign-in was cancelled.',
  link: 'This email already has a Liftoff account. Sign in with your password, then choose Link Google.',
  mismatch: 'Choose the Google account that matches your Liftoff account.',
  failed: 'Google sign-in failed. Please try again.',
};

export function GoogleResult() {
  const status = new URLSearchParams(location.search).get('status') || 'failed';
  useEffect(() => {
    const channel = new BroadcastChannel('liftoff-google');
    channel.postMessage(status);
    channel.close();
    if (status === 'success' || status === 'linked') window.close();
  }, [status]);
  return (
    <div className="studio waiting">
      <img width="40" src="/liftoff.svg" alt="Liftoff" />
      <p>{responses[status] || responses.failed}</p>
      <a className="btn primary" href="/">
        Return to Liftoff
      </a>
    </div>
  );
}

export function GoogleSignIn({
  link = false,
  expected,
  disabled = false,
}: {
  link?: boolean;
  expected?: string;
  disabled?: boolean;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function start() {
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
      setError('Allow pop-ups for Liftoff and try again.');
      return;
    }
    tab.opener = null;
    setBusy(true);
    setError('');
    try {
      const { url } = await api<{ url: string }>(
        '/auth/google/start',
        { link, expected },
        link ? expected : undefined,
      );
      tab.location.replace(url);
    } catch (err) {
      tab.close();
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        disabled={busy || disabled}
        onClick={start}
        className={link ? 'btn outline' : 'google-login'}
      >
        <img width={18} height={18} src="/google.svg" alt="" />
        {link ? 'Link Google' : 'Continue with Google'}
      </button>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
    </div>
  );
}
