'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CompleteLook, FeedbackProfile, User } from '@/core/domain';
import {
  applyLookFeedback,
  createEmptyFeedbackProfile,
  describeFeedbackNotice,
  sanitizeFeedbackProfile,
  summarizeFeedback,
  type FeedbackSummary,
  type LookFeedbackAction,
  type LookFeedbackReason,
} from '@/core/intelligence/feedback-reducer';

/** Same key page.tsx uses for the configured profile. */
export const USER_PROFILE_STORAGE_KEY = 'vael_user_profile';
/** Demo / unconfigured sessions keep learned taste separately so the sample profile is never rewritten. */
export const SESSION_FEEDBACK_STORAGE_KEY = 'vael_taste_feedback';

type ProfileMode = 'EMPTY' | 'DEMO' | 'CONFIGURED';

interface UseTasteFeedbackOptions {
  activeUser: User | null;
  profileMode: ProfileMode;
}

export interface TasteFeedbackResult {
  /** Updated user to hand to setActiveUser (CONFIGURED mode only; null otherwise). */
  user: User | null;
  feedbackProfile: FeedbackProfile;
  /** One-line acknowledgement, e.g. "Noted — fewer oversized fits." */
  notice: string;
}

function readSessionFeedback(): FeedbackProfile {
  try {
    const raw = localStorage.getItem(SESSION_FEEDBACK_STORAGE_KEY);
    return raw ? sanitizeFeedbackProfile(JSON.parse(raw)) : createEmptyFeedbackProfile();
  } catch {
    return createEmptyFeedbackProfile();
  }
}

function withFeedback(user: User, feedbackProfile: FeedbackProfile): User {
  return {
    ...user,
    styleProfile: { ...user.styleProfile, feedbackProfile, updatedAt: new Date().toISOString() },
  };
}

/**
 * Owns the client side of the taste-learning loop: folds look reactions into the stored
 * profile's feedbackProfile (localStorage `vael_user_profile`) via the pure reducer.
 */
export function useTasteFeedback({ activeUser, profileMode }: UseTasteFeedbackOptions) {
  const isConfigured = profileMode === 'CONFIGURED' && !!activeUser;

  const sourceProfile = useMemo(
    () => (isConfigured ? sanitizeFeedbackProfile(activeUser?.styleProfile?.feedbackProfile) : null),
    [isConfigured, activeUser]
  );

  const [feedbackProfile, setFeedbackProfile] = useState<FeedbackProfile>(createEmptyFeedbackProfile);
  // Ref mirrors state so rapid successive clicks fold into the latest profile before re-render.
  const feedbackRef = useRef<FeedbackProfile>(feedbackProfile);
  const userRef = useRef<User | null>(activeUser);

  useEffect(() => {
    userRef.current = activeUser;
    const next = sourceProfile ?? readSessionFeedback();
    feedbackRef.current = next;
    setFeedbackProfile(next);
  }, [sourceProfile, activeUser]);

  const persist = useCallback(
    (next: FeedbackProfile): User | null => {
      feedbackRef.current = next;
      setFeedbackProfile(next);
      const currentUser = userRef.current;
      if (profileMode === 'CONFIGURED' && currentUser) {
        const updated = withFeedback(currentUser, next);
        userRef.current = updated;
        try {
          localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(updated));
        } catch (e) {
          console.warn('LocalStorage feedback save bypassed:', e);
        }
        return updated;
      }
      try {
        localStorage.setItem(SESSION_FEEDBACK_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.warn('LocalStorage feedback save bypassed:', e);
      }
      return null;
    },
    [profileMode]
  );

  const recordFeedback = useCallback(
    (look: CompleteLook, action: LookFeedbackAction, reason?: LookFeedbackReason): TasteFeedbackResult => {
      const next = applyLookFeedback(feedbackRef.current, look, action, reason, {
        userId: userRef.current?.id,
      });
      const user = persist(next);
      return { user, feedbackProfile: next, notice: describeFeedbackNotice(look, action, reason) };
    },
    [persist]
  );

  const resetFeedback = useCallback((): TasteFeedbackResult => {
    const empty = createEmptyFeedbackProfile();
    const user = persist(empty);
    if (!user) {
      try {
        localStorage.removeItem(SESSION_FEEDBACK_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
    return { user, feedbackProfile: empty, notice: 'Learned taste cleared — back to your stated preferences.' };
  }, [persist]);

  /** Latest profile, safe to read from stale closures (e.g. when building a request payload). */
  const getFeedbackProfile = useCallback(() => feedbackRef.current, []);

  const feedbackSummary: FeedbackSummary = useMemo(() => summarizeFeedback(feedbackProfile), [feedbackProfile]);

  return { recordFeedback, feedbackSummary, resetFeedback, getFeedbackProfile, feedbackProfile };
}
