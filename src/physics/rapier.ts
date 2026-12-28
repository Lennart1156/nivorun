import RAPIER from '@dimforge/rapier3d-compat';

let initPromise: Promise<void> | null = null;

/** Initialise the embedded Rapier WASM once per page / test process. */
export const initRapier = (): Promise<void> => {
  if (!initPromise) initPromise = RAPIER.init();
  return initPromise;
};

export { RAPIER };
