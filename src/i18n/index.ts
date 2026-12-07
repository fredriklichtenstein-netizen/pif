
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/hooks/auth/authStore';

// Import English translations
import enNavigation from '../locales/en/navigation.json';
import enHome from '../locales/en/home.json';
import enFeed from '../locales/en/feed.json';
import enCategories from '../locales/en/categories.json';
import enAuth from '../locales/en/auth.json';
import enPost from '../locales/en/post.json';
import enProfile from '../locales/en/profile.json';
import enInteractions from '../locales/en/interactions.json';
import enComments from '../locales/en/comments.json';
import enUI from '../locales/en/ui.json';
import enStatus from '../locales/en/status.json';
import enCommon from '../locales/en/common.json';
import enLanguage from '../locales/en/language.json';
import enPages from '../locales/en/pages.json';
import enAnnouncements from '../locales/en/announcements.json';
import enBlocking from '../locales/en/blocking.json';
import enTerms from '../locales/en/terms.json';
import enWalkthrough from '../locales/en/walkthrough.json';
import enModeration from '../locales/en/moderation.json';

// Import Swedish translations
import svNavigation from '../locales/sv/navigation.json';
import svHome from '../locales/sv/home.json';
import svFeed from '../locales/sv/feed.json';
import svCategories from '../locales/sv/categories.json';
import svAuth from '../locales/sv/auth.json';
import svPost from '../locales/sv/post.json';
import svProfile from '../locales/sv/profile.json';
import svInteractions from '../locales/sv/interactions.json';
import svComments from '../locales/sv/comments.json';
import svUI from '../locales/sv/ui.json';
import svStatus from '../locales/sv/status.json';
import svCommon from '../locales/sv/common.json';
import svLanguage from '../locales/sv/language.json';
import svPages from '../locales/sv/pages.json';
import svAnnouncements from '../locales/sv/announcements.json';
import svBlocking from '../locales/sv/blocking.json';
import svTerms from '../locales/sv/terms.json';
import svWalkthrough from '../locales/sv/walkthrough.json';
import svModeration from '../locales/sv/moderation.json';

const resources = {
  en: {
    translation: {
      ...enNavigation,
      ...enHome,
      ...enFeed,
      ...enCategories,
      ...enAuth,
      ...enPost,
      ...enProfile,
      ...enInteractions,
      ...enComments,
      ...enUI,
      ...enStatus,
      ...enCommon,
      ...enLanguage,
      ...enPages,
      ...enAnnouncements,
      ...enBlocking,
      ...enTerms,
      ...enWalkthrough,
      ...enModeration
    }
  },
  sv: {
    translation: {
      ...svNavigation,
      ...svHome,
      ...svFeed,
      ...svCategories,
      ...svAuth,
      ...svPost,
      ...svProfile,
      ...svInteractions,
      ...svComments,
      ...svUI,
      ...svStatus,
      ...svCommon,
      ...svLanguage,
      ...svPages,
      ...svAnnouncements,
      ...svBlocking,
      ...svTerms,
      ...svWalkthrough,
      ...svModeration
    }
  }
};

// Detect browser language with fallback — never throw at import time.
const detectLanguage = (): string => {
  try {
    const storedLang =
      typeof window !== "undefined" ? window.localStorage.getItem('language') : null;
    if (storedLang && ['sv', 'en'].includes(storedLang)) {
      return storedLang;
    }
  } catch {
    /* ignore storage errors */
  }

  try {
    const browserLang = (typeof navigator !== "undefined" ? navigator.language : '').toLowerCase();
    // Swedish system language -> Swedish. Anything else (including no
    // detectable language) -> English.
    if (browserLang.startsWith('sv')) return 'sv';
    if (browserLang) return 'en';
  } catch {
    /* ignore */
  }

  return 'sv';
};

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: detectLanguage(),
    fallbackLng: 'sv',
    interpolation: {
      escapeValue: false
    },
    // Force re-render when language changes
    react: {
      useSuspense: false
    }
  });

// Persist an explicit language choice to the signed-in user's profile so
// server-side code (e.g. the feature-announcement broadcast email) can pick
// the right language without relying on client-only state. Best-effort and
// silent -- a failed write here must never block the language switch itself.
const persistLanguagePreference = (lng: string) => {
  if (lng !== 'sv' && lng !== 'en') return;
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return;
  supabase
    .from('profiles')
    .update({ language: lng } as any)
    .eq('id', userId)
    .then(({ error }) => {
      if (error) console.error('Failed to persist language preference:', error);
    });
};

// Listen for language changes and force app refresh
i18n.on('languageChanged', (lng) => {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem('language', lng);
  } catch {
    /* ignore */
  }
  persistLanguagePreference(lng);
  // Force a slight delay to ensure all components re-render
  setTimeout(() => {
    window.dispatchEvent(new Event('languageChanged'));
  }, 100);
});

export default i18n;
