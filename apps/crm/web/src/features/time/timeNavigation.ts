import { createContext } from 'react';
import type { useUnsavedChanges } from '../../shared/forms/useUnsavedChanges';

// A router supports one navigation blocker. A nested dialog shares its ticket's blocker.
export const TimeNavigation = createContext<{
  blocker: ReturnType<typeof useUnsavedChanges>['blocker'];
  setTimeDraft: (dirty: boolean | null) => void;
} | null>(null);
