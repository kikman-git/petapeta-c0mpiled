import { useState } from 'react';
import { cloud } from '../cloud/config';
import { session, signInEmulator, signInWith } from '../cloud/session';
import { useStore } from '../cloud/store';
import { AppleMark, GoogleMark } from './Brand';
import { Icon } from './Icon';
import type { LandingLanguage } from './landingCopy';

const copy = {
  ja: { title: '絵本づくりをはじめる', test: 'テスト用アカウント', local: 'テスト環境にログイン', failed: 'ログインできませんでした。もう一度お試しください。', hint: 'サインインすると、つくった絵本と会話が保存され、いつでも続きからはじめられます。', apple: 'Appleで続ける', google: 'Googleで続ける', offline: 'インターネットに接続してから、もう一度お試しください。' },
  en: { title: 'Start your picture book', test: 'Test account', local: 'Sign in locally', failed: 'We couldn’t sign you in. Please try again.', hint: 'Sign in to keep your books and conversations, and pick up where you left off.', apple: 'Continue with Apple', google: 'Continue with Google', offline: 'Connect to the internet to sign in.' },
};

export function SignInCard({ language = 'ja' }: { language?: LandingLanguage }) {
  const account = useStore(session);
  const text = copy[language];
  const disabled = !account.ready || account.busy;
  return <section id="sign-in" className="sign-in-card" aria-labelledby="sign-in-title">
    <h2 id="sign-in-title">{text.title}</h2>
    <p className="hint">{text.hint}</p>
    <div className="sign-in-buttons">
      <button className="apple" disabled={disabled} onClick={() => void signInWith('apple')}><AppleMark />{text.apple}</button>
      <button className="google" disabled={disabled} onClick={() => void signInWith('google')}><GoogleMark />{text.google}</button>
    </div>
    {cloud.emulatorHost && <EmulatorSignIn language={language} />}
    {account.error && <p role="alert" className="error">{account.error === 'offline' ? text.offline : text.failed}</p>}
  </section>;
}

function EmulatorSignIn({ language }: { language: LandingLanguage }) {
  const text = copy[language];
  const [subject, setSubject] = useState('tester');
  return <form className="emulator-sign-in" onSubmit={(event) => { event.preventDefault(); void signInEmulator(subject).catch((error: Error) => session.update({ error: error.message })); }}>
    <label>{text.test}<input value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
    <button type="submit"><Icon name="flask" size={16} />{text.local}</button>
  </form>;
}
