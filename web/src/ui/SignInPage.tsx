import { follow } from '../nav';
import { Icon } from './Icon';
import { StoryBrand } from './Landing';
import { landingCopy, type LandingLanguage } from './landingCopy';
import { SignInCard } from './SignIn';
import './Landing.css';

export function SignInPage({ language, setLanguage }: { language: LandingLanguage; setLanguage(language: LandingLanguage): void }) {
  const copy = landingCopy[language];
  return <div className="storybook sign-in-page" lang={language}>
    <header className="story-header">
      <StoryBrand label={copy.home} />
      <div className="story-header-actions">
        <button className="story-language" onClick={() => setLanguage(language === 'en' ? 'ja' : 'en')} lang={language === 'en' ? 'ja' : 'en'}>
          {language === 'en' ? '日本語' : 'English'}
        </button>
      </div>
    </header>
    <main>
      <SignInCard language={language} />
      <p className="story-handwritten">{copy.beginNote}</p>
      <a className="sign-in-back" href="/" onClick={follow}><Icon name="arrowLeft" size={15} />{copy.backToTop}</a>
    </main>
  </div>;
}
