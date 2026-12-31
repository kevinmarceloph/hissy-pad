import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';

import { createStaticBlockStore, createStaticChimeStore, type BlockState, type BlockStore, type ChimeState, type ChimeStore } from '@hissypad/state/hours';
import type { DayState, DayStore } from '@hissypad/state/hours';
import type { FlagState, FlagsStore } from '@hissypad/state/hours';
import { hoursSyncLine, type HoursSyncStatus, type HoursSyncStore } from '@hissypad/state/hours';
import { refresh, usePad, useSyncPaused } from '@hissypad/state';
import { createStore } from 'zustand/vanilla';

type Stores = {
  day: DayStore;
  flags: FlagsStore;
  sync: HoursSyncStore;
  chimes: ChimeStore;
  blocks: BlockStore;
};

const StoresContext = createContext<Stores | null>(null);

type Props = {
  day: DayStore;
  flags: FlagsStore;
  sync?: HoursSyncStore;
  chimes?: ChimeStore;
  blocks?: BlockStore;
  children: ReactNode;
};

// `sync` and `chimes` are optional: without them the screens see a build with no sync
// server and nothing that can chime. Without `blocks` Timeblock's hours last until the
// screen is gone.
export function StoresProvider({ day, flags, sync, chimes, blocks, children }: Props) {
  const [localOnly] = useState<HoursSyncStore>(() => createStore(() => ({ status: null as HoursSyncStatus | null })));
  const [silent] = useState(() => createStaticChimeStore());
  const [unkept] = useState(() => createStaticBlockStore());
  return (
    <StoresContext.Provider
      value={{ day, flags, sync: sync ?? localOnly, chimes: chimes ?? silent, blocks: blocks ?? unkept }}>
      {children}
    </StoresContext.Provider>
  );
}

function useStores(): Stores {
  const stores = useContext(StoresContext);
  if (!stores) throw new Error('This screen needs a StoresProvider above it');
  return stores;
}

export function useDay<T>(selector: (state: DayState) => T): T {
  return useStore(useStores().day, selector);
}

export function useFlags<T>(selector: (state: FlagState) => T): T {
  return useStore(useStores().flags, selector);
}

export function useBlocks<T>(selector: (state: BlockState) => T): T {
  return useStore(useStores().blocks, selector);
}

export function useChimes<T>(selector: (state: ChimeState) => T): T {
  return useStore(useStores().chimes, selector);
}

// Where the hours stand with the server, as the screens read it. The account itself is the
// pad's: one sign-in covers both, and its screen is the host app's.
export type SyncView = {
  signedIn: boolean;
  status: HoursSyncStatus | null;
  // The line under the day: 'Saved on this device only.' or how the last sync went.
  line: string;
  // Pushes and pulls now, the pad's rows and the hours'. Resolves when both are done.
  syncNow(): Promise<void>;
};

export function useSync(): SyncView {
  const status = useStore(useStores().sync, (s) => s.status);
  const signedIn = usePad((s) => s.session !== null);
  const paused = useSyncPaused();
  return { signedIn, status, line: signedIn ? hoursSyncLine(status, true, paused) : 'Saved on this device only.', syncNow: refresh };
}
